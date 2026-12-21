'use client';

import { useState } from 'react';
import { PLATFORM_CARD, SUPPORT_TG, SUPPORT_TG_URL, cardGroups, fmt } from '@/lib/format';
import { TIcon } from './Icons';

/**
 * Kafe ochish (tarif) to'lovi: karta raqami, summa va chekni Telegramga yuborish tartibi.
 * Ariza oxirida va ariza yuborilgandan keyin ko'rsatiladi.
 */
export function PlatformPay({ amount, planName, storeName, compact = false }: { amount: number | null; planName?: string; storeName?: string; compact?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(PLATFORM_CARD.number); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* */ }
  };
  return (
    <div className={'pp-card' + (compact ? ' compact' : '')}>
      <div className="between g-2 wrap">
        <span className="pp-title"><TIcon name="credit-card" size={18} sw={2} />Tarif to‘lovi</span>
        <strong className="pp-amount tabular">{amount !== null ? fmt(amount) : 'Kelishilgan summa'}</strong>
      </div>
      {planName && <span className="pp-plan">{planName}</span>}
      <div className="pp-num-row">
        <div className="col" style={{ minWidth: 0 }}>
          <strong className="pp-num tabular">{cardGroups(PLATFORM_CARD.number)}</strong>
          <span className="pp-holder">{PLATFORM_CARD.holder}</span>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={copy}>{copied ? 'Nusxalandi ✓' : 'Nusxalash'}</button>
      </div>
      <ol className="pp-steps">
        <li>Shu kartaga {amount !== null ? <strong className="tabular">{fmt(amount)}</strong> : 'kelishilgan summani'} o‘tkazing (Click, Payme yoki bank ilovasi orqali).</li>
        <li>Chekni Telegramda <strong>{SUPPORT_TG}</strong> ga yuboring va kafe nomini yozing{storeName ? <>: <strong>«{storeName}»</strong></> : ''}.</li>
        <li>To‘lov tekshirilgach panelingiz ochiladi va panelga kirish parolini o‘zingiz qo‘yasiz.</li>
      </ol>
      <a className="btn btn-telegram pp-tg" href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer">
        <TIcon name="brand-telegram" size={18} />Chekni Telegramda yuborish
      </a>
    </div>
  );
}
