'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { tj, tr } from '@/lib/i18n';
import { DEFAULT_PAIRS, type Pairs } from '@/lib/pairs';
import { errText, supabase } from '@/lib/supabase';
import type { Product } from '@/lib/types';
import { Modal, ModalHead } from '../ui';

/** Sotuvchi: qaysi bo'limdan zakaz bersa, yoniga nima taklif qilinadi (061). Bo'limlar — menyudagi va tayyor ro'yxatdagi */
export function PairsEditor({ pairs, items, base, onClose, onSaved, onAdd }: { pairs: Pairs | null; items: Product[]; base: string[]; onClose: () => void; onSaved: (p: Pairs) => void; onAdd: () => void }) {
  const { toast } = useApp();
  const [v, setV] = useState<Pairs>(pairs || DEFAULT_PAIRS);
  const [busy, setBusy] = useState(false);
  const count = new Map<string, number>();
  items.forEach((p) => { if (p.is_active) count.set(p.category, (count.get(p.category) || 0) + 1); });
  const mine = [...count.keys()];
  const all = Array.from(new Set([...base, ...mine]));
  const rows = all.filter((s) => count.has(s));
  const flip = (from: string, to: string) => setV((x) => { const l = x[from] || []; return { ...x, [from]: l.includes(to) ? l.filter((t) => t !== to) : [...l, to].slice(-8) }; });
  const save = async () => {
    setBusy(true);
    const clean = Object.fromEntries(Object.entries(v).filter(([k]) => all.includes(k)));
    const { error } = await supabase.rpc('store_set_pairs', { p_pairs: clean });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    toast('Saqlandi. Mijozga savatdan keyin chiqadi');
    onSaved(clean);
  };
  const empty = [...new Set(rows.flatMap((s) => v[s] || []))].filter((s) => !count.has(s));
  return (
    <Modal open onClose={onClose}>
      <div className="col g-4">
        <ModalHead title="Yoniga taklif" sub="Mijoz zakaz berayotganda suv, non kabi narsalar o‘zi chiqadi" onClose={onClose} />
        {!rows.length ? <div className="notice">Avval menyuga taom qo‘shing.</div> : rows.map((from) => (
          <div key={from} className="pe-row">
            <strong>{tj('{0} buyurtma qilinsa, taklif:', tr(from))}</strong>
            <div className="pe-chips">
              {all.filter((s) => s !== from).sort((a, b) => Number(count.has(b)) - Number(count.has(a))).map((to) => {
                const on = (v[from] || []).includes(to);
                return <button key={to} type="button" aria-pressed={on} className={'chip' + (on ? ' active' : '') + (count.has(to) ? '' : ' pe-none')} onClick={() => flip(from, to)}>{to}</button>;
              })}
            </div>
          </div>
        ))}
        {empty.length > 0 && (
          <div className="notice col g-2"><span>{tj('Menyuda hali yo‘q: {0}. Qo‘shsangiz, mijozga shu zahoti chiqadi.', empty.map((s) => tr(s)).join(', '))}</span>
            <button type="button" className="btn btn-outline btn-sm" style={{ alignSelf: 'flex-start' }} onClick={onAdd}>Suv va non qo‘shish</button></div>
        )}
        {rows.length > 0 && <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saqlanmoqda...' : 'Saqlash'}</button>}
      </div>
    </Modal>
  );
}
