'use client';

import { recallPlace } from '@/lib/old-places';
import { tf, tj, tr } from '@/lib/i18n';
import Link from 'next/link';
import { addressProblem } from '@/lib/address';
import { HouseFields } from './HouseFields';
import { LangSpot } from './Lang';
import { InstallButton } from './Install';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { armSound } from '@/lib/sound';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { fmt, normalizePhone, phoneEmail } from '@/lib/format';
import type { UserLocation } from '@/lib/types';
import { fillPinned } from '@/lib/joy';
import { MfyPicker } from './MfyPicker';
import { PinBox } from './PinBox';
import { SaveAs, SavedPick } from './AddressBook';
import { IconArrow, IconCalendar, IconCart, IconGrid, IconHome, IconPin, IconSearch, IconUser, TIcon } from './Icons';
import { BrandMark, BrandWord } from './Brand';
import { Modal, ModalHead } from './ui';
import { panelPath } from './panel/PanelShell';
import { NetBanner } from './Net';
import { CourierJoin, CourierModal } from './CourierJoin';
import { NewPassword, PasswordInput, passwordError } from './Password';


const isStaff = (r?: string | null) => !!r && r !== 'customer';

/** Panel ochiqligida mijoz menyusi, sayt osti va hudud tanlash ko'rinmaydi: faqat ish (062) */
const inPanel = (p?: string | null) => /^\/(seller|courier|admin)(\/|$)/.test(p || '');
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
  const areaLabel = [location.city, regionName && regionName !== location.city ? tr(regionName) : ''].filter(Boolean).join(', ');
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
    <header className={'header' + (inPanel(path) ? ' at-panel' : '') + (key === 'home' ? ' at-home' : '')}>
      <NetBanner />
      <div className="container header-inner">
        <div className="row g-3" style={{ minWidth: 0 }}>
          <Link href="/" className="brand-btn" onClick={() => { setFavOnly(false); logoTap(); }} aria-label="YETKAZGO bosh sahifa">
            <span className="brand-mark"><BrandMark /></span>
            <BrandWord h={27} />
          </Link>
          <button type="button" className="loc-pill desktop-loc" onClick={() => setLocOpen(true)}>
            <IconPin />
            <span className="truncate">{location.city || 'Hududni tanlang'}</span>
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

          <button type="button" className="loc-pill mobile-loc area-pill" onClick={() => setLocOpen(true)} aria-label={tf('Yetkazish hududi: {0}', areaLabel || tr('tanlanmagan'))}>
            <IconPin />
            <span className="area-text"><span className="truncate">{location.city || 'Hudud'}</span></span>
            <TIcon name="chevron-down" size={15} sw={2.2} />
          </button>

          <LangSpot />
          {profile?.role !== 'courier' && (
            <button type="button" className={'fav-top' + (favOnly && key === 'home' ? ' on' : '')} aria-label={tf('Sevimli do‘konlar{0}', (favorites.length ? tf(', {0} ta', favorites.length) : ''))} aria-pressed={favOnly && key === 'home'}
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
            <Link href="/login/" className="user-chip hide-mobile" aria-label="Do‘kon uchun kirish"><TIcon name="building-store" size={17} sw={1.9} /><span className="uc-name">Do‘kon uchun</span></Link>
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
    if (Date.now() < lockedUntil) { setErr(tf('Ko‘p urinish. {0} soniyadan keyin qayta urining', Math.ceil((lockedUntil - Date.now()) / 1000))); return; }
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
    const { data: prof, error: pe } = await supabase.from('profiles').select('role').eq('id', data.session.user.id).maybeSingle();
    // Internet uzilsa admin chiqarib yuborilmaydi: panelning o'zi rolni baribir tekshiradi
    if (!pe && (prof as { role?: string } | null)?.role !== 'super_admin') {
      await supabase.auth.signOut({ scope: 'local' });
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
        <ModalHead title="Admin panel" sub={first ? 'Birinchi kirish — admin parolini o‘zingiz qo‘ying' : 'Do‘kon va kuryer arizalarini ko‘rish, tasdiqlash'} onClose={onClose} />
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
  const hide = !!path?.startsWith('/cart') || inPanel(path);
  // 076: ":has(+ .footer)" iPhone'da ba'zan ishlamay, pastda katta bo'sh joy qolardi
  useEffect(() => { document.body.classList.toggle('has-foot', !hide); return () => document.body.classList.remove('has-foot'); }, [hide]);
  if (hide) return null;
  return (
    <footer className="footer">
      <AdminGate open={gate} onClose={() => setGate(false)} />
      <div className="container foot">
        <div className="foot-brand">
          <span className="brand-mark foot-logo" onClick={logoTap}><BrandMark /></span>
          <div><BrandWord h={25} /><span>Har bir do‘kon — bitta platformada</span></div>
        </div>
        <nav className="foot-grid" aria-label="Pastki menyu">
          <Link href="/orders/"><TIcon name="receipt" size={19} sw={1.9} /><span>Buyurtmalar</span></Link>
          <Link href="/yordam/" prefetch={false}><TIcon name="help-circle" size={19} sw={1.9} /><span>Yordam</span></Link>
          {/* Do'kon ichida va panellarda chalg'itmasin: u yerdagi odam mijoz yoki do'koni allaqachon bor */}
          {!/^\/(store|seller|courier)(\/|$)/.test(path || '') && <Link href="/pricing/"><TIcon name="building-store" size={19} sw={1.9} /><span>Do‘kon ochish</span></Link>}
          <CourierJoin />
          <InstallButton className="foot-install" label="Ilovani o‘rnatish: Android va iPhone" />
        </nav>
        <div className="foot-end">
          <span suppressHydrationWarning>{'© ' + Math.max(2027, new Date().getFullYear()) + ' YETKAZGO'}</span>
          <Link href="/shartlar/" prefetch={false}>Shartlar</Link>
          <Link href="/maxfiylik/" prefetch={false}>Maxfiylik</Link>
        </div>
      </div>
    </footer>
  );
}

export function MobileNav() {
  const { cart, profile, session } = useApp();
  const path = usePathname(), key = routeKey(path);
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
      : ['profile', session ? '/profile/' : '/login/', session ? 'Profil' : 'Do‘kon uchun', session ? <IconUser key="u" size={20} sw={1.9} /> : <TIcon key="u" name="building-store" size={21} sw={1.8} />],
  ];
  if (inPanel(path)) return null;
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
  if (!qty || key !== 'store') return null; // faqat do'kon ichida: boshqa sahifalarda pastdagi “Savat” belgisi yetadi
  return (
    <div className="float-cart">
      <Link href="/cart/" className="float-cart-inner">
        <span className="fc-ic"><TIcon name="shopping-cart" size={28} sw={2} /><b className="cart-count-pill tabular">{qty}</b></span>
        <strong className="tabular nowrap">{fmt(sum)}</strong>
        <span className="float-cart-cta"><span>Savat</span><IconArrow /></span>
      </Link>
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
    const l = draft.accuracy ? fillPinned(draft) : draft; // nuqta belgilangan bo'lsa, yozilmagan joylar o'zi to'ladi
    if ((l.mfy || '').trim().length < 2) { toast('Mahallani (MFY) tanlang', 'error'); return; }
    const ap = addressProblem(l.address, l.landmark); if (ap) { toast(ap, 'error'); return; }
    // Nuqta belgilanmagan bo'lsa koordinata — tuman markazi (narx va do‘kon ro'yxati tuman/mahalla bo'yicha hisoblanadi)
    setLocation(l.accuracy ? l : { ...l, lat: dist.lat, lng: dist.lng });
    setLocOpen(false);
    toast(tf('Manzil saqlandi: {0}', draft.city));
  };

  return (
    <>
    <CourierModal />
    <Modal open={locOpen} onClose={() => setLocOpen(false)} wide>
      <div className="col g-4">
        <ModalHead title="Yetkazish manzili" sub="Viloyat, tuman va mahallangizni tanlang — do‘konlar va yetkazish narxi shunga qarab chiqadi" onClose={() => setLocOpen(false)} />
        <SavedPick value={draft} onPick={setDraft} />
        <PinBox pinned={!!draft.accuracy} value={{ regionId: draft.regionId, district: draft.city, mfy: draft.mfy || '', address: draft.address, landmark: draft.landmark, lat: draft.lat, lng: draft.lng, accuracy: draft.accuracy }}
          onPin={({ district, ...p }) => setDraft({ ...draft, ...p, city: district })}
          onClear={() => { const d = districts.find((x) => x.region_id === draft.regionId && x.name === draft.city); setDraft({ ...draft, lat: d?.lat ?? draft.lat, lng: d?.lng ?? draft.lng, accuracy: null }); }} />
        <div className="grid-2" style={{ gap: 10 }}>
          <div>
            <label className="field-label" htmlFor="lm-region">Viloyat</label>
            <select id="lm-region" className="select" value={draft.regionId} onChange={(e) => {
              const d = districts.find((x) => x.region_id === e.target.value);
              if (d) setDraft({ ...draft, regionId: d.region_id, city: '', mfy: '', lat: d.lat, lng: d.lng, accuracy: null, address: '', landmark: '' });
            }}>
              {!draft.regionId && <option value="">Viloyatni tanlang</option>}
              {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <div>
            <label className="field-label" htmlFor="lm-district">Tuman / shahar</label>
            <select id="lm-district" className="select" value={draft.city} onChange={(e) => {
              const d = regionDistricts.find((x) => x.name === e.target.value);
              if (d) setDraft(recallPlace(d.region_id, d.name) || { ...draft, city: d.name, mfy: '', lat: d.lat, lng: d.lng, accuracy: null, address: '', landmark: '' });
            }}>
              {!draft.city && <option value="">Tumanni tanlang</option>}
              {regionDistricts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
            </select>
          </div>
        </div>
        <MfyPicker id="lm-mfy" districtId={dist?.id ?? null} value={draft.mfy || ''} onChange={(mfy) => setDraft({ ...draft, mfy })} />
        <HouseFields id="lm" address={draft.address} landmark={draft.landmark} onChange={(v) => setDraft({ ...draft, ...v })} />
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
