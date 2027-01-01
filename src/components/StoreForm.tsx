'use client';

import { tf, tj } from '@/lib/i18n';
import { HouseFields } from './HouseFields';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { WEEKDAYS, WEEKDAYS_SHORT, defaultSchedule, deliveryProblem, fmt, type DeliveryMode } from '@/lib/format';
import type { DaySchedule, DeliveryArea, District, Pin } from '@/lib/types';
import { TIcon } from './Icons';
import { isPinned, type Street } from '@/lib/joy';
import { fillPlace } from '@/lib/fill-place';
import { MfyPicker, mfyShort } from './MfyPicker';
import { MapPick } from './MapScreen';
import { MfySheet } from './MfySheet';
import { MoneyInput } from './MoneyInput';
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
        <button type="button" className="btn btn-soft btn-sm" onClick={copyFirst}>Hamma kun dushanbadagidek</button>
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
                  <TimeInput label={tf('{0} ochilish', WEEKDAYS[i])} value={d.open} onChange={(v) => set(i, { open: v })} />
                  <span>–</span>
                  <TimeInput label={tf('{0} yopilish', WEEKDAYS[i])} value={d.close} onChange={(v) => set(i, { close: v })} />
                  {hasBreak ? (
                    <span className="sched-break">{tj('Tanaffus{0}–{1}{2}', <TimeInput label="Tanaffus boshlanishi" value={d.break_from || ''} onChange={(v) => set(i, { break_from: v })} />, <TimeInput label="Tanaffus tugashi" value={d.break_to || ''} onChange={(v) => set(i, { break_to: v })} />, <button type="button" className="sched-x" aria-label="Tanaffusni olib tashlash" onClick={() => set(i, { break_from: null, break_to: null })}>×</button>)}</span>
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

export interface DeliveryValue { fee: number | null; freeFrom: number | null; areas: DeliveryArea[]; mode: DeliveryMode }

/**
 * Yetkazish sozlamasi — faqat shu do‘kon uchun: viloyat → tumanlar belgilanadi, narx hammasiga bir xil yoki har tumanga alohida.
 * Har tuman ichida mahallalarni ham tanlash mumkin (MfySheet). simple — ariza oynasi: ogohlantirishlar qisqaroq.
 */
export function DeliveryEditor({ value, onChange, homeRegion, homeDistrict, simple }: { value: DeliveryValue; onChange: (v: DeliveryValue) => void; homeRegion: string; homeDistrict?: string; simple?: boolean }) {
  const { regions, districts } = useApp();
  const region = homeRegion || 'fergana'; // 067: faqat do'konning o'z viloyati
  const [fill, setFill] = useState<number | null>(null);
  // mahallalari tanlanayotgan tuman (oyna ochiq)
  const [sheet, setSheet] = useState<number | null>(null);
  const each = value.mode === 'each';
  // Yaqinidan uzog'iga: do'kon tumanidan boshlab
  const home = districts.find((d) => d.region_id === region && d.name === homeDistrict);
  const km = (d: { lat: number; lng: number }) => (home ? Math.round(Math.hypot((d.lat - home.lat) * 111.2, (d.lng - home.lng) * 111.2 * Math.cos((home.lat * Math.PI) / 180))) : 0);
  const list = districts.filter((d) => d.region_id === region).sort((a, b) => (home ? km(a) - km(b) : 0));
  const cities = list.filter((d) => / shahri$/.test(d.name));
  const picked = new Map(value.areas.map((a) => [a.district_id, a]));
  const byId = new Map(districts.map((d) => [d.id, d]));
  const setAreas = (areas: DeliveryArea[]) => onChange({ ...value, areas });
  const alien = districts.length > 0 && value.areas.some((a) => byId.get(a.district_id)?.region_id !== region);
  useEffect(() => { if (alien) setAreas(value.areas.filter((a) => byId.get(a.district_id)?.region_id === region)); }, [alien]); // eslint-disable-line react-hooks/exhaustive-deps
  const patch = (id: number, p: Partial<DeliveryArea>) => setAreas(value.areas.map((a) => (a.district_id === id ? { ...a, ...p } : a)));
  const toggle = (id: number, on: boolean) => {
    setAreas(on ? [...value.areas, { district_id: id, fee: null }] : value.areas.filter((a) => a.district_id !== id));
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
  const clearRegion = () => { setAreas(value.areas.filter((a) => !list.some((d) => d.id === a.district_id))); };
  const err = deliveryProblem(value, districts);
  const missing = each ? value.areas.filter((a) => a.fee === null).length : 0;

  return (
    <div className="col g-4">
      <div className="col g-2">
        <span className="field-label" style={{ margin: 0 }}>1. Qayerlarga yetkazasiz?</span>
        <div className="dl-how"><strong>{regions.find((r) => r.id === region)?.name || ''}</strong>
          <ol><li>Yetkaza oladigan tumaningizni belgilang. Yaqini tepada turadi.</li><li>Faqat ayrim mahallalarga borsangiz, “Mahallani tanlash”ni bosing.</li><li>Belgilanmagan joydan buyurtma tushmaydi.</li></ol></div>
        <div className="dl-quick">
          <button type="button" className={'dl-chip' + (allOn ? ' on' : '')} aria-pressed={allOn} onClick={() => (allOn ? clearRegion() : addMany(list))}>{tj('{0}Hamma tumanlar', <TIcon name={allOn ? 'circle-check' : 'map-pin'} size={15} sw={2} />)}</button>
          {cities.length > 0 && (
            <button type="button" className={'dl-chip' + (citiesOn ? ' on' : '')} aria-pressed={citiesOn}
              onClick={() => (citiesOn ? setAreas(value.areas.filter((a) => !cities.some((d) => d.id === a.district_id))) : addMany(cities))}>{tj('{0}Faqat shaharlar ({1})', <TIcon name={citiesOn ? 'circle-check' : 'building-store'} size={15} sw={2} />, cities.length)}</button>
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
            <button type="button" className="btn btn-soft" disabled={fill === null} onClick={() => { setAreas(value.areas.map((a) => (a.fee === null ? { ...a, fee: fill } : a))); setFill(null); }}>{tj('Narxsiz {0} tasiga qo‘yish', missing)}</button>
          </div>
        ) : null}
        {!simple && !each && value.fee === null && (
          <div className="notice">{tj('Narx yozilmaguncha yetkazish {0}: mijozlarga “Bu do‘kon hozir yetkazib bermayapti” chiqadi va buyurtma qabul qilinmaydi.', <strong>yoqilmaydi</strong>)}</div>
        )}
      </div>

      <div className="col g-2">
        <div className="area-list">
          {list.map((d) => {
            const a = picked.get(d.id);
            const mfys = a?.mfys || [];
            return (
              <div key={d.id} className={'area-item' + (a ? ' on' : '')}>
                <div className="area-row">
                  <label className="check-row area-name">
                    <input type="checkbox" checked={!!a} onChange={(e) => toggle(d.id, e.target.checked)} />
                    <span className="area-label">{d.name}{home ? <small>{d.id === home.id ? 'Do‘kon shu yerda' : tf('{0} km', km(d))}</small> : null}</span>
                  </label>
                  {!a ? <span className="area-off">yetkazilmaydi</span>
                    : each ? <MoneyInput value={a.fee} onChange={(f) => patch(d.id, { fee: f })} label={tf('{0} narxi', d.name)} placeholder="Narx" />
                      : <strong className="area-fee tabular">{value.fee === null ? '—' : value.fee ? fmt(value.fee) : 'Bepul'}</strong>}
                </div>
                {a && (
                  <button type="button" className="area-pick" onClick={() => setSheet(d.id)} aria-label={tf('{0}: mahallalarni tanlash', d.name)}>
                    <span><strong>{mfys.length ? tf('{0} ta mahalla', mfys.length) : 'Butun tuman'}</strong>
                      <small>{mfys.length ? mfys.slice(0, 4).map((m) => mfyShort(m.name)).join(', ') + (mfys.length > 4 ? tf(' va yana {0} ta', (mfys.length - 4)) : '') : 'Hamma mahallaga'}</small></span>
                    <em>{mfys.length ? 'O‘zgartirish' : 'Mahallani tanlash'}<TIcon name="chevron-right" size={16} sw={2.2} /></em>
                  </button>
                )}
              </div>
            );
          })}
        </div>
        {home && <p className="hint">Km — tuman markazlari orasi, to‘g‘ri chiziqda. Yo‘l bundan uzunroq bo‘ladi.</p>}
      </div>

      <div>
        <label className="field-label" htmlFor="dl-free">{tj('Necha so‘mdan bepul yetkazasiz? {0}', <span className="co-opt">(ixtiyoriy)</span>)}</label>
        <MoneyInput id="dl-free" value={value.freeFrom} onChange={(freeFrom) => onChange({ ...value, freeFrom })} placeholder="Masalan: 50 000" label="Necha so‘mdan bepul" />
      </div>

      {value.areas.length > 0 && (
        <div className="col g-2">
          <span className="field-label" style={{ margin: 0 }}>{tj('Mijozlar shunday ko‘radi — {0} ta tuman', value.areas.length)}</span>
          <DeliveryList fee={each ? null : value.fee} freeFrom={value.freeFrom} areas={value.areas} />
        </div>
      )}
      {!simple && err && <div className="notice red">{err}</div>}
      {sheet !== null && picked.has(sheet) && (
        <MfySheet open districtId={sheet} districtName={byId.get(sheet)?.name || 'Tuman'} value={picked.get(sheet)?.mfys || []} fee={each ? picked.get(sheet)?.fee ?? null : value.fee}
          onClose={() => setSheet(null)} onSave={(mfys) => patch(sheet, { mfys })} />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Manzil: viloyat → tuman/shahar → mahalla (MFY) → ko'cha, mo'ljal        */
/* (xarita yo'q: koordinata tanlangan tuman markazidan olinadi)           */
/* ------------------------------------------------------------------ */
export interface LocValue { regionId: string; district: string; mfy: string; address: string; landmark: string; lat: number; lng: number; accuracy?: number | null }

export function LocationPicker({ value, onChange }: { value: LocValue; onChange: (v: LocValue) => void }) {
  const { regions, districts } = useApp();
  const regDistricts = districts.filter((d) => d.region_id === value.regionId);
  const dist = regDistricts.find((d) => d.name === value.district);
  const pinned = value.accuracy === null ? false : !!value.accuracy || isPinned(value.lat, value.lng, dist);
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false);
  const own = useRef(false); // tumanni nuqtadan keyin o'zi almashtirdi: boshqa tegilmaydi
  const put = async (p: Pin, s: Street | null) => {
    setBusy(true);
    const v = await fillPlace(value, p, s, districts, own.current).catch(() => ({ ...value, lat: p.lat, lng: p.lng, accuracy: 1 }));
    setBusy(false); setOpen(false); onChange(v);
  };
  /** Nuqta tanlangan tumanga yaqin bo'lsa, tuman almashtirilganda ham joyida qoladi */
  const spot = (d?: District) => (pinned && d && Math.hypot((d.lat - value.lat) * 111, (d.lng - value.lng) * 85) < 60 ? {} : { lat: d?.lat ?? value.lat, lng: d?.lng ?? value.lng, accuracy: null });

  return (
    <div className="col g-3">
      <div className="pin-box">
        <button type="button" className={'btn ' + (pinned ? 'btn-outline' : 'btn-primary')} onClick={() => setOpen(true)}><TIcon name="map-pin" size={18} sw={2.1} />{pinned ? 'Joyni o‘zgartirish' : 'Do‘konni xaritada belgilash'}</button>
        {pinned ? <span className="geo-ok"><TIcon name="circle-check" size={16} sw={2.2} /> Do‘kon xaritada belgilandi</span> : <p className="hint">Kuryer va mijoz aynan shu nuqtaga keladi.</p>}
      </div>
      {open && <MapPick title="Do‘kon joyi" start={pinned ? { lat: value.lat, lng: value.lng } : null} around={{ lat: dist?.lat ?? value.lat, lng: dist?.lng ?? value.lng }} ask={!pinned} ok="Do‘kon shu yerda" say="Do‘konda turib belgilang." busy={busy} onOk={put} onClose={() => setOpen(false)} />}
      <div className="grid-2">
        <div><label className="field-label" htmlFor="loc-region">Viloyat</label>
          <select id="loc-region" className="select" value={value.regionId} onChange={(e) => {
            const d = districts.find((x) => x.region_id === e.target.value);
            onChange({ ...value, regionId: e.target.value, district: '', mfy: '', address: '', landmark: '', ...spot(d) });
          }}>
            {!value.regionId && <option value="">Viloyatni tanlang</option>}
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
        </div>
        <div><label className="field-label" htmlFor="loc-district">Tuman / shahar</label>
          <select id="loc-district" className="select" value={dist ? value.district : ''} onChange={(e) => {
            const d = regDistricts.find((x) => x.name === e.target.value); own.current = pinned;
            onChange({ ...value, district: e.target.value, mfy: '', address: '', landmark: '', ...spot(d) });
          }}>
            {!dist && <option value="">{tj('Tanlang ({0} ta)', regDistricts.length)}</option>}
            {regDistricts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
          </select>
        </div>
      </div>
      <MfyPicker id="loc-mfy" districtId={dist?.id ?? null} value={value.mfy} onChange={(mfy) => onChange({ ...value, mfy })} label="Mahalla (MFY)" />
      <HouseFields id="loc" shop address={value.address} landmark={value.landmark} onChange={(v) => onChange({ ...value, ...v })} />
    </div>
  );
}
