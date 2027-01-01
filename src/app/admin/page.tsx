'use client';

import { Suspense, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useSection } from '@/lib/resume';
import { supabase } from '@/lib/supabase';
import { AccessDenied, PanelHub, PanelLoading, PanelShell, usePanelAccess, type NavItem } from '@/components/panel/PanelShell';
import { CourierApplications, StoreApplications, AdminMahallas, AdminOrders, AdminSettings, AdminStats, AdminStores, AdminUsers, AuditLog } from '@/components/panel/AdminPanel';
import { AdminShops } from '@/components/panel/AdminShops';
import { HelpDesk } from '@/components/panel/HelpDesk';
import { Blacklist } from '@/components/panel/Blacklist';

const MORE: Record<string, string> = {
  stats: 'Hamma do‘konlar savdosi', orders: 'Hamma buyurtmalar, qaytariladigan pul', blacklist: 'Soxta buyurtma bergan raqamlar', users: 'Kimga qaysi panel ochiladi',
  couriers: 'Kuryerni do‘kon o‘zi tanlaydi, siz kuzatasiz', geo: 'Mahalla qo‘shish va o‘chirish', settings: 'Tarif narxi va xizmat haqi', audit: 'Kim, qachon, nima qilgani',
};

function AdminInner() {
  const { status, profile } = usePanelAccess(['pro_admin', 'super_admin'], '/admin/');
  const want = useSearchParams().get('b');
  const [picked, setSection] = useSection('admin', 'apps');
  // Belgi manzildan olib tashlanadi: aks holda qayta kirganda tanlangan bo'lim o'rniga doim Arizalar ochilardi
  useEffect(() => { if (want !== 'apps' && want !== 'shops' && want !== 'more' && want !== 'help' && want !== 'couriers') return; setSection(want); if (window.location.pathname === '/admin/') window.history.replaceState(null, '', '/admin/'); }, [want]); // eslint-disable-line react-hooks/exhaustive-deps
  const [pending, setPending] = useState(0);
  const [couriers, setCouriers] = useState(0);
  const [refunds, setRefunds] = useState(0);
  const [ending, setEnding] = useState(0); // 3 kun ichida tugaydigan tariflar (tugagani muzlaydi)
  const [cheks, setCheks] = useState(0); // tekshirilmagan uzaytirish cheklari (081)
  const [asks, setAsks] = useState(0); // javob kutayotgan murojaatlar (063)
  const [bump, setBump] = useState(0);

  useEffect(() => {
    if (status !== 'ok') return;
    supabase.from('stores').select('id').eq('status', 'PENDING').limit(500).then(({ data }) => { if (data) setPending(data.length); });
    supabase.from('courier_applications').select('id').eq('status', 'NEW').limit(500).then(({ data }) => { if (data) setCouriers(data.length); });
    supabase.rpc('stores_full').select('id,status,plan_paid_until').eq('status', 'APPROVED').gt('plan_paid_until', new Date().toISOString()).lte('plan_paid_until', new Date(Date.now() + 3 * 864e5).toISOString()).limit(500).then(({ data }) => { if (data) setEnding((data as unknown[]).length); });
    if (profile?.role === 'super_admin') supabase.from('plan_payments').select('id,stores!inner(status)').eq('state', 'YANGI').neq('stores.status', 'PENDING').limit(500).then(({ data }) => { if (data) setCheks(data.length); });
    if (profile?.role === 'super_admin') supabase.rpc('help_list', {}).then(({ data }) => { if (data) setAsks((data as { wait: boolean }[]).filter((x) => x.wait).length); });
    supabase.rpc('order_counts', {}).then(({ data }) => { if (data) setRefunds(Number((data as { refund?: number }).refund || 0)); });
  }, [status, picked, bump, profile?.role]);

  // Yangi ariza soni panel ochiq turganda ham yangilanadi
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === 'visible') setBump((n) => n + 1); }, 20000); return () => clearInterval(t); }, []);

  if (status === 'loading') return <PanelLoading />;
  if (status === 'denied' || !profile) return <AccessDenied profile={profile!} need="administratorlar" />;
  const sup = profile.role === 'super_admin';
  const all: NavItem[] = [
    { key: 'stats', label: 'Pul va savdo', icon: 'chart-bar' },
    ...(sup ? [] : [{ key: 'stores', label: 'Do‘konlar', icon: 'building-store', badge: pending }]), // Super Adminda hammasi "Do'konlar" bo'limida
    { key: 'orders', label: 'Buyurtmalar', icon: 'receipt', badge: refunds },
    ...(sup ? [
      { key: 'blacklist', label: 'Qora ro‘yxat', icon: 'ban' },
      { key: 'users', label: 'Foydalanuvchilar', icon: 'users' },
      { key: 'geo', label: 'Mahallalar (MFY)', icon: 'map-2' },
      { key: 'settings', label: 'Tarif narxlari', icon: 'settings' },
    ] : []),
    ...(sup ? [{ key: 'couriers', label: 'Kuryer arizalari', icon: 'motorbike', badge: couriers }] : []),
    { key: 'audit', label: 'Kim nima qildi', icon: 'list-check' },
  ];
  // "7" paneli: do'kon qo'shish — Arizalar va Do'konlar, hamma yozgan Murojaatlar (063). Do'kon ishlari shu do'konning o'z panelida,
  // saytning kam kerak sozlamalari Profil → "Sayt sozlamalari"da (?b=more)
  const known = all.some((n) => n.key === picked);
  const section = sup ? (known || picked === 'shops' || picked === 'help' || picked === 'more' ? picked : 'apps') : known ? picked : 'stats';
  const nav: NavItem[] = !sup ? all : [
    { key: 'apps', label: 'Arizalar', icon: 'file-text', badge: pending },
    { key: 'shops', label: 'Do‘konlar', icon: 'building-store', badge: cheks || ending },
    { key: 'help', label: 'Murojaatlar', icon: 'message-circle', badge: asks },
  ];
  return (
    <PanelShell role={profile.role} nav={nav} section={section} parent={!sup ? undefined : known ? 'more' : section === 'more' ? 'apps' : undefined} parentLabel="Sayt sozlamalari" sectionTitle={section === 'more' ? 'Sayt sozlamalari' : all.find((n) => n.key === section)?.label} onSection={setSection}>
      {section === 'shops' && sup && <AdminShops />}
      {section === 'help' && sup && <HelpDesk onChange={() => setBump((n) => n + 1)} />}
      {section === 'more' && sup && <PanelHub groups={[{ title: 'Kam kerak bo‘ladi', rows: all.map((n) => ({ ...n, text: MORE[n.key] })) }]} onPick={(k) => { setSection(k); window.scrollTo({ top: 0 }); }} />}
      {section === 'apps' && sup && <StoreApplications onChange={() => setBump((n) => n + 1)} />}
      {section === 'couriers' && sup && <CourierApplications onChange={() => setBump((n) => n + 1)} />}
      {section === 'stats' && <AdminStats />}
      {section === 'stores' && !sup && <AdminStores canEdit={false} />}
      {section === 'orders' && <AdminOrders canEdit={sup} />}
      {section === 'blacklist' && sup && <Blacklist all />}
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
