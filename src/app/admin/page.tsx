'use client';

import { tj } from '@/lib/i18n';
import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSection } from '@/lib/resume';
import { TIcon } from '@/components/Icons';
import { supabase } from '@/lib/supabase';
import { AccessDenied, PanelLoading, PanelShell, usePanelAccess, type NavItem } from '@/components/panel/PanelShell';
import { AdminApplications, AdminMahallas, AdminOrders, AdminSettings, AdminStats, AdminStores, AdminUsers, AuditLog } from '@/components/panel/AdminPanel';
import { AdminShops } from '@/components/panel/AdminShops';
import { PanelGuide } from '@/components/panel/PanelGuide';
import { Blacklist } from '@/components/panel/Blacklist';

function AdminInner() {
  const { status, profile } = usePanelAccess(['pro_admin', 'super_admin'], '/admin/');
  const want = useSearchParams().get('b');
  const [picked, setSection] = useSection('admin', 'apps');
  // Belgi manzildan olib tashlanadi: aks holda qayta kirganda tanlangan bo'lim o'rniga doim Arizalar ochilardi
  useEffect(() => { if (want !== 'apps') return; setSection('apps'); if (window.location.pathname === '/admin/') window.history.replaceState(null, '', '/admin/'); }, [want]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pending, setPending] = useState(0);
  const [couriers, setCouriers] = useState(0);
  const [refunds, setRefunds] = useState(0);
  const [ending, setEnding] = useState(0); // 3 kun ichida tugaydigan tariflar (tugagani muzlaydi)
  const [bump, setBump] = useState(0);

  useEffect(() => {
    if (status !== 'ok') return;
    supabase.from('stores').select('id').eq('status', 'PENDING').limit(500).then(({ data }) => { if (data) setPending(data.length); });
    supabase.from('courier_applications').select('id').eq('status', 'NEW').limit(500).then(({ data }) => { if (data) setCouriers(data.length); });
    supabase.from('stores').select('id').eq('status', 'APPROVED').gt('plan_paid_until', new Date().toISOString()).lte('plan_paid_until', new Date(Date.now() + 3 * 864e5).toISOString()).limit(500).then(({ data }) => { if (data) setEnding(data.length); });
    supabase.rpc('order_counts', {}).then(({ data }) => { if (data) setRefunds(Number((data as { refund?: number }).refund || 0)); });
  }, [status, picked, bump]);

  // Yangi ariza soni panel ochiq turganda ham yangilanadi
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setBump((n) => n + 1); }, 20000); return () => clearInterval(t); }, []);

  if (status === 'loading') return <PanelLoading />;
  if (status === 'denied' || !profile) return <AccessDenied profile={profile!} need="administratorlar" />;
  const sup = profile.role === 'super_admin';
  const all: NavItem[] = [
    { key: 'stats', label: 'Moliyaviy tahlil', icon: 'chart-bar' },
    ...(sup ? [] : [{ key: 'stores', label: 'Do‘konlar', icon: 'building-store', badge: pending }]), // Super Adminda hammasi "Do'konlar" bo'limida
    { key: 'orders', label: 'Buyurtmalar', icon: 'receipt', badge: refunds },
    ...(sup ? [
      { key: 'blacklist', label: 'Qora ro‘yxat', icon: 'ban' },
      { key: 'users', label: 'Foydala\u00ADnuvchilar', icon: 'users' },
      { key: 'geo', label: 'MFY ro‘yxati', icon: 'map-2' },
      { key: 'settings', label: 'Sozlamalar', icon: 'settings' },
    ] : []),
    { key: 'audit', label: 'Audit jurnal', icon: 'list-check' },
  ];
  // Super Admin: kundalik ish 2 ta bo'limda — Arizalar va Do'konlar. Kamdan-kam kerak bo'ladiganlari "Yana" ichida
  const known = all.some((n) => n.key === picked);
  const section = sup ? (known || picked === 'shops' || picked === 'more' ? picked : 'apps') : known ? picked : 'stats';
  const nav: NavItem[] = !sup ? all : [
    { key: 'apps', label: 'Arizalar', icon: 'file-text', badge: pending + couriers },
    { key: 'shops', label: 'Do‘konlar', icon: 'building-store', badge: ending },
    { key: 'more', label: 'Yana', icon: 'settings', badge: refunds },
  ];
  return (
    <PanelShell role={profile.role} nav={nav} section={sup && known ? 'more' : section} onSection={setSection} noGuide={sup}>
      {sup && known && <button type="button" className="btn btn-outline btn-sm" style={{ marginBottom: 14 }} onClick={() => setSection('more')}>{tj('{0}Yana', <TIcon name="chevron-left" size={16} sw={2.2} />)}</button>}
      {section === 'shops' && sup && <AdminShops />}
      {section === 'more' && sup && <PanelGuide role="super_admin" title="Qo‘shimcha" keys={all.map((n) => n.key)} onPick={setSection} />}
      {section === 'apps' && sup && <AdminApplications key={couriers && !pending ? 'k' : 's'} stores={pending} couriers={couriers} onChange={() => setBump((n) => n + 1)} />}
      {section === 'stats' && <AdminStats />}
      {section === 'stores' && !sup && <AdminStores canEdit={false} />}
      {section === 'orders' && <AdminOrders canEdit={sup} />}
      {section === 'blacklist' && sup && <div className="col g-3"><h2 style={{ fontSize: 20, fontWeight: 800 }}>Qora ro‘yxat</h2><Blacklist all /></div>}
      {section === 'users' && sup && <AdminUsers />}
      {section === 'geo' && sup && <AdminMahallas />}
      {section === 'settings' && sup && <AdminSettings />}
      {section === 'audit' && <AuditLog />}
    </PanelShell>
  );
}

export default function AdminPage() {
  return <Suspense fallback={<PanelLoading />}><AdminInner /></Suspense>;
}
