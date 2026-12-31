'use client';

import { tf, tj } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { dateTimeLabel, fmt } from '@/lib/format';

interface Row { courier_id: string | null; name: string; orders: number; amount: number; since: string; ids: number[] }
interface Past { name: string; taken_by: string; at: string; orders: number; amount: number }

/** Kuryerdagi naqd pul (064): yetkazilgan naqd zakazlar summasi. "Oldim" bosilguncha kuryerda hisoblanadi. Kuryer yo'q bo'lsa ko'rinmaydi */
export function CashBoard() {
  const { toast, ask } = useApp();
  const [d, setD] = useState<{ now: Row[]; past: Past[] } | null>(null);
  const [busy, setBusy] = useState('');
  const [open, setOpen] = useState(false);
  const load = useCallback(async () => { const { data, error } = await supabase.rpc('courier_cash'); if (!error) setD(data as { now: Row[]; past: Past[] }); }, []);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 30000); return () => clearInterval(t); }, [load]);
  if (!d || (!d.now.length && !d.past.length)) return null;
  const take = async (r: Row) => {
    if (!(await ask(tf('{0} sizga {1} naqd berdimi? Avval pulni sanang.', r.name, fmt(r.amount)), 'Ha, oldim'))) return;
    setBusy(r.name);
    const { data, error } = await supabase.rpc('courier_cash_take', { p_ids: r.ids });
    setBusy('');
    if (error) toast(errText(error), 'error'); else toast(tf('{0} olindi', fmt(Number(data))));
    load();
  };
  return (
    <section className="card pro-box cb">
      <div className="pro-head"><h2>Kuryerdagi naqd pul</h2></div>
      {!d.now.length && <p className="hint">Hamma pul topshirilgan.</p>}
      {d.now.map((r) => (
        <div key={(r.courier_id || '') + r.name} className="cb-row">
          <div><strong>{r.name}</strong><span>{tj('{0} ta zakaz. Birinchisi: {1}', r.orders, dateTimeLabel(r.since))}</span></div>
          <b className="tabular">{fmt(r.amount)}</b>
          <button type="button" className="btn btn-primary btn-sm" disabled={busy === r.name} onClick={() => take(r)}>Oldim</button>
        </div>
      ))}
      {d.past.length > 0 && <button type="button" className="auth-link" onClick={() => setOpen((v) => !v)}>{open ? 'Yopish' : 'Oxirgi 7 kunda olingani'}</button>}
      {open && d.past.map((p) => <div key={p.at + p.name} className="cb-past"><span>{p.name} → {p.taken_by}<small>{dateTimeLabel(p.at)}</small></span><b className="tabular">{fmt(p.amount)}</b></div>)}
    </section>
  );
}
