'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { ORDER_STEPS, PAY_LABEL, STATUS_LABEL, fmt, haversineKm, paymentUrl, prettyPhone, tashkentHHMM } from '@/lib/format';
import type { Order } from '@/lib/types';
import { IconCheck } from './Icons';
import { Modal, ModalHead } from './ui';

const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <div className="map-box" style={{ height: 320 }} /> });

export interface CourierLoc { lat: number; lng: number; updated_at: string }

/** track_order() RPC javobini Order ko'rinishiga keltirish */
export function fromTrack(r: { order: Order; items: Order['order_items']; events: Order['order_events']; courier: CourierLoc | null; payout?: Order['payout'] } | null) {
  if (!r || !r.order) return null;
  return { order: { ...r.order, order_items: r.items || [], order_events: r.events || [], payout: r.payout || null } as Order, courier: r.courier || null };
}

/** Kafe kartasiga o'tkazma: karta faqat shu buyurtma egasiga ko'rinadi */
function PayoutBox({ o }: { o: Order }) {
  const [copied, setCopied] = useState(false);
  if (!o.payout) return <div className="notice">Kafe kartasi hozircha ko‘rsatilmadi. Kafe siz bilan bog‘lanadi yoki naqd to‘laysiz.</div>;
  const num = o.payout.card_number.replace(/(\d{4})(?=\d)/g, '$1 ');
  const copy = async () => {
    try { await navigator.clipboard.writeText(o.payout?.card_number || ''); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* */ }
  };
  return (
    <div className="payout-box col g-2">
      <span className="payout-title">Kafe kartasiga o‘tkazing: <strong className="tabular">{fmt(o.total)}</strong></span>
      <div className="between g-2">
        <strong className="payout-num tabular">{num}</strong>
        <button type="button" className="btn btn-outline btn-sm" onClick={copy}>{copied ? 'Nusxalandi ✓' : 'Nusxalash'}</button>
      </div>
      <span className="payout-holder">{o.payout.card_holder}</span>
      <span className="hint">O‘tkazgach chekni kuryerga ko‘rsating. Pul kafe hisobiga boradi.</span>
    </div>
  );
}

