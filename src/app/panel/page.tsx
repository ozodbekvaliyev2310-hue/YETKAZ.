'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { Loader } from '@/components/ui';
import { panelPath } from '@/components/panel/PanelShell';

/** Panel markazi: foydalanuvchini o'z roli paneliga yo'naltiradi */
export default function PanelHub() {
  const { ready, session, profile, refreshProfile } = useApp();
  const router = useRouter();
  const [store, setStore] = useState<Store | null | undefined>(undefined);

  useEffect(() => {
    if (!ready) return;
    if (!session) { router.replace('/login/?next=/panel/'); return; }
    if (profile && profile.role !== 'customer') router.replace(panelPath(profile.role));
  }, [ready, session, profile, router]);

  const loadStore = useCallback(async () => {
    if (!profile || profile.role !== 'customer') return;
    const { data } = await supabase.from('stores').select('*').eq('owner_id', profile.id).maybeSingle();
    setStore((data as Store) || null);
  }, [profile]);
  useEffect(() => { loadStore(); }, [loadStore]);

  if (!ready || !profile || profile.role !== 'customer' || store === undefined) return <Loader />;

  return (
    <div className="card col g-3" style={{ padding: 28, maxWidth: 560, margin: '0 auto', textAlign: 'center', alignItems: 'center' }}>
      <h1 style={{ fontSize: 22, fontWeight: 800 }}>Panel</h1>
      {store ? (
        <>
          <p style={{ fontSize: 14, color: 'var(--muted)' }}><strong>{store.name}</strong> arizasi {store.status === 'PENDING' ? 'ko‘rib chiqilmoqda' : store.status === 'BLOCKED' ? 'rad etilgan yoki bloklangan' : 'tasdiqlangan'}.</p>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => { refreshProfile(); loadStore(); }}>Holatni yangilash</button>
        </>
      ) : (
        <>
          <p style={{ fontSize: 14, color: 'var(--muted)' }}>Panel do‘kon egalari, xodimlar, kuryerlar va administratorlar uchun. Do‘koningizni platformaga qo‘shing.</p>
          <Link href="/pricing/" className="btn btn-primary">Do‘kon ochish</Link>
        </>
      )}
    </div>
  );
}
