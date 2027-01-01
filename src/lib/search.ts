import { orderIdOf } from './format';

/** Qidiruv: do'kon va taom nomi lotinda yoziladi, mijoz esa kirillcha ham qidiradi: "палов" → "palov", "Кўкча" → "ko‘kcha" */
const CYR: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '’', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o‘', қ: 'q', ғ: 'g‘', ҳ: 'h', ы: 'i' };
export const hasCyr = (s: string) => /[а-яёўқғҳ]/i.test(s);
export const lotin = (s: string) => !hasCyr(s) ? s : s.toLowerCase().replace(/пицц/g, 'pits').replace(/йў/g, 'yo‘').replace(/(^|[^а-яёўқғҳ]|[аеёиоуэюяў])е/g, '$1ye').replace(/[а-яёўқғҳ]/g, (c) => CYR[c] ?? c);
/** Solishtirish uchun: kichik harf, lotin, tutuq belgisisiz */
export const fold = (s: string) => lotin(s).toLowerCase().replace(/[‘’ʻʼ`']/g, '').trim();

/** Bitta harf xato yozilsa ham topiladi (074): “kalabassa” → Kalabasa. Bazadagi search_near() kabi uch harfli bo'laklar solishtiriladi */
const tri = (w: string) => { const t = '  ' + w + ' ', s = new Set<string>(); for (let i = 0; i < t.length - 2; i++) s.add(t.slice(i, i + 3)); return s; };
export function near(q: string, name: string): boolean {
  const a = fold(q), b = fold(name);
  if (!a || b.includes(a)) return true;
  if (a.length < 4) return false;
  const x = new Set(a.split(/\s+/).flatMap((w) => [...tri(w)])), y = new Set(b.split(/\s+/).flatMap((w) => [...tri(w)]));
  let n = 0; x.forEach((t) => { if (y.has(t)) n++; });
  return n / x.size >= 0.5;
}

/** Zakaz qidiruvi: raqam (yetkaz2023 yoki 2023), telefon (90-123-45-67, 901234567, oxirgi 7 raqam) yoki ism/nom */
type Q<T> = { eq(c: string, v: number): T; in(c: string, v: number[]): T; ilike(c: string, p: string): T };
export function findOrders<T extends Q<T>>(query: T, text: string, nameCol: 'customer_name' | 'store_name', /** phoneHits() natijasi */ hits: number[] | null = null): T {
  const t = text.trim();
  if (!t) return query;
  const d = t.replace(/\D/g, '');
  const id = d.length >= 4 && d.length <= 8 ? orderIdOf(Number(d)) : null;
  if (/^(#|yetkaz|etkaz)[\s\d]+$/.test(fold(t)) && d) return query.eq('id', id ?? Number(d));
  if (/^[+\d\s().-]+$/.test(t) && d.length >= 4) return query.in('id', [...(hits || []), ...(id !== null && !t.startsWith('+') ? [id] : [])]);
  return query.ilike(nameCol, '%' + t.replace(/[%_\\]/g, '').replace(/[‘’ʻʼ`']/g, '%') + '%'); // tutuq belgisi har telefonda har xil
}
