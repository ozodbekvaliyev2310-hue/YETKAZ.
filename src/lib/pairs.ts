import type { Store } from './types';

/** Bo'lim → savatdan keyin yoniga taklif qilinadigan bo'limlar (061). Sotuvchi o'zgartirmaguncha shu ishlaydi */
export type Pairs = Record<string, string[]>;
const BREAD = 'Non va somsa', DRINK = 'Ichimliklar', SALAD = 'Salatlar';
export const DEFAULT_PAIRS: Pairs = {
  'Birinchi taomlar': [BREAD, DRINK],
  'Ikkinchi taomlar': [BREAD, SALAD, DRINK],
  Kaboblar: [BREAD, SALAD, DRINK],
  'Fast food': [DRINK],
  Pitsa: [DRINK],
  Salatlar: [BREAD, DRINK],
  [BREAD]: [DRINK],
  Shirinliklar: [DRINK],
};
export const pairsOf = (s: Pick<Store, 'pairs'>): Pairs => s.pairs || DEFAULT_PAIRS;

/** Savatdagi bo'limlarga mos takliflar; savatda allaqachon bor bo'lim qayta taklif qilinmaydi */
export function offersFor(sections: string[], pairs: Pairs): string[] {
  const have = new Set(sections), out: string[] = [];
  for (const s of have) for (const t of pairs[s] || []) if (!have.has(t) && !out.includes(t)) out.push(t);
  return out;
}
