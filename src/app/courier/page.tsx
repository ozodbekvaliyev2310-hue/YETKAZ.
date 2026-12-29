'use client';

import { useCallback, useEffect, useState } from 'react';
import { FrozenScreen, useFrozen } from '@/components/panel/Frozen';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { AccessDenied, PanelLoading, PanelShell, usePanelAccess } from '@/components/panel/PanelShell';
import { OwnerPassword, needsPassword } from '@/components/panel/OwnerPassword';
import { CourierPanel } from '@/components/panel/CourierPanel';

export default function CourierPage() {
  const { status, profile } = usePanelAccess(['courier'], '/courier/');
  const [section, setSection] = useState('deliveries');
  const shop = profile?.store_id;
  const [store, setStore] = useState<Store | null>(null);
  const load = useCallback(() => { if (shop && !document.hidden) supabase.from('stores').select('*').eq('id', shop).maybeSingle().then(({ data }) => { if (data) setStore(data as Store); }); }, [shop]);
  useEffect(() => { load(); const t = setInterval(load, 60000); return () => clearInterval(t); }, [load]);
  const frozen = useFrozen(store);
  if (status === 'loading') return <PanelLoading />;
  if (status === 'denied' || !profile) return <AccessDenied profile={profile!} need="kuryerlar" />;
  if (needsPassword(profile)) return <OwnerPassword />;
  if (frozen && store) return <FrozenScreen store={store} />;
  return (
    <PanelShell role="courier" title={profile.panel ? 'Kuryer paneli' : undefined} nav={[{ key: 'deliveries', label: 'Yetkazishlar', icon: 'motorbike' }]} section={section} onSection={setSection}>
      <CourierPanel me={profile} />
    </PanelShell>
  );
}
