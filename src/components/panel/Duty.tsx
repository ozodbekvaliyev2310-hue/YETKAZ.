'use client';

import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { setResting } from '@/lib/duty';
import { errText, supabase } from '@/lib/supabase';
import { tf, tr } from '@/lib/i18n';
import { TIcon } from '../Icons';

interface State { on: boolean; chats: number; open: boolean }

/** 075: "Ishdaman / Dam olaman". Hamma kuryer dam olsa, do'kon yetkazishga zakaz olmay turadi */
export function Duty({ open = 0 }: { open?: number }) {
  const { toast, ask } = useApp();
  const [st, setSt] = useState<State | null>(null);
  const [busy, setBusy] = useState(false);
  const put = (s: State) => { setSt(s); setResting(!s.on); };
  const load = useCallback(() => { if (!document.hidden) supabase.rpc('courier_duty').then(({ data, error }) => { if (!error && data) put(data as State); }); }, []);
  useEffect(() => {
    load(); const t = setInterval(load, 30000); document.addEventListener('visibilitychange', load);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', load); };
  }, [load]);
  if (!st) return null;
  const go = async (on: boolean) => {
    if (!on && !(await ask((open ? tf('Qo‘lingizda {0} ta zakaz bor: uni baribir yetkazasiz.', open) + ' ' : '') + tr(st.chats > 1 ? 'Dam olasizmi? Shu panelga ulangan hamma telefonga zakaz kelmaydi. Faqat o‘zingiz dam olsangiz, botdagi tugmani bosing.' : 'Dam olasizmi? Sizga zakaz kelmaydi. Boshqa kuryer bo‘lmasa, do‘kon zakaz olmay turadi.'), 'Ha, dam olaman'))) return;
    setBusy(true);
    const { data, error } = await supabase.rpc('courier_duty', { p_on: on });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    const s = data as State; put(s);
    toast(on ? 'Siz ishdasiz. Zakazlar keladi' : s.open ? 'Dam oling. Zakazlar boshqa kuryerga boradi' : 'Dam oling. Do‘kon zakaz olmay turadi', on ? 'success' : 'info');
  };
  return (
    <section className={'card duty' + (st.on ? ' on' : '')} aria-live="polite">
      <span className="duty-ic"><TIcon name={st.on ? 'motorbike' : 'clock'} size={24} sw={2} /></span>
      <div><strong>{st.on ? 'Siz ishdasiz' : 'Siz dam olyapsiz'}</strong><span>{st.on ? 'Yangi zakazlar sizga keladi' : 'Sizga zakaz kelmaydi. Ishga chiqsangiz, tugmani bosing'}</span></div>
      <button type="button" className={'btn ' + (st.on ? 'btn-outline' : 'btn-primary')} disabled={busy} onClick={() => go(!st.on)}>{st.on ? 'Dam olaman' : 'Ishdaman'}</button>
    </section>
  );
}
