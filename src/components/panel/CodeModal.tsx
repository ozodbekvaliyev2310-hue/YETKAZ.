'use client';

import { useEffect, useState } from 'react';
import { tf, tj } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { orderNo } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import type { Order } from '@/lib/types';
import { TIcon } from '../Icons';
import { Modal, ModalHead } from '../ui';

/** Topshirish (074): kuryer mijozdagi 4 xonali kodni yozadi. Mijoz aytolmasa kodsiz ham topshiriladi, lekin do'kon egasi buni ko'radi */
export function CodeModal({ o, onClose, onDone }: { o: Order | null; onClose: () => void; onDone: () => void }) {
  const { toast, ask } = useApp();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setCode(''); setErr(''); }, [o?.id]);
  const send = async (nocode: boolean) => {
    if (!o) return;
    if (!nocode && code.length !== 4) { setErr('Mijozdagi 4 ta raqamni yozing'); return; }
    if (nocode && !(await ask(tf('{0} kodsiz topshirildimi? Do‘kon egasi buni ko‘radi.', orderNo(o.id)), 'Ha, topshirdim'))) return;
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('courier_deliver', { p_order_id: o.id, p_code: code || null, p_nocode: nocode });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    const r = data as { ok: boolean; left?: number };
    if (!r.ok) { setCode(''); setErr(r.left ? tf('Kod noto‘g‘ri. Yana {0} marta yozsa bo‘ladi', r.left) : 'Kod 5 marta noto‘g‘ri yozildi. Pastdagi “Mijoz kodni aytolmadi”ni bosing'); return; }
    toast(tf('{0} yetkazildi', orderNo(o.id))); onClose(); onDone();
  };
  return (
    <Modal open={!!o} onClose={onClose}>
      {o && <form className="col g-3" noValidate onSubmit={(e) => { e.preventDefault(); send(false); }}>
        <ModalHead title="Mijozdan kodni so‘rang" sub={tf('{0}: 4 ta raqam mijozning buyurtma sahifasida turadi', orderNo(o.id))} onClose={onClose} />
        <input id="kd-code" className="input kd-in tabular" value={code} inputMode="numeric" autoComplete="off" maxLength={4} autoFocus placeholder="0000" aria-label="4 xonali kod" onChange={(e) => { setErr(''); setCode(e.target.value.replace(/\D/g, '').slice(0, 4)); }} />
        <div className="op-err" aria-live="polite">{err}</div>
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Tekshirilmoqda...' : 'Topshirdim'}</button>
        <button type="button" className="auth-link" disabled={busy} onClick={() => send(true)}>Mijoz kodni aytolmadi</button>
        <a className="btn btn-soft" href={'tel:' + o.customer_phone}>{tj('{0}Mijozga qo‘ng‘iroq', <TIcon name="phone" size={18} sw={2} />)}</a>
      </form>}
    </Modal>
  );
}
