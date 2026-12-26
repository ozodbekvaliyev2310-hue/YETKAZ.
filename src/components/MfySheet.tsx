'use client';

import { tf, tj } from '@/lib/i18n';
import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { fmt, mfyKey } from '@/lib/format';
import type { DeliveryMfy } from '@/lib/types';
import { TIcon } from './Icons';
import { loadMfys, mfyMatch, mfyShort } from './MfyPicker';
import { Modal } from './ui';
import { MoneyInput } from './MoneyInput';

interface Props {
  open: boolean;
  onClose: () => void;
  districtId: number;
  districtName: string;
  /** bo'sh — butun tuman */
  value: DeliveryMfy[];
  /** tuman narxi (mahalla narxi bo'sh qolsa shu olinadi) */
  fee: number | null;
  onSave: (mfys: DeliveryMfy[] | null) => void;
}

/** Tuman ichidan mahallalarni belgilash oynasi: butun tuman yoki kerakli mahallalar, xohlasa har biriga o'z narxi */
export function MfySheet({ open, onClose, districtId, districtName, value, fee, onSave }: Props) {
  const [list, setList] = useState<string[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sel, setSel] = useState<Map<string, DeliveryMfy>>(new Map());
  const [query, setQuery] = useState('');
  const [prices, setPrices] = useState(false);

  const load = () => { setFailed(false); setList(null); loadMfys(districtId).then(setList).catch(() => { setList([]); setFailed(true); }); };
  useEffect(() => {
    if (!open) return;
    setSel(new Map(value.map((m) => [mfyKey(m.name), m]))); setQuery(''); setPrices(value.some((m) => m.fee !== null)); load();
    // faqat ochilganda: yozilayotgan tanlov tashqi o'zgarishdan yo'qolmasin
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, districtId]);

  // Ro'yxatda yo'q, qo'lda qo'shilganlar tepada turadi
  const names = useMemo(() => {
    const l = list || []; const keys = new Set(l.map(mfyKey));
    return [...[...sel.values()].map((m) => m.name).filter((n) => !keys.has(mfyKey(n))), ...l];
  }, [list, sel]);
  const shown = query.trim() ? names.filter((n) => mfyMatch(n, query)) : names;
  const typed = query.trim().replace(/\s+/g, ' ');
  const canAdd = !!list && typed.length >= 2 && !!mfyKey(typed) && !names.some((n) => mfyKey(n) === mfyKey(typed)) && shown.length === 0;
  const n = sel.size;
  const allSel = names.length > 0 && names.every((x) => sel.has(mfyKey(x)));
  const own = [...sel.values()].some((m) => m.fee !== null);

  const flip = (name: string) => setSel((s) => { const k = mfyKey(name), m = new Map(s); if (m.has(k)) m.delete(k); else m.set(k, { name, fee: null }); return m; });
  const setFee = (name: string, f: number | null) => setSel((s) => new Map(s).set(mfyKey(name), { name, fee: f }));
  const all = () => setSel((s) => new Map(names.map((x) => [mfyKey(x), s.get(mfyKey(x)) || { name: x, fee: null }])));
  const save = () => {
    const out = names.filter((x) => sel.has(mfyKey(x))).map((x) => { const m = sel.get(mfyKey(x))!; return prices ? m : { ...m, fee: null }; });
    // Hammasi belgilangan va alohida narx yo'q — bu butun tuman degani
    onSave(!out.length || (allSel && !(prices && own)) ? null : out);
    onClose();
  };

  if (typeof document === 'undefined') return null;
  return createPortal(
    <Modal open={open} onClose={onClose}>
      <div className="mfs">
        <div className="mfs-head">
          <div className="mfs-top">
            <div><h3>{districtName}</h3><p>{list === null ? 'Mahallalar yuklanmoqda...' : tf('{0} ta mahalla (MFY)', names.length)}</p></div>
            <button type="button" className="mfs-x" aria-label="Yopish" onClick={onClose}><TIcon name="x" size={20} sw={2.2} /></button>
          </div>
          <button type="button" className={'mfs-whole' + (n === 0 ? ' on' : '')} aria-pressed={n === 0} onClick={() => setSel(new Map())}>
            <TIcon name={n === 0 ? 'circle-check' : 'map-pin'} size={22} sw={2} />
            <span><strong>Butun tuman</strong><small>Hamma mahallaga yetkazaman</small></span>
          </button>
          <div className="mfs-search">
            <TIcon name="search" size={18} />
            <input className="input" type="search" value={query} maxLength={80} autoComplete="off" aria-label="Mahalla qidirish" placeholder="Yoki mahallani qidiring" onChange={(e) => setQuery(e.target.value)} />
          </div>
          <div className="mfs-tools">
            <button type="button" className="dl-chip" disabled={!names.length} onClick={() => (allSel ? setSel(new Map()) : all())}>{allSel ? 'Belgilarni olish' : 'Hammasini belgilash'}</button>
            {n > 0 && <button type="button" className={'dl-chip' + (prices ? ' on' : '')} aria-pressed={prices} onClick={() => setPrices(!prices)}>{tj('{0}Alohida narx', prices && <TIcon name="check" size={15} sw={2.4} />)}</button>}
          </div>
          {prices && n > 0 && <p className="mfs-hint">{tj('Narxi bo‘sh qolgan mahallaga tuman narxi olinadi{0}.', fee === null ? '' : fee ? ': ' + fmt(fee) : ': bepul')}</p>}
        </div>

        <div className="mfs-list">
          {list === null && <div className="mfy-empty">{tj('{0}Yuklanmoqda...', <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2 }} />)}</div>}
          {failed && <div className="mfs-none"><p>Ro‘yxat yuklanmadi. Internetni tekshiring.</p><button type="button" className="btn btn-outline btn-sm" onClick={load}>Qayta yuklash</button></div>}
          {shown.map((name) => {
            const m = sel.get(mfyKey(name));
            return (
              <div key={name} className={'mfs-row' + (m ? ' on' : '')}>
                <label><input type="checkbox" checked={!!m} onChange={() => flip(name)} /><span>{mfyShort(name)}</span></label>
                {m && prices && <MoneyInput value={m.fee} label={tf('{0} narxi', name)} placeholder={fee === null ? 'Narx' : fee ? fmt(fee).replace(/[^\d]+$/, '') : 'Bepul'} onChange={(f) => setFee(name, f)} />}
              </div>
            );
          })}
          {canAdd && !failed && (
            <div className="mfs-none"><p>{tj('“{0}” ro‘yxatda topilmadi.', typed)}</p>
              <button type="button" className="btn btn-soft btn-sm" onClick={() => { flip(/\b(mfy|qfy|ofy)\b/i.test(typed) ? typed : tf('{0} MFY', typed)); setQuery(''); }}>{tj('{0}Shu nom bilan qo‘shish', <TIcon name="plus" size={16} sw={2.2} />)}</button></div>
          )}
        </div>

        <div className="mfs-foot">
          <button type="button" className="btn btn-primary btn-lg" onClick={save}>{n === 0 || (allSel && !(prices && own)) ? 'Tayyor: butun tuman' : tf('Tayyor: {0} ta mahalla', n)}</button>
        </div>
      </div>
    </Modal>, document.body);
}
