'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useApp } from '@/lib/app';
import { supabase, errText, supabaseConfigured } from '@/lib/supabase';
import { normalizePhone, siteUrl } from '@/lib/format';
import { uploadAvatar } from '@/lib/upload';
import { AddressFields } from '@/components/AddressFields';
import { Loader } from '@/components/ui';
import { IconUser, TIcon } from '@/components/Icons';
import { preloadTelegram, telegramConfigured, telegramLogin } from '@/lib/telegram';
import Link from 'next/link';

const STEPS = ['Ismingiz', 'Telefon raqamingiz', 'Viloyat va tuman', 'MFY (mahalla)', 'Hisob yaratish', 'Profil rasmi'];

function LoginInner() {
  const router = useRouter();
  const next = useSearchParams().get('next') || '/';
  const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/';
  const { session, toast, ready, location, refreshProfile } = useApp();
  const [mode, setMode] = useState<'in' | 'up'>('in');
  // Birinchi ekran — "Xush kelibsiz" (mehmon / Telegram / buyurtmalar / sotuvchi). Panelga kirish uchun kelgan bo'lsa — darhol email formasi
  const staffNext = /^\/(seller|courier|admin|panel)/.test(safeNext);
  const [view, setView] = useState<'welcome' | 'email'>(staffNext ? 'email' : 'welcome');
  const [tgBusy, setTgBusy] = useState(false);
  useEffect(() => { preloadTelegram().catch(() => { /* tugma bosilganda xabar beriladi */ }); }, []);

  const asGuest = () => {
    try { localStorage.setItem('yetkaz_guest', '1'); } catch { /* */ }
    toast('Mehmon sifatida davom etyapsiz');
    router.replace(safeNext === '/login/' ? '/' : safeNext);
  };

  const viaTelegram = async () => {
    setErr(''); setInfo('');
    if (!telegramConfigured) { setErr('Telegram orqali kirish hali sozlanmagan'); return; }
    setTgBusy(true);
    try {
      const r = await telegramLogin();
      if (r === 'ok') { await refreshProfile(); toast('Telegram orqali kirdingiz'); router.replace(safeNext); }
    } catch (e) { setErr(errText(e)); }
    setTgBusy(false);
  };

  // Kirish
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  // Ro'yxatdan o'tish
  const [step, setStep] = useState(1);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('+998 ');
  const [addr, setAddr] = useState({ regionId: location.regionId, district: location.city, mfy: location.mfy || '' });
  const [newUserId, setNewUserId] = useState<string | null>(null);
  const [noSession, setNoSession] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);

  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');

  // Allaqachon kirgan bo'lsa (ro'yxatdan o'tishning rasm bosqichidan tashqari) qaytaramiz
  useEffect(() => { if (ready && session && !(mode === 'up' && step === 6)) router.replace(safeNext); }, [ready, session, router, safeNext, mode, step]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  const signIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setInfo('');
    if (!supabaseConfigured) { setErr('Supabase sozlanmagan (.env.local faylini to‘ldiring)'); return; }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setErr('Email noto‘g‘ri'); return; }
    if (password.length < 6) { setErr('Parol kamida 6 ta belgi'); return; }
    setBusy(true);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    toast('Xush kelibsiz!');
    router.replace(safeNext);
  };

  const reset = async () => {
    setErr(''); setInfo('');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setErr('Avval emailingizni yozing'); return; }
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: siteUrl() + '/profile/' });
    if (error) setErr(errText(error)); else setInfo('Parolni tiklash havolasi emailingizga yuborildi.');
  };

  const validate = (): string => {
    if (step === 1 && name.trim().length < 2) return 'Ism va familiyangizni yozing';
    if (step === 2 && !normalizePhone(phone)) return 'Telefon +998 90 123 45 67 ko‘rinishida bo‘lsin';
    if (step === 3 && !addr.district) return 'Tuman yoki shaharni tanlang';
    if (step === 4 && addr.mfy.trim().length < 2) return 'MFY nomini tanlang yoki yozing';
    return '';
  };

  const createAccount = async () => {
    if (!supabaseConfigured) { setErr('Supabase sozlanmagan (.env.local faylini to‘ldiring)'); return; }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) { setErr('Email noto‘g‘ri'); return; }
    if (password.length < 6) { setErr('Parol kamida 6 ta belgi'); return; }
    setBusy(true);
    const { data, error } = await supabase.auth.signUp({
      email: email.trim(), password,
      options: {
        emailRedirectTo: siteUrl() + safeNext,
        data: { full_name: name.trim(), phone: normalizePhone(phone), home_region: addr.regionId, home_district: addr.district, home_mfy: addr.mfy.trim() },
      },
    });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    setNewUserId(data.user?.id || null);
    setNoSession(!data.session);
    setStep(6);
  };

  const finish = async (withPhoto: boolean) => {
    setErr('');
    if (withPhoto && file && newUserId && !noSession) {
      setBusy(true);
      try { await uploadAvatar(newUserId, file); await refreshProfile(); toast('Rasm saqlandi'); }
      catch (e) { setBusy(false); setErr(errText(e)); return; }
      setBusy(false);
    }
    if (noSession) {
      setInfo('Emailingizga tasdiqlash havolasi yuborildi. Havolani bosing, so‘ng “Kirish” orqali kiring. Rasmni keyin Profil sahifasida qo‘yasiz.');
      setMode('in');
      return;
    }
    toast('Ro‘yxatdan o‘tdingiz!');
    router.replace(safeNext);
  };

  const onNext = (e: React.FormEvent) => {
    e.preventDefault();
    setErr('');
    if (step === 5) { createAccount(); return; }
    const v = validate();
    if (v) { setErr(v); return; }
    setStep((s) => s + 1);
  };

  if (view === 'welcome') {
    return (
      <div className="card auth-card welcome col g-3">
        <span className="welcome-ic" aria-hidden="true"><TIcon name="device-mobile-message" size={28} sw={1.8} /></span>
        <div className="col g-1" style={{ textAlign: 'center' }}>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Xush kelibsiz!</h1>
          <p style={{ fontSize: 13.5, color: 'var(--muted)', lineHeight: 1.5 }}>Buyurtma berish uchun ro‘yxatdan o‘tish shart emas. Ismingiz va telefoningizni buyurtma paytida yozasiz.</p>
        </div>
        <button type="button" className="btn btn-primary btn-lg" onClick={asGuest}>Mehmon sifatida buyurtma berish</button>
        <button type="button" className="btn btn-lg btn-telegram" onClick={viaTelegram} disabled={tgBusy}>
          <TIcon name="brand-telegram" size={19} sw={2} />{tgBusy ? 'Telegram kutilmoqda...' : 'Telegram orqali kirish'}
        </button>
        <Link href="/orders/" className="btn btn-outline btn-lg">Buyurtmalarimni ko‘rish</Link>
        {err && <div className="notice red">{err}</div>}
        <button type="button" className="link-seller" onClick={() => { setErr(''); setView('email'); }}>
          <TIcon name="building-store" size={16} sw={2} />Sotuvchi sifatida kirish
        </button>
      </div>
    );
  }

  return (
    <div className="card auth-card col g-4">
      <button type="button" className="back-link" onClick={() => { setErr(''); setInfo(''); setView('welcome'); }}>
        <TIcon name="chevron-left" size={17} sw={2.2} />Orqaga
      </button>
      <div className="col g-1" style={{ textAlign: 'center' }}>
        <h1 style={{ fontSize: 22, fontWeight: 800 }}>{mode === 'in' ? 'Tizimga kirish' : 'Ro‘yxatdan o‘tish'}</h1>
        <p style={{ fontSize: 13, color: 'var(--muted)' }}>Kafe egalari, xodimlar va email bilan ro‘yxatdan o‘tganlar uchun.</p>
      </div>
      <div className="tab-row">
        <button type="button" className={mode === 'in' ? 'active' : ''} onClick={() => { setMode('in'); setErr(''); }}>Kirish</button>
        <button type="button" className={mode === 'up' ? 'active' : ''} onClick={() => { setMode('up'); setErr(''); setInfo(''); }}>Ro‘yxatdan o‘tish</button>
      </div>

      {mode === 'in' ? (
        <form className="col g-3" onSubmit={signIn}>
          <div><label className="field-label">Email</label><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
          <div><label className="field-label">Parol</label><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" /></div>
          {err && <div className="notice red">{err}</div>}
          {info && <div className="notice green">{info}</div>}
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Kuting...' : 'Kirish'}</button>
          <button type="button" onClick={reset} style={{ fontSize: 12.5, color: 'var(--green)', fontWeight: 700 }}>Parolni unutdingizmi?</button>
        </form>
      ) : (
        <form className="col g-3" onSubmit={onNext}>
          <div className="between" style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--muted)' }}>
            <span>{step}/6 • {STEPS[step - 1]}</span>
            <span className="tabular" style={{ color: 'var(--green)' }}>{Math.round((step / 6) * 100)}%</span>
          </div>
          <div className="bar-track"><div className="bar-fill" style={{ width: Math.round((step / 6) * 100) + '%' }} /></div>

          {step === 1 && <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ism Familiya" autoComplete="name" autoFocus />}
          {step === 2 && <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" autoFocus />}
          {step === 3 && <AddressFields stacked show={['region', 'district']} regionId={addr.regionId} district={addr.district} mfy={addr.mfy} onChange={(v) => setAddr({ regionId: v.regionId, district: v.district, mfy: v.mfy })} />}
          {step === 4 && <AddressFields show={['mfy']} regionId={addr.regionId} district={addr.district} mfy={addr.mfy} onChange={(v) => setAddr({ ...addr, mfy: v.mfy })} />}
          {step === 5 && (
            <>
              <div><label className="field-label">Email</label><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" autoFocus /></div>
              <div><label className="field-label">Parol (kamida 6 belgi)</label><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></div>
            </>
          )}
          {step === 6 && (
            <div className="col g-3" style={{ alignItems: 'center' }}>
              <div style={{ width: 104, height: 104, borderRadius: '50%', overflow: 'hidden', background: 'var(--green-soft)', color: 'var(--green)', display: 'flex', alignItems: 'center', justifyContent: 'center', border: '3px solid var(--green-border)' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {preview ? <img src={preview} alt="Profil rasmi" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <IconUser size={44} sw={1.6} />}
              </div>
              {noSession ? (
                <div className="notice">Hisob yaratildi. Emailingizni tasdiqlagach kirib, rasmni Profil sahifasida qo‘yasiz.</div>
              ) : (
                <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}>
                  Rasm tanlash
                  <input type="file" accept="image/*" hidden onChange={(e) => {
                    const f = e.target.files?.[0]; if (!f) return;
                    if (!f.type.startsWith('image/')) { setErr('Faqat rasm fayli'); return; }
                    if (f.size > 3 * 1024 * 1024) { setErr('Rasm 3 MB dan oshmasin'); return; }
                    setErr(''); setFile(f); setPreview(URL.createObjectURL(f));
                  }} />
                </label>
              )}
            </div>
          )}

          {err && <div className="notice red">{err}</div>}
          {info && <div className="notice green">{info}</div>}

          {step < 6 ? (
            <div className="grid-2">
              {step > 1 ? <button type="button" className="btn btn-outline" onClick={() => { setErr(''); setStep(step - 1); }}>Orqaga</button> : <span />}
              <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Kuting...' : step === 5 ? 'Hisob yaratish' : 'Keyingi'}</button>
            </div>
          ) : (
            <div className="grid-2">
              <button type="button" className="btn btn-outline" disabled={busy} onClick={() => finish(false)}>O‘tkazib yuborish</button>
              <button type="button" className="btn btn-primary" disabled={busy || (!file && !noSession)} onClick={() => finish(true)}>{busy ? 'Saqlanmoqda...' : noSession ? 'Tushunarli' : 'Saqlash'}</button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={<Loader />}><LoginInner /></Suspense>;
}
