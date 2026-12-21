'use client';

import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { WEEKDAYS, WEEKDAYS_SHORT, defaultSchedule, deliveryError, fmt } from '@/lib/format';
import { getGps, reverseGeocode } from '@/lib/geo';
import type { DaySchedule, DeliveryArea } from '@/lib/types';
import { IconGps, TIcon } from './Icons';

const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <div className="map-box" style={{ height: 260 }} /> });

/** 24 soatlik vaqt maydoni (telefon tilidan qat'i nazar har doim 09:00 ko'rinishida) */
export function TimeInput({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  const [raw, setRaw] = useState(value || '');
  useEffect(() => { setRaw(value || ''); }, [value]);
  const fix = (v: string) => {
    const d = v.replace(/\D/g, '').slice(0, 4);
    if (d.length <= 2) return d;
    return d.slice(0, 2) + ':' + d.slice(2);
  };
  return (
    <input className="input time-in tabular" type="text" inputMode="numeric" maxLength={5} placeholder="09:00" aria-label={label}
      value={raw}
      onChange={(e) => { const v = fix(e.target.value); setRaw(v); if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) onChange(v); }}
      onBlur={() => {
        const d = raw.replace(/\D/g, '');
        const v = d.length <= 2 && d ? d.padStart(2, '0') + ':00' : d.length === 3 ? '0' + d[0] + ':' + d.slice(1) : fix(d);
        if (/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) { setRaw(v); onChange(v); } else setRaw(value);
      }} />
  );
}

