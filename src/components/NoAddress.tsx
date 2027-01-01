'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import type { Order } from '@/lib/types';

/** 088: mijoz "do'kon qo'ng'iroq qilsin" degan zakaz. Qo'ng'iroqda aytilgan manzil shu yerda yoziladi, kuryerga ham ko'rinadi */
export function NoAddress({ o, onDone }: { o: Order; onDone: () => void }) {
  const { toast } = useApp();
  const [v, setV] = useState(''), [busy, setBusy] = useState(false);
  if (!o.no_address || ['YETKAZILDI', 'BEKOR', 'RAD_ETILDI'].includes(o.status)) return null;
  const save = async () => {
    setBusy(true);
    const { error } = await supabase.rpc('order_address_add', { p_order: o.id, p_address: v });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    toast('Manzil saqlandi'); onDone();
  };
  return (
    <div className="notice no-addr">
      <strong>Manzil yo‘q. Mijozga qo‘ng‘iroq qilib, manzilni so‘rang.</strong>
      <input className="input" value={v} maxLength={200} onChange={(e) => setV(e.target.value)} placeholder="Mijoz aytgan manzil" aria-label="Mijoz aytgan manzil" />
      <button type="button" className="btn btn-outline btn-sm" disabled={busy || v.trim().length < 3} onClick={save}>Manzilni saqlash</button>
    </div>
  );
}
