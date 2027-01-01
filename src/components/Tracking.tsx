'use client';

import { nowMs } from '@/lib/clock';
import { tf, tj } from '@/lib/i18n';
import { OrderItems } from '@/components/OrderItems';
import { useEffect, useState } from 'react';
import { PICKUP_STEPS, TRACK_STEPS, fmt, isFinalStatus, prettyPhone, tashkentHHMM, trackState } from '@/lib/format';
import type { Order, OrderStatus } from '@/lib/types';
import { stuckMinutes } from '@/lib/stuck';
import { isPinned, searchOn } from '@/lib/joy';
import { MapButton } from './MapScreen';
import { copyText } from '@/lib/copy';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { sendOrderCheck } from '@/lib/upload';
import { TIcon } from './Icons';
import { Modal, ModalHead } from './ui';
import { ReorderButton } from './Reorder';

export interface CourierLoc { lat: number; lng: number; updated_at: string }

/** track_order() RPC javobini Order ko'rinishiga keltirish */
export function fromTrack(r: { order: Order; items: Order['order_items']; events: Order['order_events']; courier: CourierLoc | null; payout?: Order['payout']; store_phone?: string | null; code?: string | null; view?: boolean; point?: Order['point']; need_call?: boolean; told?: boolean } | null) {
  if (!r || !r.order) return null;
  return { order: { ...r.order, order_items: r.items || [], order_events: r.events || [], payout: r.payout || null, store_phone: r.store_phone || null, code: r.code || null, view: !!r.view, point: r.point || null, need_call: !!r.need_call, told: !!r.told } as Order, courier: r.courier || null };
}

/** Do‘kon kartasiga o'tkazma: karta faqat shu buyurtma egasiga ko'rinadi */
function PayoutBox({ o, onDone }: { o: Order; onDone: () => void }) {
  const { toast } = useApp();
  const [copied, setCopied] = useState(false);
  const said = !!o.transfer_at && !o.transfer_no_at;
  if (!o.payout) return <div className="notice">Do‘kon kartasi hozircha ko‘rsatilmadi. Do‘kon siz bilan bog‘lanadi yoki naqd to‘laysiz.</div>;
  const num = o.payout.card_number.replace(/(\d{4})(?=\d)/g, '$1 ');
  const copy = async () => {
    if (await copyText(o.payout?.card_number || '')) { setCopied(true); setTimeout(() => setCopied(false), 1800); } else toast('Nusxalab bo‘lmadi', 'error');
  };
  return (
    <div className="payout-box col g-2">
      <span className="payout-title">{tj('Do‘kon kartasiga o‘tkazing: {0}', <strong className="tabular">{fmt(o.total)}</strong>)}</span>
      <div className="between g-2">
        <strong className="payout-num tabular">{num}</strong>
        <button type="button" className="btn btn-outline btn-sm" onClick={copy}>{copied ? 'Nusxalandi ✓' : 'Nusxalash'}</button>
      </div>
      <span className="payout-holder">{o.payout.card_holder}</span>
      {o.transfer_no_at ? <><div className="notice red">Do‘kon: “pul tushmagan” dedi. To‘g‘ri chekni qayta yuboring yoki do‘konga qo‘ng‘iroq qiling.</div><CheckSend o={o} onDone={onDone} /></>
        : said ? <><strong className="payout-said"><TIcon name="circle-check" size={18} sw={2.2} /> To‘lov tekshirilmoqda</strong>{o.status !== 'YETKAZILDI' && <span className="hint">{o.pickup ? 'Buyurtma kutmaydi: tayyor bo‘lsa, olib ketasiz.' : 'Buyurtma kutmaydi: kuryer yetkazib beradi, undan pul so‘ralmaydi.'}</span>}{!o.check_path && <CheckSend o={o} onDone={onDone} />}</>
        : <CheckSend o={o} onDone={onDone} />}
      <span className="hint">Pul to‘g‘ridan-to‘g‘ri do‘kon hisobiga boradi.</span>
    </div>
  );
}

/** 084: mijoz chek rasmini yuklaydi. Do'kon egasi ko'radi, zakaz esa kutmaydi */
function CheckSend({ o, onDone }: { o: Order; onDone: () => void }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const send = async (file: File) => {
    setBusy(true);
    try { await sendOrderCheck(o.tracking_token, file); toast('Chek do‘konga yuborildi'); } catch (x) { toast(errText(x), 'error'); }
    setBusy(false); onDone();
  };
  return <label className="btn btn-primary" aria-disabled={busy}><TIcon name="receipt" size={18} sw={2} />{busy ? 'Yuborilmoqda...' : 'O‘tkazdim: chek rasmini yuborish'}<input type="file" accept="image/*" hidden disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) send(f); }} /></label>;
}

