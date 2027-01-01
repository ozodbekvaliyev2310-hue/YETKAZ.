'use client';

import { tj } from '@/lib/i18n';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';

export type InviteInfo = { store: string; role: 'manager' | 'courier'; name: string };
export const cleanCode = (c: string) => c.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
export const prettyCode = (c: string) => (c.length > 4 ? c.slice(0, 4) + '-' + c.slice(4) : c);
export const INVITE_ROLE: Record<InviteInfo['role'], string> = { manager: 'sotuvchi', courier: 'kuryer' };

/** Taklif kodi maydoni: 8 belgi to'lishi bilan qaysi do‘kon va qaysi ish ekani chiqadi */
export function InviteField({ code, onCode, onInfo }: { code: string; onCode: (c: string) => void; onInfo?: (i: InviteInfo | null) => void }) {
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [state, setState] = useState<'' | 'busy' | 'bad' | string>('');
  useEffect(() => {
    setInfo(null); onInfo?.(null);
    if (code.length !== 8) { setState(''); return; }
    let on = true, t: ReturnType<typeof setTimeout> | undefined; setState('busy');
    const ask = () => supabase.rpc('invite_info', { p_code: code }).then(({ data, error }) => {
      if (!on) return;
      if (error) { setState(errText(error)); clearTimeout(t); t = setTimeout(ask, 4000); return; } // internet uzildi: kodni qayta yozdirmaydi, o'zi yana tekshiradi
      const i = (data as InviteInfo) || null;
      setInfo(i); onInfo?.(i); setState(i ? '' : 'bad');
    });
    ask();
    return () => { on = false; clearTimeout(t); };
  }, [code]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div>
      <label className="field-label" htmlFor="inv-code">Taklif kodi</label>
      <input id="inv-code" className="input inv-code" value={prettyCode(code)} onChange={(e) => onCode(cleanCode(e.target.value))} autoCapitalize="characters" autoComplete="off" spellCheck={false} placeholder="XXXX-XXXX" />
      <div aria-live="polite" className={'inv-note' + (info ? ' ok' : state && state !== 'busy' ? ' bad' : '')}>
        {info ? <>{tj('«{0}» — {1} bo‘lib ishlaysiz', info.store, INVITE_ROLE[info.role])}</>
          : state === 'busy' ? 'Tekshirilmoqda...' : state === 'bad' ? 'Bunday kod yo‘q yoki muddati tugagan. Do‘kon adminidan yangisini so‘rang' : state || 'Kodni do‘kon admini beradi'}
      </div>
    </div>
  );
}

/** Hisobi bor odam kodni shu yerda qabul qiladi (Profil sahifasi) */
export function InviteBox({ initial = '', open = false }: { initial?: string; open?: boolean }) {
  const { refreshProfile, toast } = useApp();
  const router = useRouter();
  const [code, setCode] = useState(cleanCode(initial));
  const [info, setInfo] = useState<InviteInfo | null>(null);
  const [busy, setBusy] = useState(false);
  const accept = useCallback(async () => {
    setBusy(true);
    const { data, error } = await supabase.rpc('accept_invite', { p_code: code });
    if (error) { setBusy(false); toast(errText(error), 'error'); return; }
    await refreshProfile();
    toast('Panelingiz ochildi');
    router.replace(data === 'courier' ? '/courier/' : '/seller/');
  }, [code, refreshProfile, router, toast]);
  return (
    <details className="inv-box" open={open}>
      <summary>Do‘konda ishlayman — taklif kodim bor</summary>
      <form className="col g-3" onSubmit={(e) => { e.preventDefault(); if (info) accept(); }}>
        <InviteField code={code} onCode={setCode} onInfo={setInfo} />
        <button type="submit" className="btn btn-primary" disabled={!info || busy}>{busy ? 'Ochilmoqda...' : 'Qabul qilish va panelni ochish'}</button>
      </form>
    </details>
  );
}
