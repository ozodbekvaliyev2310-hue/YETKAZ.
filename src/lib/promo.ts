import { nowMs } from './clock';
import { tf } from '@/lib/i18n';
import type { Store } from './types';

const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const TZ_MS = 5 * 3600 * 1000; // Toshkent UTC+5, yozgi vaqt yo'q

/** Hozir ko'rinadigan aksiya matni (muddati tugagan bo'lsa null) */
export function activePromo(s: Pick<Store, 'promo_text' | 'promo_until'>, now = nowMs()): string | null {
  const t = (s.promo_text || '').trim();
  if (!t) return null;
  if (s.promo_until && new Date(s.promo_until).getTime() <= now) return null;
  return t;
}

/** "24-dekabrgacha" / "bugun 23:59 gacha" — Toshkent vaqti bo'yicha */
export function promoUntilLabel(iso: string | null | undefined, now = nowMs()): string {
  if (!iso) return '';
  const end = new Date(new Date(iso).getTime() - 1 + TZ_MS); // oxirgi daqiqa (yarim tun → kechagi 23:59)
  const today = new Date(now + TZ_MS);
  const same = end.toISOString().slice(0, 10) === today.toISOString().slice(0, 10);
  return same ? 'bugun oxirigacha' : tf('{0}-{1}gacha', end.getUTCDate(), MONTHS[end.getUTCMonth()]);
}

/** Tanlangan kunlar sonidan keyin Toshkent yarim tuni (0 — bugun oxirigacha); null — muddatsiz */
export function promoEnd(days: number | null, now = nowMs()): string | null {
  if (days === null) return null;
  const t = new Date(now + TZ_MS);
  const midnightLocal = Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() + 1 + days);
  return new Date(midnightLocal - TZ_MS).toISOString();
}
