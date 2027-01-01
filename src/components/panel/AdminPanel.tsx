'use client';

import { nowMs } from '@/lib/clock';
import { ORDER_ALL } from '@/lib/order-cols';
import { PayCheck, type PayProof } from './PayCheck';
import { findOrders, fold } from '@/lib/search';
import { phoneHits, withPhones } from '@/lib/order-phones';
import { tf, tj, tr } from '@/lib/i18n';
import { mapAddress } from '@/lib/address';
import { OrderThumbs } from '@/components/OrderItems';
import { useCallback, useEffect, useRef, useState } from 'react';
import { isPinned, searchOn } from '@/lib/joy';
import { MapButton } from '../MapScreen';
import { copyText } from '@/lib/copy';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { statusOf, roleName, uz, longPlan, entryUsed, monthlyPlan, monthPrice, payTotal, promoLeft, planDue, trialWaits, orderNo, orderNoText, COURIER_HOURS, COURIER_TRANSPORT, PAY_LABEL, PAY_STATUS_LABEL, payStatus, ROLE_LABEL, STATUS_LABEL, WEEKDAYS_SHORT, dateTimeLabel, dayLabel, fmt, isFinalStatus, prettyPhone, svgFallback, tashkentDate, areasLabel, freeLabel, fullDateTime, agoLabel, dateLabel, loginPhone, normalizePhone, phoneEmail, hoursLabel, appCode } from '@/lib/format';
import { useSection } from '@/lib/resume';
import type { CourierApplication, Order, OrderStatus, Plan, Profile, Role, Settings, Store } from '@/lib/types';
import { Empty, ErrorBox, Img, Loader, Modal, ModalHead, StatCard } from '../ui';
import QRCode from 'qrcode';
import { QrModal, storeLink } from '../Catalog';
import { TIcon } from '../Icons';
import { MoneyInput } from '../MoneyInput';
import { fetchAll } from '@/lib/all';
import { CourierCard } from './CourierCard';
import { NotifyToggle } from './NotifyToggle';
import { TelegramReminders } from './TelegramReminders';
import { PhoneInput } from '../PhoneInput';
import { ResetPassword } from './ResetPassword';

/* ------------------------------------------------------------------ */
/* Moliyaviy tahlil                                                    */
/* ------------------------------------------------------------------ */
interface AStats {
  totals: { revenue: number; goods: number; cost: number; delivery: number; service: number; orders: number };
  cancelled: number;
  by_store: { name: string; orders: number; revenue: number }[];
  low_stock: { name: string; store: string; stock: number }[];
  refunds: number;
}

