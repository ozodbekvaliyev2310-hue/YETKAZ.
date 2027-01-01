'use client';

import { TrialMoved, TrialSend } from '@/components/StoreRules';
import { tj } from '@/lib/i18n';
import { NotifyToggle } from '@/components/panel/NotifyToggle';
import { WaitInstall } from '@/components/panel/AlertSetup';
import { TelegramReminders } from '@/components/panel/TelegramReminders';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { ErrorBox, Loader } from '@/components/ui';
import { panelPath } from '@/components/panel/PanelShell';
import { OwnerSteps } from '@/components/OwnerFlow';
import { PlatformPay } from '@/components/PlatformPay';
import { CHECK_TIME, SUPPORT_TG, SUPPORT_TG_URL, planDue, paidTrial } from '@/lib/format';

/** Panel markazi: ishchini o'z paneliga olib boradi; do‘kon egasiga ariza qaysi bosqichdaligini ko'rsatadi */
export default function PanelHub() {
  const { ready, session, profile, plans, refreshProfile } = useApp();
  const router = useRouter();
  const [store, setStore] = useState<Store | null | undefined>(undefined);
  const [bad, setBad] = useState('');
  const uid = profile?.role === 'customer' ? profile.id : null;

  useEffect(() => {
    if (!ready) return;
    if (!session) { router.replace('/login/?next=/panel/'); return; }
    if (profile && profile.role !== 'customer') router.replace(panelPath(profile.role));
  }, [ready, session, profile, router]);

  const load = useCallback(async () => {
    if (!uid) return;
    const { data, error } = await supabase.rpc('stores_full').select('*').eq('owner_id', uid).maybeSingle();
    if (error) { setBad(errText(error)); return; } // “Hali do‘koningiz yo‘q” deb aldamaydi: har 10 soniyada o'zi qayta so'raydi
    setBad('');
    const s = (data as Store) || null;
    setStore(s);
    if (s?.status === 'APPROVED') await refreshProfile(); // roli "sotuvchi"ga o'tdi — o'z paneliga o'tkaziladi
  }, [uid, refreshProfile]);
  // Tasdiqlanishini shu sahifada kutsa ham bo'ladi: har 10 soniyada o'zi tekshiradi
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 10000); return () => clearInterval(t); }, [load]);

  if (!ready || !profile || profile.role !== 'customer') return <Loader />;
  if (store === undefined) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader />;
  if (!store) {
    return (
      <div className="card col g-3 ow-wrap" style={{ textAlign: 'center' }}>
        <h1 className="auth-title">Hali do‘koningiz yo‘q</h1>
        <p style={{ fontSize: 14, color: 'var(--muted)' }}>Panel do‘kon egasi, xodim, kuryer va admin uchun.</p>
        <Link href="/pricing/" className="btn btn-primary">Do‘kon ochish</Link>
      </div>
    );
  }
  const due = planDue(store, plans);
  return (
    <div className="col g-4 ow-wrap">
      <div className="card col g-3" style={{ padding: 18 }}>
        <h1 className="auth-title" style={{ textAlign: 'left' }}>{store.name}</h1>
        {store.status === 'BLOCKED'
          ? <div className="notice red">{tj('Ariza rad etilgan yoki do‘kon bloklangan. Sababini so‘rang: {0}', <a className="warn-link" href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer">{SUPPORT_TG}</a>)}</div>
          : <>{store.trial_moved && store.plan_id === paidTrial(plans)?.id && store.status === 'PENDING' && <TrialMoved plan={paidTrial(plans)} />}<OwnerSteps store={store} free={due.amount === 0} /><p className="auth-note"><strong>{CHECK_TIME}</strong></p><p className="auth-note">Tasdiqlangan zahoti panel shu yerda o‘zi ochiladi. Boshqa telefondan ham raqamingiz va parolingiz bilan kirasiz.</p><p className="auth-note">{tj('Savolingiz bo‘lsa: {0}', <a className="warn-link" href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer">{SUPPORT_TG}</a>)}</p></>}
      </div>
      {store.status === 'PENDING' && due.amount === 0 && <TrialSend store={store} />}
      {store.status === 'PENDING' && <TelegramReminders hideWhenLinked kind="wait" />}
      {store.status === 'PENDING' && <WaitInstall />}
      {store.status === 'PENDING' && <NotifyToggle wide testTitle="YETKAZGO" testUrl="/panel/" />}
      {store.status === 'PENDING' && due.amount !== 0 && <PlatformPay amount={due.amount} was={due.was} planName={due.name} storeName={store.name} app={store} phone={store.phone} />}
    </div>
  );
}
