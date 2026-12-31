'use client';

import { tf } from '@/lib/i18n';
import type { OptRow } from '@/lib/options';
import { MoneyInput } from './MoneyInput';
import { TIcon } from './Icons';

/** Sotuvchi oynasi: porsiya yoki qo'shimcha qatorlari — nomi va narxi */
export function OptionRows({ id, title, hint, rows, max, add, sample, sample2, plus, onChange }: {
  id: string; title: string; hint: string; rows: OptRow[]; max: number; add: string; sample: string; sample2?: string; plus?: boolean; onChange: (r: OptRow[]) => void;
}) {
  const set = (i: number, v: Partial<OptRow>) => onChange(rows.map((r, n) => (n === i ? { ...r, ...v } : r)));
  // Porsiya 2 tadan boshlanadi — birinchi bosishda ikkita qator ochiladi
  const more = () => onChange([...rows, { name: '', price: '' }, ...(!plus && !rows.length ? [{ name: '', price: '' }] : [])]);
  return (
    <div className="or" id={id}>
      <span className="field-label">{title}</span>
      {!!rows.length && <div className="or-row or-head" aria-hidden="true"><span>Nomi</span><span>{plus ? 'Qo‘shiladi, so‘m' : 'Narxi, so‘m'}</span></div>}
      {rows.map((r, i) => (
        <div key={i} className="or-row">
          <input className="input" maxLength={40} value={r.name} placeholder={i === 0 ? sample : i === 1 && sample2 ? sample2 : 'Nomi'} aria-label={tf('{0} {1} nomi', title, (i + 1))} onChange={(e) => set(i, { name: e.target.value })} />
          <MoneyInput value={r.price === '' ? null : Number(r.price)} placeholder={plus ? '+ narx' : 'Narx'} label={tf('{0} {1} narxi', title, (i + 1))} onChange={(v) => set(i, { price: v === null ? '' : String(v) })} />
          <button type="button" className="or-x" aria-label={tf('{0}ni olib tashlash', (r.name || tf('{0}-qator', i + 1)))} onClick={() => onChange(rows.filter((_, n) => n !== i))}><TIcon name="x" size={17} sw={2.2} /></button>
        </div>
      ))}
      {rows.length < max && <button type="button" className="btn btn-outline btn-sm" onClick={more}><TIcon name="plus" size={16} sw={2.2} />{add}</button>}
      <p className="hint">{hint}</p>
    </div>
  );
}
