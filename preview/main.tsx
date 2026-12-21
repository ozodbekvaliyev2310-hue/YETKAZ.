// Ko'rinish rejimi kirish nuqtasi: haqiqiy sahifa komponentlari + lokal baza.
import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import '../src/app/globals.css';
import { AppProvider, useApp } from '@/lib/app';
import { FloatCart, Footer, Header, LocationModal, MobileNav } from '@/components/Chrome';
import { ConfirmHost, Toasts } from '@/components/ui';
import { RouterProvider, useRoute } from './shims/router';
import { DEMO_PASSWORD, initLocalDb, resetLocalDb, supabase } from './local-supabase';
import HomePage from '../src/app/page';
import StorePage from '../src/app/store/page';
import CartPage from '../src/app/cart/page';
import OrdersPage from '../src/app/orders/page';
import TrackPage from '../src/app/track/page';
import PricingPage from '../src/app/pricing/page';
import PanelPage from '../src/app/panel/page';
import LoginPage from '../src/app/login/page';
import ProfilePage from '../src/app/profile/page';
import SellerPage from '../src/app/seller/page';
import CourierPage from '../src/app/courier/page';
import AdminPage from '../src/app/admin/page';

// Chat ichidagi oynada joylashuv (GPS) taqiqlangan — shuning uchun FDTU atrofida harakatlanuvchi
// GPS simulyatsiyasi ishlatiladi. Haqiqiy saytda telefonning o'z GPS'i ishlaydi.
(function simulateGps() {
  const base = { lat: 40.3842, lng: 71.7843 };
  let step = 0;
  const pos = () => {
    const a = step * 0.35;
    return { coords: { latitude: base.lat + 0.0035 * Math.cos(a), longitude: base.lng + 0.0045 * Math.sin(a), accuracy: 12, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() };
  };
  const geo = {
    getCurrentPosition(ok: PositionCallback) { setTimeout(() => ok(pos() as unknown as GeolocationPosition), 400); },
    watchPosition(ok: PositionCallback) {
      ok(pos() as unknown as GeolocationPosition);
      return window.setInterval(() => { step++; ok(pos() as unknown as GeolocationPosition); }, 4000);
    },
    clearWatch(id: number) { window.clearInterval(id); },
  };
  try { Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true }); } catch { /* */ }
})();

declare const __DEMO_FULL__: boolean;
const ROLES: [string, string][] = __DEMO_FULL__ ? [
  ['', 'Mehmon'], ['mijoz@yetkaz.uz', 'Mijoz'], ['sotuvchi@yetkaz.uz', 'Sotuvchi'], ['menejer@yetkaz.uz', 'Menejer'],
  ['kuryer@yetkaz.uz', 'Kuryer'], ['pro@yetkaz.uz', 'Pro Admin'], ['admin@yetkaz.uz', 'Super Admin'],
] : [
  ['', 'Mehmon'], ['mijoz@yetkaz.uz', 'Mijoz'], ['kuryer@yetkaz.uz', 'Kuryer'], ['pro@yetkaz.uz', 'Pro Admin'], ['admin@yetkaz.uz', 'Super Admin'],
];

// Namuna hisoblar — faqat "Kirish" va "Profil" sahifalarida, sahifa oqimi ichida (hech narsani to'smaydi)
function DemoAccounts() {
  const { session, toast, ask } = useApp();
  const { go } = useRoute();
  const email = session?.user.email || '';
  const switchTo = async (e: string) => {
    if (e === email) return;
    if (!e) { await supabase.auth.signOut(); go('/'); return; }
    const { error } = await supabase.auth.signInWithPassword({ email: e, password: DEMO_PASSWORD });
    if (error) { toast(error.message, 'error'); return; }
    toast((ROLES.find((r) => r[0] === e)?.[1] || '') + ' sifatida kirdingiz');
    go(e === 'mijoz@yetkaz.uz' ? '/' : e === 'kuryer@yetkaz.uz' ? '/courier/' : e.startsWith('admin') || e.startsWith('pro') ? '/admin/' : '/seller/');
  };
  return (
    <div className="card col g-3" style={{ maxWidth: 420, margin: '16px auto 0', padding: 20 }}>
      <div>
        <strong style={{ fontSize: 15 }}>Namuna hisoblar bilan sinash</strong>
        <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>Bir bosishda kerakli rolga kiring. Hammasining paroli: 123456</p>
        {!__DEMO_FULL__ && <p style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 6 }}>Platforma bo‘sh. Kafe qo‘shish: <strong>Sotuvchi sifatida kirish → Ro‘yxatdan o‘tish</strong>, keyin <strong>Tariflar → Ulanish</strong>. Arizani <strong>Super Admin → Moderatsiya</strong>da tasdiqlang.</p>}
      </div>
      <div className="grid-2" style={{ gap: 8 }}>
        {ROLES.map(([e, l]) => (
          <button key={l} type="button" className={'btn btn-sm ' + (e === email ? 'btn-primary' : 'btn-outline')} onClick={() => switchTo(e)}>{l}</button>
        ))}
      </div>
      <button type="button" className="btn btn-danger-soft btn-sm"
        onClick={async () => { if (await ask('Barcha o‘zgarishlar o‘chib, namuna ma’lumotlar qaytadan yuklanadi.', 'Qayta tiklash')) { await resetLocalDb(); location.reload(); } }}>
        Namuna ma’lumotlarni qayta tiklash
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
    default: return <HomePage />;
  }
}

function Shell() {
  const { path } = useRoute();
  return (
    <AppProvider key="app">
      <Toasts />
      <Header />
      <main className="main"><div className="container"><div className="route-in" key={path}><Pages />{/^\/(login|profile)/.test(path) && <DemoAccounts />}</div></div></main>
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
    initLocalDb((label, pct) => setState({ label, pct }))
      .then(() => setOk(true))
      .catch((e) => setState({ label: 'Xato', pct: 0, err: String(e?.message || e) }));
  }, []);
  if (!ok) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div className="card col g-3" style={{ padding: 28, width: 'min(420px, 100%)', textAlign: 'center' }}>
          <div className="row g-2" style={{ justifyContent: 'center' }}>
            <span className="brand-mark"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 2 11 13" /><path d="M22 2 15 22l-4-9-9-4Z" /></svg></span>
            <span className="brand-word">YETKAZ</span>
          </div>
          <strong style={{ fontSize: 15 }}>{state.err ? 'Yuklab bo‘lmadi' : state.label + '...'}</strong>
          <div className="bar-track"><div className="bar-fill" style={{ width: state.pct + '%', transition: 'width .2s' }} /></div>
          <span className="tabular" style={{ fontSize: 12.5, color: 'var(--muted)' }}>{state.err || state.pct + '% • birinchi ochilishda bir necha soniya'}</span>
          {state.err && <button type="button" className="btn btn-primary" onClick={() => location.reload()}>Qayta urinish</button>}
        </div>
      </div>
    );
  }
  return <RouterProvider><Shell /></RouterProvider>;
}

createRoot(document.getElementById('root')!).render(<Boot />);
