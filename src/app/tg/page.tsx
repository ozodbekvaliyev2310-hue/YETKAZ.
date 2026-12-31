'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { normalizePhone, phoneEmail, prettyPhone } from '@/lib/format';
import { ownerKey } from '@/components/OwnerFlow';
import { makePassword } from '@/lib/pass-pack';
import { inTg, tgAsk, tgReady, type TgAccount, type TgState } from '@/lib/tg';
import { PhoneInput } from '@/components/PhoneInput';
import { TIcon } from '@/components/Icons';
import { Loader } from '@/components/ui';

/**
 * Bot tugmalari shu yerga ochiladi (071), Telegramdan chiqmasdan:
 *  ?q=ariza — do'kon arizasi: raqam Telegramdan bir bosishda keladi, parolni sayt yaratadi;
 *  ?q=panel — botga ulangan odam o'z paneliga parolsiz kiradi (&p= qaysi panel);
 *  ?q=ula   — parol bilan kirgan odamning Telegrami shu hisobga ulanadi.
 */
const APPLY = '/pricing/?ulanish=TRIAL';
const HOME: Record<TgAccount['kind'], string> = { super: '/admin/', pro: '/seller/', admin: '/seller/', sotuvchi: '/seller/', kuryer: '/courier/', ariza: '/panel/', mijoz: '/orders/' };
const NAME: Record<TgAccount['kind'], string> = { super: 'Admin panel', pro: 'Egasi', admin: 'Egasi', sotuvchi: 'Sotuvchi', kuryer: 'Kuryer', ariza: 'Do‘kon arizasi', mijoz: 'Mijoz' };
const ICON: Record<TgAccount['kind'], string> = { super: 'shield-check', pro: 'shield-check', admin: 'shield-check', sotuvchi: 'building-store', kuryer: 'motorbike', ariza: 'building-store', mijoz: 'user' };
const WHY: Record<string, string> = { eski: 'Oyna eskirgan. Uni yopib, botdagi tugmani qayta bosing.', internet: 'Internet aloqasi yo‘q yoki server javob bermadi', baza: 'Server javob bermadi. Birozdan keyin qayta urinib ko‘ring' };
type View = 'kut' | 'tashqi' | 'tanla' | 'ariza' | 'parol' | 'ulanmagan' | 'xato';

