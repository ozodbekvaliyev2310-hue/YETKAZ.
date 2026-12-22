'use client';

import { useState } from 'react';
import { PLATFORM_CARD, SUPPORT_TG, appCode, cardGroups, fmt, prettyPhone, supportTgLink } from '@/lib/format';
import { TIcon } from './Icons';

/** Telegramga ketadigan tayyor xabar: admin qaysi ariza ekanini raqamidan darhol topadi */
function payMessage(o: { app?: { id: string; app_no?: number | null }; storeName?: string; planName?: string; amount: number | null; phone?: string; renew?: boolean }): string {
  return [
    'Assalomu alaykum! ' + (o.renew ? 'Tarifni uzaytirish to‘lovi.' : 'Kafe arizasi to‘lovi.'),
    o.app ? 'Ariza raqami: ' + appCode(o.app) : '',
    o.storeName ? 'Kafe: «' + o.storeName + '»' : '',
    o.planName ? 'Tarif: ' + o.planName + (o.amount !== null ? ' — ' + fmt(o.amount) : '') : '',
    o.phone ? 'Telefon: ' + prettyPhone(o.phone) : '',
    'Chek rasmini shu xabarga ilova qilaman.',
  ].filter(Boolean).join('\n');
}

/**
 * Kafe ochish (tarif) to'lovi: karta raqami, summa va chekni Telegramga yuborish.
 * Telegram tugmasi chatni tayyor xabar bilan ochadi (ariza raqami, kafe, tarif, summa);
 * eski Telegram ilovalari matnni qo'ymasa ham xabar nusxalangan bo'ladi — joylashtirish kifoya.
 */
export function PlatformPay({ amount, planName, storeName, app, phone, renew = false, compact = false }: {
  amount: number | null; planName?: string; storeName?: string; app?: { id: string; app_no?: number | null }; phone?: string; renew?: boolean; compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const [msgCopied, setMsgCopied] = useState(false);
  const text = payMessage({ app, storeName, planName, amount, phone, renew });
  const copy = async () => {
    try { await navigator.clipboard.writeText(PLATFORM_CARD.number); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* */ }
  };
  const openTg = () => {
    navigator.clipboard?.writeText(text).then(() => { setMsgCopied(true); setTimeout(() => setMsgCopied(false), 6000); }).catch(() => undefined);
  };
  return (
    <div className={'pp-card' + (compact ? ' compact' : '')}>
      <div className="between g-2 wrap">
        <span className="pp-title"><TIcon name="credit-card" size={18} sw={2} />{renew ? 'Tarifni uzaytirish' : 'Tarif to‘lovi'}</span>
        <strong className="pp-amount tabular">{amount !== null ? fmt(amount) : 'Kelishilgan summa'}</strong>
      </div>
      {(planName || app) && <div className="pp-plan between g-2 wrap"><span>{planName}</span>{app && <span className="pp-app">Ariza raqami <b className="app-code">{appCode(app)}</b></span>}</div>}
      <div className="pp-num-row">
        <div className="col" style={{ minWidth: 0 }}>
          <strong className="pp-num tabular">{cardGroups(PLATFORM_CARD.number)}</strong>
          <span className="pp-holder">{PLATFORM_CARD.holder}</span>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={copy}>{copied ? 'Nusxalandi ✓' : 'Nusxalash'}</button>
      </div>
      <ol className="pp-steps">
        <li>Shu kartaga {amount !== null ? <strong className="tabular">{fmt(amount)}</strong> : 'kelishilgan summani'} o‘tkazing (Click, Payme yoki bank ilovasi orqali).</li>
        <li>Pastdagi tugmani bosing — <strong>{SUPPORT_TG}</strong> bilan chat tayyor xabar bilan ochiladi{app ? <> (ariza <strong className="tabular">{appCode(app)}</strong>)</> : ''}. Chek rasmini qo‘shib yuboring.</li>
        <li>{renew ? 'To‘lov tasdiqlangan zahoti tarif muddati uzayadi.' : 'Tasdiqlangach shu yerda parol qo‘yasiz, taomlarni qo‘shasiz va buyurtma qabul qilasiz.'}</li>
      </ol>
      <a className="btn btn-telegram pp-tg" href={supportTgLink(text)} target="_blank" rel="noopener noreferrer" onClick={openTg}>
        <TIcon name="brand-telegram" size={18} />Chekni Telegramda yuborish
      </a>
      {msgCopied && <span className="pp-hint" role="status">Xabar nusxalandi — Telegramda matn chiqmasa, yozish maydoniga joylashtiring.</span>}
    </div>
  );
}
