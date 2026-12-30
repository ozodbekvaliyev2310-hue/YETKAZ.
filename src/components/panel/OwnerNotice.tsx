'use client';

import { tm } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { SUPPORT_TG_URL, uz } from '@/lib/format';
import { TIcon } from '../Icons';

/** Admin yuborgan eslatma: do'kon egasining paneli tepasida, "Tushunarli" bosilguncha turadi */
export function OwnerNotice({ storeId }: { storeId: string }) {
  const [n, setN] = useState<{ id: number; body: string } | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('store_notices').select('id,body').eq('store_id', storeId).eq('kind', 'admin').is('seen_at', null).order('created_at', { ascending: false }).limit(1);
    if (!error) setN(((data as { id: number; body: string }[]) || [])[0] || null);
  }, [storeId]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 60000); return () => clearInterval(t); }, [load]);
  if (!n) return null;
  const gift = n.body.includes('7 kun bepul'); // 064: do'kon do'kon olib keldi
  const ok = async () => { const id = n.id; setN(null); await supabase.rpc('seen_store_notice', { p_id: id }); };
  return (
    <div className="card own-note" role="alert">
      <div><TIcon name="bell" size={20} sw={2} /><p><strong>{gift ? 'Sizga bonus' : 'Admindan eslatma'}</strong>{tm(uz(n.body))}</p></div>
      <div className="own-note-acts">
        {!gift && <a className="btn btn-telegram" href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer">To‘lov uchun yozish</a>}
        <button type="button" className="btn btn-outline" onClick={ok}>Tushunarli</button>
      </div>
    </div>
  );
}
