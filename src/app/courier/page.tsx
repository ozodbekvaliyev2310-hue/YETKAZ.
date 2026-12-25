'use client';

import { useState } from 'react';
import { AccessDenied, PanelLoading, PanelShell, usePanelAccess } from '@/components/panel/PanelShell';
import { OwnerPassword, needsPassword } from '@/components/panel/OwnerPassword';
import { CourierPanel } from '@/components/panel/CourierPanel';

export default function CourierPage() {
  const { status, profile } = usePanelAccess(['courier'], '/courier/');
  const [section, setSection] = useState('deliveries');
  if (status === 'loading') return <PanelLoading />;
  if (status === 'denied' || !profile) return <AccessDenied profile={profile!} need="kuryerlar" />;
  if (needsPassword(profile)) return <OwnerPassword />;
  return (
    <PanelShell role="courier" title={profile.panel ? 'Kuryer paneli' : undefined} nav={[{ key: 'deliveries', label: 'Yetkazishlar', icon: 'motorbike' }]} section={section} onSection={setSection}>
      <CourierPanel me={profile} />
    </PanelShell>
  );
}
