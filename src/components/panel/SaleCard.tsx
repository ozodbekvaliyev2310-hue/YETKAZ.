'use client';

import { useEffect, useState } from 'react';
import { tf, tj } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { fmt, salePrice } from '@/lib/format';
import type { Store } from '@/lib/types';

const PICK = [10, 15, 20, 30, 50];
/** Chegirma (067): bitta tugma. Yoqilsa hamma mahsulot arzonlashadi, o'chirilsa asl narx o'zi qaytadi. Hisobni baza qiladi */
export function SaleCard({ store, onSaved }: { store: Store; onSaved: () => void }) {
  const { toast, ask } = useApp();
  const now = store.sale_pct || 0;
  const [pct, setPct] = useState(String(now || 20));
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (now) setPct(String(now)); }, [now]);
  if (store.sale_pct === undefined) return null;
  const n = Math.round(Number(pct));
  const put = async (v: number) => {
    if (v && !(v >= 1 && v <= 90)) { toast('Chegirma 1% dan 90% gacha', 'error'); return; }
    if (!(await ask(v ? tf('Hamma mahsulot {0}% arzonlashadi. {1} lik mahsulot {2} bo‘ladi. Yoqilsinmi?', v, fmt(10000), fmt(salePrice(10000, v))) : 'Chegirma o‘chirilsinmi? Hamma mahsulot asl narxiga qaytadi.', v ? 'Ha, yoqilsin' : 'O‘chirish'))) return;
    setBusy(true);
    const { error } = await supabase.rpc('set_sale', { p_store: store.id, p_pct: v || null });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    toast(v ? tf('Chegirma yoqildi: {0}%', v) : 'Chegirma o‘chirildi'); onSaved();
  };
  return (
    <section className={'card sale' + (now ? ' on' : '')}>
      <button type="button" className="sale-top" role="switch" aria-checked={!!now} disabled={busy} onClick={() => put(now ? 0 : n)}>
        <span><strong>{now ? tj('Chegirma yoqilgan: {0}%', now) : 'Chegirma'}</strong><small>{now ? 'Bossangiz o‘chadi, asl narxlar qaytadi' : tf('Bossangiz hamma mahsulot {0}% arzonlashadi', n || 20)}</small></span><i aria-hidden="true" />
      </button>
      <div className="sale-pick" role="group" aria-label="Chegirma foizi">
        {PICK.map((p) => <button key={p} type="button" className={'chip' + (n === p ? ' active' : '')} aria-pressed={n === p} disabled={busy} onClick={() => { setPct(String(p)); if (now && now !== p) put(p); }}>{p}%</button>)}
        <label className="sale-own">Boshqa foiz<input className="input tabular" inputMode="numeric" value={pct} onChange={(e) => { if (/^\d{0,2}$/.test(e.target.value)) setPct(e.target.value); }} /></label>
        {!!now && n !== now && <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => put(n)}>O‘zgartirish</button>}
      </div>
    </section>
  );
}
