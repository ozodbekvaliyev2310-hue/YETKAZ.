'use client';

import { tf } from '@/lib/i18n';
import { useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { suggestLayout } from '@/lib/prep';
import type { Store, StoreLayout } from '@/lib/types';
import { Modal, ModalHead } from '../ui';

const KINDS: { k: StoreLayout; title: string; sub: string; n: number }[] = [
  { k: 'A', title: 'Katta rasm, qatorda 1 ta', sub: 'Do‘kon va oshxonaga', n: 2 },
  { k: 'B', title: 'Qatorda 2 ta', sub: 'Do‘konga, bo‘limlari bilan', n: 4 },
];

/** Ikki rasmli tugma: mijoz do'kon sahifasida nimani ko'rishi chizib qo'yilgan */
export function LayoutPick({ value, suggest, onChange }: { value: StoreLayout | null; suggest: StoreLayout; onChange: (v: StoreLayout) => void }) {
  return (
    <div className="lay-pick" role="radiogroup" aria-label="Mahsulotlar ko‘rinishi">
      {KINDS.map((x) => (
        <button key={x.k} type="button" role="radio" aria-checked={value === x.k} className={'lay' + (value === x.k ? ' on' : '')} onClick={() => onChange(x.k)}>
          <span className={'lay-pic lay-' + x.k} aria-hidden="true">
            {x.k === 'B' && <span className="lay-cats"><i /><i /><i /></span>}
            {Array.from({ length: x.n }, (_, i) => <span key={i} className="lay-card"><b /><i /><u /></span>)}
          </span>
          <strong>{x.title}</strong>
          <small>{x.sub}</small>
          {suggest === x.k && <span className="badge badge-green">Tavsiya</span>}
        </button>
      ))}
    </div>
  );
}

export async function saveLayout(store: string, layout: StoreLayout) {
  const { error } = await supabase.rpc('admin_set_store_layout', { p_store: store, p_layout: layout });
  return error;
}

/** Super Admin istalgan payt o'zgartiradi. Mahsulot, rasm va bo'limlarga tegmaydi */
export function LayoutModal({ s, onClose, onDone }: { s: Store; onClose: () => void; onDone: () => void }) {
  const { toast } = useApp();
  const [v, setV] = useState<StoreLayout | null>(s.layout || null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!v) return;
    setBusy(true);
    const error = await saveLayout(s.id, v);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    toast(tf('{0}: ko‘rinish saqlandi', s.name));
    onDone();
  };
  return (
    <Modal open onClose={onClose}>
      <div className="col g-3">
        <ModalHead title="Do‘kon ko‘rinishi" sub={s.name} onClose={onClose} />
        {!s.layout && <div className="notice">Hozir eski ko‘rinishda turibdi. Tanlamasangiz o‘zgarmaydi.</div>}
        <LayoutPick value={v} suggest={suggestLayout(s.category)} onChange={setV} />
        <span className="hint">Mahsulotlar, rasmlar va bo‘limlar o‘chmaydi. Istalgan payt qaytarasiz.</span>
        <button type="button" className="btn btn-primary" disabled={busy || !v || v === s.layout} onClick={go}>{busy ? 'Saqlanmoqda...' : 'Saqlash'}</button>
      </div>
    </Modal>
  );
}
