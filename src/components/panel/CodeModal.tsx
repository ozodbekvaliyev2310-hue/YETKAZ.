'use client';

import { useEffect, useState } from 'react';
import { tf } from '@/lib/i18n';
import { orderNo } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import type { Order } from '@/lib/types';
import { Modal, ModalHead } from '../ui';

/** Topshirish (081): mijozdagi 4 xonali kod yozilmaguncha “Yetkazildi” bo'lmaydi. Kodni baza tekshiradi */
export function CodeModal({ o, onClose, onDone }: { o: Order | null; onClose: () => void; onDone: (o: Order) => void }) {
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setCode(''); setErr(''); }, [o?.id]);
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!o || busy) return;
    if (code.length !== 4) { setErr('Mijozdagi 4 ta raqamni yozing'); return; }
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('courier_deliver', { p_order_id: o.id, p_code: code });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    const r = data as { ok: boolean; left?: number; wait?: number };
    if (!r.ok) { setCode(''); setErr(r.left ? tf('Kod noto‘g‘ri. Yana {0} marta yozsa bo‘ladi', r.left) : tf('Kod 5 marta noto‘g‘ri yozildi. {0} daqiqadan keyin qayta yozing', r.wait ?? 30)); return; }
    onClose(); onDone(o);
  };
  return (
    <Modal open={!!o} onClose={onClose}>
      {o && <form className="col g-3" onSubmit={send} noValidate>
        <ModalHead title="Mijozdan kodni so‘rang" sub={tf('{0}: 4 ta raqam mijozning buyurtma sahifasida turadi', orderNo(o.id))} onClose={onClose} />
        <input id="kd-code" className="input kd-in tabular" value={code} inputMode="numeric" autoComplete="off" maxLength={4} autoFocus placeholder="0000" aria-label="4 xonali kod" onChange={(e) => { setErr(''); setCode(e.target.value.replace(/\D/g, '').slice(0, 4)); }} />
        {err && <div className="notice red" role="alert">{err}</div>}
        <button type="submit" className="btn btn-primary btn-lg" disabled={busy || code.length !== 4}>{busy ? 'Tekshirilmoqda...' : o.pickup ? 'Topshirdim' : 'Yetkazildi'}</button>
      </form>}
    </Modal>
  );
}