/** 038: "Pulni o'tkazdim" — buyurtma yopilsa, do‘konda "qaytarish kerak" bo'lib turadi */
function SaidButton({ o, onDone, children }: { o: Order; onDone: () => void; children: React.ReactNode }) {
  const { toast, ask } = useApp();
  const [busy, setBusy] = useState(false);
  const say = async () => {
    if (!(await ask(tf('Do‘kon kartasiga {0} o‘tkazdingizmi?', fmt(o.total)), 'Ha, o‘tkazdim'))) return;
    setBusy(true);
    const { error } = await supabase.rpc('customer_transferred', { p_token: o.tracking_token });
    setBusy(false);
    if (error) toast(errText(error), 'error'); else toast('Do‘konga aytdik');
    onDone();
  };
  return <button type="button" className="btn btn-primary" disabled={busy} onClick={say}>{children}</button>;
}

/** Do‘konga qo'ng'iroq tugmasi bilan xabar */
function CallNote({ o, red, children }: { o: Order; red?: boolean; children: React.ReactNode }) {
  return (
    <div className={'notice col g-2' + (red ? ' red' : '')}>
      <strong>{children}</strong>
      {o.store_phone && <a className="btn btn-primary call-store" href={'tel:' + o.store_phone}>{tj('{0}Do‘konga qo‘ng‘iroq {1}', <TIcon name="phone" size={18} sw={2} />, <span className="tabular nowrap">{prettyPhone(o.store_phone)}</span>)}</a>}
    </div>
  );
}

/** 074: do'kon 10 daqiqa javob bermadi — mijoz o'zi bekor qila oladi */
function CancelBox({ o, onDone }: { o: Order; onDone: () => void }) {
  const { toast, ask } = useApp();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!(await ask('Buyurtma bekor qilinsinmi? Do‘konga xabar boradi.', 'Ha, bekor qilish'))) return;
    setBusy(true);
    const { error } = await supabase.rpc('cancel_order_by_token', { p_token: o.tracking_token });
    setBusy(false);
    if (error) toast(errText(error), 'error'); else toast('Buyurtma bekor qilindi');
    onDone();
  };
  return <button type="button" className="btn btn-danger-soft" disabled={busy} onClick={go}>{busy ? 'Bekor qilinmoqda...' : 'Bekor qilish'}</button>;
}

/** Kartaga o'tkazma: karta faqat do‘kon qabul qilgach chiqadi, yopilganda pul qayerdaligi aytiladi */
function TransferInfo({ o, onDone }: { o: Order; onDone: () => void }) {
  if (o.payment_method !== 'TRANSFER') return null;
  if (o.payment_status === 'REFUND_NEEDED') return <CallNote o={o} red>{tj('Do‘kon {0} pulingizni qaytarishi kerak', <span className="tabular">{fmt(o.total)}</span>)}</CallNote>;
  if (o.payment_status === 'REFUNDED') return <CallNote o={o}>Do‘kon pulni qaytardim deb belgiladi. Tushmagan bo‘lsa, qo‘ng‘iroq qiling</CallNote>;
  if (o.status === 'YANGI') return <div className="notice"><strong>Hozir pul o‘tkazmang.</strong> Do‘kon buyurtmani qabul qilgach, karta raqami shu yerda chiqadi.</div>;
  if (o.status === 'BEKOR' || o.status === 'RAD_ETILDI') {
    if (o.transfer_no_at) return <CallNote o={o} red>Do‘kon: “pul tushmagan” dedi. O‘tkazgan bo‘lsangiz, chekni do‘konga ko‘rsating</CallNote>;
    if (!(o.order_events || []).some((e) => e.status === 'TASDIQLANDI') || Date.parse(o.status_at || '') < nowMs() - 3 * 864e5) return null;
    return <div className="notice col g-2"><span>Do‘kon kartasiga pul o‘tkazib bo‘lganmidingiz?</span><SaidButton o={o} onDone={onDone}>Ha, o‘tkazganman</SaidButton></div>;
  }
  if (o.payment_status === 'NAQD_OLINDI') return null;
  if (o.payment_status === 'KARTA_KELDI') return o.status === 'YETKAZILDI' ? null : <div className="notice green">Pul do‘kon kartasiga tushdi. Boshqa to‘lov yo‘q.</div>;
  return o.status === 'YETKAZILDI' && !o.payout ? null : <PayoutBox o={o} onDone={onDone} />;
}

