// Ko'rinish rejimi kirish nuqtasi: haqiqiy sahifa komponentlari + lokal baza.
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import '../src/app/globals.css';
import './tiles.css';
import { AppProvider, useApp } from '@/lib/app';
import { FloatCart, Footer, Header, LocationModal, MobileNav } from '@/components/Chrome';
import { ConfirmHost, Toasts } from '@/components/ui';
import { TIcon } from '@/components/Icons';
import { RouterProvider, useRoute } from './shims/router';
import { DEMO_PASSWORD, initLocalDb, resetLocalDb, supabase } from './local-supabase';
import HomePage from '../src/app/page';
import StorePage from '../src/app/store/page';
import CartPage from '../src/app/cart/page';
import { Loader } from '../src/components/ui';
import OrdersPage from '../src/app/orders/page';
import TrackPage from '../src/app/track/page';
import PricingPage from '../src/app/pricing/page';
import PanelPage from '../src/app/panel/page';
import LoginPage from '../src/app/login/page';
import ProfilePage from '../src/app/profile/page';
import SellerPage from '../src/app/seller/page';
import CourierPage from '../src/app/courier/page';
import AdminPage from '../src/app/admin/page';
import TermsPage from '../src/app/shartlar/page';
import PrivacyPage from '../src/app/maxfiylik/page';
import DeletePage from '../src/app/hisobni-ochirish/page';
import { Resume } from '../src/components/Resume';


declare const __DEMO_FULL__: boolean;
declare const __TILES__: boolean; // faqat ichki testlar: bir bosishda rol almashtirish. Tarqatiladigan nusxada yo'q

// Namuna hisoblar: email → nomi, qisqa izohi, ikonka. '' — Mehmon (hisobsiz)
interface DemoRole { email: string; label: string; hint: string; icon: string }
const OWNER = 'kafe@yetkaz.uz'; // do'koni yo'q namuna kafe egasi — "Do'kon ochish" shu hisob bilan
const CUSTOMER_SIDE: DemoRole[] = [
  { email: '', label: 'Mehmon', hint: 'Ro‘yxatsiz buyurtma', icon: 'user' },
  { email: 'mijoz@yetkaz.uz', label: 'Mijoz', hint: 'Buyurtma beradi', icon: 'shopping-cart' },
];
const WORK_SIDE: DemoRole[] = [
  { email: 'kuryer@yetkaz.uz', label: 'Kuryer', hint: 'Yetkazib beradi', icon: 'motorbike' },
  __DEMO_FULL__
    ? { email: 'sotuvchi@yetkaz.uz', label: 'Sotuvchi', hint: 'Navbahor paneli', icon: 'building-store' }
    : { email: OWNER, label: 'Sotuvchi', hint: 'O‘z kafe paneli', icon: 'building-store' },
  ...(__DEMO_FULL__ ? [{ email: 'menejer@yetkaz.uz', label: 'Menejer', hint: 'Kafe xodimi', icon: 'users' }] : []),
  { email: 'pro@yetkaz.uz', label: 'Pro Admin', hint: 'Kuzatadi', icon: 'shield-check' },
  { email: 'admin@yetkaz.uz', label: 'Super Admin', hint: 'Tasdiqlaydi', icon: 'crown' },
];
const ALL_ROLES = [...CUSTOMER_SIDE, ...WORK_SIDE];

