import { ICONS } from './icons-data';

/** Kategoriya ranglari: [fon, asosiy, to'q] — ovqatlanish joylari va menyu bo'limlari */
const PALETTE: Record<string, [string, string, string]> = {
  'Milliy taomlar': ['#FCEEDC', '#C8641A', '#7A3A0C'],
  'Fast food': ['#FDE8E1', '#D9472B', '#7E2412'],
  Kafe: ['#EFE7DF', '#7B5236', '#43291A'],
  Pitsa: ['#FDF0D9', '#D98A0F', '#784A05'],
  Choyxona: ['#E4F4EA', '#119B55', '#0B5E34'],
  Qandolat: ['#FBE6EE', '#C93D72', '#741C40'],
  'Birinchi taomlar': ['#FCEEDC', '#C8641A', '#7A3A0C'],
  'Ikkinchi taomlar': ['#FCEEDC', '#B5561A', '#6E330D'],
  Kaboblar: ['#FDE8E1', '#C2412A', '#702214'],
  Salatlar: ['#E9F5E0', '#4D9A26', '#2B5A13'],
  'Non va somsa': ['#F8EEDD', '#B07A2A', '#664414'],
  Ichimliklar: ['#E3EEFB', '#2563C9', '#173E7E'],
  Shirinliklar: ['#FBE6EE', '#C93D72', '#741C40'],
  'Oziq-ovqat': ['#E4F4EA', '#119B55', '#0B5E34'], 'Meva va sabzavot': ['#E9F5E0', '#4D9A26', '#2B5A13'], 'Sut mahsulotlari': ['#E3EEFB', '#2563C9', '#173E7E'], 'Go‘sht va kolbasa': ['#FDE8E1', '#C2412A', '#702214'], 'Non mahsulotlari': ['#F8EEDD', '#B07A2A', '#664414'],
  Boshqa: ['#E9EEF1', '#4A6572', '#2B3D46'], Gigiyena: ['#E3EEFB', '#2563C9', '#173E7E'], 'Uy uchun': ['#E9EEF1', '#4A6572', '#2B3D46'],
};
const DEFAULT: [string, string, string] = ['#FCEEDC', '#C8641A', '#7A3A0C'];

const CATEGORY_ICON: Record<string, string> = {
  'Milliy taomlar': 'bowl-chopsticks', 'Fast food': 'burger', Kafe: 'coffee', Pitsa: 'pizza', Choyxona: 'cup', Qandolat: 'cake',
  'Birinchi taomlar': 'soup', 'Ikkinchi taomlar': 'bowl', Kaboblar: 'grill', Salatlar: 'salad',
  'Non va somsa': 'bread', Ichimliklar: 'bottle', Shirinliklar: 'cake',
  'Oziq-ovqat': 'basket', 'Meva va sabzavot': 'apple', 'Sut mahsulotlari': 'milk', 'Go‘sht va kolbasa': 'meat', 'Non mahsulotlari': 'bread', Boshqa: 'package', Gigiyena: 'package', 'Uy uchun': 'package',
};

