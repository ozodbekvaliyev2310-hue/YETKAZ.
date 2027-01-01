'use client';

import { useEffect, useState } from 'react';
import { tf, tj } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { orderNo, payChecking, prettyPhone } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import type { Order } from '@/lib/types';
import { TIcon } from '../Icons';
import { Modal, ModalHead } from '../ui';

/** Muammoli zakaz (081): raqam faqat kuryer borgandan keyin, sababi yozilib “soxta” deb belgilanadi. Undan oldin zakaz shunchaki yopiladi */
export function FakeModal({ o, onClose, onDone }: { o: Order | null; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState('');
  const [err, setErr] = useState('');
  useEffect(() => { setWhy(''); setErr(''); }, [o?.id]);
  const went = o?.status === 'KURYERDA', made = (went || !!o?.ready_at) && !(o && payChecking(o));
  const send = async (kind: 'soxta' | 'begona' | 'javobsiz') => {
    if (!o) return;
    if (kind === 'soxta' && why.trim().length < 5) { setErr('Sababini yozing'); return; }
    setBusy(true); setErr('');
    const { data, error } = kind === 'soxta' ? await supabase.rpc('fake_order', { p_order_id: o.id, p_reason: why.trim() }) : await supabase.rpc('close_fake_order', { p_order_id: o.id, p_why: kind });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    const where = (data as { blocked?: string | null } | null)?.blocked;
    toast(tf('Buyurtma yopildi. {0}', where === 'all' ? 'Raqam hamma do‘konda bloklandi' : where === 'store' ? 'Raqam do‘koningizda bloklandi' : kind === 'soxta' || (data as { flagged?: boolean } | null)?.flagged ? 'Raqam belgilandi' : 'Raqam belgilanmadi'));
    onClose(); onDone();
  };
  return (
    <Modal open={!!o} onClose={onClose}>
      {o && <div className="col g-3 fk">
        <ModalHead title={tf(went ? '{0}: soxta zakazmi?' : '{0}: mijoz bilan muammomi?', orderNo(o.id))} sub="Avval qo‘ng‘iroq qiling, keyin natijasini tanlang" onClose={onClose} />
        {o.customer_phone && <a className="btn btn-primary" href={'tel:' + o.customer_phone}>{tj('{0}Qo‘ng‘iroq {1}', <TIcon name="phone" size={18} sw={2} />, <span className="tabular nowrap">{prettyPhone(o.customer_phone)}</span>)}</a>}
        <button type="button" className="fk-row" disabled={busy} onClick={() => send('begona')}><strong>“Men zakaz bermaganman” dedi</strong><span>Zakaz yopiladi. Raqam bloklanmaydi: uni boshqa odam yozgan</span></button>
        <button type="button" className="fk-row" disabled={busy} onClick={() => send('javobsiz')}><strong>Telefonni olmadi</strong><span>{made ? 'Mahsulot tayyor edi: zakaz yopiladi va raqam “soxta” deb belgilanadi' : 'Zakaz yopiladi, raqam bloklanmaydi'}</span></button>
        {went ? <>
          <div><label className="field-label" htmlFor="fk-why">Soxta bo‘lsa, sababi</label><input id="fk-why" className="input" value={why} maxLength={200} placeholder="Masalan: manzilda bunday odam yo‘q" onChange={(e) => { setWhy(e.target.value); setErr(''); }} /></div>
          <button type="button" className="fk-row red" disabled={busy} onClick={() => send('soxta')}><strong>Soxta zakaz</strong><span>Zakaz yopiladi va raqam belgilanadi. Do‘konda 2 marta bo‘lsa, raqam shu do‘konda yopiladi</span></button>
        </> : <p className="hint">“Soxta” belgisi kuryer borgandan keyin chiqadi.</p>}
        {err && <div className="notice red" role="alert">{err}</div>}
      </div>}
    </Modal>
  );
}
