'use client';

import { useApp } from '@/lib/app';
import { deliveryQuote, fmt } from '@/lib/format';
import type { Store } from '@/lib/types';
import { MfyPicker } from './MfyPicker';

interface Props {
  regionId: string;
  district: string;
  mfy: string;
  onChange: (v: { regionId: string; district: string; mfy: string; lat?: number; lng?: number }) => void;
  /** viloyat/tuman/MFY ni bitta qatorda emas, alohida qatorlarda ko'rsatish */
  stacked?: boolean;
  /** Savatda: faqat shu do‘kon yetkazadigan joylar, yonida narxi */
  deliver?: { store: Pick<Store, 'delivery_fee' | 'free_from' | 'delivery_areas'>; subtotal: number };
  show?: ('region' | 'district' | 'mfy')[];
}

/** Viloyat → tuman/shahar → MFY. MFY rasmiy ro'yxatdan qidirib tanlanadi, bo'lmasa qo'lda yoziladi. */
export function AddressFields({ regionId, district, mfy, onChange, stacked, show = ['region', 'district', 'mfy'], deliver }: Props) {
  const { regions: allRegions, districts: allDistricts } = useApp();
  const areas = deliver?.store.delivery_areas;
  const districts = areas ? allDistricts.filter((d) => areas.some((a) => a.district_id === d.id)) : allDistricts;
  const regions = areas ? allRegions.filter((r) => r.id === regionId || districts.some((d) => d.region_id === r.id)) : allRegions;
  const fee = (id: number, m?: string) => {
    if (!deliver) return '';
    const q = deliveryQuote(deliver.store, id, deliver.subtotal, m);
    return q.status !== 'ok' || q.partial ? '' : ' — ' + (q.fee ? fmt(q.fee) : 'bepul');
  };
  const regDistricts = districts.filter((d) => d.region_id === regionId);
  const dist = regDistricts.find((d) => d.name === district);

  const regionSel = (
    <div>
      <label className="field-label">Viloyat</label>
      <select className="select" aria-label="Viloyat" value={regionId} onChange={(e) => {
        const d = districts.find((x) => x.region_id === e.target.value);
        onChange({ regionId: e.target.value, district: d?.name || '', mfy: '', lat: d?.lat, lng: d?.lng });
      }}>
        {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
      </select>
    </div>
  );
  const districtSel = (
    <div>
      <label className="field-label">Tuman / shahar</label>
      <select className="select" aria-label="Tuman yoki shahar" value={dist ? district : ''} onChange={(e) => {
        const d = regDistricts.find((x) => x.name === e.target.value);
        onChange({ regionId, district: e.target.value, mfy: '', lat: d?.lat, lng: d?.lng });
      }}>
        {!dist && <option value="">Tanlang</option>}
        {regDistricts.map((d) => <option key={d.id} value={d.name}>{d.name}{fee(d.id)}</option>)}
      </select>
    </div>
  );
  const only = areas?.find((a) => a.district_id === dist?.id)?.mfys || [];
  const mfyInput = only.length && dist ? (
    <div>
      <label className="field-label" htmlFor="af-mfy">Mahalla (MFY)</label>
      <select id="af-mfy" className="select" value={only.some((m) => m.name === mfy) ? mfy : ''} onChange={(e) => onChange({ regionId, district, mfy: e.target.value })}>
        <option value="" disabled>Mahallani tanlang</option>
        {only.map((m) => <option key={m.name} value={m.name}>{m.name}{fee(dist.id, m.name)}</option>)}
      </select>
    </div>
  ) : (
    <MfyPicker districtId={dist?.id ?? null} value={mfy} onChange={(v) => onChange({ regionId, district, mfy: v })} />
  );

  const parts = [show.includes('region') && regionSel, show.includes('district') && districtSel, show.includes('mfy') && mfyInput].filter(Boolean);
  if (stacked) return <div className="col g-3">{parts.map((p, i) => <div key={i}>{p}</div>)}</div>;
  return <div className="grid-3" style={{ gap: 12 }}>{parts.map((p, i) => <div key={i}>{p}</div>)}</div>;
}
