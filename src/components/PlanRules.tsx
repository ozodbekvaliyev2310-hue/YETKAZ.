'use client';

import { useApp } from '@/lib/app';
import { fmt, freeTrial, longPlan, monthlyPlan, paidTrial, promoLeft } from '@/lib/format';
import { tf } from '@/lib/i18n';

/** Tariflar bir joyda: Yordam va Shartlar shu yerdan oladi, narxlar bazadan. Admin o'zgartirsa, hamma joyda o'zgaradi */
export function usePlanRules(): string[] {
  const { plans, settings } = useApp();
  const free = freeTrial(plans), paid = paidTrial(plans), month = monthlyPlan(plans), long = longPlan(plans);
  return [
    free && settings.trial_slots ? tf('Birinchi {0} ta do‘konga {1} kun bepul.', settings.trial_slots, free.period_days) : '',
    paid ? tf('Keyingi do‘konlarga sinov: {0} kun — {1}.', paid.period_days, fmt(paid.price)) : '',
    month ? (promoLeft(month) ? tf('Oylik: birinchi {0} oy — har oy {1}, {2}-oydan — {3}.', promoLeft(month), fmt(month.first_price ?? 0), promoLeft(month) + 1, fmt(month.price)) : tf('Oylik: har oy {0}.', fmt(month.price))) : '',
    long ? tf('{0} oylik: {1}. Narxi o‘zgarmaydi, xohlagan payt tanlaysiz.', long.months, fmt(long.price)) : '',
    free || paid ? 'Sinov do‘kon tayyor bo‘lganda boshlanadi: mahsulot joylangan va kuryer ulangan. Ko‘pi bilan 7 kun kutamiz, keyin o‘zi boshlanadi.' : '',
  ].filter(Boolean);
}
export function PlanRules() { return <ul>{usePlanRules().map((t) => <li key={t}>{t}</li>)}</ul>; }
export function PlanRuleItems() { return <>{usePlanRules().map((t) => <li key={t}>{t}</li>)}</>; }
