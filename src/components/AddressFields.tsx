'use client';

import { useEffect, useId, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase } from '@/lib/supabase';

interface Props {
  regionId: string;
  district: string;
  mfy: string;
  onChange: (v: { regionId: string; district: string; mfy: string; lat?: number; lng?: number }) => void;
  /** viloyat/tuman/MFY ni bitta qatorda emas, alohida qatorlarda ko'rsatish */
  stacked?: boolean;
  show?: ('region' | 'district' | 'mfy')[];
}

/** Viloyat → tuman/shahar → MFY. MFY ro'yxatda bo'lsa tanlanadi, bo'lmasa qo'lda yoziladi. */
export function AddressFields({ regionId, district, mfy, onChange, stacked, show = ['region', 'district', 'mfy'] }: Props) {
  const { regions, districts } = useApp();
  const listId = useId();
  const [mfyList, setMfyList] = useState<string[]>([]);
  const regDistricts = districts.filter((d) => d.region_id === regionId);
  const dist = regDistricts.find((d) => d.name === district);

  useEffect(() => {
    setMfyList([]);
    if (!dist) return;
    let on = true;
    supabase.from('mahallas').select('name').eq('district_id', dist.id).order('name').limit(500)
      .then(({ data }) => { if (on) setMfyList((data || []).map((r: { name: string }) => r.name)); });
    return () => { on = false; };
  }, [dist]);

  const regionSel = (
    <div>
      <label className="field-label">Viloyat</label>
      <select className="select" value={regionId} onChange={(e) => {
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
      <select className="select" value={district} onChange={(e) => {
        const d = regDistricts.find((x) => x.name === e.target.value);
        onChange({ regionId, district: e.target.value, mfy: '', lat: d?.lat, lng: d?.lng });
      }}>
        {!dist && <option value="">Tanlang</option>}
        {regDistricts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
      </select>
    </div>
  );
  const mfyInput = (
    <div>
      <label className="field-label">MFY (mahalla)</label>
      <input className="input" list={listId} value={mfy} onChange={(e) => onChange({ regionId, district, mfy: e.target.value })}
        placeholder={mfyList.length ? 'Tanlang yoki yozing' : 'Mahalla nomini yozing'} autoComplete="off" />
      <datalist id={listId}>{mfyList.map((n) => <option key={n} value={n} />)}</datalist>
    </div>
  );

  const parts = [show.includes('region') && regionSel, show.includes('district') && districtSel, show.includes('mfy') && mfyInput].filter(Boolean);
  if (stacked) return <div className="col g-3">{parts.map((p, i) => <div key={i}>{p}</div>)}</div>;
  return <div className="grid-3" style={{ gap: 12 }}>{parts.map((p, i) => <div key={i}>{p}</div>)}</div>;
}
