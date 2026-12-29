'use client';

import { joy, tf, tj, tr } from '@/lib/i18n';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { lotin } from '@/lib/search';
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

/**
 * Qidiruv uchun: katta-kichik harf, o‘/o'/o`/oʻ va "MFY" so'zi e'tiborga olinmaydi.
 * Ko'p adashiladigan harflar bir xil ko'riladi: q=k, h=x, o‘=o=u — "kumtepa" yozsa ham Qumtepa chiqadi. Kirillcha ham bo'ladi.
 */
const fold = (s: string) => lotin(s.replace(/мфй/gi, 'mfy')).toLowerCase()
  .replace(/[‘’ʻʼ`']/g, '')
  .replace(/\b(mfy|qfy|ofy|mahalla(si)?|fuqarolar yigini)\b/g, ' ').replace(/ye/g, 'e')
  .replace(/q/g, 'k').replace(/h/g, 'x').replace(/sx/g, 'sh').replace(/cx/g, 'ch').replace(/u/g, 'o')
  .replace(/[^a-z0-9]+/g, ' ').trim();

/** Nom qidiruvga mosmi (so'zlar tartibi va oradagi bo'shliq muhim emas) */
export function mfyMatch(name: string, query: string): boolean {
  const q = fold(query); if (!q) return true;
  const f = fold(name);
  return q.split(' ').every((w) => f.includes(w)) || f.replace(/ /g, '').includes(q.replace(/ /g, ''));
}

/** "Qumtepa MFY" → "Qumtepa" (sarlavhada MFY allaqachon yozilgan joylar uchun) */
export const mfyShort = (name: string) => joy(name.replace(/\s+MFY$/i, ''));

interface Props {
  districtId: number | null;
  value: string;
  onChange: (v: string) => void;
  label?: string;
  id?: string;
  /** "Qo'shish" rejimi: tanlangan nom shu yerga beriladi, maydon bo'shab qoladi (value ishlatilmaydi) */
  onPick?: (name: string) => void;
  /** ro'yxatda ko'rsatilmaydigan (allaqachon qo'shilgan) nomlar */
  exclude?: string[];
  placeholder?: string;
}

/**
 * Mahalla (MFY) tanlash: tumandagi rasmiy ro'yxatdan qidirib tanlanadi.
 * Ro'yxatda bo'lmasa — yozilgan nomni "Ro'yxatda yo'q" orqali qoldirish mumkin.
 */
export function MfyPicker({ districtId, value, onChange, label = 'Mahalla (MFY)', id, onPick, exclude, placeholder }: Props) {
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
    let on = true, down = false, t: ReturnType<typeof setTimeout> | undefined;
    // Internet uzilsa nom qo'lda yoziladi, ro'yxat esa o'zi qayta so'raladi (odam yozayotgan paytda almashmaydi)
    const again = () => { clearTimeout(t); if (!down) return; if (document.activeElement?.id === inputId) t = setTimeout(again, 3000); else get(); };
    const get = () => { loadMfys(districtId).then((l) => { if (!on) return; if (down && l.length && document.activeElement?.id === inputId) { t = setTimeout(again, 3000); return; } down = false; setFailed(false); setList(l); }).catch(() => { if (on) { down = true; setList([]); setFailed(true); clearTimeout(t); t = setTimeout(again, 8000); } }); };
    get();
    window.addEventListener('yetkaz:online', again);
    return () => { on = false; clearTimeout(t); window.removeEventListener('yetkaz:online', again); };
  }, [districtId, inputId]);

  const items = useMemo(() => {
    if (!list) return [];
    const ex = new Set((exclude || []).map(fold));
    const src = ex.size ? list.filter((n) => !ex.has(fold(n))) : list;
    const q = fold(query);
    if (!q) return src;
    const starts: string[] = []; const rest: string[] = [];
    for (const n of src) {
      if (!mfyMatch(n, query)) continue;
      (fold(n).startsWith(q) ? starts : rest).push(n);
    }
    return [...starts, ...rest];
  }, [list, query, exclude]);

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

  /** Nomni to'liq yozib, ro'yxatdan bosmagan bo'lsa ham yozgani yo'qolmaydi */
  const keepTyped = () => {
    if (typed.length < 2 || !list) return false;
    const hit = items.filter((n) => fold(n) === fold(typed));
    const one = hit.length === 1 ? hit[0] : hit.find((n) => mfyShort(n).toLowerCase() === typed.toLowerCase());
    if (!one) return false;
    choose(one); return true;
  };
  const keep = useRef(keepTyped);
  keep.current = keepTyped;
  // tashqariga bosilsa yopiladi
  useEffect(() => {
    if (!open) return;
    const h = (e: PointerEvent) => { if (!boxRef.current?.contains(e.target as Node)) { keep.current(); setOpen(false); } };
    document.addEventListener('pointerdown', h);
    return () => document.removeEventListener('pointerdown', h);
  }, [open]);

  const [draft, setDraft] = useState('');
  const choose = (name: string) => {
    if (onPick) { onPick(name); setQuery(''); return; } // qo'shish rejimida ro'yxat ochiq qoladi — ketma-ket tanlash uchun
    onChange(name); setQuery(''); setOpen(false);
  };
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
  if ((!districtId || noList) && onPick) {
    const add = () => { const t = draft.trim().replace(/\s+/g, ' '); if (t.length >= 2) { onPick(t); setDraft(''); } };
    return (
      <div>
        {label && <label className="field-label" htmlFor={inputId}>{label}</label>}
        <div className="row g-2">
          <input id={inputId} className="input" value={draft} maxLength={120} autoComplete="off" disabled={!districtId}
            onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } }}
            placeholder="Mahalla nomini yozing" />
          <button type="button" className="btn btn-outline" disabled={draft.trim().length < 2} onClick={add}>Qo‘shish</button>
        </div>
        {districtId && <span className="mfy-note">Bu tuman uchun ro‘yxat yo‘q — nomini yozib qo‘shing.</span>}
      </div>
    );
  }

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
      {label && <label className="field-label" htmlFor={inputId}>{label}</label>}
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
          value={open || onPick ? query : tr(value)}
          placeholder={loading ? 'Yuklanmoqda...' : placeholder || (value ? value : list ? tf('Qidiring — {0} ta mahalla', list.length) : '')}
          onFocus={openList}
          onClick={() => { if (!open) openList(); }}
          onChange={(e) => { setQuery(e.target.value); if (!open) setOpen(true); }}
          onKeyDown={onKey}
          onBlur={() => setTimeout(() => { if (!boxRef.current?.contains(document.activeElement)) keep.current(); }, 250)}
        />
        {value && !open && !onPick && <span className="mfy-ok"><TIcon name="circle-check" size={18} sw={2} /></span>}
        {(!value || onPick) && !open && <TIcon name={onPick ? 'plus' : 'chevron-down'} size={18} />}
      </div>
      {open && (
        <div className="mfy-list" id={listId} role="listbox" ref={listRef}>
          {loading && <div className="mfy-empty">{tj('{0}Yuklanmoqda...', <span className="spinner" style={{ width: 14, height: 14, borderWidth: 2 }} />)}</div>}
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
              <TIcon name="plus" size={16} sw={2.2} /><span>{tj('“{0}” — ro‘yxatda yo‘q, shunday yozilsin', typed)}</span>
            </button>
          )}
          {!loading && !items.length && !showCustom && <div className="mfy-empty">Topilmadi — nomini to‘liqroq yozing</div>}
        </div>
      )}
    </div>
  );
}