const STEP_ICONS = ['circle-check', 'package', 'motorbike', 'home'];
/** Har bosqich qaysi holat yozilganda boshlangan */
const STEP_EVENTS: OrderStatus[][] = [['TASDIQLANDI'], ['TAYYORLANMOQDA'], ['KURYERDA'], ['YETKAZILDI']];
const PICKUP_ICONS = ['circle-check', 'package', 'building-store', 'home'];
const PICKUP_EVENTS: OrderStatus[][] = [['TASDIQLANDI'], ['TAYYORLANMOQDA'], [], ['YETKAZILDI']]; // “Tayyor” holat emas, belgi: ready_at

/** Tayyor bo'lish vaqti do‘kon tasdiqlagan paytdan hisoblanadi; yetkazish bunga kirmaydi */
function ReadyBox({ o }: { o: Order }) {
  const n = o.prep_minutes;
  if (n === null || n === undefined || o.ready_at || !['YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA'].includes(o.status)) return null;
  const ok = (o.order_events || []).find((e) => e.status === 'TASDIQLANDI') || (o.order_events || []).find((e) => e.status === 'TAYYORLANMOQDA');
  const eta = ok ? new Date(new Date(ok.created_at).getTime() + n * 60000) : null;
  const late = !!eta && n > 0 && eta.getTime() < nowMs();
  return (
    <div className="co-ready" role="note"><TIcon name="clock" size={18} sw={2} />
      <span>
        <strong className="tabular">{!n ? 'Tayyor turibdi' : !eta ? tf('Tayyor bo‘ladi: ~{0} daqiqa', n) : late ? tf('Taxminiy vaqt {0} edi, do‘kon hali tayyorlamoqda', tashkentHHMM(eta)) : tf('Tayyor bo‘ladi: ~{0} da (~{1} daqiqa)', tashkentHHMM(eta), n)}</strong>
        <small>{eta || !n ? '' : 'Vaqt do‘kon tasdiqlaganidan keyin boshlanadi. '}{o.pickup ? '' : 'Yetkazish vaqti bunga kirmaydi'}</small>
      </span>
    </div>
  );
}

