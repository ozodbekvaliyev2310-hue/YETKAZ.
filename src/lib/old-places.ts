import { addressProblem } from './address';
import { deliveryQuote, districtIdOf } from './format';
import type { District, Store, UserLocation } from './types';

/**
 * Mijoz yozgan manzillar (oxirgi 6 tasi) — faqat shu telefonda, serverda joy egallamaydi.
 * Do'kon almashsa yoki boshqa tuman bosilsa, o'sha joydagi oldingi manzil qayta yozdirilmaydi.
 */
const KEY = 'yetkaz_manzillar_v1', MAX = 6;
const read = (): UserLocation[] => { try { const l = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; } };
const clean = (s?: string) => (s || '').trim();
const same = (a: UserLocation, b: UserLocation) => a.regionId === b.regionId && a.city === b.city && clean(a.mfy) === clean(b.mfy);

export function rememberPlace(l: UserLocation) {
  if (!l.city || clean(l.mfy).length < 2 || (!l.pin && addressProblem(l.address, l.landmark))) return; // chala manzil eslab qolinmaydi
  try { localStorage.setItem(KEY, JSON.stringify([l, ...read().filter((x) => !same(x, l))].slice(0, MAX))); } catch { /* xotira to'la yoki yopiq */ }
}
type Shop = Pick<Store, 'delivery_fee' | 'free_from' | 'delivery_areas'>;
const reaches = (s: Shop, districts: District[], x: UserLocation) => { const q = deliveryQuote(s, districtIdOf(districts, x.regionId, x.city), 0, x.mfy); return q.status === 'ok' && !q.partial; };
/** Shu tumanda (mahalla berilsa — shu mahallada) oxirgi yozilgan manzil. shop berilsa — faqat u yetkazadigani */
export const recallPlace = (regionId: string, city: string, mfy?: string, shop?: Shop, districts: District[] = []): UserLocation | null =>
  read().find((x) => x.regionId === regionId && x.city === city && (!mfy || clean(x.mfy) === clean(mfy)) && (!shop || reaches(shop, districts, x))) || null;
/** Shu do'kon yetkazadigan oxirgi manzil */
export const placeFor = (shop: Shop, districts: District[]): UserLocation | null => read().find((x) => reaches(shop, districts, x)) || null;
