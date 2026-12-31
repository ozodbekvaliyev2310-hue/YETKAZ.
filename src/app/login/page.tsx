'use client';

import { tj } from '@/lib/i18n';
import Link from 'next/link';
import { Suspense, useEffect, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { armSound } from '@/lib/sound';
import { useApp } from '@/lib/app';
import { supabase, errText, supabaseConfigured } from '@/lib/supabase';
import { normalizePhone, phoneEmail, prettyPhone } from '@/lib/format';
import { isWrong, signInPass, triesOf } from '@/lib/sign-in';
import { takeDraft, writeDraft } from '@/lib/resume';
import { PhoneInput } from '@/components/PhoneInput';
import { Loader } from '@/components/ui';
import { NewPassword, PasswordInput, passwordError } from '@/components/Password';
import { ownerKey, type OwnerKey } from '@/components/OwnerFlow';
import { InviteField, cleanCode, type InviteInfo } from '@/components/Invite';
import { makePassword } from '@/lib/pass-pack';
import { doorPath, lastPanel, panelInfo, type LastPanel } from '@/lib/panels';
import { panelPath } from '@/components/panel/PanelShell';
import { WorkerDoor } from '@/components/WorkerDoor';
import { GuideVideo } from '@/components/GuideVideo';
import { courierToken } from '@/components/CourierJoin';

/**
 * Bu sahifa faqat do‘kon tomoni uchun: telefon raqami va parol (email yo'q). Mijoz hisob ochmaydi — to'g'ridan-to'g'ri buyurtma beradi.
 * 'owner'   — do‘kon egasi: parol so'ralmaydi, sayt yaratadi (lib/pass-pack.ts)
 * 'staff'   — menejer/kuryer, faqat do‘kon egasi bergan kod bilan (server tekshiradi)
 * 'courier' — admin arizasini qabul qilgan kuryer, faqat o'sha ariza yuborilgan telefonda (server tekshiradi)
 */
type Kind = 'owner' | 'staff' | 'courier';
type Field = 'code' | 'name' | 'phone' | 'p1' | 'p2' | 'pass';
const FIELD_ID: Record<Field, string> = { code: 'inv-code', name: 'au-name', phone: 'au-phone', p1: 'au-new-1', p2: 'au-new-2', pass: 'au-pass' };

function LoginInner() {
  const router = useRouter();
  const params = useSearchParams();
  const next = params.get('next') || '/';
  const safeNext = /^\/(?!\/|\\)/.test(next) && !next.startsWith('/login') ? next : '/';
  const invite = cleanCode(params.get('taklif') || '');
  const { session, profile, toast, ready, location, refreshProfile } = useApp();

  const [back] = useState(() => (invite ? null : takeDraft<{ mode: 'in' | 'up'; kind: Kind; name: string; phone: string }>('kirish'))); // parol saqlanmaydi
  const forOwner = safeNext.startsWith('/pricing');
  const [mode, setMode] = useState<'in' | 'up'>(invite || forOwner || params.get('kuryer') ? 'up' : /^\/(seller|courier|admin|panel|tg)/.test(safeNext) ? 'in' : back?.mode || 'in'); // panel so'ragan odamga darrov “Kirish”
  const [kind, setKind] = useState<Kind>(invite ? 'staff' : params.get('kuryer') ? 'courier' : back?.kind || 'owner');
  const [name, setName] = useState(back?.name || '');
  const [phone, setPhone] = useState(back?.phone || '+998 ');
  useEffect(() => { armSound(); }, []); // kirish bosilishi bilan buyurtma ovozi tayyor turadi
  useEffect(() => { writeDraft('kirish', { mode, kind, name, phone }); }, [mode, kind, name, phone]);
  const [forgot, setForgot] = useState(false);
  const [password, setPassword] = useState('');
  const [p1, setP1] = useState('');
  const [p2, setP2] = useState('');
  const [code, setCode] = useState(invite);
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [bad, setBad] = useState<{ f: Field; m: string } | null>(null); // xato aynan qaysi katakda
  const [mine, setMine] = useState<OwnerKey | null>(null); // shu telefondan yuborilgan, paroli hali qo'yilmagan ariza
  useEffect(() => { setMine(ownerKey.get()); if (!courierToken.get()) setKind((k) => (k === 'courier' ? 'owner' : k)); }, []);
  const [last, setLast] = useState<LastPanel | null>(null);
  useEffect(() => { setLast(lastPanel.get()); }, []);
  const own = useRef(false); // ro'yxatdan o'tish yo'nalishni o'zi hal qiladi

  // Kirgan odam: taklif bo'lsa — Profilga, qolganlar — o'z paneliga (do‘koni tasdiqlanmagan egasiga ariza holati chiqadi)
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
    setErr(''); setBad(null);
    if (!supabaseConfigured) { fail('Supabase sozlanmagan (.env.local faylini to‘ldiring)'); return; }
    if (!normalizePhone(phone)) { wrong('phone', 'Raqamni to‘liq yozing: +998 70 888 88 88'); return; }
    if (!password) { wrong('pass', 'Parolni yozing'); return; }
    setBusy(true);
    const email = phoneEmail(phone);
    const { error, note } = await signInPass(email, password);
    if (error) {
      if (isWrong(error) && triesOf(email) >= 2) setForgot(true); // yordam o'zi ochiladi
      fail(note || errText(error)); return;
    }
    setBusy(false);
    toast('Xush kelibsiz!');
  };

  const openMine = async () => {
    if (!mine) return;
    setErr(''); setBusy(true); own.current = true;
    const { error } = await supabase.auth.signInWithPassword({ email: phoneEmail(mine.phone), password: mine.key });
    setBusy(false);
    if (error) {
      own.current = false;
      if (/invalid login/i.test(error.message || '')) { ownerKey.clear(); setMine(null); setMode('in'); setPhone(prettyPhone(mine.phone)); setErr('Bu raqamga parol qo‘yilgan. Raqam va parolingiz bilan kiring'); } else setErr(errText(error));
      return;
    }
    router.replace('/panel/');
  };

  const signUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setBad(null);
    if (!supabaseConfigured) { fail('Supabase sozlanmagan (.env.local faylini to‘ldiring)'); return; }
    if (kind === 'staff' && !info) { wrong('code', 'Do‘kon bergan 8 belgili kodni yozing'); return; }
    if (name.trim().length < 5 || !/\s/.test(name.trim())) { wrong('name', name.trim() ? 'Familiyangizni ham yozing' : 'Ism va familiyangizni yozing'); return; }
    const ph = normalizePhone(phone);
    if (!ph) { wrong('phone', 'Raqamni to‘liq yozing: +998 70 888 88 88'); return; }
    const mineNow = ownerKey.get();
    // Do'kon egasidan parol so'ralmaydi: sayt yaratadi va ariza oxirida qolgan parollar bilan birga ko'rsatadi
    const auto = kind === 'owner' ? makePassword() : '';
    if (!auto) { const pe = passwordError(p1, p2); if (pe) { wrong(pe === 'Parollar bir xil emas' ? 'p2' : 'p1', pe); return; } }
    if (auto && mineNow?.phone === ph) { await openMine(); return; } // shu telefonda boshlagan arizasi: hisobi bor, davom etadi
    setBusy(true); own.current = true;
    const after = kind === 'owner' ? (forOwner ? safeNext : '/pricing/?ulanish=TRIAL') : '/panel/';
    const { data, error } = await supabase.auth.signUp({
      email: phoneEmail(ph), password: auto || p1,
      options: {
        data: { full_name: name.trim(), phone: ph, home_region: location.regionId, home_district: location.city, home_mfy: location.mfy || '', own_password: '1' },
      },
    });
    if (error) {
      own.current = false;
      if (/already registered/i.test(error.message || '')) wrong('phone', auto ? 'Bu raqam ro‘yxatdan o‘tgan. Arizani birinchi ochgan brauzeringizda davom eting yoki “Kirish”da “Parolni unutdim”ni bosing' : 'Bu raqam ro‘yxatdan o‘tgan. “Kirish”ni bosing yoki boshqa raqam yozing'); else fail(errText(error));
      return;
    }
    if (auto) ownerKey.set({ phone: ph, key: auto }); else ownerKey.clear();
    if (!data.session) {
      // Supabase'da "Confirm email" yoqiq qolgan — sozlama xatosi (README, 2-bo'lim)
      own.current = false;
      fail('Hisob ochilmadi: server sozlamasi tugallanmagan. Administratorga yozing');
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
    toast('Endi do‘kon ma’lumotlarini to‘ldiring');
    router.replace(after);
  };

  const swap = (m: 'in' | 'up') => { setMode(m); setErr(''); setBad(null); if (m === 'up' && kind === 'staff' && !invite) setKind('owner'); };

  return (
    <div className="card auth-card col g-4">
      <h1 className="auth-title">{mode === 'in' ? 'Do‘kon paneliga kirish' : kind === 'owner' ? 'Do‘kon ochish' : kind === 'courier' ? 'Kuryer hisobini ochish' : 'Jamoaga qo‘shilish'}</h1>
      <div className="tab-row" role="tablist" aria-label="Kirish yoki do‘kon ochish">
        <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'active' : ''} onClick={() => swap('in')}>Kirish</button>
        <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'active' : ''} onClick={() => swap('up')}>{kind === 'owner' || mode === 'in' ? 'Do‘kon ochish' : 'Yangi hisob'}</button>
      </div>

      {mode === 'up' && kind === 'owner' && <GuideVideo />}

      {mine && (
        <div className="card ow-mine">
          <div><strong>Do‘kon arizangiz shu telefonda</strong><span>{prettyPhone(mine.phone)}</span></div>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={openMine}>Arizamni ochish</button>
        </div>
      )}

      {last && mode === 'in' && (
        <div className="card ow-mine">
          <div><strong>{last.name}</strong><span>{tj('{0} paneli', panelInfo(last.panel).title)}</span></div>
          <Link href={doorPath(last.slug, last.panel)} className="btn btn-primary">Kirish</Link>
        </div>
      )}

      {mode === 'in' ? (
        <form className="col g-3" onSubmit={signIn} noValidate>
          <div><label className="field-label" htmlFor="au-phone">Telefon raqami</label><PhoneInput id="au-phone" login value={phone} bad={bad?.f === 'phone'} onChange={(v) => { setPhone(v); ok('phone'); }} />{note1('phone')}</div>
          <PasswordInput id="au-pass" label="Parol" value={password} onChange={(v) => { setPassword(v); ok('pass'); }} error={bad?.f === 'pass' ? bad.m : ''} />
          {err && <div className="notice red" role="alert">{err}</div>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Kirilmoqda...' : 'Kirish'}</button>
          <button type="button" className="auth-link" aria-expanded={forgot} onClick={() => setForgot(!forgot)}>Parolni unutdim</button>
          {forgot && (
            <div className="card col g-2" style={{ padding: 14, boxShadow: 'none' }}>
              <p style={{ fontSize: 13, lineHeight: 1.5 }}>{tj('{0} do‘kon egasiga ayting: “Jamoa” yoki “Parollar” bo‘limida yangi parol beradi.', <strong>Kuryer yoki menejer:</strong>)}</p>
              <p style={{ fontSize: 13, lineHeight: 1.5 }}>{tj('{0} Yordam sahifasidagi “Do‘kon egasiga” bo‘limidan bizga yozing, tekshirib vaqtinchalik parol beramiz.', <strong>Do‘kon egasi:</strong>)}</p>
              <Link className="btn btn-soft" href="/yordam/#kafe">Yordam: do‘kon egasiga</Link>
            </div>
          )}
          <WorkerDoor />
          <p className="auth-note">Raqami bilan ro‘yxatdan o‘tganlar shu yerdan kiradi. Sotuvchi va kuryer paneli do‘kon sahifasidagi “Panel” tugmasida ochiladi.</p>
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
          <div><label className="field-label" htmlFor="au-phone">Telefon raqami</label><PhoneInput id="au-phone" login value={phone} bad={bad?.f === 'phone'} onChange={(v) => { setPhone(v); ok('phone'); }} />{note1('phone')}</div>
          {kind === 'owner' && <p className="notice green">Parol o‘ylab topmaysiz: ariza oxirida sayt parollarni yaratib beradi.</p>}
          {kind !== 'owner' && <NewPassword id="au-new" p1={p1} p2={p2} onP1={(v) => { setP1(v); ok('p1'); }} onP2={(v) => { setP2(v); ok('p2'); }} e1={bad?.f === 'p1' ? bad.m : ''} e2={bad?.f === 'p2' ? bad.m : ''} />}
          {err && <div className="notice red" role="alert">{err}</div>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Yaratilmoqda...' : kind === 'owner' ? 'Davom etish — do‘konni to‘ldirish' : 'Panelni ochish'}</button>
          </>
          )}
          {kind !== 'courier' && <button type="button" className="auth-link soft" onClick={() => { setKind(kind === 'staff' ? 'owner' : 'staff'); setErr(''); setBad(null); }}>{kind === 'staff' ? 'Kodim yo‘q — o‘z do‘konimni ochaman' : 'Do‘kon egasi sizga kod berdimi? Kodni kiriting'}</button>}
        </form>
      )}

      <div className="auth-alt">
        <p className="auth-note">Ovqat buyurtma qilish uchun hisob kerak emas.</p>
        <Link href="/" className="btn btn-outline">Buyurtma berish</Link>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return <Suspense fallback={<Loader />}><LoginInner /></Suspense>;
}
