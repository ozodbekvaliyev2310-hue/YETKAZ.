'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useApp } from '@/lib/app';
import { nowMs } from '@/lib/clock';
import { planDue, SUPPORT_TG, SUPPORT_TG_URL } from '@/lib/format';
import { tj } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { TIcon } from '../Icons';
import { PlatformPay } from '../PlatformPay';
import { NextPlan } from './NextPlan';

const ended = (s: Store) => !s.plan_paid_until || new Date(s.plan_paid_until).getTime() <= nowMs();
const suspect = (s: Store) => s.status === 'BLOCKED' || (s.status === 'APPROVED' && ended(s));

/**
 * Do'kon muzlaganmi (054). undefined — hali noma'lum. Asosiy to'siq bazada, bu faqat ekran uchun.
 * Tugallanmagan zakaz bor paytda baza "yo'q" deydi: panel zakaz tugaguncha ochiq turadi.
 */
export function useFrozen(store: Store | null | undefined): boolean | undefined {
  const [v, setV] = useState<{ key: string; on: boolean } | null>(null);
  const [, tick] = useState(0);
  const may = !!store && suspect(store);
  const key = store ? store.id + store.status + store.plan_paid_until : '';
  const id = store?.id;
  const ask = useCallback(async () => {
    if (document.hidden || !id) return;
    tick((n) => n + 1); // panel ochiq turganda muddat tugasa ham sezilsin
    if (!may) return;
    const { data, error } = await supabase.rpc('store_frozen', { p_store: id });
    if (!error) setV({ key, on: data === true });
  }, [id, may, key]);
  useEffect(() => { ask(); const t = setInterval(ask, may ? 20000 : 60000); return () => clearInterval(t); }, [ask, may]);
  return !store || !may ? false : v?.key === key ? v.on : undefined;
}

/** Muzlagan do'kon paneli o'rnida. owner — to'lov kartasi ham chiqadi */
export function FrozenScreen({ store, owner, onChange }: { store: Store; owner?: boolean; onChange?: () => void }) {
  const { plans } = useApp();
  const due = planDue({ ...store, status: 'APPROVED' }, plans), pay = ended(store);
  return (
    <div className="col g-4 ow-wrap">
      <div className="card rs-empty">
        <span><TIcon name="lock" size={28} sw={2} /></span>
        <strong>Do‘kon muzlatilgan</strong>
        <p>{store.name}</p>
        <p>{!owner ? 'Do‘kon qayta ochilgach, panel shu yerda o‘zi ochiladi. Do‘kon egasiga ayting.' : pay ? 'Tarif muddati tugagan. To‘lov qiling: tasdiqlangach do‘kon va panellar o‘zi ochiladi.' : 'Do‘konni YETKAZGO administratori to‘xtatgan.'}</p>
        <p>Mahsulotlar, zakazlar va mijozlar saqlanib turibdi.</p>
        {owner && !pay && <p>{tj('Sababini so‘rang: {0}', <a className="warn-link" href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer">{SUPPORT_TG}</a>)}</p>}
        <Link href="/profile/" className="btn btn-outline">Profil</Link>
      </div>
      {owner && pay && store.status === 'APPROVED' && <NextPlan store={store} onDone={onChange} />}
      {owner && pay && <PlatformPay amount={due.amount} was={due.was} planName={due.name} storeName={store.name} app={store} phone={store.phone} renew />}
    </div>
  );
}