export function TrackingCard({ o, onChange }: { o: Order; courierLoc?: CourierLoc | null; onChange: () => void }) {
  const { districts } = useApp();
  const final = o.status === 'BEKOR' || o.status === 'RAD_ETILDI';
  const [plat, plng] = o.pickup ? [o.store_lat, o.store_lng] : [o.cust_lat, o.cust_lng];
  const pin: [number, number] | null = !o.pickup && o.point ? [o.point.lat, o.point.lng] : isPinned(plat, plng, districts.find((d) => d.region_id === o.region_id && d.name === o.district)) ? [plat, plng] : null;
  const t = trackState(o.status, o.courier_name, o.pickup, o.reject_reason, !!o.ready_at, o.need_call);
  const isLate = stuckMinutes(o) > 0 && !o.ready_at;
  // tepada qo'ng'iroq tugmasi turgan bo'lsa pastda takrorlanmaydi
  const mins = (nowMs() - new Date(o.status_at || o.created_at).getTime()) / 60000;
  const waited = o.status === 'YANGI' && mins >= 5, long = o.status === 'YANGI' && mins >= 10;
  const noRider = !o.pickup && ['TASDIQLANDI', 'TAYYORLANMOQDA'].includes(o.status) && mins >= (o.seek_at ? 30 : (o.prep_minutes ?? 30) + 30);
  const callAbove = waited || isLate || (o.payment_method === 'TRANSFER' && (o.payment_status === 'REFUND_NEEDED' || o.payment_status === 'REFUNDED' || (final && !!o.transfer_no_at)));
  const icons = o.pickup ? PICKUP_ICONS : STEP_ICONS;
  const at = (i: number) => {
    if (o.pickup && i === 2) return o.ready_at ? tashkentHHMM(new Date(o.ready_at)) : '';
    const ev = (o.order_events || []).find((x) => (o.pickup ? PICKUP_EVENTS : STEP_EVENTS)[i].includes(x.status));
    return ev ? tashkentHHMM(new Date(ev.created_at)) : '';
  };

  return (
    <section className="card" style={{ overflow: 'hidden' }}>
      <div className={'tr-hero' + (final ? ' bad' : t.step === 4 ? ' done' : '')}>
        <div className="tr-now" role="status" aria-live="polite">
          <span className={'tr-ic' + (t.step >= 0 && t.step < 4 ? ' live' : '')}><TIcon name={final ? 'x' : t.step < 0 ? 'credit-card' : t.step === 0 ? 'building-store' : icons[t.step - 1]} size={30} sw={1.9} /></span>
          <div>
            <h2>{t.title}</h2>
            <p>{final ? o.reject_reason || o.store_name : t.sub}</p>
          </div>
        </div>
        {!final && (
          <ol className="tr-steps timeline" aria-label="Buyurtma bosqichlari">
            {(o.pickup ? PICKUP_STEPS : TRACK_STEPS).map((label, i) => {
              const n = i + 1;
              const cls = n < t.step || t.step === 4 ? 'done' : n === t.step ? 'now' : t.step === 0 && i === 0 ? 'wait' : '';
              return (
                <li key={label} className={cls} aria-current={cls === 'now' ? 'step' : undefined}>
                  <span className="tr-dot">{cls === 'done' || (cls === 'now' && n === 1) ? <TIcon name="check" size={15} sw={3} /> : <TIcon name={icons[i]} size={15} sw={2.1} />}</span>
                  <strong>{label}</strong>
                  <small className="tabular">{at(i) || '\u00A0'}</small>
                </li>
              );
            })}
          </ol>
        )}
      </div>
      <div className="track-wrap">
        <div className="col g-4" style={{ padding: 16 }}>
          {/* 5 daqiqa javob bo'lmasa qo'ng'iroq qilishni aytamiz (shu holatga o'tgan vaqtdan) */}
          {waited && o.store_phone && (
            <div className="notice col g-2">
              <strong>{long ? '10 daqiqadan beri javob yo‘q. Kutmasangiz, bekor qiling' : '5 daqiqadan beri qabul qilinmadi. Do‘konga qo‘ng‘iroq qiling'}</strong>
              <a className="btn btn-primary call-store" href={'tel:' + o.store_phone}>{tj('{0}Do‘konga qo‘ng‘iroq {1}', <TIcon name="phone" size={18} sw={2} />, <span className="tabular nowrap">{prettyPhone(o.store_phone)}</span>)}</a>
            </div>
          )}

          {long && <CancelBox o={o} onDone={onChange} />}

          <ReadyBox o={o} />

          {o.code ? <div className={'tr-code' + (o.status === 'KURYERDA' || o.ready_at ? ' on' : '')} role="note"><span><strong>Topshirish kodi</strong><small>{o.pickup ? 'Buyurtmani olganda do‘konga ayting. Oldin aytmang' : 'Buyurtmani olganda kuryerga ayting. Oldin aytmang'}</small></span><b className="tabular" data-raw="">{o.code}</b></div>
            : o.view && !isFinalStatus(o.status) ? <div className="notice">Topshirish kodi buyurtma berilgan telefonda yoki shu telefondagi Telegram xabarida turadi.</div> : null}

          {isLate && <CallNote o={o}>{noRider ? 'Kuryer hali olib ketmadi. Do‘konga qo‘ng‘iroq qilib so‘rang' : 'Buyurtma kechikyaptimi? Do‘konga qo‘ng‘iroq qiling'}</CallNote>}

          <TransferInfo o={o} onDone={onChange} />

          {o.courier_name && (
            <div className="card-alt between" style={{ padding: '12px 14px' }}>
              <div className="row g-3">
                <span className="store-mono" style={{ width: 40, height: 40, border: 0, background: 'var(--green)' }}>{o.courier_name.slice(0, 1).toUpperCase()}</span>
                <div>
                  <strong style={{ fontSize: 14 }}>{o.courier_name}</strong>
                  <div className="nowrap" style={{ fontSize: 12, color: 'var(--muted)' }}>{o.courier_phone ? prettyPhone(o.courier_phone) : 'Kuryer'}</div>
                </div>
              </div>
              {o.courier_phone && <a className="btn btn-soft btn-sm" href={'tel:' + o.courier_phone}>Qo‘ng‘iroq</a>}
            </div>
          )}

          <div className="col g-1" style={{ fontSize: 13, color: 'var(--muted)', }}>
            <strong style={{ fontSize: 15, color: 'var(--ink)' }}>{o.store_name}</strong>
            <OrderItems items={o.order_items} compact />
            {o.discount > 0 && <div className="between" style={{ color: 'var(--green-text)' }}><span>{o.bonus_pct ? tf('Bonus ({0}%)', o.bonus_pct) : tf('Chegirma{0}', (o.promo_code ? ' (' + o.promo_code + ')' : ''))}</span><span className="tabular">-{fmt(o.discount)}</span></div>}
            <div className="between"><span>{o.pickup ? 'Olib ketish' : 'Yetkazib berish'}</span><span className="tabular">{o.pickup ? '0 so‘m' : o.delivery_fee ? fmt(o.delivery_fee) : 'Bepul'}</span></div>
            {o.service_fee > 0 && <div className="between"><span>Xizmat haqi</span><span className="tabular">{fmt(o.service_fee)}</span></div>}
            <div className="between" style={{ color: 'var(--ink)', fontWeight: 750 }}><span>Jami</span><span className="tabular">{fmt(o.total)}</span></div>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            {o.pickup ? 'Olib ketish joyi' : 'Manzil'}: <strong style={{ color: 'var(--ink)' }}>{[o.district, o.mfy, o.address].filter(Boolean).join(', ')}</strong>{o.landmark ? ' • ' + o.landmark : ''}
            {!final && o.status !== 'YETKAZILDI' && (pin ? <div style={{ marginTop: 8 }}><MapButton className="btn btn-soft btn-sm" lat={pin[0]} lng={pin[1]} title={o.pickup ? o.store_name : 'Uyingiz'} /></div>
              : o.pickup && <a className="btn btn-soft btn-sm" style={{ marginTop: 8, display: 'flex', width: 'fit-content' }} href={searchOn([o.district, o.mfy, o.address].filter(Boolean).join(', '))} target="_blank" rel="noopener noreferrer"><TIcon name="map-pin" size={16} sw={2} />Xaritada ochish</a>)}
            {o.no_address && !final && o.status !== 'YETKAZILDI' && <div className="notice" style={{ marginTop: 8 }}>Do‘kon sizga qo‘ng‘iroq qilib, manzilni so‘raydi.</div>}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{tj('Qabul qiluvchi: {0}', <strong style={{ color: 'var(--ink)' }}>{o.customer_name}{o.customer_phone ? ', ' + prettyPhone(o.customer_phone) : ''}</strong>)}</div>
          {o.status === 'YANGI' && !callAbove && <p className="hint">Buyurtmada xato bo‘lsa, do‘konga qo‘ng‘iroq qiling.</p>}
          <div className="row g-2 wrap">
            {o.store_phone && !callAbove && <a className="btn btn-soft btn-sm call-store" href={'tel:' + o.store_phone} aria-label={tf('Do‘konga qo‘ng‘iroq: {0}', prettyPhone(o.store_phone))}>{tj('{0}Do‘konga qo‘ng‘iroq {1}', <TIcon name="phone" size={16} sw={2} />, <span className="tabular nowrap">{prettyPhone(o.store_phone)}</span>)}</a>}
            {isFinalStatus(o.status) && <ReorderButton o={o} />}
            {o.rating ? <span className="badge badge-amber">{tj('Bahongiz: {0}', '★'.repeat(o.rating))}</span> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

/** Yetkazilgach sahifa tepasida: yulduzni bosadi, izoh oynasi shu baho bilan ochiladi */
export function RateCard({ store, onPick }: { store: string; onPick: (r: number) => void }) {
  return (
    <section className="card rate-card">
      <div><strong>Buyurtma yoqdimi?</strong><span>{tj('{0} uchun baho qoldiring', store)}</span></div>
      <div className="stars" role="group" aria-label="Baho">
        {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className="star-btn" onClick={() => onPick(n)} aria-label={tf('{0} yulduz', n)}>★</button>)}
      </div>
    </section>
  );
}

export function RateModal({ open, start = 5, title, onClose, onSubmit }: { open: boolean; start?: number; title: string; onClose: () => void; onSubmit: (r: number, c: string) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState(start);
  const [c, setC] = useState('');
  useEffect(() => { if (open) { setR(start); setC(''); } }, [open, start]);
  return (
    <Modal open={open} onClose={onClose}>
      <div className="col g-4">
        <ModalHead title={title} onClose={onClose} />
        <div className="stars" style={{ justifyContent: 'center' }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" className={'star-btn' + (n <= r ? ' on' : '')} onClick={() => setR(n)} aria-label={tf('{0} yulduz', n)}>★</button>
          ))}
        </div>
        <textarea className="textarea" maxLength={500} value={c} onChange={(e) => setC(e.target.value)} placeholder={r < 4 ? 'Nima yoqmadi? Do‘kon buni tuzatadi (ixtiyoriy)' : 'Izoh (ixtiyoriy)'} aria-label="Izoh" />
        <button type="button" className="btn btn-primary" disabled={busy} onClick={async () => { setBusy(true); await onSubmit(r, c); setBusy(false); }}>{busy ? 'Yuborilmoqda...' : 'Yuborish'}</button>
      </div>
    </Modal>
  );
}
