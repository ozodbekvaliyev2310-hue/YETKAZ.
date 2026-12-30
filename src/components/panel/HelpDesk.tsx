'use client';

import { tf } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { useBack } from '@/lib/back';
import { errText, supabase } from '@/lib/supabase';
import { agoLabel, prettyPhone } from '@/lib/format';
import { HELP_KIND, type HelpRow, type HelpThread } from '@/lib/help';
import { Empty, Loader } from '../ui';
import { HelpBubbles, HelpInput } from '../HelpChat';
import { TIcon } from '../Icons';

/** “7” → Murojaatlar (063): javob kutayotganlar tepada. Ochilgan suhbatda javob yoziladi yoki "Hal bo'ldi" bosiladi */
export function HelpDesk({ onChange }: { onChange: () => void }) {
  const { toast } = useApp();
  const [rows, setRows] = useState<HelpRow[] | null>(null);
  const [err, setErr] = useState('');
  const [all, setAll] = useState(false);
  const [th, setTh] = useState<HelpThread | null>(null);
  const id = th?.id;

  const list = useCallback(async () => {
    const { data, error } = await supabase.rpc('help_list', { p_all: all });
    if (error) setErr(errText(error)); else { setErr(''); setRows((data as HelpRow[]) || []); }
  }, [all]);
  const read = useCallback(async (k: string) => {
    const { data, error } = await supabase.rpc('help_open', { p_id: k });
    if (error) { toast(errText(error), 'error'); return; }
    if (data) setTh(data as HelpThread); else { setTh(null); list(); }
  }, [toast, list]);
  useEffect(() => {
    const f = () => { if (document.hidden) return; if (id) read(id); else list(); };
    if (!id) list();
    const t = setInterval(f, 10000); document.addEventListener('visibilitychange', f);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, [id, list, read]);
  const back = () => { setTh(null); onChange(); };
  useBack(!!th, back);

  const answer = async (v: string) => {
    const { data, error } = await supabase.rpc('help_reply', { p_id: id, p_body: v });
    if (error) { toast(errText(error), 'error'); return false; }
    setTh(data as HelpThread); onChange(); return true;
  };
  const done = async () => {
    const { error } = await supabase.rpc('help_done', { p_id: id, p_closed: true });
    if (error) { toast(errText(error), 'error'); return; }
    toast('Hal bo‘ldi deb belgilandi'); back();
  };

  if (th) return (
    <div className="col g-3">
      <div className="hd-top">
        <button type="button" className="btn btn-outline btn-sm" onClick={back} aria-label="Orqaga: Murojaatlar"><TIcon name="chevron-left" size={20} sw={2.2} /></button>
        <div><strong>{th.name}</strong><span>#{th.no} • {HELP_KIND[th.kind] || 'Mijoz'}{th.store ? ' • ' + th.store : ''}</span></div>
        {th.phone && <a className="btn btn-outline btn-sm" href={'tel:' + th.phone} aria-label={tf('Qo‘ng‘iroq: {0}', prettyPhone(th.phone))}><TIcon name="phone" size={18} sw={2} /></a>}
      </div>
      <HelpBubbles msgs={th.msgs} admin />
      <HelpInput label="Javob yozing" onSend={answer} />
      {!th.closed ? <button type="button" className="btn btn-soft" onClick={done}><TIcon name="circle-check" size={18} sw={2} />Hal bo‘ldi</button> : <p className="hint">Bu suhbat yopilgan. Javob yozsangiz yana ochiladi.</p>}
    </div>
  );
  if (!rows) return err ? <div className="card col g-3" style={{ padding: 20, textAlign: 'center' }}><strong>{err}</strong><button type="button" className="btn btn-primary" onClick={list}>Qayta urinish</button></div> : <Loader kind="list" />;
  return (
    <div className="col g-3">
      {!rows.length && <Empty>{all ? 'Hali hech kim yozmagan.' : 'Ochiq murojaat yo‘q.'}</Empty>}
      {rows.map((r) => (
        <button key={r.id} type="button" className={'hd-row' + (r.wait ? ' wait' : '')} data-help={r.no} onClick={() => read(r.id)}>
          <div><strong>{r.name}</strong><small>#{r.no} • {HELP_KIND[r.kind] || 'Mijoz'}{r.store ? ' • ' + r.store : ''} • {agoLabel(r.last_at)}</small><span>{r.last}</span></div>
          <span className={'badge ' + (r.wait ? 'badge-amber' : 'badge-green')}>{r.wait ? 'Javob kutyapti' : r.closed ? 'Hal bo‘ldi' : 'Javob berilgan'}</span>
        </button>
      ))}
      <button type="button" className="btn btn-outline" onClick={() => setAll((v) => !v)}>{all ? 'Faqat ochiqlari' : 'Hal bo‘lganlarini ham ko‘rish'}</button>
    </div>
  );
}
