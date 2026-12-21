'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import { useApp } from '@/lib/app';
import { fmt } from '@/lib/format';
import { getGps, nearestDistrict, reverseGeocode } from '@/lib/geo';
import type { UserLocation } from '@/lib/types';
import { IconArrow, IconCalendar, IconCart, IconGps, IconGrid, IconHome, IconPin, IconSearch, IconSend, IconStore, IconUser, TIcon } from './Icons';
import { Modal, ModalHead } from './ui';
import { panelPath } from './panel/PanelShell';
import { NetBanner } from './Net';

const MapView = dynamic(() => import('./MapView'), { ssr: false, loading: () => <div className="map-box" style={{ height: 290 }} /> });

const isStaff = (r?: string | null) => !!r && r !== 'customer';

function routeKey(path: string): string {
  if (path === '/' || path === '') return 'home';
  const k = path.replace(/^\//, '').split('/')[0];
  if (k === 'seller' || k === 'courier' || k === 'admin') return 'panel';
  if (k === 'track') return 'orders';
  if (k === 'login') return 'profile';
  return k;
}

export function Header() {
  const { cart, location, setLocOpen, search, setSearch, profile, session, regions } = useApp();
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
          <Link href="/" className="brand-btn">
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
            <span className="area-text"><small>Yetkazish hududi</small><span className="truncate">{areaLabel}</span></span>
            <TIcon name="chevron-down" size={15} sw={2.2} />
          </button>

          {session ? (
            <Link href="/profile/" className="user-chip hide-mobile" aria-label="Profil" title={profile?.full_name || profile?.email || ''}>
              {profile?.avatar_url
                // eslint-disable-next-line @next/next/no-img-element
                ? <img src={profile.avatar_url} alt="" style={{ width: 22, height: 22, borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                : <IconUser />}
              <span className="truncate uc-name">{profile?.full_name || 'Profil'}</span>
            </Link>
          ) : (
            <Link href="/login/" className="user-chip hide-mobile" aria-label="Kirish"><IconUser /><span className="uc-name">Kirish</span></Link>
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

// Rasm mualliflari faqat ko'rinish (demo) rejimida kerak — haqiqiy sayt build'iga kirmaydi
function demoCredits() {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return process.env.NEXT_PUBLIC_DEMO === '1' ? (require('@/lib/photo-credits') as typeof import('@/lib/photo-credits')).PHOTO_CREDITS : [];
}

export function Footer() {
  const { toast } = useApp();
  const [credits, setCredits] = useState(false);
  // Buyurtma berish bosqichlarida pastki qism chalg'itmasin (pastda to'lov tugmasi turadi)
  const path = usePathname();
  if (path?.startsWith('/cart')) return null;
  return (
    <footer className="footer">
      {process.env.NEXT_PUBLIC_DEMO === '1' && <Modal open={credits} onClose={() => setCredits(false)} wide>
        <ModalHead title="Rasm mualliflari" sub="Suratlar: Wikimedia Commons, erkin litsenziya" onClose={() => setCredits(false)} />
        <div className="credits-list">
          {credits && demoCredits().map((c) => (
            <div key={c.file} className="credit-row">
              <strong>{c.item}</strong>
              <span>{c.author} • {c.license}</span>
            </div>
          ))}
        </div>
      </Modal>}
      <div className="container between wrap g-4">
        <div className="col g-1">
          <div className="row g-2">
            <span className="brand-mark" style={{ width: 28, height: 28, borderRadius: 8, boxShadow: 'none' }}><IconSend size={14} sw={2.2} /></span>
            <strong style={{ fontSize: 15 }}>YETKAZ</strong>
            <span className="badge badge-green">14 ta hudud • O‘zbekiston</span>
          </div>
          <span style={{ fontSize: 12.5, color: 'var(--muted)' }}>© {new Date().getFullYear()} YETKAZ — Har bir do‘kon — bitta platformada.</span>
        </div>
        <div className="row g-4 wrap" style={{ fontSize: 13, fontWeight: 600, color: 'var(--muted)' }}>
          <Link href="/">Bosh sahifa</Link>
          <Link href="/orders/">Buyurtmalar</Link>
          <Link href="/pricing/">Tariflar</Link>
          {process.env.NEXT_PUBLIC_DEMO === '1' && <button type="button" onClick={() => setCredits(true)}>Rasm mualliflari</button>}
          <button type="button" style={{ color: 'var(--green)', fontWeight: 700 }}
            onClick={() => { navigator.clipboard?.writeText('@ozodbekvaliyevv').then(() => toast('Nusxalandi')).catch(() => undefined); }}>
            @ozodbekvaliyevv
          </button>
        </div>
      </div>
    </footer>
  );
}

export function MobileNav() {
  const { cart, profile, session } = useApp();
  const key = routeKey(usePathname());
  const qty = cart.reduce((s, i) => s + i.qty, 0);
  const items: [string, string, string, React.ReactNode][] = [
    ['home', '/', 'Bosh', <IconHome key="h" />],
    ['orders', '/orders/', 'Buyurtmalar', <IconCalendar key="o" />],
    ['cart', '/cart/', 'Savat', <IconCart key="c" size={20} sw={1.9} />],
    isStaff(profile?.role)
      ? ['panel', panelPath(profile?.role), 'Panel', <IconGrid key="p" />]
      : ['profile', session ? '/profile/' : '/login/', session ? 'Profil' : 'Kirish', <IconUser key="u" size={20} sw={1.9} />],
  ];
  return (
    <nav className="mobile-nav" aria-label="Mobil menyu">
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
  const [busy, setBusy] = useState(false);
  const [centerKey, setCenterKey] = useState('0');

  useEffect(() => { if (locOpen) { setDraft(location); setCenterKey(String(Date.now())); } }, [locOpen, location]);

  const regionDistricts = districts.filter((d) => d.region_id === draft.regionId);

  const pick = async (lat: number, lng: number, accuracy: number | null = null, recenter = false) => {
    const nd = nearestDistrict(lat, lng, districts);
    setDraft((d) => ({ ...d, lat, lng, accuracy, regionId: nd?.region_id || d.regionId, city: nd?.name || d.city }));
    if (recenter) setCenterKey(String(Date.now()));
    setBusy(true);
    const addr = await reverseGeocode(lat, lng);
    setBusy(false);
    if (addr) setDraft((d) => (d.lat === lat && d.lng === lng ? { ...d, address: addr } : d));
  };

  const gps = async () => {
    try {
      toast('GPS aniqlanmoqda...', 'info');
      const p = await getGps();
      await pick(p.lat, p.lng, p.accuracy, true);
      toast('Aniqlik: ±' + p.accuracy + ' metr');
    } catch (e) { toast((e as Error).message, 'error'); }
  };

  const save = () => {
    if (draft.address.trim().length < 3) { toast('Manzilni kiriting yoki xaritadan tanlang', 'error'); return; }
    setLocation(draft);
    setLocOpen(false);
    toast('Manzil saqlandi: ' + draft.city);
  };

  return (
    <Modal open={locOpen} onClose={() => setLocOpen(false)} wide>
      <div className="col g-4">
        <ModalHead title="Manzilni xaritadan belgilang" sub="O‘zbekistonning 14 ta hududi • GPS yoki xaritaga bosing" onClose={() => setLocOpen(false)} />
        <div className="grid-3" style={{ gap: 10 }}>
          <select className="select" value={draft.regionId} onChange={(e) => {
            const d = districts.find((x) => x.region_id === e.target.value);
            if (d) { setDraft({ ...draft, regionId: d.region_id, city: d.name, lat: d.lat, lng: d.lng, accuracy: null, address: '' }); setCenterKey(String(Date.now())); }
          }}>
            {regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <select className="select" value={draft.city} onChange={(e) => {
            const d = regionDistricts.find((x) => x.name === e.target.value);
            if (d) { setDraft({ ...draft, city: d.name, lat: d.lat, lng: d.lng, accuracy: null, address: '' }); setCenterKey(String(Date.now())); }
          }}>
            {regionDistricts.map((d) => <option key={d.id} value={d.name}>{d.name}</option>)}
          </select>
          <button type="button" className="btn btn-soft" onClick={gps}><IconGps /><span>GPS aniqlash</span></button>
        </div>

        {locOpen && (
          <MapView
            height={290}
            center={[draft.lat, draft.lng]}
            centerKey={centerKey}
            markers={[{ id: 'me', lat: draft.lat, lng: draft.lng, label: 'M', color: '#DC2626', size: 32, draggable: true }]}
            accuracy={draft.accuracy ? { lat: draft.lat, lng: draft.lng, radius: draft.accuracy } : null}
            onPick={(lat, lng) => pick(lat, lng)}
          />
        )}

        <div className="grid-2">
          <div>
            <label className="field-label">Manzil {busy && <span className="spinner" style={{ width: 12, height: 12, borderWidth: 2, verticalAlign: -2 }} />}</label>
            <input className="input" value={draft.address} onChange={(e) => setDraft({ ...draft, address: e.target.value })} placeholder="Ko‘cha, uy" />
          </div>
          <div>
            <label className="field-label">Mo‘ljal</label>
            <input className="input" value={draft.landmark} onChange={(e) => setDraft({ ...draft, landmark: e.target.value })} placeholder="Masalan: maktab yonida" />
          </div>
        </div>
        <span className="tabular" style={{ fontSize: 11.5, fontFamily: 'monospace', color: 'var(--ink-2)' }}>
          {draft.lat.toFixed(6)}, {draft.lng.toFixed(6)}{draft.accuracy ? ` • ±${draft.accuracy} m` : ''}
        </span>

        <div className="row g-2" style={{ justifyContent: 'flex-end' }}>
          <button type="button" className="btn btn-outline" onClick={() => setLocOpen(false)}>Bekor qilish</button>
          <button type="button" className="btn btn-primary" onClick={save}>Manzilni tasdiqlash</button>
        </div>
      </div>
    </Modal>
  );
}
