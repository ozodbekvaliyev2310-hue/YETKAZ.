'use client';

import { useState } from 'react';
import { tf, tj } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { orderNo, prettyPhone } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import type { Order } from '@/lib/types';
import { TIcon } from '../Icons';
import { Modal, ModalHead } from '../ui';

/** Soxta zakaz (074): raqam darrov belgilanmaydi. Avval qo'ng'iroq, keyin natijasi: raqam egasi zakaz bermagan bo'lsa u aybdor emas */
export function FakeModal({ o, onClose, onDone }: { o: Order | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const send = async (why: 'soxta' | 'begona' | 'javobsiz') => {
    if (!o) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('close_fake_order', { p_order_id: o.id, p_why: why });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    const where = (data as { blocked?: string | null } | null)?.blocked;
    toast(tf('Buyurtma yopildi. {0}', where === 'all' ? 'Raqam hamma do‘konda bloklandi' : where === 'store' ? 'Raqam do‘koningizda bloklandi' : why === 'soxta' ? 'Raqam belgilandi' : 'Raqam belgilanmadi'));
    onClose(); onDone();
  };
  return (
    <Modal open={!!o} onClose={onClose}>
      {o && <div className="col g-3 fk">
        <ModalHead title={tf('{0}: soxta zakazmi?', orderNo(o.id))} sub="Avval qo‘ng‘iroq qiling, keyin natijasini tanlang" onClose={onClose} />
        <a className="btn btn-primary" href={'tel:' + o.customer_phone}>{tj('{0}Qo‘ng‘iroq {1}', <TIcon name="phone" size={18} sw={2} />, <span className="tabular nowrap">{prettyPhone(o.customer_phone)}</span>)}</a>
        <button type="button" className="fk-row" disabled={busy} onClick={() => send('begona')}><strong>“Men zakaz bermaganman” dedi</strong><span>Zakaz yopiladi. Raqam bloklanmaydi: uni boshqa odam yozgan</span></button>
        <button type="button" className="fk-row" disabled={busy} onClick={() => send('javobsiz')}><strong>Telefonni olmadi</strong><span>Zakaz yopiladi, raqam bloklanmaydi</span></button>
        <button type="button" className="fk-row red" disabled={busy} onClick={() => send('soxta')}><strong>O‘zi berib, aldadi</strong><span>Zakaz yopiladi va raqam belgilanadi. 2 marta belgilansa bloklanadi</span></button>
      </div>}
    </Modal>
  );
}
