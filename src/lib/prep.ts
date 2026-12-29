import { tf } from '@/lib/i18n';
import type { Product, StoreLayout } from './types';

/** Taomning tayyor bo'lish vaqti: o'zida bo'lsa o'ziniki, bo'lmasa do‘konning umumiy vaqti. 0 — tayyor turadi, null — noma'lum */
export const prepOf = (own: number | null | undefined, store: number | null | undefined): number | null => own ?? store ?? null;
export const prepLabel = (n: number | null): string => (n === null ? '' : n === 0 ? 'Tayyor' : tf('~{0} daq', n));

/** Savat: vaqtlar qo'shilmaydi — taomlar birga tayyorlanadi, eng uzoqi olinadi (server ham shunday saqlaydi) */
export function cartPrep(items: { prep_minutes?: number | null }[], store: number | null | undefined): number | null {
  const all = items.map((i) => prepOf(i.prep_minutes, store)).filter((x): x is number => x !== null);
  return all.length ? Math.max(...all) : null;
}

/** Tanlangan vaqt: '' — bo'sh, '0' — tayyor turadi (faqat tugma), other — "Boshqa" katagi (1–180) */
export function readPrep(v: string, other: boolean): { ok: boolean; value: number | null } {
  const t = v.trim();
  if (!t) return { ok: true, value: null };
  const n = Number(t);
  return Number.isInteger(n) && n >= (other ? 1 : 0) && n <= 180 ? { ok: true, value: n } : { ok: false, value: null };
}
export const PREP_ERR = 'Tayyor bo‘lish vaqti 1 dan 180 daqiqagacha bo‘lsin';
export const PREP_CHOICES = [0, 10, 15, 20, 30, 45, 60];

export const MAX_PHOTOS = 3;
/** Taomning hamma rasmi: birinchisi asosiy */
export const photosOf = (p: Pick<Product, 'image_url' | 'extra_images'>): string[] => (p.image_url ? [p.image_url, ...(p.extra_images || [])].slice(0, MAX_PHOTOS) : []);

/** Ariza tasdiqlanayotganda belgilanib turadigan ko'rinish: do'konga B, do‘kon va oshxonaga A */
export const suggestLayout = (category: string): StoreLayout => (category === 'Do‘kon' ? 'B' : 'A');