// Namuna hisoblar — faqat "Kirish" va "Profil" sahifalarida, sahifa oqimi ichida (hech narsani to'smaydi)
function DemoAccounts() {
  const { session, toast, ask } = useApp();
  const { go } = useRoute();
  const [busy, setBusy] = useState('');
  const email = session?.user.email || '';

  const signIn = async (e: string) => {
    if (e === email) return true;
    if (!e) { await supabase.auth.signOut(); return true; }
    const { error } = await supabase.auth.signInWithPassword({ email: e, password: DEMO_PASSWORD });
    if (error) { toast(error.message, 'error'); return false; }
    return true;
  };

  /** Kafe egasining hozirgi holati: do'kon yo'q / ariza kutilmoqda / faol */
  const ownerStore = async () => {
    const { data } = await supabase.from('stores').select('status').eq('owner_id', (await supabase.auth.getSession()).data.session?.user.id || '').maybeSingle();
    return (data as { status: string } | null)?.status || null;
  };

  const switchTo = async (r: DemoRole) => {
    setBusy(r.label);
    try {
      if (!(await signIn(r.email))) return;
      if (!r.email) { toast('Mehmon sifatida davom etyapsiz'); go('/'); return; }
      if (r.email === OWNER && !__DEMO_FULL__) {
        const st = await ownerStore();
        if (st !== 'APPROVED') {
          toast(st ? 'Ariza hali tasdiqlanmagan — Super Admin → Moderatsiya' : 'Avval do‘kon oching', 'info');
          go(st ? '/pricing/' : '/pricing/?ulanish=TRIAL');
          return;
        }
      }
      toast(r.label + ' sifatida kirdingiz');
      go(r.email === 'mijoz@yetkaz.uz' ? '/' : r.email === 'kuryer@yetkaz.uz' ? '/courier/' : /^(admin|pro)@/.test(r.email) ? '/admin/' : '/seller/');
    } finally { setBusy(''); }
  };

  const openStore = async () => {
    setBusy('open');
    try {
      if (!(await signIn(OWNER))) return;
      const st = await ownerStore();
      if (st === 'APPROVED') { toast('Kafe ochilgan — sotuvchi paneli'); go('/seller/'); return; }
      if (st) { toast('Ariza yuborilgan — Super Admin tasdiqlashi kerak', 'info'); go('/pricing/'); return; }
      toast('Kafe egasi sifatida kirdingiz — arizani to‘ldiring');
      go('/pricing/?ulanish=TRIAL');
    } finally { setBusy(''); }
  };

  const tile = (r: DemoRole) => {
    const on = r.email === email && !!session === !!r.email;
    return (
      <button key={r.label} type="button" className={'demo-tile' + (on ? ' on' : '')} aria-pressed={on} disabled={!!busy} onClick={() => switchTo(r)}>
        <span className="demo-ic"><TIcon name={r.icon} size={19} sw={1.9} /></span>
        <strong>{r.label}</strong>
        <span className="demo-hint">{on ? 'Hozir shu rol' : r.hint}</span>
      </button>
    );
  };
  const current = ALL_ROLES.find((r) => r.email === email && !!session === !!r.email);

  return (
    <div className="card demo-card col g-3">
      <div>
        <strong style={{ fontSize: 16 }}>Namuna hisoblar</strong>
        <p className="demo-sub">Bir bosishda kerakli rolga kiring. Parol hammasida: <b className="tabular">123456</b>{current ? <> • Hozir: <b>{current.label}</b></> : null}</p>
      </div>

      <button type="button" className="demo-open" disabled={!!busy} onClick={openStore}>
        <span className="demo-open-ic"><TIcon name="building-store" size={22} sw={1.9} /></span>
        <span className="col" style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
          <strong>{busy === 'open' ? 'Ochilmoqda...' : 'Do‘kon ochish'}</strong>
          <span>4 bosqichli ariza • 15 kun sinov</span>
        </span>
        <TIcon name="chevron-right" size={20} sw={2} />
      </button>

      <div className="col g-2">
        <span className="demo-group">Mijoz tomoni</span>
        <div className="demo-grid">{CUSTOMER_SIDE.map(tile)}</div>
      </div>
      <div className="col g-2">
        <span className="demo-group">Ish va boshqaruv</span>
        <div className="demo-grid">{WORK_SIDE.map(tile)}</div>
      </div>

      <button type="button" className="demo-reset" disabled={!!busy}
        onClick={async () => { if (await ask('Barcha o‘zgarishlar o‘chib, namuna ma’lumotlar qaytadan yuklanadi.', 'Qayta tiklash')) { await resetLocalDb(); location.reload(); } }}>
        <TIcon name="refresh" size={15} sw={2} />Namuna ma’lumotlarni qayta tiklash
      </button>
    </div>
  );
}

function Pages() {
  const { path } = useRoute();
  const seg = path.replace(/^\//, '').split(/[/?#]/)[0];
  switch (seg) {
    case 'store': return <StorePage />;
    case 'cart': return <CartPage />;
    case 'orders': return <OrdersPage />;
    case 'track': return <TrackPage />;
    case 'pricing': return <PricingPage />;
    case 'panel': return <PanelPage />;
    case 'login': return <LoginPage />;
    case 'profile': return <ProfilePage />;
    case 'seller': return <SellerPage />;
    case 'courier': return <CourierPage />;
    case 'admin': return <AdminPage />;
    case 'shartlar': return <TermsPage />;
    case 'maxfiylik': return <PrivacyPage />;
    case 'hisobni-ochirish': return <DeletePage />;
    default: return <HomePage />;
  }
}

function Shell() {
  const { path } = useRoute();
  return (
    <AppProvider key="app">
      <Resume />
      <Toasts />
      <Header />
      <main className="main"><div className="container"><div className="route-in" key={path}><Pages />{__TILES__ && /^\/(login|profile)/.test(path) && <DemoAccounts />}</div></div></main>
      <FloatCart />
      <Footer />
      <MobileNav />
      <LocationModal />
      <ConfirmHost />
    </AppProvider>
  );
}

function Boot() {
  const [state, setState] = useState<{ label: string; pct: number; err?: string }>({ label: 'Yuklanmoqda', pct: 0 });
  const [ok, setOk] = useState(false);
  useEffect(() => {
    initLocalDb((label, pct) => setState((x) => (x.err ? x : { label, pct })))
      .then(() => setOk(true))
      .catch((e) => setState({ label: 'Xato', pct: 0, err: String(e?.message || e) }));
  }, []);
  if (!ok) {
    return (
      <div className="boot">
        <div className="boot-bar" role="progressbar" aria-valuenow={state.pct} aria-valuemin={0} aria-valuemax={100} aria-label="Yuklanmoqda"><i style={{ width: state.pct + '%' }} /></div>
        <header className="header"><div className="container header-inner"><div className="row g-3" style={{ justifyContent: 'flex-start' }}>
          <span className="brand-mark"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4Z" /></svg></span>
          <strong style={{ fontSize: 18, letterSpacing: '-0.03em' }}>YETKAZ</strong>
        </div></div></header>
        <div className="boot-main"><div className="container">
          {state.err ? (
            <div className="card col g-3" role="alert" style={{ padding: 28, maxWidth: 420, margin: '40px auto', textAlign: 'center', alignItems: 'center' }}>
              <strong style={{ fontSize: 17 }}>Yuklab bo‘lmadi</strong>
              <span style={{ fontSize: 13.5, color: 'var(--muted)' }}>{state.err}</span>
              <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Qayta urinish</button>
            </div>
          ) : (
            <div className="col g-4">
              <span className="boot-note tabular">{state.label} — {state.pct}%</span>
              <div className="sk" style={{ height: 48, borderRadius: 14 }} aria-hidden="true" />
              <Loader kind="cards" />
            </div>
          )}
        </div></div>
      </div>
    );
  }
  return <RouterProvider><Shell /></RouterProvider>;
}

createRoot(document.getElementById('root')!).render(<Boot />);
