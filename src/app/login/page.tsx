'use client';

import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useApp } from '@/lib/app';
import { supabase, errText, supabaseConfigured } from '@/lib/supabase';
import { normalizePhone, siteUrl } from '@/lib/format';
import { Loader } from '@/components/ui';
import { TIcon } from '@/components/Icons';
import { NewPassword, PasswordInput, passwordError } from '@/components/Password';
import { ownerKey, type OwnerKey } from '@/components/OwnerFlow';
import { InviteField, cleanCode, type InviteInfo } from '@/components/Invite';
import { panelPath } from '@/components/panel/PanelShell';
import { preloadTelegram, telegramConfigured, telegramLogin } from '@/lib/telegram';

/** Kim bo'lib ro'yxatdan o'tadi — keyingi qadam shunga qarab ochiladi */
type Kind = 'customer' | 'owner' | 'courier' | 'staff';
const KINDS: { key: Kind; label: string; hint: string; icon: string }[] = [
  { key: 'customer', label: 'Mijoz', hint: 'Ovqat buyurtma qilaman', icon: 'shopping-cart' },
  { key: 'owner', label: 'Kafe egasi', hint: 'Kafemni ulayman', icon: 'building-store' },
  { key: 'courier', label: 'Kuryer', hint: 'Yetkazib beraman', icon: 'motorbike' },
  { key: 'staff', label: 'Kafe xodimi', hint: 'Taklif kodim bor', icon: 'users' },
];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') || '/';
  const safeNext = /^\/(?!\/|\\)/.test(next) && !next.startsWith('/login') ? next : '/';
  const invite = cleanCode(params.get('taklif') || '');
  const { session, profile, toast, ready, location, refreshProfile, setCourierOpen } = useApp();

  const forOwner = safeNext.startsWith('/pricing');
  const [mode, setMode] = useState<'in' | 'up'>(invite || forOwner ? 'up' : 'in');
  const [kind, setKind] = useState<Kind>(invite ? 'staff' : forOwner ? 'owner' : 'customer');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+998 ');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [code, setCode] = useState(invite);
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [tgBusy, setTgBusy] = useState(false);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [mine, setMine] = useState<OwnerKey | null>(null); // shu telefondan yuborilgan, paroli hali qo'yilmagan ariza
  useEffect(() => { setMine(ownerKey.get()); }, []);
  const own = useRef(false); // ro'yxatdan o'tish yo'nalishni o'zi hal qiladi

  useEffect(() => { preloadTelegram().catch(() => { /* tugma bosilganda xabar beriladi */ }); }, []);

  // Kirgan odam: taklif bo'lsa — Profilga, ishchi bo'lsa — o'z paneliga, mijoz bo'lsa — kelgan joyiga
  useEffect(() => {
    if (!ready || !session || own.current) return;
    const go = (path: string) => router.replace(path);
    if (invite) { go('/profile/?taklif=' + invite); return; }
    if (safeNext !== '/') { go(safeNext); return; }
    if (profile) { go(profile.role === 'customer' ? '/' : panelPath(profile.role)); return; }
    const t = setTimeout(() => go('/'), 5000); // profil yuklanmasa ham shu sahifada qolib ketmasin
    return () => clearTimeout(t);
  }, [ready, session, profile, invite, safeNext, router]);

  const fail = (m: string) => { setErr(m); setBusy(false); return false; };

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setNote('');
    if (!supabaseConfigured) { fail('Supabase sozlanmagan (.env.local faylini to‘ldiring)'); return; }
    if (!EMAIL.test(email.trim())) { fail('Emailni to‘g‘ri yozing'); return; }
    if (!password) { fail('Parolni yozing'); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    if (error) { fail(errText(error)); return; }
    setBusy(false);
    toast('Xush kelibsiz!');
  };

  const openMine = async () => {
    if (!mine) return;
    setErr(''); setBusy(true); own.current = true;
    const { error } = await supabase.auth.signInWithPassword({ email: mine.email, password: mine.key });
    setBusy(false);
    if (error) {
      own.current = false;
      if (/invalid login/i.test(error.message || '')) { ownerKey.clear(); setMine(null); setEmail(mine.email); setErr('Bu hisobga parol qo‘yilgan. Email va parolingiz bilan kiring'); } else setErr(errText(error));
      return;
    }
    router.replace('/panel/');
  };

  const reset = async () => {
    setErr(''); setNote('');
    if (!EMAIL.test(email.trim())) { setErr('Avval emailingizni yozing — parolni tiklash havolasi shunga boradi'); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: siteUrl() + '/profile/' });
    if (error) setErr(errText(error)); else setNote('Parolni tiklash havolasi emailingizga yuborildi.');
  };

  const signUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setNote('');
    if (!supabaseConfigured) { fail('Supabase sozlanmagan (.env.local faylini to‘ldiring)'); return; }
    if (kind === 'staff' && !info) { fail('Kafe egasi bergan 8 belgili taklif kodini yozing'); return; }
    if (name.trim().length < 5 || !/\s/.test(name.trim())) { fail('Ism va familiyangizni to‘liq yozing'); return; }
    const ph = normalizePhone(phone);
    if (!ph) { fail('Telefon +998 90 123 45 67 ko‘rinishida bo‘lsin'); return; }
    if (!EMAIL.test(email.trim())) { fail('Emailni to‘g‘ri yozing'); return; }
    if (kind !== 'owner') { const pe = passwordError(p1, p2); if (pe) { fail(pe); return; } }
    // Kafe egasi parolni tarif tasdiqlangach qo'yadi — ungacha tasodifiy kalit
    const secret = kind === 'owner' ? ownerKey.fresh() : p1;
    setBusy(true); own.current = true;
    const after = kind === 'owner' ? (forOwner ? safeNext : '/pricing/?ulanish=TRIAL') : safeNext;
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(), password: secret,
      options: {
        emailRedirectTo: siteUrl() + (kind === 'staff' ? '/profile/?taklif=' + code : after),
        data: { full_name: name.trim(), phone: ph, home_region: location.regionId, home_district: location.city, home_mfy: location.mfy || '', ...(kind === 'owner' ? {} : { own_password: '1' }) },
      },
    });
    if (error) { own.current = false; fail(errText(error)); return; }
    if (kind === 'owner') ownerKey.set({ email: email.trim(), key: secret });
    if (!data.session) {
      // Supabase'da email tasdiqlash yoqilgan bo'lsa
      own.current = false; setBusy(false); setMode('in'); setPassword('');
      setMine(ownerKey.get());
      setNote(kind === 'owner' ? 'Emailingizga havola yuborildi. Uni bosing — kafe arizasi ochiladi.' : 'Hisob yaratildi. Emailingizga kelgan havolani bosing — keyin shu yerda parolingiz bilan kirasiz.');
      return;
    }
    if (kind === 'staff') {
      const { data: role, error: e2 } = await supabase.rpc('accept_invite', { p_code: code });
      await refreshProfile();
      setBusy(false);
      if (e2) { toast(errText(e2), 'error'); router.replace('/profile/?taklif=' + code); return; }
      toast('Ro‘yxatdan o‘tdingiz — panelingiz ochildi');
      router.replace(role === 'courier' ? '/courier/' : '/seller/');
      return;
    }
    await refreshProfile();
    setBusy(false);
    toast(kind === 'owner' ? 'Ro‘yxatdan o‘tdingiz — endi kafeni to‘ldiring' : kind === 'courier' ? 'Ro‘yxatdan o‘tdingiz — endi so‘rovnomani to‘ldiring' : 'Ro‘yxatdan o‘tdingiz!');
    router.replace(after);
    if (kind === 'courier') setCourierOpen(true);
  };

  const viaTelegram = async () => {
    setErr(''); setNote(''); setTgBusy(true);
    try {
      if (await telegramLogin() === 'ok') { await refreshProfile(); toast('Telegram orqali kirdingiz'); }
    } catch (e) { setErr(errText(e)); }
    setTgBusy(false);
  };

  const asGuest = () => {
    try { localStorage.setItem('yetkaz_guest', '1'); } catch { /* */ }
    router.replace(/^\/(seller|courier|admin|panel|profile|pricing)/.test(safeNext) ? '/' : safeNext);
  };
  const swap = (m: 'in' | 'up') => { setMode(m); setErr(''); setNote(''); };

  return (
    <div className="card auth-card col g-4">
      <h1 className="auth-title">{mode === 'in' ? 'Hisobingizga kiring' : 'Ro‘yxatdan o‘tish'}</h1>
      <div className="tab-row" role="tablist" aria-label="Kirish yoki ro‘yxatdan o‘tish">
        <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'active' : ''} onClick={() => swap('in')}>Kirish</button>
        <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'active' : ''} onClick={() => swap('up')}>Ro‘yxatdan o‘tish</button>
      </div>

      {mine && (
        <div className="card ow-mine">
          <div><strong>Kafe arizangiz shu telefonda</strong><span>{mine.email}</span></div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={openMine}>Arizamni ochish</button>
        </div>
      )}

      {mode === 'in' ? (
        <form className="col g-3" onSubmit={signIn} noValidate>
          <div><label className="field-label" htmlFor="au-email">Email</label><input id="au-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoCapitalize="none" placeholder="ism@gmail.com" /></div>
          <PasswordInput id="au-pass" label="Parol" value={password} onChange={setPassword} />
          {err && <div className="notice red" role="alert">{err}</div>}
          {note && <div className="notice green" role="status">{note}</div>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Kirilmoqda...' : 'Kirish'}</button>
          <button type="button" className="auth-link" onClick={reset}>Parolni unutdim</button>
          <p className="auth-note">Kafe egasi, menejer, kuryer va mijoz — hamma shu yerdan kiradi. O‘z paneli o‘zi ochiladi.</p>
        </form>
      ) : (
        <form className="col g-3" onSubmit={signUp} noValidate>
          <div role="radiogroup" aria-label="Siz kimsiz?">
            <span className="field-label">Siz kimsiz?</span>
            <div className="kind-grid">
              {KINDS.map((k) => (
                <button key={k.key} type="button" role="radio" aria-checked={kind === k.key} className={'kind' + (kind === k.key ? ' on' : '')} onClick={() => { setKind(k.key); setErr(''); }}>
                  <TIcon name={k.icon} size={19} sw={1.9} /><span><strong>{k.label}</strong><small>{k.hint}</small></span>
                </button>
              ))}
            </div>
          </div>
          {kind === 'staff' && <InviteField code={code} onCode={setCode} onInfo={setInfo} />}
          <div><label className="field-label" htmlFor="au-name">Ism va familiya</label><input id="au-name" className="input" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} autoComplete="name" placeholder="Masalan: Botir Aliyev" /></div>
          <div><label className="field-label" htmlFor="au-phone">Telefon</label><input id="au-phone" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" /></div>
          <div><label className="field-label" htmlFor="au-email">Email</label><input id="au-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" autoCapitalize="none" placeholder="ism@gmail.com" /></div>
          {kind === 'owner'
            ? <p className="notice green">Parol hozir kerak emas. Ariza yuborasiz → tarif tasdiqlanadi → parolni o‘zingiz qo‘yasiz va panel ochiladi.</p>
            : <NewPassword id="au-new" p1={p1} p2={p2} onP1={setP1} onP2={setP2} />}
          {err && <div className="notice red" role="alert">{err}</div>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Yaratilmoqda...' : kind === 'owner' ? 'Davom etish — kafeni to‘ldirish' : kind === 'courier' ? 'Davom etish — so‘rovnoma' : kind === 'staff' ? 'Panelni ochish' : 'Ro‘yxatdan o‘tish'}</button>
        </form>
      )}

      <div className="auth-alt">
        {telegramConfigured && (
          <button type="button" className="btn btn-telegram" onClick={viaTelegram} disabled={tgBusy}>
            <TIcon name="brand-telegram" size={18} sw={2} />{tgBusy ? 'Telegram kutilmoqda...' : 'Telegram orqali kirish'}
          </button>
        )}
        <button type="button" className="btn btn-outline" onClick={asGuest}>Ro‘yxatdan o‘tmasdan buyurtma berish</button>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={<Loader />}><LoginInner /></Suspense>;
}