export default function TgPage() {
  const router = useRouter();
  const { ready, session, location, refreshProfile, toast } = useApp();
  const [view, setView] = useState<View>('kut');
  const [list, setList] = useState<TgAccount[]>([]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+998 ');
  const [sure, setSure] = useState(false); // raqamni Telegram tasdiqladi
  const [hand, setHand] = useState(false); // qo'lda yozadi
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const uid = session?.user.id;
  const q = useRef({ q: '', p: '' });
  const gone = useRef(false);
  const go = useCallback((path: string) => { gone.current = true; router.replace(path); }, [router]);
  const bad = useCallback((why?: string) => { setErr(WHY[why || ''] || WHY.baza); setView('xato'); setBusy(false); }, []);

  const enter = useCallback(async (ticket: string) => {
    const { error } = await supabase.auth.verifyOtp({ token_hash: ticket, type: 'magiclink' });
    if (error) { setErr(errText(error)); setView('xato'); setBusy(false); return false; }
    await refreshProfile();
    return true;
  }, [refreshProfile]);
  const open = useCallback(async (a: TgAccount, to?: string) => {
    const path = to || (new RegExp('^' + HOME[a.kind]).test(q.current.p) ? q.current.p : HOME[a.kind]);
    if (a.kind === 'super' || a.id === uid) { go(path); return; } // Admin panel har doim parol so'raydi
    setBusy(true);
    const r = await tgAsk('kir', { id: a.id });
    if (!r.ok || !r.ticket) { bad(r.why); return; }
    if (await enter(r.ticket)) go(path);
  }, [uid, go, bad, enter]);

  const start = useCallback(async () => {
    const u = new URLSearchParams(window.location.search);
    q.current = { q: u.get('q') || 'panel', p: u.get('p') || '' };
    if (!inTg()) { setView('tashqi'); return; }
    setView('kut'); setErr('');
    if (uid && q.current.q === 'ula') { // hozirgina parol bilan kirdi
      const { data } = await supabase.auth.getSession();
      const r = await tgAsk('ula', { jwt: data.session?.access_token || '' });
      if (r.ok) toast('Telegram ulandi');
      go(HOME[r.kind || 'ariza'] === '/orders/' ? APPLY : HOME[r.kind || 'ariza']);
      return;
    }
    const s: TgState = await tgAsk('holat');
    if (!s.ok) { bad(s.why); return; }
    const all = s.accounts || [];
    if (q.current.q === 'ariza') {
      const own = all.find((a) => a.kind === 'pro' || a.kind === 'ariza');
      if (own) { await open(own); return; }
      const me = all.find((a) => a.kind === 'mijoz');
      if (me) { await open(me, APPLY); return; } // yarim qolgan arizasi
      setName((n) => n || s.name || '');
      if (s.phone) { setPhone(prettyPhone(s.phone)); setSure(true); }
      setView(s.taken && !s.free ? 'parol' : 'ariza');
      return;
    }
    const staff = all.filter((a) => a.kind !== 'mijoz');
    const fit = staff.filter((a) => q.current.p && q.current.p.startsWith(HOME[a.kind]));
    const pick = fit.length ? fit : staff;
    if (!pick.length) { setView('ulanmagan'); return; }
    if (pick.length === 1) { await open(pick[0]); return; }
    setList(pick); setView('tanla');
  }, [uid, go, bad, open, toast]);
  const begun = useRef(false);
  useEffect(() => { if (!ready || begun.current) return; begun.current = true; start().catch(() => bad()); }, [ready, start, bad]);

  /** Telegram "Raqamni yuborish" oynasi. Raqam botga tushadi, shu yerda bir necha soniya kutiladi */
  const askPhone = async () => {
    setErr(''); setBusy(true);
    const w = await tgReady();
    if (!w?.requestContact) { setBusy(false); setHand(true); return; }
    const yes = await new Promise<boolean>((ok) => { try { w.requestContact!(ok); } catch { ok(false); } });
    if (!yes) { setBusy(false); setHand(true); return; }
    for (let i = 0; i < 12; i++) {
      await new Promise((z) => setTimeout(z, i ? 1000 : 400));
      const s = await tgAsk('holat');
      if (!s.ok || !s.phone) continue;
      setPhone(prettyPhone(s.phone)); setSure(true); setBusy(false);
      if (s.taken && !s.free) setView('parol');
      return;
    }
    setBusy(false); setHand(true); setErr('Raqam kelmadi. Uni qo‘lda yozing.');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErr('');
    if (name.trim().length < 5 || !/\s/.test(name.trim())) { setErr(name.trim() ? 'Familiyangizni ham yozing' : 'Ism va familiyangizni yozing'); document.getElementById('tg-name')?.focus(); return; }
    const ph = normalizePhone(phone);
    if (!ph) { setErr('Raqamni to‘liq yozing: +998 70 888 88 88'); return; }
    setBusy(true);
    if (sure) { // shu raqamda do'konsiz hisob bo'lsa (yarim ariza) — o'shanga kiradi
      const s = await tgAsk('holat');
      if (s.ok && s.taken && s.free) {
        const r = await tgAsk('davom');
        if (!r.ok || !r.ticket) { bad(r.why); return; }
        if (await enter(r.ticket)) await linkAndGo();
        return;
      }
    }
    const key = makePassword();
    const { data, error } = await supabase.auth.signUp({ email: phoneEmail(ph), password: key, options: { data: { full_name: name.trim(), phone: ph, home_region: location.regionId, home_district: location.city, home_mfy: location.mfy || '', own_password: '1' } } });
    if (error) {
      setBusy(false);
      if (/already registered/i.test(error.message || '')) setView('parol'); else setErr(errText(error));
      return;
    }
    ownerKey.set({ phone: ph, key });
    if (!data.session) { setBusy(false); setErr('Hisob ochilmadi: server sozlamasi tugallanmagan. Administratorga yozing'); return; }
    await refreshProfile();
    await linkAndGo();
  };
  const linkAndGo = async () => {
    const { data } = await supabase.auth.getSession();
    await tgAsk('ula', { jwt: data.session?.access_token || '' }); // ulanmasa ham ariza davom etadi: panelda yana so'raladi
    go(APPLY);
  };

  if (view === 'kut') return <Loader />;
  if (view === 'tashqi') return (
    <div className="card auth-card col g-3">
      <h1 className="auth-title">Bu sahifa Telegram ichida ochiladi</h1>
      <p className="hint">Botni oching va “Do‘kon ochish” yoki “Panelni ochish”ni bosing. Yoki shu yerda davom eting.</p>
      <a className="btn btn-telegram btn-lg" href="https://t.me/yetkazgo_uz_bot?start=dokon"><TIcon name="brand-telegram" size={20} sw={2} /><span>Botni ochish</span></a>
      <Link className="btn btn-outline" href="/pricing/">Saytda davom etish</Link>
    </div>
  );
  if (view === 'xato') return (
    <div className="card auth-card col g-3">
      <h1 className="auth-title">Ochilmadi</h1>
      <p role="alert">{err}</p>
      <button type="button" className="btn btn-primary btn-lg" onClick={() => start().catch(() => bad())}>Qayta urinish</button>
      <Link className="btn btn-outline" href="/login/?next=/tg/%3Fq%3Dula">Parol bilan kirish</Link>
    </div>
  );
  if (view === 'parol') return (
    <div className="card auth-card col g-3">
      <h1 className="auth-title">Bu raqamda hisob bor</h1>
      <p className="hint">Do‘kon parolsiz ochilmaydi: bir marta parolingiz bilan kiring. Keyin bu Telegram ulanadi va parol so‘ralmaydi.</p>
      <Link className="btn btn-primary btn-lg" href="/login/?next=/tg/%3Fq%3Dula">Parol bilan kirish</Link>
      <button type="button" className="btn btn-outline" onClick={() => { setPhone('+998 '); setSure(false); setHand(true); setErr(''); setView('ariza'); }}>Boshqa raqam bilan ochish</button>
    </div>
  );
  if (view === 'ulanmagan') return (
    <div className="card auth-card col g-3">
      <h1 className="auth-title">Bu Telegram hali ulanmagan</h1>
      <p className="hint">Do‘kon egasi bo‘lsangiz, bir marta parol bilan kiring. Keyin panel shu yerda parolsiz ochiladi.</p>
      <Link className="btn btn-primary btn-lg" href="/login/?next=/tg/%3Fq%3Dula">Egasi: parol bilan kirish</Link>
      <Link className="btn btn-outline" href="/tg/?q=ariza" onClick={(e) => { e.preventDefault(); window.history.replaceState(null, '', '/tg/?q=ariza'); start().catch(() => bad()); }}>Yangi do‘kon ochish</Link>
      <p className="hint">Sotuvchi va kuryer: do‘kon egasi yuborgan havolani oching, parol bilan kiring va “Telegramni ulash”ni bosing.</p>
    </div>
  );
  if (view === 'tanla') return (
    <div className="card auth-card col g-3">
      <h1 className="auth-title">Qaysi panelni ochamiz?</h1>
      {list.map((a) => (
        <button key={a.id} type="button" className="tg-pick" disabled={busy} onClick={() => open(a)}>
          <TIcon name={ICON[a.kind]} size={24} sw={2} /><span><strong>{NAME[a.kind]}</strong>{a.store && a.kind !== 'super' ? <small data-raw="">{a.store}</small> : null}</span>
        </button>
      ))}
    </div>
  );
  return (
    <form className="card auth-card col g-4" onSubmit={submit} noValidate>
      <div className="col g-1">
        <h1 className="auth-title">Do‘kon ochish</h1>
        <p className="hint">Parol o‘ylab topish shart emas: sayt o‘zi yaratib beradi.</p>
      </div>
      <div><label className="field-label" htmlFor="tg-name">Ism va familiyangiz</label><input id="tg-name" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="Ism Familiya" autoComplete="name" /></div>
      {sure ? (
        <div className="tg-phone"><TIcon name="circle-check" size={24} sw={2} /><div><strong className="tabular">{phone}</strong><span>Raqamni Telegram tasdiqladi</span></div></div>
      ) : hand ? (
        <div><label className="field-label" htmlFor="tg-phone">Telefon raqamingiz</label><PhoneInput id="tg-phone" value={phone} onChange={setPhone} /></div>
      ) : null}
      {err && <p className="field-err" role="alert">{err}</p>}
      {sure || hand ? <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? <span className="spinner" /> : 'Davom etish'}</button> : (
        <>
          <button type="button" className="btn btn-telegram btn-lg" disabled={busy} onClick={askPhone}>{busy ? <span className="spinner" /> : <><TIcon name="phone" size={20} sw={2} /><span>Raqamimni yuborish</span></>}</button>
          <button type="button" className="btn btn-outline" disabled={busy} onClick={() => setHand(true)}>Raqamni qo‘lda yozaman</button>
        </>
      )}
    </form>
  );
}