/* ------------------------------------------------------------------ */
/* Haftalik ish jadvali                                                 */
/* ------------------------------------------------------------------ */
export function ScheduleEditor({ value, onChange }: { value: DaySchedule[]; onChange: (v: DaySchedule[]) => void }) {
  const sc = value?.length === 7 ? value : defaultSchedule();
  const set = (i: number, patch: Partial<DaySchedule>) => onChange(sc.map((d, k) => (k === i ? { ...d, ...patch } : d)));
  const copyFirst = () => onChange(sc.map(() => ({ ...sc[0] })));
  const allDay = () => onChange(sc.map((d) => ({ ...d, open: '00:00', close: '00:00', off: false, break_from: null, break_to: null })));

  return (
    <div className="col g-3">
      <div className="row g-2 wrap">
        <button type="button" className="btn btn-soft btn-sm" onClick={copyFirst}>Dushanbadagini hamma kunga</button>
        <button type="button" className="btn btn-outline btn-sm" onClick={allDay}>Har kuni 24 soat</button>
      </div>
      <div className="sched">
        {sc.map((d, i) => {
          const hasBreak = !!(d.break_from || d.break_to);
          return (
            <div key={i} className={'sched-row' + (d.off ? ' off' : '')}>
              <label className="sched-day">
                <input type="checkbox" checked={!d.off} onChange={(e) => set(i, { off: !e.target.checked })} />
                <span className="sched-day-full">{WEEKDAYS[i]}</span><span className="sched-day-short">{WEEKDAYS_SHORT[i]}</span>
              </label>
              {d.off ? <span className="sched-offtext">Dam olish kuni</span> : (
                <div className="sched-times">
                  <TimeInput label={WEEKDAYS[i] + ' ochilish'} value={d.open} onChange={(v) => set(i, { open: v })} />
                  <span>–</span>
                  <TimeInput label={WEEKDAYS[i] + ' yopilish'} value={d.close} onChange={(v) => set(i, { close: v })} />
                  {hasBreak ? (
                    <span className="sched-break">
                      Tanaffus
                      <TimeInput label="Tanaffus boshlanishi" value={d.break_from || ''} onChange={(v) => set(i, { break_from: v })} />
                      –
                      <TimeInput label="Tanaffus tugashi" value={d.break_to || ''} onChange={(v) => set(i, { break_to: v })} />
                      <button type="button" className="sched-x" aria-label="Tanaffusni olib tashlash" onClick={() => set(i, { break_from: null, break_to: null })}>×</button>
                    </span>
                  ) : (
                    <button type="button" className="sched-add" onClick={() => set(i, { break_from: '13:00', break_to: '14:00' })}>+ tanaffus</button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      <span className="hint">Ochilish va yopilish bir xil bo‘lsa (00:00 – 00:00) — 24 soat. Yopilish ochilishdan oldin bo‘lsa (18:00 – 03:00) — tungi smena.</span>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Yetkazish: narx, bepul summa, tumanlar                              */
/* ------------------------------------------------------------------ */
/** So'm maydoni: "50 000" ko'rinishida yoziladi; bo'sh — null */
export function MoneyInput({ value, onChange, placeholder, label, id }: { value: number | null; onChange: (v: number | null) => void; placeholder?: string; label: string; id?: string }) {
  const show = value === null ? '' : String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (
    <input id={id} className="input tabular money-in" type="text" inputMode="numeric" autoComplete="off" value={show} placeholder={placeholder} aria-label={label}
      onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 8); onChange(d === '' ? null : Number(d)); }} />
  );
}

export interface DeliveryValue { fee: number | null; freeFrom: number | null; areas: DeliveryArea[] }

/**
 * Yetkazish sozlamasi — faqat shu kafe uchun:
 * asosiy narx (bo'sh — yetkazish yoqilmagan), necha so'mdan bepul, qaysi tumanlarga va har birining narxi.
 */
export function DeliveryEditor({ value, onChange, homeRegion, homeDistrict }: { value: DeliveryValue; onChange: (v: DeliveryValue) => void; homeRegion: string; homeDistrict?: string }) {
  const { regions, districts } = useApp();
  const [region, setRegion] = useState(homeRegion || 'fergana');
  useEffect(() => { if (homeRegion) setRegion(homeRegion); }, [homeRegion]);
  const list = districts.filter((d) => d.region_id === region);
  const picked = new Map(value.areas.map((a) => [a.district_id, a]));
  const other = value.areas.filter((a) => !list.some((d) => d.id === a.district_id));
  const byId = new Map(districts.map((d) => [d.id, d]));
  const setAreas = (areas: DeliveryArea[]) => onChange({ ...value, areas });
  const toggle = (id: number, on: boolean) => setAreas(on ? [...value.areas, { district_id: id, fee: null }] : value.areas.filter((a) => a.district_id !== id));
  const setFee = (id: number, fee: number | null) => setAreas(value.areas.map((a) => (a.district_id === id ? { ...a, fee } : a)));
  const allOn = list.length > 0 && list.every((d) => picked.has(d.id));
  const err = deliveryError(value.fee, value.freeFrom, value.areas);
  const base = value.fee;
  const home = list.find((d) => d.name === homeDistrict);
  const exFee = home && picked.get(home.id) ? (picked.get(home.id)?.fee ?? base) : base;

  return (
    <div className="col g-4">
      <div className="grid-2 dl-money">
        <div>
          <label className="field-label" htmlFor="dl-fee">Yetkazib berish narxi, so‘m</label>
          <MoneyInput id="dl-fee" value={value.fee} onChange={(fee) => onChange({ ...value, fee })} placeholder="Masalan: 5 000" label="Yetkazib berish narxi" />
        </div>
        <div>
          <label className="field-label" htmlFor="dl-free">Necha so‘mdan bepul</label>
          <MoneyInput id="dl-free" value={value.freeFrom} onChange={(freeFrom) => onChange({ ...value, freeFrom })} placeholder="Masalan: 50 000 (ixtiyoriy)" label="Necha so‘mdan bepul" />
        </div>
      </div>
      {base === null && (
        <div className="notice">Narx yozilmaguncha yetkazish <strong>yoqilmaydi</strong>: mijozlarga “Bu do‘kon yetkazib berishni yoqmagan” chiqadi va buyurtma qabul qilinmaydi.</div>
      )}

      <div className="col g-2">
        <div className="between wrap g-2">
          <span className="field-label" style={{ margin: 0 }}>Qaysi tumanlarga yetkazasiz</span>
          <select className="select" style={{ width: 'auto', height: 36 }} value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Viloyat">
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div className="row g-2 wrap">
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setAreas(allOn
            ? value.areas.filter((a) => !list.some((d) => d.id === a.district_id))
            : [...value.areas, ...list.filter((d) => !picked.has(d.id)).map((d) => ({ district_id: d.id, fee: null }))])}>
            {allOn ? 'Viloyatdagilarni olib tashlash' : 'Viloyatdagi hammasi'}
          </button>
          <span className="hint" style={{ alignSelf: 'center' }}>Tanlangan: {value.areas.length} ta tuman</span>
        </div>
        <div className="area-list">
          {list.map((d) => {
            const a = picked.get(d.id);
            return (
              <div key={d.id} className={'area-row' + (a ? ' on' : '')}>
                <label className="check-row area-name">
                  <input type="checkbox" checked={!!a} onChange={(e) => toggle(d.id, e.target.checked)} />
                  <span className="area-label">{d.name}</span>
                </label>
                {a ? (
                  <MoneyInput value={a.fee} onChange={(f) => setFee(d.id, f)} label={d.name + ' narxi'}
                    placeholder={base === null ? 'Narx' : fmt(base).replace(' so‘m', '')} />
                ) : <span className="area-off">yetkazilmaydi</span>}
              </div>
            );
          })}
        </div>
        {other.length > 0 && (
          <div className="hint">Boshqa viloyatlardan: {other.map((a) => (byId.get(a.district_id)?.name || '?') + (a.fee !== null ? ' (' + fmt(a.fee) + ')' : '')).join(', ')}</div>
        )}
      </div>

      {err ? <div className="notice red">{err}</div> : base !== null && (
        <span className="hint">
          Tuman narxi bo‘sh qolsa — asosiy narx ({base ? fmt(base) : 'bepul'}) olinadi.
          {home && picked.has(home.id) && exFee !== null ? ' Masalan, ' + home.name + 'dan 30 000 so‘mlik buyurtma: yetkazish ' + (exFee && !(value.freeFrom !== null && 30000 >= value.freeFrom) ? fmt(exFee) : 'bepul') + '.' : ''}
          {value.freeFrom ? ' ' + fmt(value.freeFrom) + ' va undan ko‘p bo‘lsa — bepul.' : ''}
        </span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Manzil: viloyat, tuman, ko'cha + xaritada aniq nuqta va GPS             */
/* ------------------------------------------------------------------ */
export interface LocValue { regionId: string; district: string; address: string; landmark: string; lat: number; lng: number }

export function LocationPicker({ value, onChange, onPinned, pinned = false }: { value: LocValue; onChange: (v: LocValue) => void; onPinned?: () => void; pinned?: boolean }) {
  const { regions, districts, toast } = useApp();
  const [centerKey, setCenterKey] = useState('init');
  const [busy, setBusy] = useState(false);
  const [movedState, setMoved] = useState(false);
  const moved = pinned || movedState;
  const regDistricts = districts.filter((d) => d.region_id === value.regionId);

  const pick = async (lat: number, lng: number) => {
    setMoved(true);
    onPinned?.();
    onChange({ ...value, lat, lng });
    if (!value.address.trim()) {
      const a = await reverseGeocode(lat, lng);
      if (a) onChange({ ...value, lat, lng, address: a });
    }
  };
  const gps = async () => {
    setBusy(true);
    try {
      const p = await getGps();
      setCenterKey(String(Date.now()));
      await pick(p.lat, p.lng);
      toast('Joylashuv aniqlandi: ±' + p.accuracy + ' m');
    } catch (e) { toast((e as Error).message, 'error'); }
    setBusy(false);
  };

  return (
    <div className="col g-3">
      <div className="grid-2">
        <div><label className="field-label">Viloyat</label>
          <select className="select" value={value.regionId} onChange={(e) => {
            const d = districts.find((x) => x.region_id === e.target.value);
            setCenterKey(String(Date.now()));
            onChange({ ...value, regionId: e.target.value, district: d?.name || '', lat: d?.lat ?? value.lat, lng: d?.lng ?? value.lng });
          }}>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div><label className="field-label">Tuman / shahar</label>
          <select className="select" value={value.district} onChange={(e) => {
            const d = regDistricts.find((x) => x.name === e.target.value);
            setCenterKey(String(Date.now()));
            onChange({ ...value, district: e.target.value, lat: d?.lat ?? value.lat, lng: d?.lng ?? value.lng });
          }}>
            {regDistricts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
          </select>
        </div>
      </div>
      <div><label className="field-label">Ko‘cha, uy raqami</label>
        <input className="input" value={value.address} maxLength={160} onChange={(e) => onChange({ ...value, address: e.target.value })} placeholder="Masalan: Al-Farg‘oniy ko‘chasi 12" />
      </div>
      <div><label className="field-label">Mo‘ljal (kuryer uchun)</label>
        <input className="input" value={value.landmark} maxLength={120} onChange={(e) => onChange({ ...value, landmark: e.target.value })} placeholder="Masalan: Dehqon bozori yonida" />
      </div>
      <div className="col g-2">
        <div className="between wrap g-2">
          <strong style={{ fontSize: 14 }}>Kafe joyi xaritada</strong>
          <button type="button" className="btn btn-soft btn-sm" disabled={busy} onClick={gps}><IconGps size={14} />{busy ? 'Aniqlanmoqda...' : 'Men hozir kafedaman (GPS)'}</button>
        </div>
        <MapView height={260} center={[value.lat, value.lng]} zoom={16} centerKey={centerKey}
          markers={[{ id: 's', lat: value.lat, lng: value.lng, label: 'K', color: '#119B55', size: 32, draggable: true }]}
          onPick={pick} />
        <div className="between wrap" style={{ fontSize: 12 }}>
          <span className={moved ? 'loc-ok' : 'loc-warn'}>
            <TIcon name={moved ? 'check' : 'map-pin'} size={14} sw={2.2} />
            {moved ? 'Nuqta belgilandi' : 'Xaritaga bosing yoki pinni kafe eshigiga suring'}
          </span>
          <span className="tabular" style={{ fontFamily: 'monospace', color: 'var(--muted)' }}>{value.lat.toFixed(5)}, {value.lng.toFixed(5)}</span>
        </div>
      </div>
    </div>
  );
}
