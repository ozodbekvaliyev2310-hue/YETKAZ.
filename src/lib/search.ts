/** Qidiruv: do'kon va taom nomi lotinda yoziladi, mijoz esa kirillcha ham qidiradi: "палов" → "palov", "Кўкча" → "ko‘kcha" */
const CYR: Record<string, string> = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'j', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'x', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '’', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o‘', қ: 'q', ғ: 'g‘', ҳ: 'h', ы: 'i' };
export const hasCyr = (s: string) => /[а-яёўқғҳ]/i.test(s);
export const lotin = (s: string) => !hasCyr(s) ? s : s.toLowerCase().replace(/пицц/g, 'pits').replace(/йў/g, 'yo‘').replace(/(^|[^а-яёўқғҳ]|[аеёиоуэюяў])е/g, '$1ye').replace(/[а-яёўқғҳ]/g, (c) => CYR[c] ?? c);
/** Solishtirish uchun: kichik harf, lotin, tutuq belgisisiz */
export const fold = (s: string) => lotin(s).toLowerCase().replace(/[‘’ʻʼ`']/g, '').trim();
