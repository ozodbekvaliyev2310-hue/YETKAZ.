'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { TIcon } from './Icons';

/** Tuman bo'yicha MFY ro'yxati — bir marta yuklanadi, keyin xotiradan olinadi */
const cache = new Map<number, string[]>();
const pending = new Map<number, Promise<string[]>>();

export function loadMfys(districtId: number): Promise<string[]> {
  const hit = cache.get(districtId);
  if (hit) return Promise.resolve(hit);
  const p = pending.get(districtId);
  if (p) return p;
  const req = (async () => {
    const { data, error } = await supabase.from('mahallas').select('name').eq('district_id', districtId).order('name').limit(1000);
    pending.delete(districtId);
    if (error) throw error;
    const list = (data || []).map((r: { name: string }) => r.name).sort((a, b) => a.localeCompare(b, 'uz', { numeric: true, sensitivity: 'base' }));
    cache.set(districtId, list);
    return list;
  })();
  pending.set(districtId, req);
  return req;
}

/** Qidiruv uchun: katta-kichik harf, o‘/o'/o`/oʻ va g‘ farqi, "MFY" so'zi e'tiborga olinmaydi */
const fold = (s: string) => s.toLowerCase()
  .replace(/[‘’ʻʼ`']/g, '')
  .replace(/\b(mfy|qfy|ofy|mahalla(si)?|fuqarolar yig[‘’ʻ'`]?ini)\b/g, '')
  .replace(/[^a-z0-9а-яёўқғҳ]+/gi, ' ').trim();

interface Props {
  districtId: number | null;
  value: string;
  onChange: (v: string) => void;
  label?: string;
  id?: string;
}

/**
 * Mahalla (MFY) tanlash: tumandagi rasmiy ro'yxatdan qidirib tanlanadi.
 * Ro'yxatda bo'lmasa — yozilgan nomni "Ro'yxatda yo'q" orqali qoldirish mumkin.
 */
export function MfyPicker({ districtId, value, onChange, label = 'Mahalla (MFY)', id }: Props) {
  const autoId = useId();
  const inputId = id || 'mfy-' + autoId;
  const listId = inputId + '-list';
  const [list, setList] = useState<string[] | null>(districtId ? cache.get(districtId) || null : []);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setFailed(false);
    if (!districtId) { setList([]); return; }
    const hit = cache.get(districtId);
    if (hit) { setList(hit); return; }
    setList(null);
    let on = true;
    loadMfys(districtId).then((l) => { if (on) setList(l); }).catch(() => { if (on) { setList([]); setFailed(true); } });
    return () => { on = false; };
  }, [districtId]);

  const items = useMemo(() => {
    if (!list) return [];
    const q = fold(query);
    if (!q) return list;
    const words = q.split(' ');
    const starts: string[] = []; const rest: string[] = [];
    for (const n of list) {
      const f = fold(n);
      if (!words.every((w) => f.includes(w))) continue;
      (f.startsWith(q) ? starts : rest).push(n);
    }
    return [...starts, ...rest];
  }, [list, query]);

  const typed = query.trim().replace(/\s+/g, ' ');
  const exact = !!list && list.some((n) => fold(n) === fold(typed));
  const showCustom = typed.length >= 2 && !exact;
  const total = items.length + (showCustom ? 1 : 0);

  useEffect(() => { setActive(0); }, [query, open]);
  useEffect(() => {
    if (!open) return;
    const el = listRef.current?.querySelector<HTMLElement>('[data-i="' + active + '"]');
    el?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  // tashqariga bosilsa yopiladi
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', h);
    return () => document.removeEventListener('pointerdown', h);
  }, [open]);

  const choose = (name: string) => { onChange(name); setQuery(''); setOpen(false); };
  const openList = () => { setQuery(''); setOpen(true); };

  const onKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); if (!open) openList(); else setActive((a) => Math.min(total - 1, a + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === 'Enter' && open) {
      e.preventDefault();
      if (active < items.length) choose(items[active]);
      else if (showCustom) choose(typed);
    } else if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); }
  };

  const noList = list !== null && list.length === 0;
  const loading = !!districtId && list === null;

  // Ro'yxati yo'q tuman: oddiy maydon, nom qo'lda yoziladi
  if (!districtId || noList) {
    return (
      <div>
        <label className="field-label" htmlFor={inputId}>{label}</label>
        <input id={inputId} className="input" value={value} maxLength={120} autoComplete="off" disabled={!districtId}
          onChange={(e) => onChange(e.target.value)}
          placeholder={districtId ? 'Mahalla nomini yozing' : 'Avval tuman / shaharni tanlang'} />
        {districtId && <span className="mfy-note">{failed ? 'Ro‘yxat yuklanmadi — mahalla nomini yozing.' : 'Bu tuman uchun ro‘yxat hali yo‘q — mahalla nomini yozing.'}</span>}
      </div>
    );
  }

  return (
    <div className="mfy" ref={boxRef}>
      <label className="field-label" htmlFor={inputId}>{label}</label>
      <div className={'mfy-field' + (open ? ' open' : '')}>
        <TIcon name="search" size={16} />
        <input
          id={inputId}
          className="input mfy-input"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          autoComplete="off"
          maxLength={120}
          value={open ? query : value}
          placeholder={loading ? 'Yuklanmoqda...' : value ? value : list ? `Qidiring — ${list.length} ta mahalla` : ''}
          onFocus={openList}
          onClick={() => { if (!open) openList(); }}
          onChange={(e) => { setQuery(e.target.value); if (!open) setOpen(true); }}
          onKeyDown={onKey}
        />
        {value && !open && <span className="mfy-ok"><TIcon name="circle-check" size={18} sw={2} /></span>}
        {!value && !open && <TIcon name="chevron-down" size={18} />}
      </div>
      {open && (
        <div className="mfy-list" id={listId} role="listbox" ref={listRef}>
          {loading && <div className="mfy-empty"><span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />Yuklanmoqda...</div>}
          {!loading && items.map((n, i) => (
            <button type="button" key={n} data-i={i} role="option" aria-selected={n === value}
              className={'mfy-item' + (i === active ? ' active' : '') + (n === value ? ' chosen' : '')}
              onPointerDown={(e) => e.preventDefault()} onClick={() => choose(n)} onMouseEnter={() => setActive(i)}>
              <span>{n}</span>{n === value && <TIcon name="check" size={16} sw={2.4} />}
            </button>
          ))}
          {!loading && showCustom && (
            <button type="button" data-i={items.length} className={'mfy-item mfy-custom' + (active === items.length ? ' active' : '')}
              onPointerDown={(e) => e.preventDefault()} onClick={() => choose(typed)} onMouseEnter={() => setActive(items.length)}>
              <TIcon name="plus" size={16} sw={2.2} /><span>“{typed}” — ro‘yxatda yo‘q, shunday yozilsin</span>
            </button>
          )}
          {!loading && !items.length && !showCustom && <div className="mfy-empty">Topilmadi — nomini to‘liqroq yozing</div>}
        </div>
      )}
    </div>
  );
}
