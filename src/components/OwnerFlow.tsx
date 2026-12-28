'use client';

import { nowMs } from '@/lib/clock';
import { TIcon } from './Icons';
import type { Store } from '@/lib/types';

/**
 * Kafe egasi parolni ariza yuborishdan OLDIN qo'yadi (026). Bu kalit faqat eski, parolsiz yuborilgan arizalar uchun:
 * u shu brauzerda turadi va parol qo'yilgan zahoti o'chiriladi.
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
  ['Parollar qo‘yildi', 'PRO panelga raqamingiz va parolingiz bilan kirasiz'],
  ['Ariza yuborildi', 'Kafe ma’lumotlari bizda'],
  ['Tarif tasdiqlanadi', 'To‘lov chekini Telegramda yuborasiz, admin tasdiqlaydi'],
  ['Panel ochiladi', 'Taom qo‘shib, buyurtma qabul qilasiz'],
];

/** Kafe egasi hozir qaysi bosqichda ekani */
export function OwnerSteps({ store, free }: { store: Store; free?: boolean }) {
  const now = store.status === 'APPROVED' && isPaid(store) ? 3 : 2;
  return (
    <ol className="ow-steps">
      {STEPS.map(([t, d], i) => (
        <li key={t} className={i < now ? 'done' : i === now ? 'now' : ''} aria-current={i === now ? 'step' : undefined}>
          <span className="ow-dot">{i < now ? <TIcon name="check" size={14} sw={3} /> : i + 1}</span>
          <div><strong>{free && i === 2 ? 'Telegramga yuborasiz' : t}</strong><span>{free && i === 2 ? 'Joylashuv, taomlar, yetkazish, rasm va video. To‘lov kerak emas: do‘kon ochilgach 7 kun bepul ishlaydi' : d}</span></div>
        </li>
      ))}
    </ol>
  );
}
