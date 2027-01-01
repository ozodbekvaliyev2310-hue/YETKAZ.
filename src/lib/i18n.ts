import { Fragment, createElement, type ReactNode } from 'react';

/**
 * Sayt tillari. Manba matn — o'zbekcha, lug'at kaliti ham o'zbekcha matnning o'zi (lib/lang/ru.ts, kir.ts).
 *  • Oddiy matn (<b>Savat</b>, placeholder, toast) hech narsa yozmasdan tarjima bo'ladi: lib/jx/jsx-runtime.ts
 *  • Ichida o'zgaruvchi bor matn: tf('Yana {0} qo‘shing', x); ichida teg bor bo'lsa: tj('… {0} …', <b/>)
 *  • O'zbekchada lug'at yuklanmaydi va matn aynan o'zi chiqadi
 */
export type Lang = 'uz' | 'kir' | 'ru';
export const LANGS: { id: Lang; short: string; name: string }[] = [{ id: 'uz', short: 'UZ', name: 'O‘zbekcha' }, { id: 'kir', short: 'ЎЗ', name: 'Ўзбекча' }, { id: 'ru', short: 'RU', name: 'Русский' }];
/** <html lang> va lang atributi uchun rasmiy belgi */
export const htmlLang = (l: Lang) => (l === 'kir' ? 'uz-Cyrl' : l);
export const LANG_KEY = 'yetkaz_til';

type Dict = Record<string, string>;
let lang: Lang = 'uz';
let dict: Map<string, string> | null = null;
let rules: { re: RegExp; to: string }[] | null = null;

export const getLang = (): Lang => lang;
export function savedLang(): Lang {
  try { const v = localStorage.getItem(LANG_KEY); return v === 'ru' || v === 'kir' ? v : 'uz'; } catch { return 'uz'; }
}
export async function fetchDict(l: Lang): Promise<Dict | null> {
  if (l === 'ru') return (await import('./lang/ru')).default;
  if (l !== 'kir') return null;
  const [d, k] = await Promise.all([import('./lang/kir'), import('./lang/kirill')]);
  toKirill = k.kirill;
  return d.default;
}
/** Kirillda tuman va mahalla nomi ham kirillcha ko'rinadi (bazaga lotincha saqlanadi). Do'kon, taom nomi va mijoz yozgan matn o'zgarmaydi */
let toKirill: ((s: string) => string) | null = null;
export const joy = (name: string): string => (lang === 'kir' && toKirill ? toKirill(name) : name);
const PLACE = /^\S.* (MFY|QFY|OFY|tumani|shahri|viloyati)$|^[\w/-]+-(uy|xonadon)$|^uy raqamsiz$|^Manzil aytilmagan$|^Xaritada belgilangan$/;
export function activate(l: Lang, d: Dict | null) { dict = d ? new Map(Object.entries(d)) : null; rules = null; lang = l; waiting = false; }
/** Tanlangan til hali yuklanmagan (sahifa ochilishidagi qisqa payt) */
let waiting = typeof window !== 'undefined' && savedLang() !== 'uz';
export const langWaiting = () => waiting;
export const stopWaiting = () => { waiting = false; };

/** Aynan shu matn lug'atda bo'lsa — tarjimasi, bo'lmasa o'zi. Chetidagi bo'sh joy saqlanadi */
export function tr(s: string): string {
  if (!dict || !s) return s;
  const hit = dict.get(s);
  if (hit !== undefined) return hit;
  const t = s.trim();
  if (!t) return s;
  const h = t === s ? undefined : dict.get(t);
  if (h !== undefined) return s.replace(t, () => h);
  if (lang === 'kir' && !s.includes(' • ')) {
    if (s.includes(', ')) return s.split(', ').map((x) => (PLACE.test(x) ? joy(x) : x)).join(', ');
    return PLACE.test(t) ? joy(s) : s;
  }
  return s.includes(' • ') ? s.split(' • ').map(tr).join(' • ') : s; // "Milliy taomlar • Farg‘ona shahri" 
}

const plural = (n: number, forms: string[]): string => {
  if (forms.length === 2) return forms[n === 1 ? 0 : 1];
  const a = Math.abs(n) % 100, b = a % 10;
  return forms[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b > 1 && b < 5 ? 1 : 2];
};
/** {0} — qiymat; [0:товар|товара|товаров] — songa qarab */
const SLOT = /\{(\d)\}|\[(\d):([^\]]+)\]/g;
const show = (v: unknown): string => typeof v === 'string' ? tr(v) : v === null || v === undefined ? String(v) : String(v);

export function tf(key: string, ...a: unknown[]): string {
  const s = dict?.get(key.trim());
  const t = s === undefined ? key : key.replace(key.trim(), () => s);
  return t.replace(SLOT, (_, i, p, f) => i !== undefined ? show(a[+i]) : plural(Number(a[+p]), f.split('|')));
}

/** Ichida teg (qalin yozuv, havola, belgi) bor gap */
export function tj(key: string, ...a: ReactNode[]): ReactNode {
  const s = dict?.get(key.trim());
  const t = s === undefined ? key : key.replace(key.trim(), () => s);
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of t.matchAll(SLOT)) {
    if (m.index > at) out.push(t.slice(at, m.index));
    if (m[1] !== undefined) { const v = a[+m[1]]; out.push(typeof v === 'string' ? tr(v) : v); } else out.push(plural(Number(a[+m[2]]), m[3].split('|')));
    at = m.index + m[0].length;
  }
  if (at < t.length) out.push(t.slice(at));
  return createElement(Fragment, null, ...out);
}

/** Bazadan kelgan tayyor gap (xato, eslatma): ichida raqam yoki nom bo'lsa ham topadi */
export function tm(s: string): string {
  if (!dict || !s) return s;
  const hit = tr(s);
  if (hit !== s) return hit;
  if (!rules) {
    rules = [];
    for (const [k, v] of dict) {
      if (!/\{\d\}/.test(k) || k.replace(/\{\d\}/g, '').trim().length < 8) continue;
      rules.push({ re: new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\d)\}/g, '(?<g$1>[\\s\\S]+?)').replace(/[{}]/g, '\\$&') + '$'), to: v });
    }
    rules.sort((a, b) => b.re.source.length - a.re.source.length);
  }
  for (const r of rules) {
    const m = r.re.exec(s);
    if (m?.groups) { const g = m.groups; return r.to.replace(SLOT, (_, i, p, f) => i !== undefined ? tm(g['g' + i] || '') : plural(Number(g['g' + p]), f.split('|'))); }
  }
  return s;
}
export const hasDict = () => dict !== null;
