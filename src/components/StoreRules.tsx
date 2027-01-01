'use client';

import { tf, tj } from '@/lib/i18n';
import { useState } from 'react';
import { CARDS_MIN, QR_MIN } from '@/lib/rules';
import { SUPPORT_TG, appCode, areasLabel, fmt, freeLabel, prettyPhone, supportTgLink } from '@/lib/format';
import { useApp } from '@/lib/app';
import type { Plan, Store } from '@/lib/types';
import { TIcon } from './Icons';

/** Do'kon shartlari. trial — sinov tarifi: vizitka so'ralmaydi (074). free — bepul sinov: Telegramga ma'lumot ham kerak */
export function StoreRules({ trial, free }: { trial?: boolean; free?: boolean }) {
  const list: [string, string, string][] = [
    ['qrcode', tf('Kamida {0} ta QR kod', QR_MIN), 'Bittasi kirish eshigida, bittasi kassada turadi'],
    ['building-store', 'Har stolda bittadan QR kod', 'Mijoz o‘tiradigan har bir joyda. Stolingiz bo‘lmasa, bu shart sizga kerak emas'],
    ...(trial ? [] : [['address-book', tf('Kamida {0} ta QR vizitka', CARDS_MIN), 'Faqat 30 va 90 kunlik tarifda. Har zakazga bittadan qo‘shib berasiz'] as [string, string, string]]),
    ['copy', 'Do‘kon havolasi Instagram va Telegramda', 'Instagram profilingizga va Telegram kanalingizga do‘kon sahifangiz havolasini qo‘yasiz. Mijoz shu yerdan kiradi'],
    ...(free ? [['brand-telegram', 'Telegramga ma’lumot', tf('Joylashuv, mahsulotlar, yetkazish, rasm va video: {0}', SUPPORT_TG)] as [string, string, string]] : []),
  ];
  return (
    <ul className="rules">
      {list.map(([ic, t, d]) => <li key={t}><span className="rules-ic"><TIcon name={ic} size={19} sw={2} /></span><div><strong>{t}</strong><span>{d}</span></div></li>)}
    </ul>
  );
}

/** Bepul sinov arizasi yuborilgach: nimalarni yuborish kerak va tayyor xabar bilan Telegram tugmasi */
export function TrialSend({ store }: { store: Store }) {
  const { districts, regions } = useApp();
  const [copied, setCopied] = useState(false);
  const region = regions.find((r) => r.id === store.region_id)?.name;
  const text = [
    'Assalomu alaykum! Bepul sinov uchun ariza berdim.',
    'Ariza raqami: ' + appCode(store),
    'Do‘kon: «' + store.name + '» (' + store.category + ')',
    'Manzil: ' + [region, store.district, store.mfy, store.address].filter(Boolean).join(', '),
    'Telefon: ' + prettyPhone(store.phone),
    'Yetkazish: ' + areasLabel(store, districts) + (store.free_from ? ', ' + freeLabel(store) : ''),
    'Kuryer: ' + (store.needs_courier ? 'yo‘q, kerak' : 'o‘zimda bor'),
    'Nimalar sotamiz: ',
    '',
    'Joylashuv, rasm va videoni shu yerga yuboraman.',
  ].join('\n');
  const items: [string, string][] = [
    ['Joylashuv', 'Telegramda 📎 → Joylashuv: do‘koningiz turgan joy'],
    ['Nimalar sotasiz', 'Mahsulotlaringiz va narxi: ro‘yxat rasmi ham bo‘ladi'],
    ['Yetkazish qanday bo‘ladi', 'Kim yetkazadi, qayerlarga va necha so‘mga'],
    ['Rasmlar', 'Kirish eshigi, zal yoki oshxona va mahsulotlar'],
    ['Qisqa video', 'Do‘kon tashqarisi va ichi ko‘rinsin'],
  ];
  return (
    <section className="card col g-3 trial-send">
      <div><h2>Endi Telegramga yuboring</h2><p>{tj('{0} shularni ko‘rib, do‘koningizni ochadi. Yuborilmasa, ariza tasdiqlanmaydi.', <strong>{SUPPORT_TG}</strong>)}</p></div>
      <ol>{items.map(([t, d]) => <li key={t}><div><strong>{t}</strong><span>{d}</span></div></li>)}</ol>
      <a className="btn btn-telegram" href={supportTgLink(text)} target="_blank" rel="noopener noreferrer"
        onClick={() => { navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 6000); }).catch(() => undefined); }}>{tj('{0}Telegramda yuborish', <TIcon name="brand-telegram" size={18} />)}</a>
      <span className="hint" role="status">{copied ? 'Xabar nusxalandi — Telegramda matn chiqmasa, yozish maydoniga joylashtiring.' : 'Ariza raqami va manzilingiz xabarda tayyor yozilgan bo‘ladi.'}</span>
    </section>
  );
}

/** Bepul joy yetmadi: ariza 15 kunlik to'lovli sinovga o'tgan (048). Egasi kutilmagan summa ko'rib adashmasin */
export function TrialMoved({ plan }: { plan?: Plan }) {
  if (!plan) return null;
  return <div className="notice">{tj('Bepul joylar tugadi, shuning uchun arizangiz {0} kunlik tarifga o‘tdi: {1}. Xohlasangiz to‘laysiz va do‘kon ochiladi. To‘lamasangiz, hech narsa yechilmaydi.', plan.period_days, <strong>{fmt(plan.price)}</strong>)}</div>;
}
