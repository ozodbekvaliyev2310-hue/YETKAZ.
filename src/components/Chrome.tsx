'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { armSound } from '@/lib/sound';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { fmt, normalizePhone, phoneEmail } from '@/lib/format';
import type { UserLocation } from '@/lib/types';
import { MfyPicker } from './MfyPicker';
import { SaveAs, SavedPick } from './AddressBook';
import { IconArrow, IconCalendar, IconCart, IconGrid, IconHome, IconPin, IconSearch, IconSend, IconUser, TIcon } from './Icons';
import { Modal, ModalHead } from './ui';
import { panelPath } from './panel/PanelShell';
import { NetBanner } from './Net';
import { CourierJoin, CourierModal } from './CourierJoin';
import { NewPassword, PasswordInput, passwordError } from './Password';


const isStaff = (r?: string | null) => !!r && r !== 'customer';

function routeKey(path: string): string {
  if (path === '/' || path === '') return 'home';
  const k = path.replace(/^\//, '').split('/')[0];
  if (k === 'seller' || k === 'courier' || k === 'admin') return 'panel';
  if (k === 'track') return 'orders';
  if (k === 'login') return 'profile';
  return k;
}

/** Admin kirishi mijozga ko'rinmaydi: logoni 3 soniya ichida 5 marta bosganda ochiladi */
const GATE = 'yetkaz:admin-kirish';
let taps: number[] = [];
function logoTap() {
  const now = Date.now();
  taps = [...taps.filter((t) => now - t < 3000), now];
  if (taps.length >= 5) { taps = []; window.dispatchEvent(new Event(GATE)); }
}

export function Header() {
  const { cart, location, setLocOpen, search, setSearch, profile, session, regions, favorites, favOnly, setFavOnly } = useApp();
  const regionName = regions.find((r) => r.id === location.regionId)?.name || '';
  const areaLabel = [location.city, regionName && regionName !== location.city ? regionName : ''].filter(Boolean).join(', ');
  const path = usePathname();
  const router = useRouter();
  const key = routeKey(path);
  const qty = cart.reduce((s, i) => s + i.qty, 0);
  const sum = cart.reduce((s, i) => s + i.qty * i.price, 0);

  const tabs: [string, string, string][] = [
    ['home', '/', 'Bosh sahifa'],
    ['orders', '/orders/', 'Buyurtmalar'],
    ['pricing', '/pricing/', 'Tariflar'],
    ...(isStaff(profile?.role) ? [['panel', panelPath(profile?.role), 'Panel'] as [string, string, string]] : []),
  ];

  return (
    <header className="header">
      <NetBanner />
      <div className="container header-inner">
        <div className="row g-3" style={{ minWidth: 0 }}>
          <Link href="/" className="brand-btn" onClick={() => { setFavOnly(false); logoTap(); }} aria-label="YETKAZ bosh sahifa">
            <span className="brand-mark"><IconSend /></span>
            <span className="brand-word">YETKAZ</span>
          </Link>
          <button type="button" className="loc-pill desktop-loc" onClick={() => setLocOpen(true)}>
            <IconPin />
            <span className="truncate">{location.city}</span>
          </button>
        </div>

        <div className="search-wrap" style={key === 'home' ? { visibility: 'hidden' } : undefined}>
          <IconSearch />
          <input
            className="input" type="search" placeholder="Do‘kon yoki mahsulot qidirish..."
            value={search}
            onChange={(e) => { setSearch(e.target.value); if (key !== 'home') router.push('/'); }}
          />
        </div>

        <div className="row g-2">
          <nav className="nav-tabs" aria-label="Asosiy menyu">
            {tabs.map(([k, href, label]) => (
              <Link key={k} href={href} className={'nav-tab' + (key === k ? ' active' : '')}>{label}</Link>
            ))}
          </nav>

          <button type="button" className="loc-pill mobile-loc area-pill" onClick={() => setLocOpen(true)} aria-label={'Yetkazish hududi: ' + areaLabel}>
            <IconPin />
            <span className="area-text"><span className="truncate">{location.city}</span></span>
            <TIcon name="chevron-down" size={15} sw={2.2} />
          </button>

          {profile?.role !== 'courier' && (
            <button type="button" className={'fav-top' + (favOnly && key === 'home' ? ' on' : '')} aria-label={'Sevimli kafelar' + (favorites.length ? ', ' + favorites.length + ' ta' : '')} aria-pressed={favOnly && key === 'home'}
              onClick={() => { if (key === 'home') setFavOnly(!favOnly); else { setFavOnly(true); router.push('/'); } }}>
              <TIcon name="heart" size={21} sw={2} />{favorites.length > 0 && <span className="fav-count tabular">{favorites.length}</span>}
            </button>
          )}

          {session ? (
            <Link href="/profile/" className="user-chip hide-mobile" aria-label="Profil" title={profile?.full_name || ''}>
              {profile?.avatar_url
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={profile.avatar_url} alt="" style={{ width: 22, height: 22, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                : <IconUser />}
              <span className="truncate uc-name">{profile?.full_name || 'Profil'}</span>
            </Link>
          ) : (
            <Link href="/login/" className="user-chip hide-mobile" aria-label="Kafe uchun kirish"><TIcon name="building-store" size={17} sw={1.9} /><span className="uc-name">Kafe uchun</span></Link>
          )}

          <Link href="/cart/" className="cart-top-btn">
            <IconCart />
            <span className="tabular hide-sm">{qty ? fmt(sum) : 'Savat'}</span>
            <span className="cart-count-pill tabular">{qty}</span>
          </Link>
        </div>
      </div>
    </header>
  );
}

const ADMIN_EMAIL = process.env.NEXT_PUBLIC_ADMIN_EMAIL || (process.env.NEXT_PUBLIC_DEMO === '1' ? 'admin@yetkaz.uz' : '');
const ADMIN_EMAIL_KEY = 'yetkaz_admin_email';

/**
 * "7" — Super Admin paneliga tez kirish (Arizalar bo'limi ochiladi).
 * Parol brauzerda saqlanmaydi va kodda yo'q: uni Supabase serveri tekshiradi.
 */
function AdminGate({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { session, profile, ask } = useApp();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [fails, setFails] = useState(0);
  const [lockedUntil, setLockedUntil] = useState(0);
  // Faqat ko'rinish rejimi: admin parolini birinchi kirgan odam o'zi qo'yadi (haqiqiy saytda bu bo'lak build'ga kirmaydi)
  const demo = process.env.NEXT_PUBLIC_DEMO === '1' ? (supabase.auth as unknown as { demoAdmin?: { hasPassword: (e: string) => Promise<boolean>; setPassword: (e: string, p: string) => Promise<void>; reset: () => Promise<void> } }).demoAdmin : undefined;
  const [first, setFirst] = useState(false);
  const [pass2, setPass2] = useState('');
  useEffect(() => { if (open && demo) demo.hasPassword(ADMIN_EMAIL).then((h) => setFirst(!h)); }, [open, demo]);

  useEffect(() => {
    if (!open) return;
    setPass(''); setPass2(''); setErr('');
    try { setEmail(ADMIN_EMAIL || localStorage.getItem(ADMIN_EMAIL_KEY) || ''); } catch { setEmail(ADMIN_EMAIL); }
  }, [open]);

  // Panel ochilguncha oyna yopilmaydi: sekin internetda "parol o'tmadi" deb o'ylab qolmasin
  const [going, setGoing] = useState(false);
  const path = usePathname();
  const go = useCallback(() => {
    setGoing(true);
    if (window.location.pathname === '/admin/') router.replace('/admin/?b=apps'); else router.push('/admin/?b=apps');
  }, [router]);
  useEffect(() => { if (open) { router.prefetch('/admin/'); armSound(); } }, [open, router]); // parol yozilayotganda panel oldindan yuklanadi
  useEffect(() => {
    if (!going) return;
    if (path?.startsWith('/admin')) { setGoing(false); setBusy(false); onClose(); return; }
    const t = setTimeout(() => window.location.assign('/admin/?b=apps'), 5000); // ichki o'tish ulgurmasa — to'liq ochiladi
    return () => clearTimeout(t);
  }, [going, path, onClose]);

  // Allaqachon Super Admin bo'lib kirgan bo'lsa — to'g'ridan-to'g'ri Arizalar
  useEffect(() => { if (open && !going && session && profile?.role === 'super_admin') go(); }, [open, going, session, profile, go]);

  const submit = async () => {
    setErr('');
    if (Date.now() < lockedUntil) { setErr('Ko‘p urinish. ' + Math.ceil((lockedUntil - Date.now()) / 1000) + ' soniyadan keyin qayta urining'); return; }
    const em = /@/.test(email) ? email.trim().toLowerCase() : normalizePhone(email) ? phoneEmail(email) : '';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)) { setErr('Admin loginini yozing'); return; }
    if (!pass) { setErr('Parolni kiriting'); return; }
    if (first && demo) { const pe = /^\d{8,}$/.test(pass) ? (pass === pass2 ? '' : 'Parollar bir xil emas') : passwordError(pass, pass2); if (pe) { setErr(pe); return; } }
    setBusy(true);
    if (first && demo) await demo.setPassword(em, pass);
    let { data, error } = await supabase.auth.signInWithPassword({ email: em, password: pass });
    // telefon klaviaturasi oxiriga bo'sh joy qo'shib yuborishi mumkin
    if (error && pass !== pass.trim() && /invalid login/i.test(error.message || '')) ({ data, error } = await supabase.auth.signInWithPassword({ email: em, password: pass.trim() }));
    if (error || !data.session) {
      setBusy(false);
      if (error && !/invalid login/i.test(error.message || '')) { setErr(errText(error)); return; } // internet uzilsa "parol noto'g'ri" demaydi
      const n = fails + 1; setFails(n);
      if (n >= 5) { setLockedUntil(Date.now() + 60000); setFails(0); }
      setErr('Parol noto‘g‘ri');
      return;
    }
    const { data: prof } = await supabase.from('profiles').select('role').eq('id', data.session.user.id).maybeSingle();
    if ((prof as { role?: string } | null)?.role !== 'super_admin') {
      await supabase.auth.signOut();
      setBusy(false); setErr('Bu hisob administrator emas');
      return;
    }
    try { if (!ADMIN_EMAIL) localStorage.setItem(ADMIN_EMAIL_KEY, email.trim()); } catch { /* */ }
    setFails(0); setPass('');
    go();
  };

  return (
    <Modal open={open} onClose={onClose}>
      <form className="col g-3" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <ModalHead title="Admin panel" sub={first ? 'Birinchi kirish — admin parolini o‘zingiz qo‘ying' : 'Kafe va kuryer arizalarini ko‘rish, tasdiqlash'} onClose={onClose} />
        {!ADMIN_EMAIL && (
          <div><label className="field-label" htmlFor="ag-email">Admin logini</label>
            <input id="ag-email" className="input" type="text" autoCapitalize="none" value={email} onChange={(e) => { setEmail(e.target.value); setErr(''); }} autoComplete="username" /></div>
        )}
        {ADMIN_EMAIL && <input type="email" value={email} autoComplete="username" readOnly hidden />}
        {first
          ? <NewPassword id="ag-new" hint="Kamida 8 belgi yoki raqam" p1={pass} p2={pass2} onP1={(v) => { setPass(v); setErr(''); }} onP2={(v) => { setPass2(v); setErr(''); }} />
          : <PasswordInput id="ag-pass" label="Parol" value={pass} onChange={(v) => { setPass(v); setErr(''); }} />}
        <div className="op-err" aria-live="polite">{err}</div>
        <button type="submit" className="btn btn-primary" disabled={busy || going}>{going ? 'Parol to‘g‘ri — panel ochilmoqda...' : busy ? 'Tekshirilmoqda...' : first ? 'Parolni saqlash va kirish' : 'Kirish'}</button>
        {demo && !first && <button type="button" className="auth-link" onClick={async () => { if (await ask('Shu telefondagi hamma sinov ma’lumotlari o‘chadi va admin paroli qaytadan qo‘yiladi.', 'Tozalash')) await demo.reset(); }}>Parolni unutdim — sinov ma’lumotlarini tozalash</button>}
      </form>
    </Modal>
  );
}

export function Footer() {
  const [gate, setGate] = useState(false);
  useEffect(() => { const f = () => setGate(true); window.addEventListener(GATE, f); return () => window.removeEventListener(GATE, f); }, []);
  // Buyurtma berish bosqichlarida pastki qism chalg'itmasin (pastda to'lov tugmasi turadi)
  const path = usePathname();
  if (path?.startsWith('/cart')) return null;
  return (
    <footer className="footer">
      <AdminGate open={gate} onClose={() => setGate(false)} />
      <div className="container between wrap g-4">
        <div className="col g-1">
          <div className="row g-2">
            <span className="brand-mark foot-logo" onClick={logoTap} style={{ width: 28, height: 28, borderRadius: 8, boxShadow: 'none' }}><IconSend size={14} sw={2.2} /></span>
            <strong style={{ fontSize: 15 }}>YETKAZ</strong>
          </div>
          <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>© {new Date().getFullYear()} YETKAZ — Har bir do‘kon — bitta platformada.</span>
          <span className="foot-partner">Yordam va hamkorlik:{' '}
            <a href="https://t.me/ozodbekvaliyevv" target="_blank" rel="noopener noreferrer">Telegram @ozodbekvaliyevv</a></span>
        </div>
        <div className="row g-4 wrap" style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
          <Link href="/">Bosh sahifa</Link>
          <Link href="/orders/">Buyurtmalar</Link>
          <Link href="/pricing/">Tariflar</Link>
          <Link href="/yordam/" prefetch={false}>Yordam</Link>
          <Link href="/shartlar/" prefetch={false}>Shartlar</Link>
          <Link href="/maxfiylik/" prefetch={false}>Maxfiylik</Link>
          <CourierJoin />
        </div>
      </div>
    </footer>
  );
}

export function MobileNav() {
  const { cart, profile, session } = useApp();
  const key = routeKey(usePathname());
  const qty = cart.reduce((s, i) => s + i.qty, 0);
  // Kuryerga faqat ishi kerak: Yetkazishlar va Profil
  const items: [string, string, string, React.ReactNode][] = profile?.role === 'courier' ? [
    ['panel', '/courier/', 'Yetkazishlar', <TIcon key="k" name="motorbike" size={21} sw={1.8} />],
    ['profile', '/profile/', 'Profil', <IconUser key="u" size={20} sw={1.9} />],
  ] : [
    ['home', '/', 'Bosh', <IconHome key="h" />],
    ['orders', '/orders/', 'Buyurtmalar', <IconCalendar key="o" />],
    ['cart', '/cart/', 'Savat', <IconCart key="c" size={20} sw={1.9} />],
    isStaff(profile?.role)
      ? ['panel', panelPath(profile?.role), 'Panel', <IconGrid key="p" />]
      : ['profile', session ? '/profile/' : '/login/', session ? 'Profil' : 'Kafe uchun', session ? <IconUser key="u" size={20} sw={1.9} /> : <TIcon key="u" name="building-store" size={21} sw={1.8} />],
  ];
  return (
    <nav className="mobile-nav" aria-label="Mobil menyu" style={{ gridTemplateColumns: 'repeat(' + items.length + ', 1fr)' }}>
      {items.map(([k, href, label, icon]) => (
        <Link key={k} href={href} className={'mnav-item' + (key === k ? ' active' : '')}>
          {icon}
          <span>{label}</span>
          {k === 'cart' && qty > 0 && <span className="mnav-badge tabular">{qty}</span>}
        </Link>
      ))}
    </nav>
  );
}

export function FloatCart() {
  const { cart, cartStoreName } = useApp();
  const key = routeKey(usePathname());
  const qty = cart.reduce((s, i) => s + i.qty, 0);
  const sum = cart.reduce((s, i) => s + i.qty * i.price, 0);
  if (!qty || key === 'cart' || key === 'panel' || key === 'login') return null;
  return (
    <div className="float-cart">
      <div className="float-cart-inner">
        <div className="row g-3" style={{ minWidth: 0 }}>
          <span className="cart-count-pill tabular">{qty}</span>
          <div className="col" style={{ minWidth: 0, lineHeight: 1.25 }}>
            <strong className="truncate" style={{ fontSize: 13 }}>{cartStoreName || 'Savat'}</strong>
            <span className="tabular" style={{ fontSize: 12, color: 'rgba(255,255,255,0.75)' }}>{qty} ta mahsulot · {fmt(sum)}</span>
          </div>
        </div>
        <Link href="/cart/" className="float-cart-cta"><span>Savatga o‘tish</span><IconArrow /></Link>
      </div>
    </div>
  );
}

export function LocationModal() {
  const { locOpen, setLocOpen, location, setLocation, regions, districts, toast } = useApp();
  const [draft, setDraft] = useState<UserLocation>(location);

  useEffect(() => { if (locOpen) setDraft(location); }, [locOpen, location]);

  const regionDistricts = districts.filter((d) => d.region_id === draft.regionId);
  const dist = regionDistricts.find((d) => d.name === draft.city);

  const save = () => {
    if (!dist) { toast('Tuman yoki shaharni tanlang', 'error'); return; }
    if ((draft.mfy || '').trim().length < 2) { toast('Mahallani (MFY) tanlang', 'error'); return; }
    if (draft.address.trim().length < 3) { toast('Ko‘cha va uy raqamini yozing', 'error'); return; }
    // Koordinata — tanlangan tuman markazi (narx va kafe ro'yxati tuman/mahalla bo'yicha hisoblanadi)
    setLocation({ ...draft, lat: dist.lat, lng: dist.lng, accuracy: null });
    setLocOpen(false);
    toast('Manzil saqlandi: ' + draft.city);
  };

  return (
    <>
    <CourierModal />
    <Modal open={locOpen} onClose={() => setLocOpen(false)} wide>
      <div className="col g-4">
        <ModalHead title="Yetkazish manzili" sub="Viloyat, tuman va mahallangizni tanlang — kafelar va yetkazish narxi shunga qarab chiqadi" onClose={() => setLocOpen(false)} />
        <SavedPick value={draft} onPick={setDraft} />
        <div className="grid-2" style={{ gap: 10 }}>
          <div>
            <label className="field-label" htmlFor="lm-region">Viloyat</label>
            <select id="lm-region" className="select" value={draft.regionId} onChange={(e) => {
              const d = districts.find((x) => x.region_id === e.target.value);
              if (d) setDraft({ ...draft, regionId: d.region_id, city: d.name, mfy: '', lat: d.lat, lng: d.lng, accuracy: null, address: '' });
            }}>
              {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="lm-district">Tuman / shahar</label>
            <select id="lm-district" className="select" value={draft.city} onChange={(e) => {
              const d = regionDistricts.find((x) => x.name === e.target.value);
              if (d) setDraft({ ...draft, city: d.name, mfy: '', lat: d.lat, lng: d.lng, accuracy: null, address: '' });
            }}>
              {regionDistricts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
            </select>
          </div>
        </div>
        <MfyPicker id="lm-mfy" districtId={dist?.id ?? null} value={draft.mfy || ''} onChange={(mfy) => setDraft({ ...draft, mfy })} />
        <div className="grid-2">
          <div>
            <label className="field-label" htmlFor="lm-addr">Ko‘cha, uy, xonadon</label>
            <input id="lm-addr" className="input" value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} placeholder="Masalan: Navoiy ko‘chasi 12, 5-xonadon" autoComplete="street-address" />
          </div>
          <div>
            <label className="field-label" htmlFor="lm-land">Mo‘ljal <span className="co-opt">(ixtiyoriy)</span></label>
            <input id="lm-land" className="input" value={draft.landmark} onChange={(e) => setDraft({ ...draft, landmark: e.target.value })} placeholder="Masalan: maktab yonida" />
          </div>
        </div>
        <SaveAs value={draft} />

        <div className="row g-2" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-outline" onClick={() => setLocOpen(false)}>Bekor qilish</button>
          <button type="button" className="btn btn-primary" onClick={save}>Manzilni tasdiqlash</button>
        </div>
      </div>
    </Modal>
    </>
  );
}
