import { tf } from '@/lib/i18n';
import { fmt } from './format';
import type { CartItem, Option, Product } from './types';

/** Taomda tanlov bormi (porsiya yoki qo'shimcha) */
export const hasOptions = (p: Pick<Product, 'variants' | 'extras'>) => !!(p.variants?.length || p.extras?.length);

/** Menyudagi narx: porsiyali taomda eng arzoni — "25 000 so‘mdan" */
export const priceText = (p: Pick<Product, 'price' | 'variants'>) => fmt(p.price) + (p.variants?.length ? 'dan' : '');

/** Savatdagi qator belgisi: bir taomning har xil tanlovi — alohida qator. Eski savatda tanlov yo'q — belgi taomning o'zi */
export const lineKey = (i: Pick<CartItem, 'product_id' | 'variant' | 'extras'>) =>
  i.product_id + (i.variant || i.extras?.length ? '|' + (i.variant || '') + '|' + [...(i.extras || [])].sort().join('|') : '');

export interface Picked { variant: string | null; extras: string[] }

/** Tanlovning nomi va bitta donasi narxi. null — porsiya tanlanmagan yoki menyuda endi yo'q. Yakuniy narxni baribir baza hisoblaydi */
export function pickOf(p: Pick<Product, 'name' | 'price' | 'variants' | 'extras'>, v: Picked): { name: string; note: string; price: number; extras: string[] } | null {
  const vs = p.variants || [], es = p.extras || [];
  const one = vs.find((x) => x.name === v.variant);
  if (vs.length ? !one : !!v.variant) return null;
  if (v.extras.some((n) => !es.some((x) => x.name === n))) return null;
  const chosen = es.filter((x) => v.extras.includes(x.name)); // menyudagi tartibda
  return {
    name: p.name + (one ? ' (' + one.name + ')' : '') + chosen.map((x) => ' + ' + x.name).join(''),
    note: [one?.name, ...chosen.map((x) => '+ ' + x.name)].filter(Boolean).join(', '),
    price: (one ? one.price : p.price) + chosen.reduce((s, x) => s + x.price, 0),
    extras: chosen.map((x) => x.name),
  };
}

/** Shundan katta narxda bir marta so'raladi: ortiqcha nol yozib yuborilmasin */
export const BIG_PRICE = 5000000;

/** Shundan arzoni ham so'raladi: nol tushib qolgan bo'lishi mumkin (074, “sous 1 so'm”) */
export const LOW_PRICE = 500;
/** Shubhali narx bo'lsa savol matni, bo'lmasa bo'sh. was — oldingi narxi, kept — o'zgarmagan qatorlar qayta so'ralmaydi */
export function askPrice(list: { name: string; price: number }[], was?: number | null, kept: Option[] = []): string {
  const low = list.find((x, i) => x.price > 0 && x.price < LOW_PRICE && !(i === 0 && x.price === was) && !kept.some((k) => k.name === x.name && k.price === x.price));
  if (low) return tf('{0} narxi {1}. To‘g‘rimi?', low.name, fmt(low.price));
  const p = list[0]?.price;
  if (was && p && (p >= was * 5 || p * 5 <= was)) return tf('{0} narxi {1} edi, endi {2} bo‘ladi. To‘g‘rimi?', list[0].name, fmt(was), fmt(p));
  return '';
}

export type OptRow = { name: string; price: string };
export const toRows = (l?: Option[] | null): OptRow[] => (l || []).map((x) => ({ name: x.name, price: String(x.price) }));

/** Sotuvchi yozgan ro'yxatni tekshirish (baza ham shunday tekshiradi) */
export function readRows(rows: OptRow[], what: 'Porsiya' | 'Qo‘shimcha'): { list: Option[]; err: string } {
  const min = what === 'Porsiya' ? 2 : 0, max = what === 'Porsiya' ? 6 : 15, low = what === 'Porsiya' ? 1 : 0;
  const list = rows.map((r) => ({ name: r.name.trim().replace(/\s+/g, ' '), price: r.price.trim() === '' ? NaN : Math.round(Number(r.price)) })).filter((r) => r.name || !Number.isNaN(r.price));
  const bad = (err: string) => ({ list, err });
  if (list.some((r) => !r.name)) return bad(tf('{0} nomini yozing', what));
  // Nom o'rniga narx yozib qo'yilsa mijoz “50000 — 500 000 so‘m”ni ko'radi
  const num = list.find((r) => /^\d{4,}$/.test(r.name.replace(/[\s.,']/g, '').replace(/(so.?m|sum|сум)$/i, ''))); if (num) return bad(tf(what === 'Porsiya' ? '“{0}” — bu narx-ku. Nomiga Kichik, Katta deb yozing, narxini yonidagi katakka' : '“{0}” — bu narx-ku. Nomiga Pishloq, Sous deb yozing, narxini yonidagi katakka', num.name));
  const np = list.find((r) => !(r.price >= low && r.price <= 100000000)); if (np) return bad(tf('{0} “{1}”: narxini yozing', what, np.name));
  if (new Set(list.map((r) => r.name.toLowerCase())).size !== list.length) return bad(tf('{0} nomi takrorlangan', what));
  if (list.length && list.length < min) return bad('Porsiya kamida 2 ta bo‘lsin. Bitta bo‘lsa, oddiy narx yozing');
  if (list.length > max) return bad(tf('{0} ko‘pi bilan {1} ta', what, max));
  return { list, err: '' };
}
