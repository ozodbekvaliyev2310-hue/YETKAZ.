'use client';

import { useState } from 'react';
import { tf, tj } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { fmt, isPaid, orderNo } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import type { Order } from '@/lib/types';

/** To'lov belgisi (081): “Yetkazildi” to'landi degani emas. Pulni olgan odam belgilaydi, kartani egasi tasdiqlaydi */
export function PaidMark({ o, onDone }: { o: Order; onDone: () => void }) {
  const { toast, ask } = useApp();
  const [busy, setBusy] = useState(false);
  if (isPaid(o) || o.payment_status !== 'TOLANMADI') return null;
  const mark = async (how: 'NAQD_OLINDI' | 'KARTA_KELDI') => {
    if (!(await ask(how === 'NAQD_OLINDI' ? tf('{0}: mijozdan {1} naqd oldingizmi?', orderNo(o.id), fmt(o.total)) : tf('{0}: mijoz do‘kon kartasiga {1} o‘tkazdim dedimi? Uni do‘kon egasi tekshiradi.', orderNo(o.id), fmt(o.total)), how === 'NAQD_OLINDI' ? 'Ha, naqd oldim' : 'Ha, o‘tkazdi'))) return;
    setBusy(true);
    const { error } = await supabase.rpc('courier_paid', { p_order_id: o.id, p_how: how });
    setBusy(false);
    if (error) toast(errText(error), 'error'); else toast(how === 'NAQD_OLINDI' ? 'Naqd olindi deb yozildi' : 'Do‘kon egasi kartasini tekshirib tasdiqlaydi');
    onDone();
  };
  const sent = o.payment_method === 'TRANSFER' && !!o.transfer_at && !o.transfer_no_at;
  return (
    <div className="notice oc-pay">
      <span>{sent ? 'To‘lov tekshirilmoqda: do‘kon egasi tasdiqlaydi. Mijozdan pul so‘ramang.' : tj('To‘lov belgilanmagan: {0}', <strong className="tabular">{fmt(o.total)}</strong>)}</span>
      <div className="row g-2 wrap">
        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => mark('NAQD_OLINDI')}>Naqd olindi</button>
        {!sent && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => mark('KARTA_KELDI')}>Kartaga o‘tkazdi</button>}
      </div>
    </div>
  );
}
