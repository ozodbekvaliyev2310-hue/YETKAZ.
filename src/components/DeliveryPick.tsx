'use client';

import { tf, tj, tr } from '@/lib/i18n';
import { useState } from 'react';
import { useApp } from '@/lib/app';
import { deliveryQuote, districtIdOf, fmt } from '@/lib/format';
import type { Store } from '@/lib/types';
import { TIcon } from './Icons';

/**
 * Savatda "Qayerga yetkazamiz?": do‘kon egasi kiritgan joylar va narxlar. Joy bosilsa — manzil o'zgaradi va narx summaga o'zi qo'shiladi.
 * Do‘kon tumanda faqat ayrim mahallalarga yetkazsa — mahalla ham shu yerda tanlanadi.
 */
export function DeliveryPick({ store, subtotal, miss }: { store: Store; subtotal: number; miss?: string }) {
  const { regions, districts, location, setLocation } = useApp();
  const areas = store.delivery_areas || [];
  const cur = districtIdOf(districts, location.regionId, location.city);
  const picked = areas.find((a) => a.district_id === cur) || null;
  const [open, setOpen] = useState(false);
  const by = new Map(districts.map((d) => [d.id, d]));
  const all = open || !picked || areas.length <= 4;
  const price = (id: number, mfy?: string) => {
    const q = deliveryQuote(store, id, subtotal, mfy);
    const a = areas.find((x) => x.district_id === id);
    if (q.status !== 'ok') return '—';
    if (!mfy && a?.mfys?.length && !q.free) {
      const f = a.mfys.map((m) => m.fee ?? a.fee ?? (store.delivery_fee as number)); const lo = Math.min(...f);
      return Math.max(...f) !== lo ? tf('{0}dan', lo ? fmt(lo) : 'Bepul') : lo ? fmt(lo) : tr('Bepul');
    }
    return q.fee ? fmt(q.fee) : 'Bepul';
  };
  const pick = (id: number) => {
    const d = by.get(id);
    setOpen(false);
    if (!d || id === cur) return;
    setLocation({ ...location, regionId: d.region_id, city: d.name, mfy: '', address: '', landmark: '', lat: d.lat, lng: d.lng, accuracy: null });
  };
  const groups = regions.map((r) => ({ r, l: areas.filter((a) => by.get(a.district_id)?.region_id === r.id && (all || a === picked)) })).filter((g) => g.l.length);
  const mfys = picked?.mfys || [];
  return (
    <div id="joy" className={'dp' + (miss ? ' bad' : '')}>
      <div role="radiogroup" aria-label="Qayerga yetkazamiz">
        {groups.map(({ r, l }) => (
          <div key={r.id}>
            {all && regions.length > 1 && groups.length > 1 && <span className="dp-reg">{r.name}</span>}
            {l.map((a) => {
              const on = a === picked;
              return (
                <button key={a.district_id} type="button" role="radio" aria-checked={on} className={'dp-row' + (on ? ' on' : '')} onClick={() => pick(a.district_id)}>
                  <span className="dp-dot">{on && <TIcon name="check" size={13} sw={3} />}</span>
                  <span className="dp-name">{by.get(a.district_id)?.name}</span>
                  <strong className="tabular">{price(a.district_id, on ? location.mfy : '')}</strong>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      {!all && <button type="button" className="dp-more" onClick={() => setOpen(true)}>{tj('Boshqa joyni tanlash ({0} ta){1}', areas.length - 1, <TIcon name="chevron-down" size={17} sw={2.2} />)}</button>}
      {mfys.length > 0 && !open && (
        <div className="dp-mfy">
          <label className="field-label" htmlFor="dp-mfy">Mahallangiz — do‘kon shu mahallalarga yetkazadi</label>
          <select id="dp-mfy" className="select" value={mfys.some((m) => m.name === location.mfy) ? location.mfy : ''} onChange={(e) => setLocation({ ...location, mfy: e.target.value })}>
            <option value="" disabled>Mahallani tanlang</option>
            {mfys.map((m) => <option key={m.name} value={m.name}>{m.name} — {price(picked!.district_id, m.name)}</option>)}
          </select>
        </div>
      )}
      {miss && <span className="field-err" role="alert">{miss}</span>}
    </div>
  );
}
