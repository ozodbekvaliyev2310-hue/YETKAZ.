'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { tf } from '@/lib/i18n';
import { hasCyr, lotin } from '@/lib/search';
import { errText, supabase } from '@/lib/supabase';
import { doorPath } from '@/lib/panels';
import type { Store } from '@/lib/types';
import { StoreLogo } from './Catalog';
import { TIcon } from './Icons';

/** 074: kuryer do'koni nomini yozib topadi va shu do'konning kuryer eshigiga o'tadi */
export function WorkerDoor() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [list, setList] = useState<Store[] | null>(null);
  const [err, setErr] = useState('');
  const t = q.trim();
  useEffect(() => {
    if (t.length < 2) { setList(null); setErr(''); return; }
    let on = true;
    const ask = (text: string) => supabase.rpc('home_stores', { p_region: '', p_district: '', p_q: text, p_limit: 8 });
    const h = setTimeout(() => { ask(lotin(t)).then((a) => (hasCyr(t) && !(a.data as { total?: number } | null)?.total ? ask(t) : a)).then(({ data, error }) => {
      if (!on) return;
      setErr(error ? errText(error) : ''); setList(error ? null : (data as { items: Store[] }).items);
    }); }, 300);
    return () => { on = false; clearTimeout(h); };
  }, [t]);
  if (!open) return <button type="button" className="btn btn-outline wd-btn" onClick={() => setOpen(true)}><TIcon name="motorbike" size={20} sw={2} />Men kuryerman</button>;
  return (
    <div className="card col g-2 wd">
      <label className="field-label" htmlFor="wd-q">Qaysi do‘kon kuryerisiz?</label>
      <input id="wd-q" className="input" type="search" autoFocus value={q} placeholder="Do‘kon nomi" onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      {err && <div className="notice red">{err}</div>}
      {list?.map((s) => (
        <button key={s.id} type="button" className="wd-row" onClick={() => router.push(doorPath(s.slug, 'kuryer'))}><StoreLogo s={s} className="wd-logo" /><span><strong>{s.name}</strong><small>{[s.district, s.mfy].filter(Boolean).join(', ')}</small></span><TIcon name="chevron-right" size={20} sw={2.2} /></button>
      ))}
      {list && !list.length && <p className="hint">{tf('“{0}” topilmadi. Do‘kon egasidan kuryer havolasini so‘rang.', t)}</p>}
    </div>
  );
}
