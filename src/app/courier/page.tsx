'use client';

import { useCallback, useEffect, useState } from 'react';
import { FrozenScreen, useFrozen } from '@/components/panel/Frozen';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { AccessDenied, PanelLoading, PanelShell, usePanelAccess } from '@/components/panel/PanelShell';
import { OwnerPassword, needsPassword } from '@/components/panel/OwnerPassword';
import { CourierPanel, type CourierTab } from '@/components/panel/CourierPanel';

export default function CourierPage() {
  const { status, profile } = usePanelAccess(['courier'], '/courier/');
  const [section, setSection] = useState<CourierTab>('free');
  const [n, setN] = useState({ free: 0, mine: 0 });
  const counts = useCallback((free: number, mine: number) => setN((x) => (x.free === free && x.mine === mine ? x : { free, mine })), []);
  const shop = profile?.store_id;
  const [store, setStore] = useState<Store | null>(null);
  const load = useCallback(() => { if (shop && !document.hidden) supabase.rpc('stores_full').select('*').eq('id', shop).maybeSingle().then(({ data }) => { if (data) setStore(data as Store); }); }, [shop]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  const frozen = useFrozen(store);
  if (status === 'loading') return <PanelLoading />;
  if (status === 'denied' || !profile) return <AccessDenied profile={profile!} need="kuryerlar" />;
  if (needsPassword(profile)) return <OwnerPassword />;
  if (frozen && store) return <FrozenScreen store={store} />;
  return (
    <PanelShell role="courier" title={store?.name || 'Kuryer paneli'} subtitle={store ? 'Kuryer paneli' : undefined} section={section} onSection={(k) => setSection(k as CourierTab)} nav={[
      { key: 'free', label: 'Yangi', icon: 'package', badge: n.free },
      { key: 'mine', label: 'Menda', icon: 'motorbike', badge: n.mine },
      { key: 'history', label: 'Tarix', icon: 'list-check' },
      { key: 'profil', label: 'Profil', icon: 'user', href: '/profile/' },
    ]} status={<span />}>
      <CourierPanel me={profile} tab={section} setTab={setSection} onCounts={counts} />
    </PanelShell>
  );
}
