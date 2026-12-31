'use client';

import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { notifyInfo, notifyState, pushOn, type NotifyInfo, type NotifyState } from '@/lib/notify';
import { TIcon } from './Icons';

/**
 * Mijoz (hisobsiz): shu buyurtma bo'yicha xabar — telefon ekraniga yoki Telegramga. Sayt yopiq bo'lsa ham keladi.
 * Bir marta ruxsat bergan bo'lsa, keyingi buyurtmalarda o'zi yoqiladi.
 */
export function OrderAlerts({ token, pickup, told, onDone }: { token: string; pickup?: boolean; /** bazada: xabar telefon yoki Telegramga boradi */ told?: boolean; onDone?: () => void }) {
  const { toast } = useApp();
  const [st, setSt] = useState<NotifyState>('unsupported');
  const [info, setInfo] = useState<NotifyInfo | null>(null);
  const [push, setPush] = useState(false);
  const [busy, setBusy] = useState(false);
  const link = useCallback(async () => { const r = await pushOn(token); if (r === 'push') setPush(true); return r; }, [token]);
  useEffect(() => {
    const s = notifyState(); setSt(s);
    notifyInfo().then(setInfo).catch(() => setInfo({ key: null, bot: null }));
    if (s === 'granted') link().catch(() => undefined);
  }, [link]);

  if (!info) return null;
  const on = push || !!told;
  const canPush = st === 'default' || (st === 'granted' && !on);
  if (!on && !canPush && !info.bot && st !== 'ios-install') return null;

  const click = async () => {
    setBusy(true);
    const r = await link().catch(() => 'off' as const);
    setBusy(false); setSt(notifyState());
    if (r === 'push') { toast('Xabar yoqildi — saytni yopsangiz ham keladi'); onDone?.(); }
    else if (r === 'local') toast('Xabar yoqildi — sahifa ochiq turganda keladi', 'info');
    else toast(info.bot ? 'Ruxsat berilmadi. Telegramda oling' : 'Ruxsat berilmadi. Brauzer sozlamasida shu sayt uchun yoqing', 'error');
  };
  if (on) return (
    <section className="card oa on">
      <span className="oa-ic"><TIcon name="circle-check" size={22} sw={2} /></span>
      <div className="oa-t"><strong>Xabar yoqilgan</strong><span>{pickup ? 'Do‘kon qabul qilsa va buyurtma tayyor bo‘lsa xabar keladi.' : 'Qabul qilinsa, kechiksa, kuryer chiqsa va yetkazilsa xabar keladi.'}</span></div>
    </section>
  );
  const tg = info.bot ? 'https://t.me/' + info.bot + '?start=' + token.replace(/-/g, '') : null;
  return (
    <section className="card oa ask">
      <span className="oa-ic"><TIcon name="bell" size={22} sw={2} /></span>
      <div className="oa-t">
        <strong>Buyurtma kechiksa, qayerdan bilasiz?</strong>
        <span>{!canPush && !tg ? 'iPhone’da: “Ulashish” → “Bosh ekranga qo‘shish”, keyin o‘sha belgidan kiring — xabar yoqiladi.' : 'Xabarni yoqing: saytni yopsangiz ham holati va kechikkani keladi.'}</span>
      </div>
      {(canPush || tg) && <div className="oa-b col">
        {canPush ? <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={click}><TIcon name="bell" size={20} sw={2.1} />{busy ? 'Yoqilmoqda...' : 'Xabar olish'}</button>
          : <a className="btn btn-primary btn-lg" href={tg as string} target="_blank" rel="noopener noreferrer"><TIcon name="brand-telegram" size={20} />Xabar olish (Telegram)</a>}
        {canPush && tg && <a className="auth-link" href={tg} target="_blank" rel="noopener noreferrer">Telegramda olish</a>}
      </div>}
    </section>
  );
}