export function TrackingCard({ o, courierLoc, onCancel, onRate }: { o: Order; courierLoc: CourierLoc | null; onCancel: () => void; onRate: () => void }) {
  const sIdx = ORDER_STEPS.findIndex((x) => x.key === o.status);
  const final = o.status === 'BEKOR' || o.status === 'RAD_ETILDI';
  const markers = [
    { id: 'st', lat: o.store_lat, lng: o.store_lng, label: 'D', color: '#17211C', size: 28, tooltip: o.store_name },
    { id: 'me', lat: o.cust_lat, lng: o.cust_lng, label: 'M', color: '#DC2626', size: 28, tooltip: 'Sizning manzilingiz' },
    ...(courierLoc ? [{ id: 'k', lat: courierLoc.lat, lng: courierLoc.lng, label: 'K', color: '#119B55', size: 32, tooltip: 'Kuryer: ' + (o.courier_name || '') }] : []),
  ];
  const line: [number, number][] = courierLoc
    ? [[o.store_lat, o.store_lng], [courierLoc.lat, courierLoc.lng], [o.cust_lat, o.cust_lng]]
    : [[o.store_lat, o.store_lng], [o.cust_lat, o.cust_lng]];
  const remainKm = courierLoc ? haversineKm(courierLoc.lat, courierLoc.lng, o.cust_lat, o.cust_lng) : null;

  return (
    <section className="card" style={{ overflow: 'hidden' }}>
      <div className="grid-tracking">
        <div style={{ minHeight: 320 }}>
          <MapView height={320} center={[o.cust_lat, o.cust_lng]} markers={markers} line={line} fitKey={String(o.id)} showRecenter />
        </div>
        <div className="col g-4" style={{ padding: 20 }}>
          <div className="between wrap">
            <div>
              <div style={{ fontSize: 11, fontWeight: 800, color: 'var(--green)' }}>JONLI KUZATUV • #{o.id}</div>
              <h2 style={{ fontSize: 20, fontWeight: 800 }}>{STATUS_LABEL[o.status]}</h2>
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{o.store_name}</div>
            </div>
            {o.status === 'ON_THE_WAY' && remainKm !== null && <span className="badge badge-green tabular">{remainKm.toFixed(1)} km qoldi</span>}
          </div>

          {o.status === 'AWAITING_PAYMENT' && (o.payment_method === 'CLICK' || o.payment_method === 'PAYME') && (
            <div className="col g-2">
              <div className="notice">Buyurtma to‘lovdan keyin do‘konga yuboriladi.</div>
              <a className="btn btn-primary" href={paymentUrl(o.payment_method, o.id, o.total, o.tracking_token)}>{PAY_LABEL[o.payment_method]} orqali to‘lash — {fmt(o.total)}</a>
            </div>
          )}

          {o.payment_method === 'TRANSFER' && o.payment_status !== 'PAID' && !final && <PayoutBox o={o} />}

          {o.courier_name && (
            <div className="card-alt between" style={{ padding: '12px 14px' }}>
              <div className="row g-3">
                <span className="store-mono" style={{ width: 40, height: 40, border: 0, background: 'var(--green)' }}>{o.courier_name.slice(0, 1).toUpperCase()}</span>
                <div>
                  <strong style={{ fontSize: 14 }}>{o.courier_name}</strong>
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>Kuryer{courierLoc ? ' • yangilangan ' + tashkentHHMM(new Date(courierLoc.updated_at)) : ''}</div>
                </div>
              </div>
              {o.courier_phone && <a className="btn btn-soft btn-sm" href={'tel:' + o.courier_phone}>Qo‘ng‘iroq</a>}
            </div>
          )}

          {final ? (
            <div className="notice red">{STATUS_LABEL[o.status]}{o.reject_reason ? ': ' + o.reject_reason : ''}</div>
          ) : (
            <div className="timeline">
              {ORDER_STEPS.map((st, i) => {
                const ev = [...(o.order_events || [])].reverse().find((x) => x.status === st.key);
                const cls = i < sIdx ? 'done' : i === sIdx ? 'current' : '';
                return (
                  <div key={st.key} className={'tl-row ' + cls}>
                    <span className="tl-dot">{i <= sIdx && sIdx >= 0 ? <IconCheck size={11} sw={3} /> : null}</span>
                    <span style={{ flex: 1 }}>{st.label}</span>
                    <span className="tabular" style={{ fontSize: 11 }}>{ev ? tashkentHHMM(new Date(ev.created_at)) : '—'}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="col g-1" style={{ fontSize: 13, color: 'var(--muted)', paddingTop: 8, borderTop: '1px solid var(--line)' }}>
            {(o.order_items || []).map((it) => (
              <div key={it.id} className="between"><span>{it.name} × {it.qty}</span><span className="tabular">{fmt(it.price * it.qty)}</span></div>
            ))}
            {o.discount > 0 && <div className="between" style={{ color: 'var(--green)' }}><span>Chegirma{o.promo_code ? ' (' + o.promo_code + ')' : ''}</span><span className="tabular">-{fmt(o.discount)}</span></div>}
            <div className="between"><span>Yetkazib berish</span><span className="tabular">{o.delivery_fee ? fmt(o.delivery_fee) : 'Bepul'}</span></div>
            {o.service_fee > 0 && <div className="between"><span>Xizmat haqi</span><span className="tabular">{fmt(o.service_fee)}</span></div>}
            <div className="between" style={{ color: 'var(--ink)', fontWeight: 750 }}><span>Jami</span><span className="tabular">{fmt(o.total)}</span></div>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
            Manzil: <strong style={{ color: 'var(--ink)' }}>{[o.district, o.mfy, o.address].filter(Boolean).join(', ')}</strong>{o.landmark ? ' • ' + o.landmark : ''}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Qabul qiluvchi: <strong style={{ color: 'var(--ink)' }}>{o.customer_name}, {prettyPhone(o.customer_phone)}</strong></div>
          <div className="row g-2 wrap">
            {['AWAITING_PAYMENT', 'YANGI', 'TASDIQLANDI'].includes(o.status) && <button type="button" className="btn btn-danger-soft btn-sm" onClick={onCancel}>Bekor qilish</button>}
            {o.status === 'YETKAZILDI' && !o.rating && <button type="button" className="btn btn-primary btn-sm" onClick={onRate}>Buyurtmani baholash</button>}
            {o.rating ? <span className="badge badge-amber">Bahoyingiz: {'★'.repeat(o.rating)}</span> : null}
          </div>
        </div>
      </div>
    </section>
  );
}

export function RateModal({ open, title, onClose, onSubmit }: { open: boolean; title: string; onClose: () => void; onSubmit: (r: number, c: string) => void }) {
  const [r, setR] = useState(5);
  const [c, setC] = useState('');
  useEffect(() => { if (open) { setR(5); setC(''); } }, [open]);
  return (
    <Modal open={open} onClose={onClose}>
      <div className="col g-4">
        <ModalHead title={title} onClose={onClose} />
        <div className="stars" style={{ justifyContent: 'center' }}>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} type="button" className={'star-btn' + (n <= r ? ' on' : '')} onClick={() => setR(n)} aria-label={n + ' yulduz'}>★</button>
          ))}
        </div>
        <textarea className="textarea" value={c} onChange={(e) => setC(e.target.value)} placeholder="Izoh (ixtiyoriy)" />
        <button type="button" className="btn btn-primary" onClick={() => onSubmit(r, c)}>Yuborish</button>
      </div>
    </Modal>
  );
}
