/** Do'kon sahifasidagi kataklar (067, egasi tanlagan A): 9–10 bo'lim o'rniga 5 tagacha tushunarli joy. Bo'shi chiqmaydi */
export interface Group { key: string; icon: string; cats: string[] }
export const GROUPS: Group[] = [
  { key: 'Taomlar', icon: 'soup', cats: ['Ikkinchi taomlar', 'Birinchi taomlar', 'Milliy taomlar', 'Kaboblar', 'Salatlar', 'Non va somsa'] },
  { key: 'Suvlar', icon: 'bottle', cats: ['Ichimliklar'] },
  { key: 'Fast-food', icon: 'burger', cats: ['Fast food', 'Pitsa'] },
  { key: 'Oziq-ovqat', icon: 'basket', cats: ['Oziq-ovqat', 'Non mahsulotlari', 'Sut mahsulotlari', 'Meva va sabzavot', 'Go‘sht va kolbasa'] },
  { key: 'Shirinliklar', icon: 'cake', cats: ['Shirinliklar'] },
  { key: 'Boshqalar', icon: 'package', cats: ['Boshqa', 'Gigiyena', 'Uy uchun'] },
];
const OTHER = GROUPS[GROUPS.length - 1];
export const groupOf = (cat: string): Group => GROUPS.find((g) => g.cats.includes(cat)) || OTHER;

/** Menyuda bor joylar va ichidagi haqiqiy bo'limlar. Notanish bo'lim “Boshqalar”ga tushadi */
export function groupsIn(counts: Record<string, number>): { key: string; icon: string; cats: string[]; n: number }[] {
  const all = Object.keys(counts).filter((c) => counts[c] > 0);
  return GROUPS.map((g) => { const cats = all.filter((c) => groupOf(c) === g); return { key: g.key, icon: g.icon, cats, n: cats.reduce((s, c) => s + counts[c], 0) }; }).filter((g) => g.n);
}
/** Kataklar eni (6 ustundan): qator hech qachon yarim bo'sh qolmaydi */
export function spans(n: number): number[] {
  if (n <= 1) return [6];
  const two = n % 3 === 0 ? 0 : n % 3 === 2 ? 2 : 4;
  return Array.from({ length: n }, (_, i) => (i < two ? 3 : 2));
}
/** Sotuvchi tanlaydigan joylar: taom do'koni va oddiy do'kon uchun 5 tadan */
export const pickGroups = (shop: boolean) => GROUPS.filter((g) => (shop ? !['Taomlar', 'Fast-food'].includes(g.key) : g.key !== 'Oziq-ovqat'));
