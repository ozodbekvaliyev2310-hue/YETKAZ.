'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSection } from '@/lib/resume';
import { supabase } from '@/lib/supabase';
import { AccessDenied, PanelLoading, PanelShell, usePanelAccess, type NavItem } from '@/components/panel/PanelShell';
import { AdminApplications, AdminMahallas, AdminOrders, AdminSettings, AdminStats, AdminStores, AdminUsers, AuditLog } from '@/components/panel/AdminPanel';
import { Blacklist } from '@/components/panel/Blacklist';

function AdminInner() {
  const { status, profile } = usePanelAccess(['pro_admin', 'super_admin'], '/admin/');
  const want = useSearchParams().get('b');
  const [picked, setSection] = useSection('admin', want === 'apps' ? 'apps' : 'stats');
  // Belgi manzildan olib tashlanadi: aks holda qayta kirganda tanlangan bo'lim o'rniga doim Arizalar ochilardi
  useEffect(() => { if (want !== 'apps') return; setSection('apps'); if (window.location.pathname === '/admin/') window.history.replaceState(null, '', '/admin/'); }, [want]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pending, setPending] = useState(0);
  const [couriers, setCouriers] = useState(0);
  const [refunds, setRefunds] = useState(0);
  const [bump, setBump] = useState(0);

  useEffect(() => {
    if (status !== 'ok') return;
    supabase.from('stores').select('id').eq('status', 'PENDING').limit(500).then(({ data }) => setPending((data || []).length));
    supabase.from('courier_applications').select('id').eq('status', 'NEW').limit(500).then(({ data }) => setCouriers((data || []).length));
    supabase.rpc('order_counts', {}).then(({ data }) => setRefunds(Number((data as { refund?: number } | null)?.refund || 0)));
  }, [status, picked, bump]);

  // Yangi ariza soni panel ochiq turganda ham yangilanadi
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setBump((n) => n + 1); }, 20000); return () => clearInterval(t); }, []);

  if (status === 'loading') return <PanelLoading />;
  if (status === 'denied' || !profile) return <AccessDenied profile={profile!} need="administratorlar" />;
  const sup = profile.role === 'super_admin';
  const nav: NavItem[] = [
    ...(sup ? [{ key: 'apps', label: 'Arizalar', icon: 'file-text', badge: pending + couriers }] : []),
    { key: 'stats', label: 'Moliyaviy tahlil', icon: 'chart-bar' },
    { key: 'stores', label: sup ? 'Moderatsiya' : 'Do‘konlar', icon: 'building-store', badge: sup ? 0 : pending },
    { key: 'orders', label: 'Buyurtmalar', icon: 'receipt', badge: refunds },
    ...(sup ? [
      { key: 'blacklist', label: 'Qora ro‘yxat', icon: 'ban' },
      { key: 'users', label: 'Foydala\u00ADnuvchilar', icon: 'users' },
      { key: 'geo', label: 'MFY ro‘yxati', icon: 'map-2' },
      { key: 'settings', label: 'Sozlamalar', icon: 'settings' },
    ] : []),
    { key: 'audit', label: 'Audit jurnal', icon: 'list-check' },
  ];
  const section = nav.some((n) => n.key === picked) ? picked : 'stats';
  return (
    <PanelShell role={profile.role} nav={nav} section={section} onSection={setSection}>
      {section === 'apps' && sup && <AdminApplications key={couriers && !pending ? 'k' : 's'} stores={pending} couriers={couriers} onChange={() => setBump((n) => n + 1)} />}
      {section === 'stats' && <AdminStats />}
      {section === 'stores' && <AdminStores canEdit={sup} />}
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