export function AdminStats() {
  const { toast } = useApp();
  const [from, setFrom] = useState(tashkentDate(new Date(Date.now() - 29 * 864e5)));
  const [to, setTo] = useState(tashkentDate());
  const [s, setS] = useState<AStats | null>(null);
  const [bad, setBad] = useState('');
  const [tryNo, setTryNo] = useState(0);

  useEffect(() => {
    if (!from || !to) return; // sana tozalangan — yangisi tanlanguncha eski hisobot turadi
    let on = true; // sana ikki marta almashsa, eski sananing kechikkan javobi tushib qolmaydi
    setS(null); setBad('');
    supabase.rpc('admin_stats', { p_from: from, p_to: to }).then(({ data, error }) => {
      if (!on) return;
      if (error) setBad(errText(error)); else setS(data as AStats);
    });
    return () => { on = false; };
  }, [from, to, tryNo]);

  const exportCsv = async () => {
    if (!from || !to) { toast('Sanani tanlang', 'error'); return; }
    const start = new Date(from + 'T00:00:00+05:00').toISOString();
    const end = new Date(new Date(to + 'T00:00:00+05:00').getTime() + 864e5).toISOString();
    const { data: raw, error } = await fetchAll<Order>((a, z) => supabase.from('orders').select('id,created_at,store_name,customer_name,courier_id,status,payment_method,payment_status,subtotal,discount,delivery_fee,service_fee,total')
      .gte('created_at', start).lt('created_at', end).order('id').range(a, z));
    if (error) { toast(errText(error), 'error'); return; }
    const data = await withPhones(raw);
    const head = ['ID', 'Sana', 'Do‘kon', 'Mijoz', 'Telefon', 'Holat', 'To‘lov', 'To‘lov holati', 'Mahsulot', 'Chegirma', 'Yetkazish', 'Xizmat', 'Jami'];
    // = + - @ bilan boshlangan matn Excel'da formula bo'lib ishlab ketmasin
    const q = (v: unknown) => '"' + String(v ?? '').replace(/^(?=[=+\-@\t\r])/, typeof v === 'number' ? '' : "'").replace(/"/g, '""') + '"';
    const rows = data.map((o) => [orderNo(o.id), dateTimeLabel(o.created_at), o.store_name, o.customer_name, o.customer_phone || '', statusOf(o),
      PAY_LABEL[o.payment_method], PAY_STATUS_LABEL[o.payment_status], o.subtotal, o.discount, o.delivery_fee, o.service_fee, o.total].map(q).join(','));
    const blob = new Blob(['\uFEFF' + [head.map(q).join(','), ...rows].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = `yetkaz-hisobot-${from}_${to}.csv`; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(tf('CSV yuklab olindi ({0} qator)', rows.length));
  };

  const t = s?.totals;
  const maxV = Math.max(1, t?.goods || 0);
  return (
    <div className="col g-4">
      <div className="between wrap">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>Moliyaviy tahlil</h2>
        <div className="row g-2 wrap">
          <input className="input" type="date" aria-label="Sanadan" value={from} onChange={(e) => setFrom(e.target.value)} style={{ height: 36, width: 'auto' }} />
          <input className="input" type="date" aria-label="Sanagacha" value={to} onChange={(e) => setTo(e.target.value)} style={{ height: 36, width: 'auto' }} />
          <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>Chop etish</button>
          <button type="button" className="btn btn-ink btn-sm" onClick={exportCsv}>CSV eksport</button>
        </div>
      </div>
      {!s || !t ? (bad ? <ErrorBox text={bad} onRetry={() => setTryNo((n) => n + 1)} /> : <Loader kind="list" />) : (
        <>
          <div className="stat-grid">
            <StatCard label="Umumiy tushum" value={fmt(t.revenue)} />
            <StatCard label="Mahsulot savdosi" value={fmt(t.goods)} />
            <StatCard label={t.service > 0 ? 'Yetkazish + xizmat' : 'Yetkazish'} value={fmt(t.delivery + t.service)} color="var(--green)" />
            <StatCard label="Yetkazilgan" value={tf('{0} ta', t.orders)} />
          </div>
          <div className="stat-grid">
            <StatCard label="Mahsulot tannarxi" value={fmt(t.cost)} />
            <StatCard label="Do‘konlar yalpi foydasi" value={fmt(t.goods - t.cost)} color="var(--green)" />
            <StatCard label="Bekor / rad" value={tf('{0} ta', s.cancelled)} color="var(--red)" />
          </div>
          {s.refunds > 0 && <div className="notice red">{tj('{0} ta buyurtmada pulni qaytarish kerak — “Buyurtmalar” bo‘limida “Qaytarish kerak” filtrini oching.', s.refunds)}</div>}
          <div className="card" style={{ padding: 18 }}>
            <div className="bars" role="img" aria-label="Savdo, tannarx va foyda">
              {([['Savdo', t.goods, '#17211C'], ['Tannarx', t.cost, '#94A3B8'], ['Foyda', t.goods - t.cost, '#119B55']] as const).map(([l, v, c]) => (
                <div key={l} className="bar-line"><span>{l}</span><i><b style={{ width: Math.max(0, Math.round((v / maxV) * 100)) + '%', background: c }} /></i><strong className="tabular">{fmt(v)}</strong></div>
              ))}
            </div>
          </div>
          {s.by_store.length > 0 && (
            <div className="card" style={{ overflowX: 'auto' }}>
              <table className="t-cards"><thead><tr><th>Do‘kon</th><th>Yetkazilgan</th><th>Tushum</th></tr></thead>
                <tbody>{s.by_store.map((r) => <tr key={r.name}><td className="td-main"><strong>{r.name}</strong></td><td data-l="Yetkazilgan" className="tabular">{tj('{0} ta', r.orders)}</td><td data-l="Tushum" className="tabular">{fmt(r.revenue)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
          {s.low_stock.length > 0 && (
            <div className="card" style={{ overflowX: 'auto' }}>
              <table className="t-cards"><thead><tr><th>Kam qolgan mahsulot (≤5 ta)</th><th>Do‘kon</th><th>Qoldiq</th></tr></thead>
                <tbody>{s.low_stock.map((r, i) => <tr key={i}><td className="td-main"><strong>{r.name}</strong></td><td data-l="Do‘kon">{r.store}</td><td data-l="Qoldiq"><span className="badge badge-amber tabular">{tj('{0} ta', r.stock)}</span></td></tr>)}</tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Do'konlar va moderatsiya                                            */
/* ------------------------------------------------------------------ */
type StoreRow = Store & { owner: Pick<Profile, 'email' | 'full_name' | 'phone'> | null };
/** Do‘kon egasi kiradigan raqam */
const ownerPhone = (s: StoreRow) => prettyPhone((s.owner && loginPhone(s.owner)) || s.owner?.phone || s.phone);

/** Jadvaldagi kichik QR — bosilsa to'liq QR oynasi ochiladi */
function QrThumb({ slug, name, onOpen }: { slug: string; name: string; onOpen: () => void }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let on = true;
    QRCode.toString(storeLink(slug), { type: 'svg', margin: 0, width: 40, errorCorrectionLevel: 'M' }).then((x) => { if (on) setSvg(x); }).catch(() => undefined);
    return () => { on = false; };
  }, [slug]);
  return <button type="button" className="qr-thumb" title={tf('{0} — QR kod', name)} aria-label={tf('{0} QR kodi', name)} onClick={onOpen} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Arizani to'liq ko'rish: suratlar, aniq joy, jadval, zonalar */
function StoreReview({ s, regionName, onClose, onApprove, canEdit }: { s: StoreRow; regionName: string; onClose: () => void; onApprove: () => void; canEdit: boolean }) {
  const { districts } = useApp();
  const pinned = isPinned(s.lat, s.lng, districts.find((d) => d.region_id === s.region_id && d.name === s.district));
  return (
    <Modal open onClose={onClose} wide>
      <div className="col g-4">
        <ModalHead title={s.name} sub={s.category + ' • ' + (s.status === 'PENDING' ? 'ariza' : s.status === 'APPROVED' ? 'faol' : 'bloklangan')} onClose={onClose} />
        <div className="review-photos">
          <figure><Img src={s.banner_url} alt="Do‘kon rasmi" fallback={svgFallback('Rasm yo‘q')} /><figcaption>Do‘kon rasmi</figcaption></figure>
          {s.storefront_url && <figure><Img src={s.storefront_url} alt="Tashqi ko‘rinish" fallback={svgFallback('Surat yo‘q')} /><figcaption>Do‘kon kirish surati</figcaption></figure>}
        </div>
        <div className="review">
          <div><span>Egasi</span><strong>{s.owner?.full_name} • {ownerPhone(s)}</strong></div>
          <div><span>Do‘kon telefoni</span><strong className="tabular">{prettyPhone(s.phone)}</strong></div>
          {s.card_agreed_at && <div><span>QR shartlari</span><strong>{tj('Rozi bo‘lgan: {0}', dateTimeLabel(s.card_agreed_at))}</strong></div>}
          <div><span>Manzil</span><strong>{regionName}, {s.district}{s.mfy ? ', ' + s.mfy : ''}, {s.address}{s.landmark ? ' (' + s.landmark + ')' : ''}</strong></div>
          <div><span>Xaritada</span><strong>{pinned ? <MapButton lat={s.lat} lng={s.lng} title={s.name} /> : <a href={searchOn([regionName, s.district, s.mfy, mapAddress(s.address)].filter(Boolean).join(', '))} target="_blank" rel="noreferrer" style={{ color: 'var(--green-text)', textDecoration: 'underline' }}>Manzilni xaritada qidirish</a>}</strong></div>
          <div><span>Ish jadvali</span><strong>{s.schedule.map((d, i) => tr(WEEKDAYS_SHORT[i]) + ' ' + tr(dayLabel(d))).join(' • ')}</strong></div>
          <div><span>Yetkazish</span><strong>{areasLabel(s, districts)}{s.free_from ? ' • ' + freeLabel(s) : ''}</strong></div>
          <div><span>Eng kam buyurtma</span><strong>{tj('{0} • tayyorlash {1}', s.min_order ? fmt(s.min_order) : 'Yo‘q', s.prep_minutes ? tf('~{0} daq', s.prep_minutes) : '—')}</strong></div>
          {s.description && <div><span>Tavsif</span><strong>{s.description}</strong></div>}
        </div>
        {canEdit && s.status !== 'APPROVED' && <button type="button" className="btn btn-primary" onClick={onApprove}>Tasdiqlashga o‘tish</button>}
      </div>
    </Modal>
  );
}

/** Tekshirilmagan cheklar: do'kon → summa */
export async function newChecks(): Promise<Record<string, number>> {
  const { data } = await supabase.from('plan_payments').select('store_id,amount').eq('state', 'YANGI').limit(1000);
  return Object.fromEntries(((data as { store_id: string; amount: number }[] | null) || []).map((x) => [x.store_id, x.amount]));
}

/** Tasdiqlash / muddat uzaytirish: to'lov qabul qilingach tarif muddati qo'shiladi */
export function ApproveModal({ s, onClose, onDone }: { s: StoreRow; onClose: () => void; onDone: () => void }) {
  const { toast, plans, profile, refreshProfile } = useApp();
  const own = plans.find((p: Plan) => p.id === s.plan_id);
  const month = own?.is_custom ? own : monthlyPlan(plans), long = own?.is_custom || s.custom_price != null ? undefined : longPlan(plans);
  // To'lov: [tarif, necha oy]. Do'kon tanlagan tarif tayyor turadi
  const pays: [Plan, number][] = [...(month ? (month.is_custom || s.custom_price != null ? [1, 2, 3, 6, 12] : [1, 2]).map((m): [Plan, number] => [month, m]) : []), ...(long ? [1, 2, 4].map((k): [Plan, number] => [long, k * (long.months ?? 3)]) : [])];
  const [pay, setPay] = useState(Math.max(0, pays.findIndex(([p]) => p.id === (s.next_plan ?? s.plan_id))));
  const [payPlan, months] = pays[pay] || [month, 1];
  const [busy, setBusy] = useState(false);
  const [seen, setSeen] = useState(false); // sinov: Telegramdagi joylashuv, taom, yetkazish, rasm va video ko'rilgan
  const pl = own;
  // Sinov (bepul yoki to'lovli): raqam oldin ishlatmagan bo'lsa beriladi; ishlatgan bo'lsa — oylik to'lov (server ham tekshiradi)
  const [trial, setTrial] = useState<boolean | null>(pl?.is_trial ? (entryUsed(s) ? false : null) : false);
  useEffect(() => {
    if (!pl?.is_trial || entryUsed(s)) return;
    supabase.rpc('admin_trial_free', { p_store: s.id }).then(({ data, error }) => { if (error) toast(errText(error), 'error'); else setTrial(data === true); });
  }, [pl?.is_trial, s.id, s.trial_used, s.first_used, toast]);
  const free = !!trial && !pl?.price;
  const due = pl?.is_trial && !trial ? monthlyPlan(plans) : pl;
  const price = s.custom_price ?? (due ? monthPrice(s, due) : 0);
  const asks = s.status !== 'APPROVED';
  const [proof, setProof] = useState<PayProof | null>(null); // 081: summa, vaqt va karta solishtirilgan
  const go = async () => {
    setBusy(true);
    const by = proof && ('id' in proof ? { p_payment: proof.id } : { p_amount: proof.amount, p_at: proof.at, p_card: proof.card });
    const { error } = free ? await supabase.rpc('admin_set_store_status', { p_store: s.id, p_status: 'APPROVED', p_months: 1 })
      : await supabase.rpc('admin_confirm_pay', { p_store: s.id, p_plan: trial ? s.plan_id : payPlan?.is_custom ? null : payPlan?.id, p_months: trial ? 1 : months, ...by });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    toast(free ? tf('{0} — ochildi. {1} kun bepul muddat birinchi mahsulotdan boshlanadi', s.name, pl?.period_days || 10) : trial ? tf('{0} — to‘lov qabul qilindi. {1} kun birinchi mahsulotdan boshlanadi', s.name, pl?.period_days || 15) : tf('{0} — to‘lov qabul qilindi, do‘kon ishga tushdi', s.name));
    if (s.owner_id === profile?.id) refreshProfile(); // admin o'z do'konini ochdi — “Do‘konim” tugmasi darrov chiqadi
    onDone();
  };
  return (
    <Modal open onClose={onClose}>
      <div className="col g-3">
        <ModalHead title={s.name} sub={appCode(s) + ' • ' + tr(s.status === 'APPROVED' ? 'Tarif muddatini uzaytirish' : free ? 'Bepul muddatni boshlash' : 'To‘lovni qabul qilish va tasdiqlash')} onClose={onClose} />
        {trial === null ? <Loader kind="inline" /> : trial && !free ? <div className="notice green">{tj('To‘lov: {0}. {1} kun birinchi mahsulot joylangach boshlanadi, ko‘pi bilan 3 kun kutiladi.', <strong className="tabular">{fmt(price)}</strong>, pl?.period_days)}</div> : free ? <div className="notice green">{tj('{0} To‘lov olinmaydi. Muddat birinchi mahsulot joylangach boshlanadi, ko‘pi bilan 3 kun kutiladi.', <strong>{tj('{0} kun bepul.', pl?.period_days)}</strong>)}</div> : <>
          {pl?.is_trial && s.status === 'PENDING' && <div className="notice red">Kirish tarifi bu do‘konga berilmaydi: raqami ishlatgan yoki bepul joylar to‘lgan. 30 yoki 90 kunlik bilan ochiladi.</div>}
          <label className="field-label" htmlFor="ap-months">Nima to‘landi?</label>
          <select id="ap-months" className="select" value={pay} onChange={(e) => setPay(Number(e.target.value))}>
            {pays.map(([p, m], i) => <option key={p.id + m} value={i}>{p.is_custom || s.custom_price != null ? tf('{0}: {1} oy — {2}', tr(p.name), m, fmt(payTotal(s, plans, p, m))) : tf('{0} kun — {1}', m * 30, fmt(payTotal(s, plans, p, m))) + (m > (p.months ?? 1) ? ' (' + tr(p.name) + ' × ' + m / (p.months ?? 1) + ')' : '')}</option>)}
          </select>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{tj('To‘lashi kerak: {0}', <strong className="tabular">{fmt(payTotal(s, plans, payPlan, months))}</strong>)}{!payPlan?.is_custom && promoLeft(payPlan, s) ? ' • ' + tf('{0} narxi yana {1} oy', fmt(payPlan?.first_price ?? 0), promoLeft(payPlan, s)) : ''}</div>
        </>}
        {trial !== null && !free && <PayCheck store={s.id} must={trial ? price : payTotal(s, plans, payPlan, months)} onProof={setProof} onReject={onDone} />}
        {s.status !== 'APPROVED' && <div className="notice green">Tasdiqlangan zahoti do‘kon ishga tushadi: mijozlarga ko‘rinadi, egasi panelini ochadi.</div>}
        {free && asks && <label className="check-row" style={{ alignItems: 'flex-start' }}><input id="ap-seen" type="checkbox" checked={seen} onChange={(e) => setSeen(e.target.checked)} style={{ marginTop: 3 }} /><span>Telegramda joylashuvi, mahsulotlari, yetkazishi, rasm va videosini ko‘rdim</span></label>}
        <button type="button" className="btn btn-primary" disabled={busy || trial === null || (free ? asks && !seen : !proof)} onClick={go}>{asks ? (free ? 'Tasdiqlash — do‘konni ochish' : 'To‘lov qildi — do‘konni ochish') : 'To‘lov qabul qilindi — tasdiqlash'}</button>
      </div>
    </Modal>
  );
}

/** Arizalar: do‘kon ochish uchun yuborilgan arizalar, yangisi tepada; ariza raqami (#7676) bo'yicha qidiruv */
const CA_PAGE = 20;
export function CourierApplications({ onChange }: { onChange: () => void }) {
  const { toast, regions, ask } = useApp();
  const [st, setSt] = useState<CourierApplication['status']>('NEW');
  const [region, setRegion] = useState('');
  const [transport, setTransport] = useState('');
  const [rows, setRows] = useState<CourierApplication[] | null>(null);
  const [limit, setLimit] = useState(CA_PAGE);
  const [need, setNeed] = useState<{ id: string; name: string; region_id: string; district: string; phone: string }[]>([]);
  const [busy, setBusy] = useState(0);
  const [names, setNames] = useState<Record<string, string>>({});
  const [bad, setBad] = useState('');
  const gen = useRef(0);
  const load = useCallback(async () => {
    const my = ++gen.current;
    let q = supabase.from('courier_applications').select('*').eq('status', st);
    if (region) q = q.eq('region_id', region);
    if (transport) q = q.eq('transport', transport);
    const { data, error } = await q.order('created_at', { ascending: false }).limit(limit);
    if (my !== gen.current) return;
    if (error) { setBad(errText(error)); setRows(null); } else {
      setBad('');
      const list = (data as CourierApplication[]) || []; setRows(list);
      const ids = [...new Set(list.map((a) => a.store_id).filter(Boolean))] as string[];
      if (ids.length) { const { data: ss } = await supabase.from('stores').select('id,name').in('id', ids); setNames(Object.fromEntries(((ss as { id: string; name: string }[]) || []).map((s) => [s.id, s.name]))); }
    }
  }, [st, region, transport, limit]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    supabase.from('stores').select('id,name,region_id,district,phone').eq('needs_courier', true).eq('status', 'APPROVED').limit(30).then(({ data }) => setNeed((data as typeof need) || []));
  }, []);
  const decide = async (a: CourierApplication, ok: boolean) => {
    if (!(await ask(ok ? tf('{0} kuryerlikka qabul qilinsinmi?', a.full_name) : tf('{0} arizasi rad etilsinmi?', a.full_name), ok ? 'Qabul qilish' : 'Rad etish'))) return;
    setBusy(a.id);
    const { error } = await supabase.rpc('admin_decide_courier', { p_id: a.id, p_ok: ok });
    setBusy(0);
    if (error) { toast(errText(error), 'error'); load(); return; }
    toast(ok ? tf('{0} qabul qilindi — qo‘ng‘iroq qilib xabar bering', a.full_name) : 'Ariza rad etildi', ok ? 'success' : 'info');
    load(); onChange();
  };
  const rn = (id: string) => regions.find((r) => r.id === id)?.name || '';
  const shownNeed = need.filter((s) => !region || s.region_id === region);
  return (
    <div className="col g-3">
      <div className="row g-2 wrap">
        {([['NEW', 'Yangilar'], ['APPROVED', 'Qabul qilingan'], ['REJECTED', 'Rad etilgan']] as const).map(([k, l]) => <button key={k} type="button" className={'chip' + (st === k ? ' active' : '')} aria-pressed={st === k} onClick={() => { setSt(k); setLimit(CA_PAGE); }}>{l}</button>)}
      </div>
      <div className="cj-filter">
        <select className="select" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Hudud"><option value="">Hamma hudud</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
        <select className="select" value={transport} onChange={(e) => setTransport(e.target.value)} aria-label="Transport"><option value="">Hamma transport</option>{Object.entries(COURIER_TRANSPORT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <p className="hint">Kuryerni har bir do‘kon o‘zi tanlaydi (o‘z paneli, Jamoa bo‘limi). Bu yerda siz kuzatasiz.</p>
      {shownNeed.length > 0 && <div className="notice">{tj('Kuryer kerak: {0}', shownNeed.map((s) => s.name + ' (' + s.district + ')').join(', '))}</div>}
      {!rows ? (bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />) : !rows.length ? <Empty>{st === 'NEW' ? 'Yangi kuryer arizasi yo‘q.' : 'Bu bo‘limda ariza yo‘q.'}</Empty> : rows.map((a) => (
        <CourierCard key={a.id} a={a} store={a.store_id ? names[a.store_id] || 'Do‘kon' : undefined} busy={busy === a.id} onDecide={a.store_id ? undefined : (ok) => decide(a, ok)} />
      ))}
      {rows && rows.length >= limit && <div className="load-more"><button type="button" className="btn btn-outline" onClick={() => setLimit((n) => n + CA_PAGE)}>{tj('Yana {0} ta', CA_PAGE)}</button></div>}
    </div>
  );
}

export function StoreApplications({ onChange }: { onChange?: () => void }) {
  const { settings, toast, plans, regions, districts, ask } = useApp();
  const [rows, setRows] = useState<StoreRow[] | null>(null);
  const [act, setAct] = useState<StoreRow | null>(null);
  const [view, setView] = useState<StoreRow | null>(null);
  const [, tick] = useState(0);
  const [find, setFind] = useState('');
  const [bad, setBad] = useState('');
  const [left, setLeft] = useState<number | null>(null); // bepul: qolgan joy
  const [cheks, setCheks] = useState<Record<string, number>>({}); // do'kon → yuborilgan chek summasi
  const slots = settings.trial_slots ?? 5;

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('stores_full').select('*, owner:profiles!stores_owner_id_fkey(email,full_name,phone)')
      .eq('status', 'PENDING').order('created_at', { ascending: false });
    if (error) setBad(errText(error)); else { setBad(''); setRows((data as StoreRow[]) || []); }
    const n = await supabase.rpc('trial_left', {});
    if (!n.error) setLeft(Number(n.data));
    setCheks(await newChecks());
  }, [toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const ch = supabase.channel('admin-apps').on('postgres_changes', { event: '*', schema: 'public', table: 'stores' }, () => load()).subscribe();
    // Jonli aloqa bo'lmasa ham yangi ariza 20 soniyada chiqadi ("N daqiqa oldin" ham yangilanadi)
    const t = setInterval(() => { tick((x) => x + 1); if (document.visibilityState === 'visible') load(); }, 20000);
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [load]);

  const reject = async (s: StoreRow) => {
    if (!(await ask(tf('{0} arizasi rad etilsinmi? U “Do‘konlar”da, “Muzlagan” ichida turadi.', s.name), 'Rad etish'))) return;
    const { error } = await supabase.rpc('admin_set_store_status', { p_store: s.id, p_status: 'BLOCKED', p_months: 0 });
    if (error) toast(errText(error), 'error'); else { toast(tf('{0} — ariza rad etildi', s.name)); load(); onChange?.(); }
  };

  if (!rows) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  const q = find.trim().replace(/^#/, '').toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const shown = !q ? rows : rows.filter((s) => appCode(s).slice(1).toLowerCase().startsWith(q) || fold(s.name).includes(fold(q))
    || (qDigits.length >= 4 && s.phone.replace(/\D/g, '').includes(qDigits)));
  return (
    <div className="col g-4">
      <div className="between wrap g-2">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>{tj('Arizalar {0}', <span className="tabular" style={{ color: 'var(--muted)' }}>({rows.length})</span>)}</h2>
        <div className="row g-2 wrap"><NotifyToggle testTitle="YETKAZGO admin" testUrl="/admin/?b=apps" /><button type="button" className="btn btn-outline btn-sm" onClick={load}>Yangilash</button></div>
      </div>
      <TelegramReminders hideWhenLinked kind="super" />
      {left !== null && <div className={'notice ' + (left ? 'green' : 'red')}>{left ? tj('{0}. Joy do‘konni ochganingizda band bo‘ladi.', <strong className="tabular">{tf('Bepul: {0}/{1} band', Math.max(0, slots - left), slots)}</strong>) : tj('{0}. Bepul yopildi: yangi do‘konlarga 15 kunlik chiqadi.', <strong className="tabular">{tf('Bepul: {0}/{1} band', slots, slots)}</strong>)}</div>}
      {rows.length > 0 && <div className="notice">{tj('Bepul ariza: Telegramdagi rasm va videoni ko‘rib, tasdiqlang. To‘lovli ariza: “Chek keldi” yozilganini ochib, summa, vaqt va kartani solishtiring. Raqam bo‘yicha qidirish: {0}.', <span className="app-code">#7676</span>)}</div>}
      {rows.length > 0 && (
        <input className="input" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Ariza raqami, do‘kon nomi yoki telefon — masalan 7676" aria-label="Arizani qidirish" />
      )}
      {!rows.length ? <Empty>Yangi ariza yo‘q.</Empty> : !shown.length ? <Empty>{tj('“{0}” bo‘yicha ariza topilmadi.', find)}</Empty> : shown.map((s) => {
        const pl = plans.find((p) => p.id === s.plan_id);
        const reg = regions.find((r) => r.id === s.region_id)?.name || '';
        const amount = planDue(s, plans).amount; const free = amount === 0;
        return (
          <div key={s.id} className="card app-card">
            <div className="app-head">
              <Img src={s.logo_url || s.banner_url} alt="" fallback={svgFallback(s.name)} className="app-logo" />
              <div className="col" style={{ minWidth: 0, flex: 1 }}>
                <strong className="app-name">{s.name}</strong>
                <span className="app-sub"><span className="app-code">{appCode(s)}</span> {s.category}</span>
              </div>
              <span className={'badge ' + (free || cheks[s.id] ? 'badge-green' : 'badge-amber')}>{free ? 'Bepul' : cheks[s.id] ? 'Chek keldi' : 'To‘lov kutilmoqda'}</span>
            </div>
            <div className="app-time">
              <TIcon name="clock" size={15} sw={2} />
              <span>{tj('Yuborilgan: {0}{1}', <strong>{s.created_at ? fullDateTime(s.created_at) : '—'}</strong>, s.created_at ? <em> • {agoLabel(s.created_at)}</em> : null)}</span>
            </div>
            <div className="app-call">
              <span>{s.owner?.full_name || 'Do‘kon egasi'}<strong className="tabular">{prettyPhone(s.phone)}</strong>{s.owner && ownerPhone(s) !== prettyPhone(s.phone) ? <small>{tj('Kirish raqami: {0}', ownerPhone(s))}</small> : null}</span>
              <a className="btn btn-soft" href={'tel:' + s.phone}>{tj('{0}Qo‘ng‘iroq', <TIcon name="phone" size={18} sw={2} />)}</a>
            </div>
            <ol className="app-steps">
              <li><span>To‘lashi kerak</span><strong className="app-sum tabular">{free ? tf('Yo‘q — {0} kun bepul', pl?.period_days) : amount !== null ? fmt(amount) : 'Kelishiladi'}</strong></li>
              <li><span>Tarif</span><strong>{pl?.name || s.plan_id}</strong></li>
              <li><span>Manzil</span><strong>{[reg, s.district, s.mfy, s.address].filter(Boolean).join(', ')}{s.landmark ? ' (' + s.landmark + ')' : ''}</strong></li>
              <li><span>Ish vaqti</span><strong>{hoursLabel(s)}</strong></li>
              <li><span>Yetkazish</span><strong>{areasLabel(s, districts)}{s.free_from ? ' • ' + freeLabel(s) : ''}{s.min_order ? tf(' • min. {0}', fmt(s.min_order)) : ''}</strong></li>
              <li><span>Suratlar</span><strong>{tj('Do‘kon rasmi va logo — {0}', <button type="button" className="link-btn" onClick={() => setView(s)}>ko‘rish</button>)}</strong></li>
              <li><span>Tasdiq</span><strong>Ma’lumotlar to‘g‘riligini tasdiqlagan ✓</strong></li>
            </ol>
            <div className="app-acts">
              <button type="button" className="btn btn-primary" onClick={() => setAct(s)}>{free ? 'Tasdiqlash — do‘konni ochish' : cheks[s.id] ? 'Chekni tekshirish' : 'To‘lov qildi — do‘konni ochish'}</button>
              <button type="button" className="btn btn-outline" onClick={() => setView(s)}>To‘liq ko‘rish</button>
              <button type="button" className="btn btn-danger-soft" onClick={() => reject(s)}>Rad etish</button>
            </div>
          </div>
        );
      })}
      {view && <StoreReview s={view} canEdit regionName={regions.find((r) => r.id === view.region_id)?.name || ''} onClose={() => setView(null)} onApprove={() => { setAct(view); setView(null); }} />}
      {act && <ApproveModal s={act} onClose={() => setAct(null)} onDone={() => { setAct(null); load(); onChange?.(); }} />}
    </div>
  );
}

export function AdminStores({ canEdit }: { canEdit: boolean }) {
  const { toast, plans, regions, ask } = useApp();
  const [rows, setRows] = useState<StoreRow[] | null>(null);
  const [tab, setTab] = useSection('dokonlar', 'PENDING');
  const [act, setAct] = useState<StoreRow | null>(null);
  const [custom, setCustom] = useState<{ s: StoreRow; price: string; products: string } | null>(null);
  const [qr, setQr] = useState<StoreRow | null>(null);
  const [view, setView] = useState<StoreRow | null>(null);
  const [bad, setBad] = useState('');
  const [q, setQ] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await fetchAll<Store>((a, z) => supabase.rpc('stores_full').select('*, owner:profiles!stores_owner_id_fkey(email,full_name,phone)').order('created_at', { ascending: false }).order('id').range(a, z));
    if (error) setBad(errText(error)); else { setBad(''); setRows((data as StoreRow[]) || []); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const setStatus = async (s: StoreRow, status: Store['status'], m = 0) => {
    const { error } = await supabase.rpc('admin_set_store_status', { p_store: s.id, p_status: status, p_months: m });
    if (error) toast(errText(error), 'error'); else { toast(s.name + ' → ' + tr({ PENDING: 'Ko‘rib chiqilmoqda', APPROVED: 'Tasdiqlandi', BLOCKED: 'Bloklandi' }[status] || status)); setAct(null); load(); }
  };
  const changePlan = async (s: StoreRow, plan: string, terms?: { price: number; products: number; staff: number }) => {
    const pl = plans.find((p) => p.id === plan);
    if (pl?.is_custom && !terms) {
      setCustom({ s, price: String(s.custom_price ?? ''), products: String(s.custom_max_products ?? pl.max_products) });
      return;
    }
    const { error } = await supabase.rpc('admin_change_plan', { p_store: s.id, p_plan: plan, p_price: terms?.price ?? null, p_products: terms?.products ?? null, p_staff: terms?.staff ?? null });
    if (error) toast(errText(error), 'error'); else { toast('Tarif o‘zgardi'); setCustom(null); load(); }
  };
  const saveCustom = () => {
    if (!custom) return;
    const price = Math.round(Number(custom.price)); const products = Math.round(Number(custom.products));
    if (!custom.price.trim() || !(price >= 0)) { toast('Kelishilgan 1 oy narxini kiriting', 'error'); return; }
    if (!(products >= 1 && products <= 100000)) { toast('Mahsulot limiti 1 – 100 000', 'error'); return; }
    const pl = plans.find((p) => p.is_custom);
    if (pl) changePlan(custom.s, pl.id, { price, products, staff: pl.max_staff }); // xodim soniga cheklov yo'q (012)
  };

  if (!rows) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  const needle = q.trim().toLowerCase();
  const list = rows.filter((r) => r.status === tab && (!needle || fold(r.name).includes(fold(needle)) || (needle.replace(/\D/g, '').length > 2 && (r.phone + (r.owner?.email || '')).includes(needle.replace(/\D/g, '')))));
  return (
    <div className="col g-4">
      <h2 style={{ fontSize: 20, fontWeight: 800 }}>{tj('Do‘konlar {0}', canEdit ? 'va moderatsiya' : '')}</h2>
      <div className="row g-2 wrap">
        {(['PENDING', 'APPROVED', 'BLOCKED'] as const).map((k) => (
          <button key={k} type="button" className={'chip' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>
            {k === 'PENDING' ? 'Arizalar' : k === 'APPROVED' ? 'Faol' : 'Bloklangan'} ({rows.filter((r) => r.status === k).length})
          </button>
        ))}
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nomi yoki telefon" style={{ maxWidth: 240, height: 36 }} />
      </div>
      <div className="notice">Har bir do‘konning o‘z QR kodi bor — kichik QR ni bosing: stol uchun chop etish kartasi, PNG yoki SVG yuklab olinadi. QR do‘kon nomi o‘zgarsa ham ishlayveradi.</div>
      {!list.length ? <Empty>Bu bo‘limda do‘kon yo‘q.</Empty> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="t-cards">
            <thead><tr><th>QR</th><th>Do‘kon</th><th>Egasi</th><th>Tarif</th><th>To‘langan</th>{canEdit && <th>Amal</th>}</tr></thead>
            <tbody>
              {list.map((s) => {
                const paid = s.plan_paid_until ? new Date(s.plan_paid_until) : null;
                const active = paid && paid.getTime() > nowMs();
                return (
                  <tr key={s.id}>
                    <td className="td-qr"><QrThumb slug={s.slug} name={s.name} onOpen={() => setQr(s)} /></td>
                    <td className="cell-wrap td-main"><button type="button" className="link-btn" onClick={() => setView(s)}><strong>{s.name}</strong></button><div style={{ fontSize: 11, color: 'var(--muted)' }}>{s.category} • {regions.find((r) => r.id === s.region_id)?.name}, {s.district} • {s.address}</div>
                      <div className="adm-dates">{s.created_at ? tf('Ariza: {0}', fullDateTime(s.created_at)) : ''}{s.approved_at ? tf(' • Tasdiqlangan: {0}', fullDateTime(s.approved_at)) : ''}</div></td>
                    <td data-l="Egasi"><div>{s.owner?.full_name}<div style={{ fontSize: 11, color: 'var(--muted)' }}>{ownerPhone(s)}{ownerPhone(s) !== prettyPhone(s.phone) ? tf(' • do‘kon: {0}', prettyPhone(s.phone)) : ''}</div></div></td>
                    <td data-l="Tarif"><div>{canEdit ? (
                      <select className="select" aria-label="Tarif" style={{ height: 32, width: 'auto' }} value={s.plan_id} onChange={(e) => changePlan(s, e.target.value)}>
                        {plans.map((p) => <option key={p.id} value={p.id} disabled={p.is_trial && entryUsed(s) && s.plan_id !== p.id}>{p.name}{p.is_trial && entryUsed(s) ? ' (ishlatilgan)' : ''}</option>)}
                      </select>) : plans.find((p) => p.id === s.plan_id)?.name || s.plan_id}
                      {s.custom_price != null && <div style={{ fontSize: 11, color: 'var(--muted)' }} className="tabular">{tj('{0} / oy • {1} mahsulot', fmt(s.custom_price), s.custom_max_products)}</div>}</div></td>
                    <td data-l="To‘langan"><span className={'badge ' + (active ? 'badge-green' : 'badge-amber')}>{trialWaits(s) ? 'mahsulot kutilyapti' : paid ? dateLabel(paid) : 'yo‘q'}</span></td>
                    {canEdit && (
                      <td className="td-act">
                        <div className="row g-2 wrap">
                          <button type="button" className="btn btn-outline btn-xs" onClick={() => setView(s)}>Ko‘rish</button>
                          {s.status !== 'APPROVED' && <button type="button" className="btn btn-primary btn-xs" onClick={() => setAct(s)}>Tasdiqlash</button>}
                          {s.status === 'APPROVED' && <button type="button" className="btn btn-soft btn-xs" onClick={() => setAct(s)}>Muddat uzaytirish</button>}
                          {s.status !== 'BLOCKED' && <button type="button" className="btn btn-outline btn-xs" onClick={async () => { if (await ask(tf('{0} bloklansinmi? Do‘kon mijozlarga ko‘rinmay qoladi.', s.name), 'Bloklash')) setStatus(s, 'BLOCKED'); }}>Bloklash</button>}
                        </div>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {qr && <QrModal kit store={qr} open={!!qr} onClose={() => setQr(null)} />}
      {view && <StoreReview s={view} canEdit={canEdit} regionName={regions.find((r) => r.id === view.region_id)?.name || ''} onClose={() => setView(null)} onApprove={() => { setAct(view); setView(null); }} />}
      {act && <ApproveModal s={act} onClose={() => setAct(null)} onDone={() => { setAct(null); load(); }} />}
      <Modal open={!!custom} onClose={() => setCustom(null)}>
        {custom && (
          <form className="col g-3" onSubmit={(e) => { e.preventDefault(); saveCustom(); }}>
            <ModalHead title="Individual tarif" sub={tf('{0} — kelishilgan shartlar', custom.s.name)} onClose={() => setCustom(null)} />
            <div><label className="field-label" htmlFor="ind-price">1 oy narxi (so‘m)</label><input id="ind-price" className="input tabular" inputMode="numeric" value={custom.price} onChange={(e) => setCustom({ ...custom, price: e.target.value.replace(/\D/g, '') })} placeholder="Masalan: 450000" /></div>
            <div className="grid-2">
              <div><label className="field-label" htmlFor="ind-prod">Mahsulot limiti</label><input id="ind-prod" className="input tabular" inputMode="numeric" value={custom.products} onChange={(e) => setCustom({ ...custom, products: e.target.value.replace(/\D/g, '') })} /></div>
            </div>
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>Muddatni keyin “Muddat uzaytirish” orqali oy bo‘yicha qo‘shasiz.</span>
            <button type="submit" className="btn btn-primary">Saqlash</button>
          </form>
        )}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Barcha buyurtmalar                                                  */
/* ------------------------------------------------------------------ */
export function AdminOrders({ canEdit }: { canEdit: boolean }) {
  const { toast, ask } = useApp();
  const [rows, setRows] = useState<Order[] | null>(null);
  const [f, setF] = useSection('zakazlar', 'active');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(50);
  const [counts, setCounts] = useState<{ new: number; work: number; done: number; owed: number; refund: number; today: number } | null>(null);

  const [bad, setBad] = useState('');
  const gen = useRef(0); // sekin internetda eski bo'lim javobi yangisining ustiga tushmasin
  const load = useCallback(async () => {
    const my = ++gen.current;
    let query = supabase.from('orders').select(ORDER_ALL);
    if (f === 'refund') query = query.eq('payment_status', 'REFUND_NEEDED');
    if (f === 'active') query = query.in('status', ['YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA']);
    if (f === 'unpaid') query = query.eq('status', 'YETKAZILDI').eq('payment_status', 'TOLANMADI');
    const t = q.trim();
    const hits = await phoneHits(t);
    if (my !== gen.current) return;
    query = findOrders(query, t, 'store_name', hits);
    const { data, error } = await query.order('created_at', { ascending: false }).limit(limit);
    if (my !== gen.current) return;
    if (error) setBad(errText(error)); else { const list = await withPhones((data as unknown as Order[]) || []); if (my !== gen.current) return; setBad(''); setRows(list); }
    const c = await supabase.rpc('order_counts', {});
    if (c.data) setCounts(c.data as typeof counts);
  }, [f, q, limit]);
  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') load(); }, 20000); return () => clearInterval(t); }, [load]);
  useEffect(() => { setLimit(50); }, [f, q]);

  const cancel = async (o: Order) => {
    if (!(await ask(tf('{0} bekor qilinsinmi? Zaxira do‘konga qaytadi.', orderNo(o.id)), 'Bekor qilish'))) return;
    const { error } = await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: 'BEKOR' as OrderStatus, p_reason: 'Administrator bekor qildi' });
    if (error) toast(errText(error), 'error'); else { toast('Bekor qilindi', 'info'); load(); }
  };
  const refunded = async (o: Order) => {
    if (!(await ask(tf('{0} — {1} mijozga qaytarildimi?', orderNo(o.id), fmt(o.total)), 'Ha, qaytarildi'))) return;
    const { error } = await supabase.rpc('admin_mark_refunded', { p_order: o.id });
    if (error) toast(errText(error), 'error'); else { toast('Belgilandi'); load(); }
  };

  const tabs: [string, string, number | undefined][] = [
    ['active', 'Faol', counts ? counts.new + counts.work : undefined], ['unpaid', 'To‘lov belgilanmagan', counts?.owed],
    ['refund', 'Qaytarish kerak', counts?.refund], ['all', 'Barchasi', counts ? counts.new + counts.work + counts.done : undefined],
  ];

  return (
    <div className="col g-3">
      <div className="kpi-row">
        {tabs.map(([k, l, n]) => (
          <button key={k} type="button" className={'kpi' + (f === k ? ' active' : '')} onClick={() => setF(k)} aria-pressed={f === k}>
            <span>{l}</span><strong className="tabular" style={{ color: k === 'refund' && n ? 'var(--red)' : undefined }}>{n ?? '—'}</strong>
          </button>
        ))}
      </div>
      <div className="toolbar">
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Qidirish: yetkaz2023, telefon yoki do‘kon" />
        <button type="button" className="btn btn-outline btn-sm" onClick={load}>Yangilash</button>
        {counts && <span style={{ fontSize: 12.5, color: 'var(--muted)', fontWeight: 650 }}>{tj('Bugun: {0} ta buyurtma', counts.today)}</span>}
      </div>
      {!rows ? (bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />) : !rows.length ? <Empty>Buyurtma topilmadi.</Empty> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="t-cards">
            <thead><tr><th>#</th><th>Do‘kon</th><th>Mijoz</th><th>Holat</th><th>To‘lov</th><th>Jami</th><th>Vaqt</th>{canEdit && <th>Amal</th>}</tr></thead>
            <tbody>
              {rows.map((o) => (
                <tr key={o.id}>
                  <td className="td-main"><div className="ord-what"><OrderThumbs items={o.order_items} /><span><strong>{orderNo(o.id)}</strong><small>{(o.order_items || []).map((i) => i.name + ' × ' + i.qty).join(', ')}</small></span></div></td><td data-l="Do‘kon">{o.store_name}</td>
                  <td data-l="Mijoz"><div>{o.customer_name}{o.pickup ? ' • olib ketadi' : ''}{o.customer_phone && <div><a className="ord-tel tabular" href={'tel:' + o.customer_phone}>{prettyPhone(o.customer_phone)}</a></div>}</div></td>
                  <td data-l="Holat"><span className={'badge ' + (o.status === 'BEKOR' || o.status === 'RAD_ETILDI' ? 'badge-red' : 'badge-green')}>{statusOf(o)}</span></td>
                  <td data-l="To‘lov"><div>{PAY_LABEL[o.payment_method]}<div style={{ fontSize: 11, color: o.payment_status === 'REFUND_NEEDED' ? 'var(--red)' : 'var(--muted)' }}>{payStatus(o)}</div></div></td>
                  <td data-l="Jami" className="tabular">{fmt(o.total)}</td>
                  <td data-l="Vaqt">{dateTimeLabel(o.created_at)}</td>
                  {canEdit && (
                    <td className="td-act"><div className="row g-2">
                      {!isFinalStatus(o.status) && <button type="button" className="btn btn-danger-soft btn-xs" onClick={() => cancel(o)}>Bekor</button>}
                      {o.payment_status === 'REFUND_NEEDED' && <button type="button" className="btn btn-soft btn-xs" onClick={() => refunded(o)}>Qaytarildi</button>}
                    </div></td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows && rows.length >= limit && (
        <div className="load-more"><button type="button" className="btn btn-outline" onClick={() => setLimit((l) => l + 50)}>Yana 50 ta ko‘rsatish</button></div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Foydalanuvchilar va rollar                                          */
/* ------------------------------------------------------------------ */
export function AdminUsers() {
  const { toast, regions } = useApp();
  const [rows, setRows] = useState<Profile[] | null>(null);
  const [shops, setShops] = useState<Record<string, string>>({});
  const [phone, setPhone] = useState('+998 ');
  const [role, setRole] = useState<Role>('courier');
  const [region, setRegion] = useState('fergana');
  const [bad, setBad] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('profiles').select('*').neq('role', 'customer').order('role');
    if (error) { setBad(errText(error)); return; }
    setBad(''); setRows((data as Profile[]) || []);
    const st = await supabase.from('stores').select('id,name');
    if (st.data) setShops(Object.fromEntries((st.data as { id: string; name: string }[]).map((s) => [s.id, s.name])));
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    if (!normalizePhone(phone)) { toast('Raqamni to‘liq yozing: +998 70 888 88 88', 'error'); return; }
    const { error } = await supabase.rpc('admin_set_user_role', { p_email: phoneEmail(phone), p_role: role, p_region: role === 'courier' ? region : null });
    if (error) toast(errText(error), 'error'); else { toast(prettyPhone(phone) + ' → ' + tr(ROLE_LABEL[role])); setPhone('+998 '); load(); }
  };

  return (
    <div className="col g-4">
      <h2 style={{ fontSize: 20, fontWeight: 800 }}>Foydalanuvchilar va rollar</h2>
      <div className="card col g-2" style={{ padding: 14 }}>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Foydalanuvchi avval saytda ro‘yxatdan o‘tgan bo‘lishi kerak. Do‘kon egasiga panel do‘kon tasdiqlanganda o‘zi ochiladi.</span>
        <div className="form-row">
          <PhoneInput id="us-phone" label="Telefon raqami" value={phone} onChange={setPhone} />
          <select className="select" aria-label="Rol" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            {(['courier', 'pro_admin', 'super_admin', 'customer'] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
          </select>
          <select className="select" aria-label="Viloyat" value={region} onChange={(e) => setRegion(e.target.value)} disabled={role !== 'courier'}>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <button type="button" className="btn btn-primary" onClick={save}>Saqlash</button>
        </div>
      </div>
      {!rows ? (bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />) : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="t-cards">
            <thead><tr><th>Ism</th><th>Telefon</th><th>Rol</th><th>Do‘kon / hudud</th><th /></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id}><td className="td-main"><strong>{p.full_name || '—'}</strong></td><td data-l="Telefon">{prettyPhone(loginPhone(p) || p.phone)}</td>
                <td data-l="Rol"><span className="badge badge-green">{roleName(p)}</span></td><td data-l="Do‘kon / hudud">{(p.store_id && shops[p.store_id]) || regions.find((r) => r.id === p.region_id)?.name || '—'}</td>
                <td className="td-act">{p.role !== 'super_admin' && <ResetPassword p={p} />}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Platforma sozlamalari va tariflar                                   */
/* ------------------------------------------------------------------ */
export function AdminSettings() {
  const { toast, settings: initial } = useApp();
  const [s, setS] = useState<Settings>(initial);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [ok, setOk] = useState(false);
  const [bad, setBad] = useState('');

  const load = useCallback(async () => {
    const [a, b] = await Promise.all([
      supabase.from('settings').select('*').eq('id', 1).single(),
      supabase.from('plans').select('*').order('sort'),
    ]);
    // Yuklanmagan sozlama ustidan “Saqlash” bosilsa, eski yoki boshlang'ich sonlar yozilib qolardi
    if (a.error || b.error) { setBad(errText(a.error || b.error)); return; }
    setBad(''); setS(a.data as Settings); setPlans((b.data as Plan[]) || []); setOk(true);
  }, []);
  useEffect(() => { load(); }, [load]);

  if (!ok) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;

  const saveSettings = async () => {
    const stir = (s.legal_stir || '').replace(/\D/g, '');
    if (stir && stir.length !== 9) { toast('STIR 9 ta raqam bo‘ladi', 'error'); return; }
    const n = (v: number) => Math.max(0, Math.round(Number(v) || 0));
    const { error } = await supabase.from('settings').update({
      service_fee_enabled: s.service_fee_enabled, service_fee_amount: n(s.service_fee_amount), trial_slots: Math.min(10000, n(s.trial_slots ?? 5)), legal_name: (s.legal_name || '').trim() || null, legal_stir: stir || null, updated_at: new Date().toISOString(),
    }).eq('id', 1);
    if (error) toast(errText(error), 'error'); else toast('Sozlamalar saqlandi (sahifani yangilang)');
  };
  const savePlan = async (p: Plan) => {
    const { error } = await supabase.from('plans').update({ price: p.price, max_products: p.max_products, max_staff: p.max_staff, description: p.description, first_price: p.first_price ?? null, ...(p.first_months != null ? { first_months: p.first_months } : {}) }).eq('id', p.id);
    if (error) toast(errText(error), 'error'); else toast(tf('{0} saqlandi', p.name));
  };
  const num = (k: keyof Settings) => (
    <input aria-label="Bepul: nechta do‘konga" className="input tabular" type="number" min={0} value={Number(s[k])} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
  );

  return (
    <div className="col g-4">
      <h2 style={{ fontSize: 20, fontWeight: 800 }}>Platforma sozlamalari</h2>
      <div className="card col g-3" style={{ padding: 15 }}>
        <label className="check-row">{tj('{0} Xizmat haqi faol', <input type="checkbox" checked={s.service_fee_enabled} onChange={(e) => setS({ ...s, service_fee_enabled: e.target.checked })} />)}</label>
        <div className="grid-3">
          <div><label className="field-label">Xizmat haqi (so‘m, har buyurtmaga)</label><MoneyInput label="Xizmat haqi (so‘m, har buyurtmaga)" value={s.service_fee_amount} onChange={(v) => setS({ ...s, service_fee_amount: v ?? 0 })} /></div>
          <div><label className="field-label">Bepul: nechta do‘konga</label>{num('trial_slots')}</div>
          <div><label className="field-label" htmlFor="st-legal">YaTT yoki MChJ nomi</label><input id="st-legal" className="input" maxLength={120} value={s.legal_name || ''} placeholder="Shartlar sahifasida chiqadi" onChange={(e) => setS({ ...s, legal_name: e.target.value })} /></div>
          <div><label className="field-label" htmlFor="st-stir">STIR</label><input id="st-stir" className="input tabular" inputMode="numeric" maxLength={9} value={s.legal_stir || ''} placeholder="9 ta raqam" onChange={(e) => setS({ ...s, legal_stir: e.target.value.replace(/\D/g, '') })} /></div>
        </div>
        <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Yetkazish narxini har bir do‘kon o‘zi belgilaydi (Do‘kon sozlamalari → Yetkazish: narx, bepul summa va tumanlar).</span>
        <button type="button" className="btn btn-primary" style={{ width: 'fit-content' }} onClick={saveSettings}>Saqlash</button>
      </div>

      <SpaceCard />

      <h3 style={{ fontSize: 16, fontWeight: 800 }}>Tariflar</h3>
      <div className="grid-3">
        {plans.map((p, i) => (
          <div key={p.id} className="card col g-2" style={{ padding: 15 }}>
            <strong>{p.name}</strong>
            {p.is_custom ? (
              <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Narx va limit har do‘kon uchun alohida: Do‘konlar → Tarif → Individual. Quyidagilar — yangi individual do‘kon uchun boshlang‘ich qiymat.</span>
            ) : (
            <>
            <label className="field-label">{tj('Narx / {0}{1}', p.period_days ? tf('{0} kun', p.period_days) : (p.months ?? 1) > 1 ? tf('{0} oy', p.months) : 'oy', p.is_trial ? ' (1 marta)' : '')}</label>
            <MoneyInput label={tf('{0} narxi', p.name)} value={p.price} onChange={(v) => setPlans(plans.map((x, j) => (j === i ? { ...x, price: v ?? 0 } : x)))} />
            {p.first_price != null && <><label className="field-label">Birinchi oylar narxi</label>
            <MoneyInput label="Birinchi oylar narxi" value={p.first_price} onChange={(v) => setPlans(plans.map((x, j) => (j === i ? { ...x, first_price: v ?? 0 } : x)))} />
            <label className="field-label">Bu narx necha oy</label><input aria-label="Bu narx necha oy" className="input tabular" type="number" min={0} max={24} value={p.first_months ?? 0} onChange={(e) => setPlans(plans.map((x, j) => (j === i ? { ...x, first_months: Math.min(24, Math.max(0, Math.round(Number(e.target.value) || 0))) } : x)))} /></>}
            </>
            )}
            <div className="grid-2">
              <div><label className="field-label">Mahsulot</label><input aria-label="Mahsulot" className="input tabular" type="number" value={p.max_products} onChange={(e) => setPlans(plans.map((x, j) => (j === i ? { ...x, max_products: Math.max(1, Number(e.target.value)) } : x)))} /></div>
            </div>
            <button type="button" className="btn btn-soft btn-sm" onClick={() => savePlan(p)}>Saqlash</button>
          </div>
        ))}
      </div>

      <div className="notice">Promokodlarni har bir do‘kon o‘zi (o‘z paneli → Promokodlar) yaratadi — ular faqat o‘sha do‘konga amal qiladi.</div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Audit jurnal                                                        */
/* ------------------------------------------------------------------ */
const ENUM_RE = /\b(AWAITING_PAYMENT|YANGI|TASDIQLANDI|TAYYORLANMOQDA|TAYYOR|ON_THE_WAY|YETKAZILDI|BEKOR|RAD_ETILDI|PENDING|APPROVED|BLOCKED|courier|pro_admin|super_admin|seller|manager|customer|CASH|TRANSFER|CLICK|PAYME)\b/g;
const ENUM_LABEL: Record<string, string> = {
  ...STATUS_LABEL, PENDING: 'Ko‘rib chiqilmoqda', APPROVED: 'Tasdiqlandi', BLOCKED: 'Bloklandi',
  ...ROLE_LABEL, CASH: 'Naqd', TRANSFER: 'Kartaga o‘tkazma', CLICK: 'Click', PAYME: 'Payme',
};
/** Jurnal matnidagi texnik kodlarni o'zbekcha nomlarga almashtirish */
function prettyAudit(t: string) { return uz(orderNoText(t).replace(ENUM_RE, (m) => ENUM_LABEL[m] || m)); }

/** Kunlik zaxira (035): oxirgi 14 kun server papkasida; xohlasa telefoniga yuklab oladi */
function BackupCard() {
  const { toast } = useApp();
  const [last, setLast] = useState<{ name: string; metadata?: { size?: number } | null } | null | undefined>(undefined);
  const [test, setTest] = useState<{ at: string; file: string; ok: boolean; tables: number; rows: number; note: string } | null>(null); // 084: oyda 1 marta tiklab ko'riladi
  useEffect(() => { supabase.from('backup_tests').select('at,file,ok,tables,rows,note').order('id', { ascending: false }).limit(1).maybeSingle().then(({ data }) => setTest(data as typeof test)); }, []);
  useEffect(() => { supabase.storage.from('zaxira').list('malumot', { limit: 1, sortBy: { column: 'name', order: 'desc' } }).then(({ data }) => setLast((data || [])[0] || null)); }, []);
  if (!last) return null; // birinchi nusxa olinmaguncha ko'rinmaydi
  const get = async () => {
    const { data, error } = await supabase.storage.from('zaxira').createSignedUrl('malumot/' + last.name, 60, { download: 'yetkaz-zaxira-' + last.name });
    if (error || !data) { toast(errText(error), 'error'); return; }
    window.location.assign(data.signedUrl);
  };
  return (
    <div className="card col g-2" style={{ padding: 15 }}>
      <strong>Zaxira nusxa</strong>
      <span className="hint">{tf('Oxirgisi: {0}. Har kecha 02:30 da o‘zi olinadi, 14 kun saqlanadi. Ichida mijozlar telefoni bor — faylni hech kimga yubormang.', last.name.slice(0, 10).split('-').reverse().join('.'))}</span>
      {test && <span className={test.ok ? 'hint' : 'err-text'}>{test.ok ? tf('Tiklash tekshirildi: {0}. {1} ta jadval va {2} ta qator alohida joyda ochildi. Har oyda o‘zi tekshiriladi.', dateTimeLabel(test.at), test.tables, test.rows) : tf('Tiklash tekshiruvi o‘tmadi: {0}. {1}', dateTimeLabel(test.at), test.note)}</span>}
      <button type="button" className="btn btn-outline btn-sm" onClick={get}>Telefonga yuklab olish</button>
    </div>
  );
}

interface SiteError { id: number; msg: string; stack: string; page: string; device: string; n: number; last_at: string }
const phoneOf = (ua: string) => (/iPhone|iPad/.exec(ua)?.[0] || (/Android [\d.]+/.exec(ua)?.[0] ?? 'PC')) + (/OS (\d+)[_\d]* like/.exec(ua) ? ' iOS ' + /OS (\d+)/.exec(ua)![1] : '');
/** Mijozlar telefonida chiqqan sayt xatolari. Bo'sh bo'lsa — hammasi joyida */
function SiteErrors() {
  const { toast, ask, profile } = useApp();
  const [rows, setRows] = useState<SiteError[] | null>(null);
  const sup = profile?.role === 'super_admin';
  const load = useCallback(() => { supabase.from('client_errors').select('id,msg,stack,page,device,n,last_at').order('last_at', { ascending: false }).limit(50).then(({ data, error }) => { if (!error) setRows((data as SiteError[]) || []); }); }, []);
  useEffect(() => { if (sup) load(); }, [load, sup]);
  if (!sup || !rows) return null;
  const copy = async () => { const ok = await copyText(rows.map((r) => [r.page, r.n + '×', r.msg, phoneOf(r.device), r.stack.split('\n').slice(0, 4).join(' ')].join(' | ')).join('\n')); toast(ok ? 'Nusxalandi ✓' : 'Nusxalab bo‘lmadi', ok ? 'success' : 'error'); };
  const wipe = async () => {
    if (!(await ask('Xatolar ro‘yxati tozalansinmi?', 'Tozalash'))) return;
    const { error } = await supabase.from('client_errors').delete().lte('id', Math.max(...rows.map((r) => r.id)));
    if (error) toast(errText(error), 'error'); else load();
  };
  return (
    <div className="card col g-2" style={{ padding: 15 }}>
      <strong>Saytdagi xatolar</strong>
      {!rows.length ? <span className="hint">Xato yo‘q. Mijozda sahifa buzilsa, shu yerda chiqadi.</span> : <>
        {rows.map((r) => (
          <div key={r.id} style={{ fontSize: 12.5, padding: '7px 0', borderTop: '1px solid var(--line)', overflowWrap: 'anywhere' }}>
            <strong>{r.page}</strong> <span data-raw="">{r.msg}</span><div style={{ color: 'var(--muted)' }}>{tf('{0} marta • {1}', r.n, dateTimeLabel(r.last_at))} • <span data-raw="">{phoneOf(r.device)}</span></div>
          </div>
        ))}
        <div className="grid-2"><button type="button" className="btn btn-outline btn-sm" onClick={wipe}>Tozalash</button><button type="button" className="btn btn-soft btn-sm" onClick={copy}>Nusxalash</button></div></>}
    </div>
  );
}

export function AuditLog() {
  const [rows, setRows] = useState<{ id: number; role: string; text: string; created_at: string }[] | null>(null);
  const [bad, setBad] = useState('');
  const load = useCallback(() => {
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200).then(({ data, error }) => { if (error) setBad(errText(error)); else { setBad(''); setRows(data || []); } });
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!rows) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  return (
    <div className="col g-4">
      <SiteErrors />
      <BackupCard />
      <h2 style={{ fontSize: 20, fontWeight: 800 }}>O‘zgarmas audit jurnal</h2>
      {!rows.length ? <Empty>Jurnal bo‘sh.</Empty> : (
        <div className="card" style={{ padding: 15 }}>
          {rows.map((l) => (
            <div key={l.id} style={{ fontSize: 12, color: 'var(--muted)', padding: '6px 0', borderTop: '1px solid var(--line)' }}>
              <strong style={{ color: 'var(--ink)' }}>{dateTimeLabel(l.created_at)}</strong> [{uz(l.role)}] — {prettyAudit(l.text)}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Hududlar: MFY (mahalla) ro'yxati                                    */
/* ------------------------------------------------------------------ */
export function AdminMahallas() {
  const { toast, regions, districts, ask } = useApp();
  const [regionId, setRegionId] = useState('fergana');
  const [districtId, setDistrictId] = useState<number | null>(null);
  const [rows, setRows] = useState<{ id: number; name: string }[] | null>(null);
  const [text, setText] = useState('');
  const [bad, setBad] = useState('');
  const regDistricts = districts.filter((d) => d.region_id === regionId);

  useEffect(() => { setDistrictId(regDistricts[0]?.id ?? null); }, [regionId, districts]); // eslint-disable-line react-hooks/exhaustive-deps

  const load = useCallback(async () => {
    if (!districtId) { setRows([]); return; }
    const { data, error } = await supabase.from('mahallas').select('id,name').eq('district_id', districtId).order('name');
    if (error) { setBad(errText(error)); return; }
    setBad(''); setRows(data || []);
  }, [districtId]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    if (!districtId) return;
    const names = Array.from(new Set(text.split('\n').map((x) => x.trim().replace(/\s+/g, ' ')).filter((x) => x.length >= 2)));
    if (!names.length) { toast('Kamida bitta MFY nomini yozing', 'error'); return; }
    const { error } = await supabase.from('mahallas').upsert(names.map((name) => ({ district_id: districtId, name })), { onConflict: 'district_id,name', ignoreDuplicates: true });
    if (error) toast(errText(error), 'error'); else { toast(tf('{0} ta MFY saqlandi', names.length)); setText(''); load(); }
  };
  const del = async (id: number, name: string) => {
    if (!(await ask(tf('"{0}" o‘chirilsinmi?', name), 'O‘chirish'))) return;
    const { error } = await supabase.from('mahallas').delete().eq('id', id);
    if (error) toast(errText(error), 'error'); else load();
  };

  return (
    <div className="col g-4">
      <h2 style={{ fontSize: 20, fontWeight: 800 }}>MFY (mahallalar) ro‘yxati</h2>
      <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>Bu yerga qo‘shilgan MFYlar mijozga ro‘yxat sifatida chiqadi. Ro‘yxatda yo‘q bo‘lsa, mijoz qo‘lda yozadi.</span>
      <div className="card col g-3" style={{ padding: 15 }}>
        <div className="grid-2">
          <div><label className="field-label">Viloyat</label>
            <select aria-label="Viloyat" className="select" value={regionId} onChange={(e) => setRegionId(e.target.value)}>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
          </div>
          <div><label className="field-label">Tuman / shahar</label>
            <select aria-label="Tuman / shahar" className="select" value={districtId ?? ''} onChange={(e) => setDistrictId(Number(e.target.value))}>{regDistricts.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</select>
          </div>
        </div>
        <div><label className="field-label">Yangi MFYlar (har biri yangi qatorda)</label>
          <textarea aria-label="Yangi MFYlar (har biri yangi qatorda)" className="textarea" style={{ minHeight: 110 }} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Yangi hayot MFY\nMustaqillik MFY'} />
        </div>
        <button type="button" className="btn btn-primary" style={{ width: 'fit-content' }} onClick={add}>Qo‘shish</button>
      </div>
      {!rows ? (bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />) : !rows.length ? <Empty>Bu tumanda hali MFY qo‘shilmagan.</Empty> : (
        <div className="card" style={{ padding: 14 }}>
          <div className="row g-2 wrap">
            {rows.map((m) => (
              <span key={m.id} className="badge badge-green" style={{ gap: 8 }}>
                {m.name}
                <button type="button" aria-label="O‘chirish" onClick={() => del(m.id, m.name)} style={{ fontWeight: 800 }}>×</button>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface Space { kind: 'rasm' | 'baza'; max_mb: number; used_mb: number; pct: number }
/** Bepul joy holati (047): 80% dan oshsa Telegramga o'zi yozadi. Pullik tarifda chegara shu yerda oshiriladi */
function SpaceCard() {
  const { toast } = useApp();
  const [list, setList] = useState<Space[] | null>(null);
  const [max, setMax] = useState<Record<string, string>>({});
  const [bad, setBad] = useState('');
  const load = useCallback(async (kind?: string, mb?: number) => {
    const { data, error } = await supabase.rpc('admin_platform_limits', kind ? { p_kind: kind, p_max_mb: mb } : {});
    if (error) { if (kind) toast(errText(error), 'error'); else setBad(errText(error)); return; }
    setBad(''); setList(data as Space[]); setMax(Object.fromEntries((data as Space[]).map((x) => [x.kind, String(x.max_mb)])));
    if (kind) toast('Saqlandi');
  }, [toast]);
  useEffect(() => { load(); }, [load]);
  if (!list) return bad ? <ErrorBox text={bad} onRetry={() => load()} /> : null;
  return (
    <div className="card col g-3" style={{ padding: 15 }}>
      <strong>Joy</strong>
      {list.map((x) => (
        <div key={x.kind} className="col g-2">
          <div className="between"><span>{x.kind === 'rasm' ? 'Rasmlar' : 'Baza'}</span><strong className="tabular" style={{ color: x.pct >= 80 ? 'var(--red)' : undefined }}>{tf('{0} / {1} MB ({2}%)', x.used_mb, x.max_mb, x.pct)}</strong></div>
          <div className="space-bar"><i style={{ width: Math.min(100, Math.max(1, x.pct)) + '%', background: x.pct >= 80 ? 'var(--red)' : undefined }} /></div>
          <div className="row g-2"><input className="input tabular" type="number" min={100} style={{ maxWidth: 140 }} value={max[x.kind] ?? ''} onChange={(e) => setMax({ ...max, [x.kind]: e.target.value })} aria-label={x.kind === 'rasm' ? 'Rasmlar chegarasi, MB' : 'Baza chegarasi, MB'} />
            <button type="button" className="btn btn-soft btn-sm" disabled={max[x.kind] === String(x.max_mb)} onClick={() => load(x.kind, Number(max[x.kind]))}>Saqlash</button></div>
        </div>
      ))}
      <span className="hint">80% dan oshsa Telegramingizga xabar keladi. Chegarani faqat Supabase’da pullik tarifga o‘tganda o‘zgartiring.</span>
    </div>
  );
}
