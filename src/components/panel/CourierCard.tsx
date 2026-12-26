'use client';

import { tf, tj } from '@/lib/i18n';
import { COURIER_HOURS, COURIER_TRANSPORT, fullDateTime, prettyPhone } from '@/lib/format';
import type { CourierApplication } from '@/lib/types';
import { TIcon } from '../Icons';

/** Kuryer arizasi. onDecide bo'lsa — qaror tugmalari chiqadi (do'kon egasida) */
export function CourierCard({ a, store, busy, onDecide }: { a: CourierApplication; store?: string; busy?: boolean; onDecide?: (ok: boolean) => void }) {
  return (
    <article className="card ca">
      <div className="between g-2">
        <strong className="ca-name">{a.full_name}</strong>
        <span className="ca-age tabular">{tj('{0} yosh', a.age)}</span>
      </div>
      <div className="row g-2 wrap"><span className="badge badge-green">{COURIER_TRANSPORT[a.transport] || a.transport}</span><span className="badge badge-amber">{COURIER_HOURS[a.hours] || a.hours}</span></div>
      <span className="ca-line">{a.district}{store ? tf(' • Tanlagan do‘koni: {0}', store) : ''}</span>
      {a.comment && <p className="ca-note">{a.comment}</p>}
      <span className="ca-line">{fullDateTime(a.created_at)}{a.status === 'APPROVED' ? (a.claimed_at ? ' • paneli ochilgan' : ' • qabul qilingan, hali kirmagan') : ''}</span>
      <div className="ca-acts">
        {onDecide && a.status === 'NEW' && <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onDecide(true)}>Qabul qilish</button>}
        {onDecide && a.status === 'NEW' && <button type="button" className="btn btn-danger-soft" disabled={busy} onClick={() => onDecide(false)}>Rad etish</button>}
        <a className="btn btn-outline" href={'tel:' + a.phone}><TIcon name="phone" size={16} sw={2} />{prettyPhone(a.phone)}</a>
      </div>
    </article>
  );
}
