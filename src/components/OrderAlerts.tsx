'use client';

import { tj } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { notifyInfo, notifyState, pushOn, type NotifyInfo, type NotifyState } from '@/lib/notify';
import { TIcon } from './Icons';

/**
 * Mijoz (hisobsiz): shu buyurtma bo'yicha xabar — telefon ekraniga yoki Telegramga. Sayt yopiq bo'lsa ham keladi.
 * Bir marta ruxsat bergan bo'lsa, keyingi buyurtmalarda o'zi yoqiladi.
 */
export function OrderAlerts({ token, pickup }: { token: string; pickup?: boolean }) {
  const { toast } = useApp();
  const [st, setSt] = useState<NotifyState>('unsupported');
  const [info, setInfo] = useState<NotifyInfo | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const link = useCallback(async () => { const r = await pushOn(token); if (r === 'push') setOn(true); return r; }, [token]);
  useEffect(() => {
    const s = notifyState(); setSt(s);
    notifyInfo().then(setInfo).catch(() => setInfo({ key: null, bot: null }));
    if (s === 'granted') link().catch(() => undefined);
  }, [link]);

  if (!info) return null;
  const canPush = st === 'default' || (st === 'granted' && !on);
  if (!on && !canPush && !info.bot && st !== 'ios-install') return null;

  const click = async () => {
    setBusy(true);
    const r = await link().catch(() => 'off' as const);
    setBusy(false); setSt(notifyState());
    if (r === 'push') toast('Xabar yoqildi — saytni yopsangiz ham keladi');
    else if (r === 'local') toast('Xabar yoqildi — sahifa ochiq turganda keladi', 'info');
    else toast('Ruxsat berilmadi. Brauzer sozlamasida shu sayt uchun yoqing', 'error');
  };
  return (
    <section className={'card oa' + (on ? ' on' : '')}>
      <span className="oa-ic"><TIcon name={on ? 'circle-check' : 'bell'} size={22} sw={2} /></span>
      <div className="oa-t">
        <strong>{on ? 'Xabar yoqilgan' : 'Holatini xabar qilaylikmi?'}</strong>
        <span>{on ? '' + (pickup ? 'Do‘kon qabul qilsa va buyurtma tayyor bo‘lsa telefoningizga xabar keladi.' : 'Do‘kon qabul qilsa, kuryer yo‘lga chiqsa va yetkazilganda telefoningizga xabar keladi.')
          : st === 'ios-install' && !info.bot ? 'iPhone’da: “Ulashish” → “Bosh ekranga qo‘shish”, keyin o‘sha belgidan kiring — xabar yoqiladi.'
            : pickup ? 'Do‘kon qabul qilsa va buyurtma tayyor bo‘lsa bilasiz — saytni yopib qo‘ysangiz ham.' : 'Do‘kon qabul qilsa, kuryer chiqsa va yetkazilganda bilasiz — saytni yopib qo‘ysangiz ham.'}</span>
      </div>
      {!on && (canPush || info.bot) && (
        <div className="oa-b">
          {canPush && <button type="button" className="btn btn-primary" disabled={busy} onClick={click}>{busy ? 'Yoqilmoqda...' : 'Telefonimga'}</button>}
          {info.bot && <a className="btn btn-telegram" href={'https://t.me/' + info.bot + '?start=' + token.replace(/-/g, '')} target="_blank" rel="noopener noreferrer">{tj('{0}Telegramda', <TIcon name="brand-telegram" size={18} />)}</a>}
        </div>
      )}
    </section>
  );
}