// Taom nomidagi so'z → ikonka
const KEYWORDS: [RegExp, string][] = [
  [/sho[‘'ʻ]rva|mastava|chuchvara|lag[‘'ʻ]mon|suyuq/i, 'soup'], [/osh\b|palov|norin|manti|dimlama|qozon/i, 'bowl-chopsticks'],
  [/shashlik|kabob|kabab|jiz|grill/i, 'grill'], [/somsa|non\b|patir|lepyoshka|baget/i, 'bread'], [/lavash|shaurma|hot-?dog|sosiska/i, 'sausage'],
  [/burger|kombo|combo/i, 'burger'], [/pitsa|pizza/i, 'pizza'], [/salat/i, 'salad'], [/tuxum|qaygana|omlet/i, 'egg-fried'],
  [/choy\b|choy /i, 'cup'], [/qahva|kofe|kapuchino|latte|espresso/i, 'coffee'], [/suv\b|suvi\b|kola\b|cola|fanta|pepsi|sprite|mineral|gazli|chortoq|energetik/i, 'bottle'], [/kompot|sharbat|limonad|ayron|ichimlik|sok\b|moxito/i, 'glass-full'],
  [/kokteyl|milkshake|smuzi/i, 'milkshake'], [/tort|napoleon|medovik|cheesecake|chizkeyk|keks/i, 'cake'], [/muzqaymoq|plombir/i, 'ice-cream'],
  [/pechen|kurabye|cookie/i, 'cookie'], [/go[‘'ʻ]sht|tovuq|qanot|steyk/i, 'meat'], [/baliq/i, 'fish'], [/pishloq|sir\b/i, 'cheese'],
  [/limon/i, 'lemon'], [/achchiq|qalampir/i, 'pepper'],
];

function iconFor(name: string, category: string): string {
  for (const [re, ic] of KEYWORDS) if (re.test(name)) return ic;
  return CATEGORY_ICON[category] || 'tools-kitchen-2';
}

function uri(svg: string) {
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
}

function icon(name: string, x: number, y: number, size: number, color: string, sw = 1.6, opacity = 1) {
  const s = size / 24;
  return `<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" opacity="${opacity}">${ICONS[name] || ICONS['shopping-cart']}</g>`;
}

const cache = new Map<string, string>();

/** Rasmi yuklanmagan mahsulot uchun chiroyli rasm (kategoriya rangi + mos ikonka) */
export function productArt(name: string, category: string): string {
  const key = 'p|' + name + '|' + category;
  const hit = cache.get(key); if (hit) return hit;
  const [bg, main, dark] = PALETTE[category] || DEFAULT;
  const ic = iconFor(name, category);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="480" viewBox="0 0 640 480">` +
    `<rect width="640" height="480" fill="${bg}"/>` +
    `<circle cx="520" cy="70" r="120" fill="${main}" opacity="0.08"/><circle cx="90" cy="420" r="140" fill="${main}" opacity="0.07"/>` +
    `<circle cx="320" cy="240" r="128" fill="#FFFFFF"/>` +
    icon(ic, 240, 160, 160, dark, 1.4) +
    `</svg>`;
  const r = uri(svg); cache.set(key, r); return r;
}

/** Banneri yuklanmagan do'kon uchun muqova */
export function storeArt(name: string, category: string): string {
  const key = 's|' + name + '|' + category;
  const hit = cache.get(key); if (hit) return hit;
  const [, main, dark] = PALETTE[category] || DEFAULT;
  const ic = CATEGORY_ICON[category] || 'tools-kitchen-2';
  let pattern = '';
  const all = Object.values(CATEGORY_ICON);
  for (let r = 0; r < 5; r++) for (let c = 0; c < 9; c++) {
    const n = (r * 9 + c + name.length) % all.length;
    pattern += icon(category in CATEGORY_ICON && (r + c) % 3 ? ic : all[n], 20 + c * 104 + (r % 2) * 52, 14 + r * 104, 40, '#FFFFFF', 1.5, 0.10);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="506" viewBox="0 0 900 506">` +
    `<rect width="900" height="506" fill="${main}"/>` +
    pattern +
    `<circle cx="760" cy="150" r="260" fill="${dark}" opacity="0.18"/>` +
    icon(ic, 560, 60, 320, '#FFFFFF', 1.1, 0.9) +
    `</svg>`;
  const r = uri(svg); cache.set(key, r); return r;
}

/** Do'kon sahifasidagi keng muqova (banner yuklanmagan bo'lsa) */
export function storeCover(name: string, category: string): string {
  const key = 'c|' + name + '|' + category;
  const hit = cache.get(key); if (hit) return hit;
  const [, main] = PALETTE[category] || DEFAULT;
  const ic = CATEGORY_ICON[category] || 'tools-kitchen-2';
  const all = Object.values(CATEGORY_ICON);
  let pattern = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 18; c++) {
    const n = (r * 18 + c + name.length) % all.length;
    pattern += icon((r + c) % 3 ? ic : all[n], 24 + c * 100 + (r % 2) * 50, 16 + r * 92, 40, '#FFFFFF', 1.5, 0.18);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="380" viewBox="0 0 1800 380"><rect width="1800" height="380" fill="${main}"/>${pattern}</svg>`;
  const r = uri(svg); cache.set(key, r); return r;
}

/** Kategoriya rangi va ikonkasi (kategoriya tugmalari uchun) */
export function catTheme(category: string): { bg: string; main: string; dark: string; icon: string } {
  const [bg, main, dark] = PALETTE[category] || ['#EEF3EF', '#17211C', '#17211C'];
  return { bg, main, dark, icon: CATEGORY_ICON[category] || 'layout-grid' };
}

const ICON_SECTION: Record<string, string> = {
  soup: 'Birinchi taomlar', grill: 'Kaboblar', sausage: 'Fast food', burger: 'Fast food', pizza: 'Pitsa', salad: 'Salatlar', bread: 'Non va somsa',
  cup: 'Ichimliklar', coffee: 'Ichimliklar', 'glass-full': 'Ichimliklar', bottle: 'Ichimliklar', milkshake: 'Ichimliklar', cake: 'Shirinliklar', 'ice-cream': 'Shirinliklar', cookie: 'Shirinliklar',
};
/** Bo'lim so'ralmaydigan (A) ko'rinishda yangi taomning bo'limi nomidan topiladi — keyin B ga o'tilsa bo'limlar tayyor turadi */
export function guessSection(name: string, sections: string[]): string {
  const s = ICON_SECTION[iconFor(name, '')] || 'Ikkinchi taomlar';
  if (s === 'Non va somsa' && sections.includes('Non mahsulotlari')) return 'Non mahsulotlari';
  return sections.includes(s) ? s : sections[sections.length - 1];
}
