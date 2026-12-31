'use client';

import { fold } from '@/lib/search';
import { tf, tj } from '@/lib/i18n';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { COURIER_HOURS, COURIER_TRANSPORT, normalizePhone, prettyPhone } from '@/lib/format';
import { clearDraft, readDraft, writeDraft } from '@/lib/resume';
import { TIcon } from './Icons';
import { PhoneInput, focusNext } from './PhoneInput';
import { ErrorBox, Loader, Modal, ModalHead } from './ui';

const TOKEN_KEY = 'yetkaz_courier_app_v1';
const RESUME_KEY = 'yetkaz_courier_resume';
const read = (k: string) => { try { return window.localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { if (v === null) window.localStorage.removeItem(k); else window.localStorage.setItem(k, v); } catch { /* */ } };

/** Shu telefondan yuborilgan kuryerlik arizasi kaliti */
export const courierToken = { get: () => read(TOKEN_KEY), clear: () => { write(TOKEN_KEY, null); write(RESUME_KEY, null); } };

type Status = { status: 'NEW' | 'APPROVED' | 'REJECTED'; claimed: boolean; store?: { name: string; phone: string | null } | null };
type CStore = { id: string; name: string; district: string; mfy: string; needs: boolean; near: boolean };

/** Kichkina "Kuryer bo'lib ishlash" tugmasi. Oyna ichida: so'rovnoma yoki yuborilgan ariza holati */
export function CourierJoin() {
  const { profile, session, setCourierOpen } = useApp();
  // Mehmon tasdiqlangan arizadan keyin kirsa — oyna o'zi davom etadi
  useEffect(() => { if (session && read(RESUME_KEY)) { write(RESUME_KEY, null); setCourierOpen(true); } }, [session, setCourierOpen]);
  if (profile && profile.role !== 'customer') return null;
  return <button type="button" className="cj-btn" onClick={() => setCourierOpen(true)}>{tj('{0}Kuryer bo‘lib ishlash', <TIcon name="motorbike" size={16} sw={2} />)}</button>;
}

export function CourierModal() {
  const { courierOpen, setCourierOpen } = useApp();
  // 074: faqat bosilganda ochiladi. Boshqa sahifaga o'tilsa yopiladi, yozgani esa saqlanib turadi
  const path = usePathname(), at = useRef(path);
  useEffect(() => { clearDraft('kuryer_ochiq'); }, []);
  useEffect(() => { if (at.current !== path) { at.current = path; setCourierOpen(false); } }, [path, setCourierOpen]);
  return <Modal open={courierOpen} onClose={() => setCourierOpen(false)}>{courierOpen ? <Inner onClose={() => setCourierOpen(false)} /> : null}</Modal>;
}

interface CjForm { name: string; phone: string; age: string; region: string; district: string; transport: string; hours: string; comment: string; store?: string }

function Inner({ onClose }: { onClose: () => void }) {
  const { profile, session, refreshProfile, toast, ask, regions, districts, location } = useApp();
  const router = useRouter();
  const [st, setSt] = useState<Status | null | undefined>(undefined);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [stores, setStores] = useState<CStore[] | null>(null);
  const [badSt, setBadSt] = useState(''); // ariza holati kelmadi: yuborilgan arizani “yo'q” deb ko'rsatmaymiz
  const [badStores, setBadStores] = useState('');
  const [tryNo, setTryNo] = useState(0);
  const [find, setFind] = useState('');
  const [again, setAgain] = useState(false);
  const [f, setF] = useState(() => readDraft<CjForm>('kuryer') || {
    name: profile?.full_name || '', phone: profile?.phone || '+998 ', age: '', region: location.regionId, district: location.city,
    transport: '', hours: '', comment: '', store: '',
  });
  const set = (p: Partial<typeof f>) => { setF((x) => { const n = { ...x, ...p }; writeDraft('kuryer', n); return n; }); setErr(''); };

  const load = useCallback(async () => {
    const token = read(TOKEN_KEY);
    if (!token && !session) { setSt(null); return; }
    const { data, error } = await supabase.rpc('my_courier_application', { p_token: token });
    if (error) { setBadSt(errText(error)); return; }
    setBadSt(''); setSt((data as Status) || null);
  }, [session]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let on = true; setStores(null); setBadStores('');
    if (!f.region) return;
    supabase.rpc('courier_stores', { p_region: f.region, p_district: f.district }).then(({ data, error }) => { if (!on) return; if (error) { setBadStores(errText(error)); return; } setStores((data as CStore[]) || []); });
    return () => { on = false; };
  }, [f.region, f.district, tryNo]);
  const picked = stores?.find((s) => s.id === f.store);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const age = Number(f.age), ph = normalizePhone(f.phone);
    if (f.name.trim().length < 5 || !/\s/.test(f.name.trim())) { setErr('Ism va familiyangizni to‘liq yozing'); return; }
    if (!ph) { setErr('Raqamni to‘liq yozing: +998 70 888 88 88'); return; }
    if (!Number.isInteger(age) || age < 18 || age > 70) { setErr('Kuryer yoshi 18 dan 70 gacha bo‘lsin'); return; }
    if (!f.district) { setErr('Viloyat va tumaningizni tanlang'); return; }
    if (!picked) { setErr('Qaysi do‘konda ishlashni tanlang'); return; }
    if (!f.transport) { setErr('Nimada yetkazishingizni tanlang'); return; }
    if (!f.hours) { setErr('Bo‘sh vaqtingizni tanlang'); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc('apply_courier', {
      p_store: picked.id, p_name: f.name.trim(), p_phone: ph, p_age: age, p_region: f.region, p_district: f.district, p_transport: f.transport, p_hours: f.hours, p_comment: f.comment.trim(),
    });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    write(TOKEN_KEY, String(data)); clearDraft('kuryer');
    setAgain(false); setSt({ status: 'NEW', claimed: false }); load();
    toast(tf('Ariza «{0}»ga yuborildi', picked.name));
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

  const withdraw = async () => {
    if (!(await ask('Ariza qaytarib olinsinmi? Keyin boshqa do‘konni tanlaysiz.', 'Qaytarib olish'))) return;
    setBusy(true);
    const { error } = await supabase.rpc('cancel_courier_application', { p_token: read(TOKEN_KEY) });
    setBusy(false);
    if (error) { setErr(errText(error)); load(); return; }
    write(TOKEN_KEY, null); setErr(''); setAgain(true);
  };

  if (st === undefined) return badSt ? <><ModalHead title="Kuryerlik arizangiz" onClose={onClose} /><ErrorBox text={badSt} onRetry={load} /></> : <Loader kind="list" />;
  if (st && !again) {
    const ok = st.status === 'APPROVED', no = st.status === 'REJECTED';
    return (
      <div className="col g-4">
        <ModalHead title="Kuryerlik arizangiz" onClose={onClose} />
        <div className="cj-state">
          <span className={'cj-ic' + (no ? ' no' : '')}><TIcon name={ok ? 'circle-check' : no ? 'x' : 'clock'} size={28} sw={2} /></span>
          <strong>{ok ? 'Qabul qilindingiz!' : no ? 'Bu safar qabul qilinmadi' : 'Arizangiz ko‘rib chiqilmoqda'}</strong>
          <p>{ok ? (session ? tf('{0}Panelni oching — buyurtmalar shu yerda chiqadi.', (st.store ? tf('«{0}» sizni kuryer qilib oldi. ', st.store.name) : '')) : tf('{0}Hisob ochib, parol qo‘ying — panelingiz ochiladi.', (st.store ? tf('«{0}» sizni kuryer qilib oldi. ', st.store.name) : '')))
            : no ? 'Boshqa do‘konni tanlab, qayta yuborishingiz mumkin.' : tf('{0}U sizga qo‘ng‘iroq qiladi. Javobni shu yerda ham ko‘rasiz.', (st.store ? tf('Arizangiz «{0}»da. ', st.store.name) : ''))}</p>
        </div>
        {(err || badSt) && <div className="notice red" role="alert">{err || badSt}</div>}
        {ok ? <button type="button" className="btn btn-primary" disabled={busy} onClick={start}>{session ? 'Kuryer panelini ochish' : 'Hisob ochish va boshlash'}</button>
          : no ? <button type="button" className="btn btn-primary" onClick={() => setAgain(true)}>Qayta ariza yuborish</button>
            : <div className="col g-2">
              {st.store?.phone && <a className="btn btn-primary call-store" href={'tel:' + st.store.phone}>{tj('{0}Do‘konga qo‘ng‘iroq {1}', <TIcon name="phone" size={18} sw={2} />, <span className="tabular nowrap">{prettyPhone(st.store.phone)}</span>)}</a>}
              <button type="button" className="btn btn-outline" onClick={load}>Holatni yangilash</button>
              <button type="button" className="btn btn-outline" disabled={busy} onClick={withdraw}>Boshqa do‘konni tanlash</button>
            </div>}
      </div>
    );
  }

  const t = find.trim().toLowerCase();
  const list = (stores || []).filter((s) => !t || fold(s.name).includes(fold(t)) || fold(s.district).includes(fold(t)));
  const ds = districts.filter((d) => d.region_id === f.region);
  return (
    <form className="col g-4" onSubmit={send} noValidate>
      <ModalHead title="Kuryer bo‘lib ishlash" sub="Do‘konni tanlang — arizangizni do‘konning o‘zi ko‘rib chiqadi" onClose={onClose} />
      <div><label className="field-label" htmlFor="cj-name">Ism va familiya</label><input id="cj-name" className="input" value={f.name} maxLength={80} autoComplete="name" onChange={(e) => set({ name: e.target.value })} placeholder="Masalan: Botir Aliyev" /></div>
      <div className="cj-2">
        <div><label className="field-label" htmlFor="cj-phone">Telefon</label><PhoneInput id="cj-phone" value={f.phone} onChange={(phone) => set({ phone })} /></div>
        <div><label className="field-label" htmlFor="cj-age">Yosh</label><input id="cj-age" className="input tabular" value={f.age} inputMode="numeric" maxLength={2} onChange={(e) => { const age = e.target.value.replace(/\D/g, ''); set({ age }); if (age.length === 2 && f.age.length < 2) focusNext(e.target); }} placeholder="18+" /></div>
      </div>
      <div className="grid-2" style={{ gap: 12 }}>
        <div><label className="field-label" htmlFor="cj-region">Viloyat</label>
          <select id="cj-region" className="select" value={f.region} onChange={(e) => set({ region: e.target.value, district: '' })}>{!f.region && <option value="">Viloyatni tanlang</option>}{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
        <div><label className="field-label" htmlFor="cj-district">Tuman / shahar</label>
          <select id="cj-district" className="select" value={f.district} onChange={(e) => set({ district: e.target.value })}>{!f.district && <option value="">Tumanni tanlang</option>}{ds.map((d) => <option key={d.id}>{d.name}</option>)}</select></div>
      </div>
      <div role="radiogroup" aria-label="Qaysi do‘konda ishlaysiz?">
        <span className="field-label">Qaysi do‘konda ishlaysiz?</span>
        {(stores?.length || 0) > 6 && <input className="input" type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Do‘kon nomi" aria-label="Do‘konni qidirish" style={{ marginBottom: 8 }} />}
        {badStores ? <ErrorBox text={badStores} onRetry={() => setTryNo((n) => n + 1)} /> : !f.region ? <div className="notice">Avval viloyatni tanlang.</div> : !stores ? <Loader kind="list" /> : !stores.length ? <div className="notice">Bu viloyatda hali do‘kon yo‘q. Boshqa viloyatni tanlang.</div> : (
          <div className="cj-stores">
            {list.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={f.store === s.id} className={'kind' + (f.store === s.id ? ' on' : '')} onClick={() => set({ store: s.id })}>
                <TIcon name="building-store" size={19} sw={1.9} /><span><strong>{s.name}</strong><small>{[s.district, s.mfy].filter(Boolean).join(', ')}</small></span>
                {s.needs && <span className="badge badge-amber">Kuryer kerak</span>}
              </button>
            ))}
            {!list.length && <p className="hint">Bunday do‘kon topilmadi.</p>}
          </div>
        )}
      </div>
      <Pick label="Nimada yetkazasiz?" options={COURIER_TRANSPORT} value={f.transport} onChange={(transport) => set({ transport })} />
      <Pick label="Qancha bo‘sh vaqtingiz bor?" options={COURIER_HOURS} value={f.hours} onChange={(hours) => set({ hours })} />
      <div><label className="field-label" htmlFor="cj-note">{tj('Izoh {0}', <span className="co-opt">(ixtiyoriy)</span>)}</label>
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
