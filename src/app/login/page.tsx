'use client';

import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useApp } from '@/lib/app';
import { supabase, errText, supabaseConfigured } from '@/lib/supabase';
import { normalizePhone, siteUrl } from '@/lib/format';
import { Loader } from '@/components/ui';
import { NewPassword, PasswordInput, passwordError } from '@/components/Password';
import { ownerKey, type OwnerKey } from '@/components/OwnerFlow';
import { InviteField, cleanCode, type InviteInfo } from '@/components/Invite';
import { panelPath } from '@/components/panel/PanelShell';
import { courierToken } from '@/components/CourierJoin';

/**
 * Bu sahifa faqat kafe tomoni uchun. Mijoz hisob ochmaydi va email yozmaydi — to'g'ridan-to'g'ri buyurtma beradi.
 * 'owner'   — kafe egasi (ochiq ro'yxatdan o'tish)
 * 'staff'   — menejer/kuryer, faqat kafe egasi bergan kod bilan (server tekshiradi)
 * 'courier' — admin arizasini qabul qilgan kuryer, faqat o'sha ariza yuborilgan telefonda (server tekshiradi)
 */
type Kind = 'owner' | 'staff' | 'courier';
type Field = 'code' | 'name' | 'phone' | 'email' | 'p1' | 'p2' | 'pass';
const FIELD_ID: Record<Field, string> = { code: 'inv-code', name: 'au-name', phone: 'au-phone', email: 'au-email', p1: 'au-new-1', p2: 'au-new-2', pass: 'au-pass' };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') || '/';
  const safeNext = /^\/(?!\/|\\)/.test(next) && !next.startsWith('/login') ? next : '/';
  const invite = cleanCode(params.get('taklif') || '');
  const { session, profile, toast, ready, location, refreshProfile } = useApp();

  const forOwner = safeNext.startsWith('/pricing');
  const [mode, setMode] = useState<'in' | 'up'>(invite || forOwner || params.get('kuryer') ? 'up' : 'in');
  const [kind, setKind] = useState<Kind>(invite ? 'staff' : params.get('kuryer') ? 'courier' : 'owner');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+998 ');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [code, setCode] = useState(invite);
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(params.get('havola') === 'eski' ? 'Havola eskirgan yoki ishlatib bo‘lingan. Emailingizni yozib, “Parolni unutdim”ni qayta bosing' : '');
  const [bad, setBad] = useState<{ f: Field; m: string } | null>(null); // xato aynan qaysi katakda
  const [note, setNote] = useState('');
  const [mine, setMine] = useState<OwnerKey | null>(null); // shu telefondan yuborilgan, paroli hali qo'yilmagan ariza
  useEffect(() => { setMine(ownerKey.get()); if (!courierToken.get()) setKind((k) => (k === 'courier' ? 'owner' : k)); }, []);
  const own = useRef(false); // ro'yxatdan o'tish yo'nalishni o'zi hal qiladi

  // Kirgan odam: taklif bo'lsa — Profilga, qolganlar — o'z paneliga (kafesi tasdiqlanmagan egasiga ariza holati chiqadi)
  useEffect(() => {
    if (!ready || !session || own.current) return;
    const go = (path: string) => router.replace(path);
    if (invite) { go('/profile/?taklif=' + invite); return; }
    if (safeNext !== '/') { go(safeNext); return; }
    if (profile) { go(panelPath(profile.role)); return; }
    const t = setTimeout(() => go('/panel/'), 5000); // profil yuklanmasa ham shu sahifada qolib ketmasin
    return () => clearTimeout(t);
  }, [ready, session, profile, invite, safeNext, router]);

  /** Xato katak tagida chiqadi va o'sha katakka o'tkazadi */
  const wrong = (f: Field, m: string) => {
    setBad({ f, m }); setErr(''); setBusy(false);
    const el = document.getElementById(FIELD_ID[f]);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' }); el?.focus({ preventScroll: true });
  };
  const ok = (f: Field) => { if (bad?.f === f) setBad(null); };
  const note1 = (f: Field) => (bad?.f === f ? <span className="field-err" role="alert">{bad.m}</span> : null);
  const cls = (f: Field) => 'input' + (bad?.f === f ? ' bad' : '');
  const fail = (m: string) => { setErr(m); setBusy(false); return false; };

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setNote(''); setBad(null);
    if (!supabaseConfigured) { fail('Supabase sozlanmagan (.env.local faylini to‘ldiring)'); return; }
    if (!EMAIL.test(email.trim())) { wrong('email', 'Emailni to‘g‘ri yozing: ism@gmail.com'); return; }
    if (!password) { wrong('pass', 'Parolni yozing'); return; }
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
    setErr(''); setNote(''); setBad(null);
    if (!EMAIL.test(email.trim())) { wrong('email', 'Emailingizni yozing — tiklash havolasi shunga boradi'); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: siteUrl() + '/profile/?parol=1' });
    if (error) setErr(errText(error)); else setNote('Parolni tiklash havolasi emailingizga yuborildi.');
  };

  const signUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setNote(''); setBad(null);
    if (!supabaseConfigured) { fail('Supabase sozlanmagan (.env.local faylini to‘ldiring)'); return; }
    if (kind === 'staff' && !info) { wrong('code', 'Kafe egasi bergan 8 belgili kodni yozing'); return; }
    if (name.trim().length < 5 || !/\s/.test(name.trim())) { wrong('name', name.trim() ? 'Familiyangizni ham yozing' : 'Ism va familiyangizni yozing'); return; }
    const ph = normalizePhone(phone);
    if (!ph) { wrong('phone', 'Raqamni to‘liq yozing: +998 90 123 45 67'); return; }
    if (!EMAIL.test(email.trim())) { wrong('email', 'Emailni to‘g‘ri yozing: ism@gmail.com'); return; }
    if (kind !== 'owner') { const pe = passwordError(p1, p2); if (pe) { wrong(pe === 'Parollar bir xil emas' ? 'p2' : 'p1', pe); return; } }
    // Kafe egasi parolni tarif tasdiqlangach qo'yadi — ungacha tasodifiy kalit
    const secret = kind === 'owner' ? ownerKey.fresh() : p1;
    setBusy(true); own.current = true;
    const after = kind === 'owner' ? (forOwner ? safeNext : '/pricing/?ulanish=TRIAL') : '/panel/';
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(), password: secret,
      options: {
        emailRedirectTo: siteUrl() + (kind === 'staff' ? '/profile/?taklif=' + code : after),
        data: { full_name: name.trim(), phone: ph, home_region: location.regionId, home_district: location.city, home_mfy: location.mfy || '', ...(kind === 'owner' ? {} : { own_password: '1' }) },
      },
    });
    if (error) {
      own.current = false;
      if (/already registered/i.test(error.message || '')) wrong('email', 'Bu email bilan ro‘yxatdan o‘tilgan. “Kirish”ni bosing yoki boshqa email yozing'); else fail(errText(error));
      return;
    }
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
    if (kind === 'courier') {
      const { error: e3 } = await supabase.rpc('claim_courier', { p_token: courierToken.get() });
      await refreshProfile();
      setBusy(false);
      if (e3) { toast(errText(e3), 'error'); router.replace('/panel/'); return; }
      courierToken.clear();
      toast('Kuryer paneli ochildi');
      router.replace('/courier/');
      return;
    }
    await refreshProfile();
    setBusy(false);
    toast('Endi kafe ma’lumotlarini to‘ldiring');
    router.replace(after);
  };

  const swap = (m: 'in' | 'up') => { setMode(m); setErr(''); setNote(''); setBad(null); if (m === 'up' && kind === 'staff' && !invite) setKind('owner'); };

  return (
    <div className="card auth-card col g-4">
      <h1 className="auth-title">{mode === 'in' ? 'Kafe paneliga kirish' : kind === 'owner' ? 'Kafe ochish' : kind === 'courier' ? 'Kuryer hisobini ochish' : 'Jamoaga qo‘shilish'}</h1>
      <div className="tab-row" role="tablist" aria-label="Kirish yoki kafe ochish">
        <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'active' : ''} onClick={() => swap('in')}>Kirish</button>
        <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'active' : ''} onClick={() => swap('up')}>{kind === 'owner' || mode === 'in' ? 'Kafe ochish' : 'Yangi hisob'}</button>
      </div>

      {mine && (
        <div className="card ow-mine">
          <div><strong>Kafe arizangiz shu telefonda</strong><span>{mine.email}</span></div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={openMine}>Arizamni ochish</button>
        </div>
      )}

      {mode === 'in' ? (
        <form className="col g-3" onSubmit={signIn} noValidate>
          <div><label className="field-label" htmlFor="au-email">Email</label><input id="au-email" className={cls('email')} type="email" value={email} onChange={(e) => { setEmail(e.target.value); ok('email'); }} autoComplete="username" autoCapitalize="none" placeholder="ism@gmail.com" />{note1('email')}</div>
          <PasswordInput id="au-pass" label="Parol" value={password} onChange={(v) => { setPassword(v); ok('pass'); }} error={bad?.f === 'pass' ? bad.m : ''} />
          {err && <div className="notice red" role="alert">{err}</div>}
          {note && <div className="notice green" role="status">{note}</div>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Kirilmoqda...' : 'Kirish'}</button>
          <button type="button" className="auth-link" onClick={reset}>Parolni unutdim</button>
          <p className="auth-note">Kafe egasi, menejer va kuryer shu yerdan kiradi. O‘z paneli o‘zi ochiladi.</p>
        </form>
      ) : (
        <form className="col g-3" onSubmit={signUp} noValidate>
          {kind === 'staff' ? (
            <>
              <InviteField code={code} onCode={(c) => { setCode(c); ok('code'); }} onInfo={setInfo} />
              {note1('code')}
            </>
          ) : kind === 'courier' ? <p className="notice green">Arizangiz qabul qilingan. Hisob oching — kuryer paneli darhol ochiladi.</p> : null}
          {(kind !== 'staff' || info) && (
          <>
          <div><label className="field-label" htmlFor="au-name">Ism va familiya</label><input id="au-name" className={cls('name')} value={name} maxLength={80} onChange={(e) => { setName(e.target.value); ok('name'); }} autoComplete="name" placeholder="Masalan: Botir Aliyev" />{note1('name')}</div>
          <div><label className="field-label" htmlFor="au-phone">Telefon</label><input id="au-phone" className={cls('phone')} value={phone} onChange={(e) => { setPhone(e.target.value); ok('phone'); }} inputMode="tel" autoComplete="tel" />{note1('phone')}</div>
          <div><label className="field-label" htmlFor="au-email">Email</label><input id="au-email" className={cls('email')} type="email" value={email} onChange={(e) => { setEmail(e.target.value); ok('email'); }} autoComplete="username" autoCapitalize="none" placeholder="ism@gmail.com" />{note1('email')}</div>
          {kind === 'owner'
            ? <p className="notice green">Parol hozir kerak emas. Ariza yuborasiz → tarif tasdiqlanadi → parol qo‘yasiz va panel ochiladi.</p>
            : <NewPassword id="au-new" p1={p1} p2={p2} onP1={(v) => { setP1(v); ok('p1'); }} onP2={(v) => { setP2(v); ok('p2'); }} e1={bad?.f === 'p1' ? bad.m : ''} e2={bad?.f === 'p2' ? bad.m : ''} />}
          {err && <div className="notice red" role="alert">{err}</div>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Yaratilmoqda...' : kind === 'owner' ? 'Davom etish — kafeni to‘ldirish' : 'Panelni ochish'}</button>
          </>
          )}
          {kind !== 'courier' && <button type="button" className="auth-link soft" onClick={() => { setKind(kind === 'staff' ? 'owner' : 'staff'); setErr(''); setBad(null); }}>{kind === 'staff' ? 'Kodim yo‘q — o‘z kafemni ochaman' : 'Kafe egasi sizga kod berdimi? Kodni kiriting'}</button>}
        </form>
      )}

      <div className="auth-alt">
        <p className="auth-note">Ovqat buyurtma qilish uchun hisob ham, email ham kerak emas.</p>
        <Link href="/" className="btn btn-outline">Buyurtma berish</Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={<Loader />}><LoginInner /></Suspense>;
}
