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
    paid ? tf('Bepul joy to‘lgach: {0} kunlik — {1}. Har do‘konga 1 marta.', paid.period_days, fmt(paid.price)) : '',
    !settings.service_fee_enabled ? 'Komissiya 0%. Mijozdan xizmat haqi olinmaydi.' : '',
    month ? (promoLeft(month) ? tf('Oylik: birinchi {0} oy — har oy {1}, {2}-oydan — {3}.', promoLeft(month), fmt(month.first_price ?? 0), promoLeft(month) + 1, fmt(month.price)) : tf('{0} kunlik — {1}.', month.period_days ?? 30, fmt(month.price))) : '',
    long ? tf('{0} kunlik — {1}.', long.period_days ?? 90, fmt(long.price)) : '',
    free || paid ? 'Bepul va 15 kunlik muddat birinchi mahsulotni joylagan paytingizdan boshlanadi. Ko‘pi bilan 7 kun kutamiz, keyin o‘zi boshlanadi.' : '',
  ].filter(Boolean);
}
export function PlanRules() { return <ul>{usePlanRules().map((t) => <li key={t}>{t}</li>)}</ul>; }
export function PlanRuleItems() { return <>{usePlanRules().map((t) => <li key={t}>{t}</li>)}</>; }
