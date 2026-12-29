'use client';

import { tf, tj } from '@/lib/i18n';
import { addressProblem } from '@/lib/address';
import { useState } from 'react';
import { MAX_ADDRESSES, useApp } from '@/lib/app';
import type { SavedAddress, UserLocation } from '@/lib/types';
import { TIcon } from './Icons';

const iconOf = (label: string) => (label === 'Uy' ? 'home' : label === 'Ish' ? 'briefcase' : 'map-pin');
const same = (a: SavedAddress, l: UserLocation) => a.region_id === l.regionId && a.district === l.city && a.mfy === (l.mfy || '').trim()
  && a.address === l.address.trim() && a.landmark === l.landmark.trim()
  && (l.accuracy ? Math.abs((a.lat ?? 0) - l.lat) < 1e-6 && Math.abs((a.lng ?? 0) - l.lng) < 1e-6 : !a.lat);

/** Saqlangan manzillar — bosilsa manzil darhol to'ladi */
export function SavedPick({ value, onPick }: { value: UserLocation; onPick: (l: UserLocation) => void }) {
  const { addresses, removeAddress, districts, ask } = useApp();
  if (!addresses.length) return null;
  const pick = (a: SavedAddress) => {
    const d = districts.find((x) => x.region_id === a.region_id && x.name === a.district);
    onPick({ regionId: a.region_id, city: a.district, mfy: a.mfy, address: a.address, landmark: a.landmark, lat: a.lat ?? d?.lat ?? value.lat, lng: a.lng ?? d?.lng ?? value.lng, accuracy: a.lat && a.lng ? 1 : null });
  };
  return (
    <div className="ab-list" role="group" aria-label="Saqlangan manzillar">
      {addresses.map((a) => (
        <div key={a.label} className={'ab-item' + (same(a, value) ? ' on' : '')}>
          <button type="button" className="ab-main" onClick={() => pick(a)} aria-pressed={same(a, value)}>
            <TIcon name={iconOf(a.label)} size={18} sw={2} />
            <span><strong>{a.label}</strong><small className="truncate">{a.mfy}, {a.address}</small></span>
          </button>
          <button type="button" className="ab-x" aria-label={tf('{0} manzilini o‘chirish', a.label)}
            onClick={async () => { if (await ask(tf('“{0}” manzili ro‘yxatdan o‘chirilsinmi?', a.label), 'O‘chirish')) removeAddress(a.label); }}>
            <TIcon name="x" size={15} sw={2.2} />
          </button>
        </div>
      ))}
    </div>
  );
}

/** Kiritilgan manzilni "Uy", "Ish" yoki boshqa nom bilan eslab qolish */
export function SaveAs({ value }: { value: UserLocation }) {
  const { addresses, saveAddress } = useApp();
  const [other, setOther] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const full = !!value.city && (value.mfy || '').trim().length >= 2 && !addressProblem(value.address, value.landmark);
  if (!full || addresses.some((a) => same(a, value))) return null;
  const save = async (label: string) => {
    const l = label.trim().slice(0, 20);
    if (!l || busy) return;
    setBusy(true);
    const ok = await saveAddress({ label: l, region_id: value.regionId, district: value.city, mfy: (value.mfy || '').trim(), address: value.address.trim(), landmark: value.landmark.trim(), lat: value.accuracy ? value.lat : null, lng: value.accuracy ? value.lng : null });
    setBusy(false);
    if (ok) setOther(null);
  };
  const has = (l: string) => addresses.some((a) => a.label === l);
  const room = addresses.length < MAX_ADDRESSES;
  return (
    <div className="ab-save">
      <span>Shu manzilni eslab qolish:</span>
      {['Uy', 'Ish'].filter((l) => has(l) || room).map((l) => (
        <button key={l} type="button" className="chip" disabled={busy} onClick={() => save(l)}><TIcon name={iconOf(l)} size={15} sw={2} />{l}{has(l) ? ' (almashtirish)' : ''}</button>
      ))}
      {room && other === null && <button type="button" className="chip" onClick={() => setOther('')}>{tj('{0}Boshqa', <TIcon name="plus" size={15} sw={2.2} />)}</button>}
      {other !== null && (
        <div className="row g-2" style={{ flexBasis: '100%' }}>
          <input className="input" value={other} maxLength={20} autoFocus onChange={(e) => setOther(e.target.value)} placeholder="Masalan: Onamnikida" aria-label="Manzil nomi"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(other); } }} />
          <button type="button" className="btn btn-soft" disabled={busy || !other.trim()} onClick={() => save(other)}>Saqlash</button>
        </div>
      )}
    </div>
  );
}
