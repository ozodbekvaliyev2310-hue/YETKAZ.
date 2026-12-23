'use client';

import { useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { WEEKDAYS, WEEKDAYS_SHORT, defaultSchedule, deliveryProblem, fmt, mfyKey, type DeliveryMode } from '@/lib/format';
import type { DaySchedule, DeliveryArea } from '@/lib/types';
import { TIcon } from './Icons';
import { MfyPicker } from './MfyPicker';
import { DeliveryList } from './DeliveryList';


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

export interface DeliveryValue { fee: number | null; freeFrom: number | null; areas: DeliveryArea[]; mode: DeliveryMode }

/**
 * Yetkazish sozlamasi — faqat shu kafe uchun: viloyat → tumanlar belgilanadi, narx hammasiga bir xil yoki har tumanga alohida.
 * simple — ariza oynasi: mahalla bo'yicha tanlov ko'rsatilmaydi (keyin "Kafe sozlamalari"da bor).
 */
export function DeliveryEditor({ value, onChange, homeRegion, simple }: { value: DeliveryValue; onChange: (v: DeliveryValue) => void; homeRegion: string; simple?: boolean }) {
  const { regions, districts } = useApp();
  const [region, setRegion] = useState(homeRegion || 'fergana');
  const [fill, setFill] = useState<number | null>(null);
  useEffect(() => { if (homeRegion) setRegion(homeRegion); }, [homeRegion]);
  // "Faqat mahallalar" rejimi ochiq tumanlar (MFY qo'shilmaguncha butun tuman hisoblanadi)
  const [mfyMode, setMfyMode] = useState<Set<number>>(() => new Set(value.areas.filter((a) => a.mfys && a.mfys.length).map((a) => a.district_id)));
  const each = value.mode === 'each';
  const list = districts.filter((d) => d.region_id === region);
  const cities = list.filter((d) => / shahri$/.test(d.name));
  const picked = new Map(value.areas.map((a) => [a.district_id, a]));
  const byId = new Map(districts.map((d) => [d.id, d]));
  const others = regions.filter((r) => r.id !== region).map((r) => ({ r, l: value.areas.filter((a) => byId.get(a.district_id)?.region_id === r.id) })).filter((x) => x.l.length);
  const setAreas = (areas: DeliveryArea[]) => onChange({ ...value, areas });
  const patch = (id: number, p: Partial<DeliveryArea>) => setAreas(value.areas.map((a) => (a.district_id === id ? { ...a, ...p } : a)));
  const toggle = (id: number, on: boolean) => {
    if (!on) setMfyMode((m) => { const n = new Set(m); n.delete(id); return n; });
    setAreas(on ? [...value.areas, { district_id: id, fee: null }] : value.areas.filter((a) => a.district_id !== id));
  };
  const setMode = (id: number, only: boolean) => {
    setMfyMode((m) => { const n = new Set(m); if (only) n.add(id); else n.delete(id); return n; });
    if (!only) patch(id, { mfys: null });
  };
  const addMfy = (id: number, name: string) => {
    const a = picked.get(id); if (!a) return;
    const cur = a.mfys || [];
    if (cur.some((m) => mfyKey(m.name) === mfyKey(name))) return;
    patch(id, { mfys: [...cur, { name, fee: null }] });
  };
  /** Yozilgan narxlar yo'qolmaydi: bir xil narx har tumanga ko'chadi, orqaga qaytilsa — birinchi yozilgani olinadi */
  const setPrice = (mode: DeliveryMode) => {
    if (mode === value.mode) return;
    if (mode === 'each') onChange({ ...value, mode, areas: value.areas.map((a) => ({ ...a, fee: a.fee ?? value.fee })) });
    else onChange({ ...value, mode, fee: value.fee ?? value.areas.find((a) => a.fee !== null)?.fee ?? null, areas: value.areas.map((a) => ({ ...a, fee: null })) });
  };
  const allOn = list.length > 0 && list.every((d) => picked.has(d.id));
  const citiesOn = cities.length > 0 && cities.every((d) => picked.has(d.id));
  const addMany = (ds: typeof list) => setAreas([...value.areas, ...ds.filter((d) => !picked.has(d.id)).map((d) => ({ district_id: d.id, fee: null }))]);
  const clearRegion = () => { setAreas(value.areas.filter((a) => !list.some((d) => d.id === a.district_id))); setMfyMode((m) => new Set([...m].filter((id) => !list.some((d) => d.id === id)))); };
  const err = deliveryProblem(value, districts);
  const missing = each ? value.areas.filter((a) => a.fee === null).length : 0;

  return (
    <div className="col g-4">
      <div className="col g-2">
        <span className="field-label" style={{ margin: 0 }}>1. Qayerlarga yetkazasiz?</span>
        <select className="select" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Viloyat" id="dl-region">
          {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </select>
        <div className="dl-quick">
          <button type="button" className={'dl-chip' + (allOn ? ' on' : '')} aria-pressed={allOn} onClick={() => (allOn ? clearRegion() : addMany(list))}>
            <TIcon name={allOn ? 'circle-check' : 'map-pin'} size={15} sw={2} />Butun viloyat
          </button>
          {cities.length > 0 && (
            <button type="button" className={'dl-chip' + (citiesOn ? ' on' : '')} aria-pressed={citiesOn}
              onClick={() => (citiesOn ? setAreas(value.areas.filter((a) => !cities.some((d) => d.id === a.district_id))) : addMany(cities))}>
              <TIcon name={citiesOn ? 'circle-check' : 'building-store'} size={15} sw={2} />Faqat shaharlar ({cities.length})
            </button>
          )}
          {list.some((d) => picked.has(d.id)) && <button type="button" className="dl-chip ghost" onClick={clearRegion}>Tozalash</button>}
        </div>
      </div>

      <div className="col g-2">
        <span className="field-label" style={{ margin: 0 }}>2. Yetkazish narxi</span>
        <div className="dl-mode" role="radiogroup" aria-label="Yetkazish narxi">
          <button type="button" role="radio" aria-checked={!each} className={each ? '' : 'on'} onClick={() => setPrice('same')}><strong>Hammasiga bir xil</strong><span>Bitta narx yozasiz</span></button>
          <button type="button" role="radio" aria-checked={each} className={each ? 'on' : ''} onClick={() => setPrice('each')}><strong>Har tumanga alohida</strong><span>Yaqin arzon, uzoq qimmat</span></button>
        </div>
        {!each ? (
          <div>
            <label className="field-label" htmlFor="dl-fee">Narx, so‘m</label>
            <MoneyInput id="dl-fee" value={value.fee} onChange={(fee) => onChange({ ...value, fee })} placeholder="Masalan: 5 000 (0 — bepul)" label="Yetkazib berish narxi" />
          </div>
        ) : missing > 1 ? (
          <div className="dl-fill">
            <MoneyInput id="dl-fill" value={fill} onChange={setFill} placeholder="Masalan: 10 000" label="Narxsiz tumanlar uchun narx" />
            <button type="button" className="btn btn-soft" disabled={fill === null} onClick={() => { setAreas(value.areas.map((a) => (a.fee === null ? { ...a, fee: fill } : a))); setFill(null); }}>Narxsiz {missing} tasiga qo‘yish</button>
          </div>
        ) : null}
        {!simple && !each && value.fee === null && (
          <div className="notice">Narx yozilmaguncha yetkazish <strong>yoqilmaydi</strong>: mijozlarga “Bu do‘kon yetkazib berishni yoqmagan” chiqadi va buyurtma qabul qilinmaydi.</div>
        )}
      </div>

      <div className="col g-2">
        <div className="area-list">
          {list.map((d) => {
            const a = picked.get(d.id);
            const only = !!a && mfyMode.has(d.id);
            const mfys = a?.mfys || [];
            const dFee = a ? (each ? a.fee : value.fee) : null;
            return (
              <div key={d.id} className={'area-item' + (a ? ' on' : '')}>
                <div className="area-row">
                  <label className="check-row area-name">
                    <input type="checkbox" checked={!!a} onChange={(e) => toggle(d.id, e.target.checked)} />
                    <span className="area-label">{d.name}{a && !simple && <small>{only && mfys.length ? mfys.length + ' ta mahalla' : 'butun tuman'}</small>}</span>
                  </label>
                  {!a ? <span className="area-off">yetkazilmaydi</span>
                    : each ? <MoneyInput value={a.fee} onChange={(f) => patch(d.id, { fee: f })} label={d.name + ' narxi'} placeholder="Narx" />
                      : <strong className="area-fee tabular">{value.fee === null ? '—' : value.fee ? fmt(value.fee) : 'Bepul'}</strong>}
                </div>
                {a && !simple && (
                  <div className="area-mfy">
                    <div className="seg" role="group" aria-label={d.name + ': qayerga'}>
                      <button type="button" className={!only ? 'on' : ''} aria-pressed={!only} onClick={() => setMode(d.id, false)}>Butun tuman</button>
                      <button type="button" className={only ? 'on' : ''} aria-pressed={only} onClick={() => setMode(d.id, true)}>Faqat mahallalar{mfys.length ? ' (' + mfys.length + ')' : ''}</button>
                    </div>
                    {only && (
                      <>
                        {mfys.length === 0 && <span className="hint">Mahalla qo‘shilmaguncha butun tumanga yetkaziladi.</span>}
                        {mfys.length > 0 && (
                          <div className="mfy-rows">
                            {mfys.map((m) => (
                              <div key={m.name} className="mfy-row">
                                <span className="mfy-row-name">{m.name}</span>
                                <MoneyInput value={m.fee} label={m.name + ' narxi'} placeholder={dFee === null ? 'Narx' : fmt(dFee).replace(' so‘m', '')}
                                  onChange={(f) => patch(d.id, { mfys: mfys.map((x) => (x.name === m.name ? { ...x, fee: f } : x)) })} />
                                <button type="button" className="mfy-x" aria-label={m.name + 'ni olib tashlash'}
                                  onClick={() => patch(d.id, { mfys: mfys.filter((x) => x.name !== m.name) })}><TIcon name="x" size={16} sw={2.2} /></button>
                              </div>
                            ))}
                          </div>
                        )}
                        <MfyPicker districtId={d.id} value="" onChange={() => undefined} onPick={(n) => addMfy(d.id, n)} exclude={mfys.map((m) => m.name)}
                          label="" placeholder="Mahalla qo‘shish — qidiring" id={'dl-mfy-' + d.id} />
                        {mfys.length > 0 && <span className="hint">Mahalla narxi bo‘sh qolsa — tuman narxi ({dFee ? fmt(dFee) : 'bepul'}) olinadi.</span>}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {others.length > 0 && (
          <div className="dl-quick" aria-label="Boshqa viloyatlardan tanlanganlar">
            {others.map(({ r, l }) => <button key={r.id} type="button" className="dl-chip on" onClick={() => setRegion(r.id)}>{r.name}: {l.length} ta</button>)}
          </div>
        )}
      </div>

      <div>
        <label className="field-label" htmlFor="dl-free">Necha so‘mdan bepul yetkazasiz? <span className="co-opt">(ixtiyoriy)</span></label>
        <MoneyInput id="dl-free" value={value.freeFrom} onChange={(freeFrom) => onChange({ ...value, freeFrom })} placeholder="Masalan: 50 000" label="Necha so‘mdan bepul" />
      </div>

      {value.areas.length > 0 && (
        <div className="col g-2">
          <span className="field-label" style={{ margin: 0 }}>Mijozlar shunday ko‘radi — {value.areas.length} ta tuman</span>
          <DeliveryList fee={each ? null : value.fee} freeFrom={value.freeFrom} areas={value.areas} />
        </div>
      )}
      {!simple && err && <div className="notice red">{err}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Manzil: viloyat → tuman/shahar → mahalla (MFY) → ko'cha, mo'ljal        */
/* (xarita yo'q: koordinata tanlangan tuman markazidan olinadi)           */
/* ------------------------------------------------------------------ */
export interface LocValue { regionId: string; district: string; mfy: string; address: string; landmark: string; lat: number; lng: number }

export function LocationPicker({ value, onChange }: { value: LocValue; onChange: (v: LocValue) => void }) {
  const { regions, districts } = useApp();
  const regDistricts = districts.filter((d) => d.region_id === value.regionId);
  const dist = regDistricts.find((d) => d.name === value.district);

  return (
    <div className="col g-3">
      <div className="grid-2">
        <div><label className="field-label" htmlFor="loc-region">Viloyat</label>
          <select id="loc-region" className="select" value={value.regionId} onChange={(e) => {
            const d = districts.find((x) => x.region_id === e.target.value);
            onChange({ ...value, regionId: e.target.value, district: '', mfy: '', lat: d?.lat ?? value.lat, lng: d?.lng ?? value.lng });
          }}>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div><label className="field-label" htmlFor="loc-district">Tuman / shahar</label>
          <select id="loc-district" className="select" value={dist ? value.district : ''} onChange={(e) => {
            const d = regDistricts.find((x) => x.name === e.target.value);
            onChange({ ...value, district: e.target.value, mfy: '', lat: d?.lat ?? value.lat, lng: d?.lng ?? value.lng });
          }}>
            {!dist && <option value="">Tanlang ({regDistricts.length} ta)</option>}
            {regDistricts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
          </select>
        </div>
      </div>
      <MfyPicker id="loc-mfy" districtId={dist?.id ?? null} value={value.mfy} onChange={(mfy) => onChange({ ...value, mfy })} label="Mahalla (MFY)" />
      <div><label className="field-label">Ko‘cha, uy raqami</label>
        <input className="input" value={value.address} maxLength={160} onChange={(e) => onChange({ ...value, address: e.target.value })} placeholder="Masalan: Al-Farg‘oniy ko‘chasi 12" />
      </div>
      <div><label className="field-label">Mo‘ljal (kuryer tez topishi uchun)</label>
        <input className="input" value={value.landmark} maxLength={120} onChange={(e) => onChange({ ...value, landmark: e.target.value })} placeholder="Masalan: Dehqon bozori yonida" />
      </div>
    </div>
  );
}
