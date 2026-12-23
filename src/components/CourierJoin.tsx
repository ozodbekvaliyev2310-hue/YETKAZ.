'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { COURIER_HOURS, COURIER_TRANSPORT, normalizePhone } from '@/lib/format';
import { clearDraft, readDraft, takeDraft, writeDraft } from '@/lib/resume';
import { TIcon } from './Icons';
import { PhoneInput, focusNext } from './PhoneInput';
import { Loader, Modal, ModalHead } from './ui';

const TOKEN_KEY = 'yetkaz_courier_app_v1';
const RESUME_KEY = 'yetkaz_courier_resume';
const read = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch { /* */ } };

/** Shu telefondan yuborilgan kuryerlik arizasi kaliti */
export const courierToken = { get: () => read(TOKEN_KEY), clear: () => { write(TOKEN_KEY, null); write(RESUME_KEY, null); } };

type Status = { status: 'NEW' | 'APPROVED' | 'REJECTED'; claimed: boolean };

/** Kichkina "Kuryer bo'lib ishlash" tugmasi. Oyna ichida: so'rovnoma yoki yuborilgan ariza holati */
export function CourierJoin() {
  const { profile, session, setCourierOpen } = useApp();
  // Mehmon tasdiqlangan arizadan keyin kirsa — oyna o'zi davom etadi
  useEffect(() => { if (session && read(RESUME_KEY)) { write(RESUME_KEY, null); setCourierOpen(true); } }, [session, setCourierOpen]);
  if (profile && profile.role !== 'customer') return null;
  return <button type="button" className="cj-btn" onClick={() => setCourierOpen(true)}><TIcon name="motorbike" size={16} sw={2} />Kuryer bo‘lib ishlash</button>;
}

export function CourierModal() {
  const { courierOpen, setCourierOpen } = useApp();
  const was = useRef(false);
  useEffect(() => { if (takeDraft<boolean>('kuryer_ochiq')) setCourierOpen(true); }, [setCourierOpen]);
  useEffect(() => { if (courierOpen) { was.current = true; writeDraft('kuryer_ochiq', true); } else if (was.current) clearDraft('kuryer_ochiq'); }, [courierOpen]);
  return <Modal open={courierOpen} onClose={() => setCourierOpen(false)}>{courierOpen ? <Inner onClose={() => setCourierOpen(false)} /> : null}</Modal>;
}

interface CjForm { name: string; phone: string; age: string; region: string; district: string; transport: string; hours: string; comment: string }

