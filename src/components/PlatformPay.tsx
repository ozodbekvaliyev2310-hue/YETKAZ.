'use client';

import { tf, tj } from '@/lib/i18n';
import { useState } from 'react';
import { PLATFORM_CARD, SUPPORT_TG, appCode, cardGroups, fmt, prettyPhone, supportTgLink } from '@/lib/format';
import { copyText } from '@/lib/copy';
import { useApp } from '@/lib/app';
import { TIcon } from './Icons';

/** Telegramga ketadigan tayyor xabar: admin qaysi ariza ekanini raqamidan darhol topadi */
function payMessage(o: { app?: { id: string; app_no?: number | null }; storeName?: string; planName?: string; amount: number | null; phone?: string; renew?: boolean }): string {
  return [
    tf('Assalomu alaykum! {0}', (o.renew ? 'Tarifni uzaytirish to‘lovi.' : 'Do‘kon arizasi to‘lovi.')),
    o.app ? tf('Ariza raqami: {0}', appCode(o.app)) : '',
    o.storeName ? tf('Do‘kon: «{0}»', o.storeName) : '',
    o.planName ? tf('Tarif: {0}{1}', o.planName, (o.amount !== null ? ' — ' + fmt(o.amount) : '')) : '',
    o.phone ? tf('Telefon: {0}', prettyPhone(o.phone)) : '',
    'Chek rasmini shu xabarga ilova qilaman.',
  ].filter(Boolean).join('\n');
}

/**
 * Do‘kon ochish (tarif) to'lovi: karta raqami, summa va chekni Telegramga yuborish.
 * Telegram tugmasi chatni tayyor xabar bilan ochadi (ariza raqami, do‘kon, tarif, summa);
 * eski Telegram ilovalari matnni qo'ymasa ham xabar nusxalangan bo'ladi — joylashtirish kifoya.
 */
export function PlatformPay({ amount, was, planName, storeName, app, phone, renew = false, compact = false }: {
  amount: number | null; was?: number; planName?: string; storeName?: string; app?: { id: string; app_no?: number | null }; phone?: string; renew?: boolean; compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const { toast } = useApp();
  const [msgCopied, setMsgCopied] = useState(false);
  const text = payMessage({ app, storeName, planName, amount, phone, renew });
  const copy = async () => {
    if (await copyText(PLATFORM_CARD.number)) { setCopied(true); setTimeout(() => setCopied(false), 1800); } else toast('Nusxalab bo‘lmadi', 'error');
  };
  const openTg = () => {
    navigator.clipboard?.writeText(text).then(() => { setMsgCopied(true); setTimeout(() => setMsgCopied(false), 6000); }).catch(() => undefined);
  };
  return (
    <div className={'pp-card' + (compact ? ' compact' : '')}>
      <div className="between g-2 wrap">
        <span className="pp-title"><TIcon name="credit-card" size={18} sw={2} />{renew ? 'Tarifni uzaytirish' : 'Tarif to‘lovi'}</span>
        <strong className="pp-amount tabular">{was ? <s className="was">{fmt(was)}</s> : null}{amount !== null ? fmt(amount) : 'Kelishilgan summa'}</strong>
      </div>
      {(planName || app) && <div className="pp-plan between g-2 wrap"><span>{planName}</span>{app && <span className="pp-app">{tj('Ariza raqami {0}', <b className="app-code">{appCode(app)}</b>)}</span>}</div>}
      <div className="pp-num-row">
        <div className="col" style={{ minWidth: 0 }}>
          <strong className="pp-num tabular">{cardGroups(PLATFORM_CARD.number)}</strong>
          <span className="pp-holder">{PLATFORM_CARD.holder}</span>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={copy}>{copied ? 'Nusxalandi ✓' : 'Nusxalash'}</button>
      </div>
      <ol className="pp-steps">
        <li>{tj('Shu kartaga {0} o‘tkazing (Click, Payme yoki bank ilovasi orqali).', amount !== null ? <strong className="tabular">{fmt(amount)}</strong> : 'kelishilgan summani')}</li>
        <li>{tj('Pastdagi tugmani bosing — {0} bilan chat tayyor xabar bilan ochiladi{1}. Chek rasmini qo‘shib yuboring.', <strong>{SUPPORT_TG}</strong>, app ? <>{tj(' (ariza {0})', <strong className="tabular">{appCode(app)}</strong>)}</> : '')}</li>
        <li>{renew ? 'To‘lov tasdiqlangan zahoti tarif muddati uzayadi.' : 'Tasdiqlangach panel o‘zi ochiladi. Sotuvchi panelida mahsulot joylaysiz, buyurtmani kuryer qabul qiladi.'}</li>
      </ol>
      <a className="btn btn-telegram pp-tg" href={supportTgLink(text)} target="_blank" rel="noopener noreferrer" onClick={openTg}>{tj('{0}Chekni Telegramda yuborish', <TIcon name="brand-telegram" size={18} />)}</a>
      {msgCopied && <span className="pp-hint" role="status">Xabar nusxalandi — Telegramda matn chiqmasa, yozish maydoniga joylashtiring.</span>}
    </div>
  );
}
