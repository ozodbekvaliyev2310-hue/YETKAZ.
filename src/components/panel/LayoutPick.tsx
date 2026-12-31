'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { suggestLayout } from '@/lib/prep';
import type { Store, StoreLayout } from '@/lib/types';

const KINDS: { k: StoreLayout; title: string; sub: string; n: number }[] = [
  { k: 'A', title: 'Katta rasm, qatorda 1 ta', sub: 'Rasm katta, mahsulot kam bo‘lsa', n: 2 },
  { k: 'B', title: 'Qatorda 2 ta', sub: 'Ko‘p mahsulot birdan ko‘rinadi', n: 4 },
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

/** Do'kon egasi (PRO) va Admin paneli istalgan payt o'zgartiradi (058). Mahsulot, rasm va bo'limlarga tegmaydi */
export function LayoutCard({ store, onSaved }: { store: Store; onSaved: () => void }) {
  const { toast } = useApp();
  const [v, setV] = useState<StoreLayout | null>(store.layout || null);
  const [busy, setBusy] = useState(false);
  const go = async () => {
    if (!v) return;
    setBusy(true);
    const { error } = await supabase.rpc('store_set_layout', { p_layout: v });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    toast('Saqlandi. Mijozlar yangi ko‘rinishni ko‘radi');
    onSaved();
  };
  return (
    <section className="card col g-3 lay-box">
      <strong>Mahsulotlar mijozga qanday ko‘rinsin?</strong>
      <LayoutPick value={v} suggest={suggestLayout()} onChange={setV} />
      <p className="hint">Mahsulotlar, rasmlar va bo‘limlar o‘chmaydi. Istalgan payt qaytarasiz.</p>
      {v !== (store.layout || null) && <button type="button" className="btn btn-primary" disabled={busy} onClick={go}>{busy ? 'Saqlanmoqda...' : 'Saqlash'}</button>}
    </section>
  );
}