function Inner({ onClose }: { onClose: () => void }) {
  const { profile, session, refreshProfile, toast, regions, districts, location } = useApp();
  const router = useRouter();
  const [st, setSt] = useState<Status | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [wanted, setWanted] = useState(0);
  const [again, setAgain] = useState(false);
  const [f, setF] = useState(() => readDraft<CjForm>('kuryer') || {
    name: profile?.full_name || '', phone: profile?.phone || '+998 ', age: '', region: location.regionId, district: location.city,
    transport: '', hours: '', comment: '',
  });
  const set = (p: Partial<typeof f>) => { setF((x) => { const n = { ...x, ...p }; writeDraft('kuryer', n); return n; }); setErr(''); };

  const load = useCallback(async () => {
    const token = read(TOKEN_KEY);
    if (!token && !session) { setSt(null); return; }
    const { data, error } = await supabase.rpc('my_courier_application', { p_token: token });
    if (error) { setErr(errText(error)); setSt(null); return; }
    setSt((data as Status) || null);
  }, [session]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { let on = true; supabase.rpc('couriers_wanted', { p_region: f.region }).then(({ data }) => { if (on) setWanted(Number(data) || 0); }); return () => { on = false; }; }, [f.region]);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const age = Number(f.age), ph = normalizePhone(f.phone);
    if (f.name.trim().length < 5 || !/\s/.test(f.name.trim())) { setErr('Ism va familiyangizni to‘liq yozing'); return; }
    if (!ph) { setErr('Raqamni to‘liq yozing: +998 70 888 88 88'); return; }
    if (!Number.isInteger(age) || age < 18 || age > 70) { setErr('Kuryer yoshi 18 dan 70 gacha bo‘lsin'); return; }
    if (!f.transport) { setErr('Nimada yetkazishingizni tanlang'); return; }
    if (!f.hours) { setErr('Bo‘sh vaqtingizni tanlang'); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('apply_courier', {
      p_name: f.name.trim(), p_phone: ph, p_age: age, p_region: f.region, p_district: f.district, p_transport: f.transport, p_hours: f.hours, p_comment: f.comment.trim(),
    });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    write(TOKEN_KEY, String(data)); clearDraft('kuryer');
    setAgain(false); setSt({ status: 'NEW', claimed: false });
    toast('Ariza yuborildi');
  };

  const start = async () => {
    if (!session) { write(RESUME_KEY, '1'); onClose(); router.push('/login/?kuryer=1'); return; }
    if (st?.claimed) { await refreshProfile(); write(TOKEN_KEY, null); onClose(); router.push('/courier/'); return; }
    setBusy(true);
    const { error } = await supabase.rpc('claim_courier', { p_token: read(TOKEN_KEY) });
    if (error) { setBusy(false); setErr(errText(error)); return; }
    write(TOKEN_KEY, null);
    await refreshProfile();
    setBusy(false); onClose(); toast('Kuryer paneli ochildi');
    router.push('/courier/');
  };

  if (st === undefined) return <Loader kind="list" />;
  if (st && !again) {
    const ok = st.status === 'APPROVED', no = st.status === 'REJECTED';
    return (
      <div className="col g-4">
        <ModalHead title="Kuryerlik arizangiz" onClose={onClose} />
        <div className="cj-state">
          <span className={'cj-ic' + (no ? ' no' : '')}><TIcon name={ok ? 'circle-check' : no ? 'x' : 'clock'} size={28} sw={2} /></span>
          <strong>{ok ? 'Qabul qilindingiz!' : no ? 'Bu safar qabul qilinmadi' : 'Arizangiz ko‘rib chiqilmoqda'}</strong>
          <p>{ok ? (session ? 'Panelni oching — hududingizdagi buyurtmalar shu yerda chiqadi.' : 'Hisob ochib, parol qo‘ying — panelingiz ochiladi.')
            : no ? 'Ma’lumotlaringiz o‘zgarsa, qayta ariza yuborishingiz mumkin.' : 'Admin tanlasa, telefoningizga bog‘lanadi. Javobni shu yerda ham ko‘rasiz.'}</p>
        </div>
        {err && <div className="notice red" role="alert">{err}</div>}
        {ok ? <button type="button" className="btn btn-primary" disabled={busy} onClick={start}>{session ? 'Kuryer panelini ochish' : 'Hisob ochish va boshlash'}</button>
          : no ? <button type="button" className="btn btn-primary" onClick={() => setAgain(true)}>Qayta ariza yuborish</button>
            : <button type="button" className="btn btn-outline" onClick={load}>Holatni yangilash</button>}
      </div>
    );
  }

  const ds = districts.filter((d) => d.region_id === f.region);
  return (
    <form className="col g-4" onSubmit={send} noValidate>
      <ModalHead title="Kuryer bo‘lib ishlash" sub={wanted ? 'Tanlangan hududda ' + wanted + ' ta kafe kuryer qidiryapti' : 'So‘rovnomani to‘ldiring — admin ko‘rib chiqadi'} onClose={onClose} />
      <div><label className="field-label" htmlFor="cj-name">Ism va familiya</label><input id="cj-name" className="input" value={f.name} maxLength={80} autoComplete="name" onChange={(e) => set({ name: e.target.value })} placeholder="Masalan: Botir Aliyev" /></div>
      <div className="cj-2">
        <div><label className="field-label" htmlFor="cj-phone">Telefon</label><PhoneInput id="cj-phone" value={f.phone} onChange={(phone) => set({ phone })} /></div>
        <div><label className="field-label" htmlFor="cj-age">Yosh</label><input id="cj-age" className="input tabular" value={f.age} inputMode="numeric" maxLength={2} onChange={(e) => { const age = e.target.value.replace(/\D/g, ''); set({ age }); if (age.length === 2 && f.age.length < 2) focusNext(e.target); }} placeholder="18+" /></div>
      </div>
      <div className="grid-2" style={{ gap: 12 }}>
        <div><label className="field-label" htmlFor="cj-region">Viloyat</label>
          <select id="cj-region" className="select" value={f.region} onChange={(e) => set({ region: e.target.value, district: districts.find((d) => d.region_id === e.target.value)?.name || '' })}>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
        <div><label className="field-label" htmlFor="cj-district">Tuman / shahar</label>
          <select id="cj-district" className="select" value={f.district} onChange={(e) => set({ district: e.target.value })}>{ds.map((d) => <option key={d.id}>{d.name}</option>)}</select></div>
      </div>
      <Pick label="Nimada yetkazasiz?" options={COURIER_TRANSPORT} value={f.transport} onChange={(transport) => set({ transport })} />
      <Pick label="Qancha bo‘sh vaqtingiz bor?" options={COURIER_HOURS} value={f.hours} onChange={(hours) => set({ hours })} />
      <div><label className="field-label" htmlFor="cj-note">Izoh <span className="co-opt">(ixtiyoriy)</span></label>
        <textarea id="cj-note" className="textarea" value={f.comment} maxLength={300} onChange={(e) => set({ comment: e.target.value })} placeholder="Tajribangiz, qaysi paytda bo‘shsiz" /></div>
      {err && <div className="notice red" role="alert">{err}</div>}
      <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Yuborilmoqda...' : 'Arizani yuborish'}</button>
    </form>
  );
}

function Pick({ label, options, value, onChange }: { label: string; options: Record<string, string>; value: string; onChange: (v: string) => void }) {
  return (
    <div role="group" aria-label={label}>
      <span className="field-label">{label}</span>
      <div className="cj-pick">{Object.entries(options).map(([k, l]) => <button key={k} type="button" className={'chip' + (value === k ? ' active' : '')} aria-pressed={value === k} onClick={() => onChange(k)}>{l}</button>)}</div>
    </div>
  );
}
