'use client';

import { useApp } from '@/lib/app';
import { nowMs } from '@/lib/clock';
import { freeTrial } from '@/lib/format';
import { tf } from '@/lib/i18n';
import { TIcon } from './Icons';
import type { Store } from '@/lib/types';

/**
 * Do‘kon egasining sayt yaratgan PRO paroli: ariza tugaguncha shu brauzerda turadi (chiqib ketsa ham davom etadi)
 * va egasi parollarni saqlab olgach o'chiriladi.
 */
const KEY = 'yetkaz_owner_v1';
export interface OwnerKey { phone: string; key: string }
export const ownerKey = {
  get(): OwnerKey | null { try { const v = JSON.parse(localStorage.getItem(KEY) || 'null'); return v?.phone && v?.key ? v : null; } catch { return null; } },
  set(v: OwnerKey) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* */ } },
  clear() { try { localStorage.removeItem(KEY); } catch { /* */ } },
  fresh(): string { const b = crypto.getRandomValues(new Uint8Array(24)); return 'Yk7-' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(''); },
};

const isPaid = (s: Store) => !!s.plan_paid_until && new Date(s.plan_paid_until).getTime() > nowMs();
const STEPS: [string, string][] = [
  ['Parol yaratildi', 'Panelga raqamingiz va parolingiz bilan kirasiz'],
  ['Ariza yuborildi', 'Do‘kon ma’lumotlari bizda'],
  ['Tarif tasdiqlanadi', 'To‘lov chekini yuborasiz. Ish vaqtida 1 soat ichida tasdiqlanadi'],
  ['Panel ochiladi', 'Mahsulot joylaysiz, buyurtma tusha boshlaydi'],
];

/** Do‘kon egasi hozir qaysi bosqichda ekani */
export function OwnerSteps({ store, free }: { store: Store; free?: boolean }) {
  const { plans } = useApp();
  const now = store.status === 'APPROVED' && isPaid(store) ? 3 : 2;
  return (
    <ol className="ow-steps">
      {STEPS.map(([t, d], i) => (
        <li key={t} className={i < now ? 'done' : i === now ? 'now' : ''} aria-current={i === now ? 'step' : undefined}>
          <span className="ow-dot">{i < now ? <TIcon name="check" size={14} sw={3} /> : i + 1}</span>
          <div><strong>{free && i === 2 ? 'Telegramga yuborasiz' : t}</strong><span>{free && i === 2 ? tf('Joylashuv, mahsulotlar, yetkazish, rasm va video. To‘lov kerak emas: birinchi mahsulotdan {0} kun bepul ishlaydi', freeTrial(plans)?.period_days ?? 10) : d}</span></div>
        </li>
      ))}
    </ol>
  );
}
