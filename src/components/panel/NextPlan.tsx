'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { fmt, longPlan, monthlyPlan, planPrice, promoLeft } from '@/lib/format';
import { supabase, errText } from '@/lib/supabase';
import type { Store } from '@/lib/types';

/** Keyingi to'lov: oylik yoki 3 oylik, xohlagan payt (079). Hozirgi to'langan muddat o'zgarmaydi */
export function NextPlan({ store, onDone }: { store: Store; onDone?: () => void }) {
  const { plans, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const month = monthlyPlan(plans), long = longPlan(plans), cur = plans.find((p) => p.id === store.plan_id);
  if (!month || !long || cur?.is_custom || store.custom_price != null) return null;
  const on = cur?.is_trial ? month.id : store.plan_id;
  const pick = async (id: string) => {
    if (id === on || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc('choose_plan', { p_plan: id });
    setBusy(false);
    if (error) toast(errText(error), 'error'); else { toast('Keyingi to‘lov tanlandi. To‘langan muddatingiz o‘zgarmadi'); onDone?.(); }
  };
  return (
    <div><span className="field-label">Keyingi to‘lovni tanlang</span>
      <div className="plan-pick">{[month, long].map((p) => { const pr = planPrice(p, null, store.launch_price); return (
        <button key={p.id} type="button" className={'plan-opt' + (on === p.id ? ' active' : '')} aria-pressed={on === p.id} disabled={busy} onClick={() => pick(p.id)}><strong>{p.name}</strong><span className="tabular">{promoLeft(p, store) ? fmt(p.first_price ?? 0) : pr.amount} {pr.per}</span></button>); })}</div>
    </div>
  );
}
