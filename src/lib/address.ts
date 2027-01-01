/** Aniq manzil: ko'cha + uy raqami + xonadon. Bazada bitta matn bo'lib turadi: "Navoiy ko'chasi, 12-uy, 5-xonadon" */
export interface House { street: string; house: string; flat: string; noHouse: boolean }
export const MIN_LANDMARK = 5;
const HOUSE = /^\d{1,5}\s?[A-Za-zА-Яа-я]?([/-]\d{0,4}[A-Za-zА-Яа-я]?)?$/;
const clean = (s: string) => s.replace(/\s+/g, ' ').replace(/^[\s,.;]+|[\s,;]+$/g, '').trim();

export function joinHouse(h: House): string {
  const flat = clean(h.flat);
  return [clean(h.street), h.noHouse ? 'uy raqamsiz' : clean(h.house) && clean(h.house) + '-uy', flat && flat + '-xonadon'].filter(Boolean).join(', ');
}

/** Saqlangan yoki qo'lda bir qatorda yozilgan manzilni ham ajratadi: "Navoiy 12", "Navoiy ko'chasi 12A, 5-xonadon" */
export function splitHouse(address: string): House {
  let s = clean(address || ''), flat = '';
  const f = /^(.*?)[,\s]+(?:(\d+[A-Za-z]?)\s*-?\s*(?:xonadon|xona|kvartira|kv\.?)|(?:xonadon|kvartira|kv\.?)\s*(\d+[A-Za-z]?))$/i.exec(s);
  if (f) { s = clean(f[1]); flat = f[2] || f[3]; }
  const none = /^(.*?),?\s*uy raqamsiz$/i.exec(s);
  if (none) return { street: clean(none[1]), house: '', flat, noHouse: true };
  const h = /^(.*?[^\d\s,].*?)(?:,\s*|\s+)(?:uy\s+|№\s*)?(\d{1,5}\s?[A-Za-zА-Яа-я]?(?:[/-]\d{0,4}[A-Za-zА-Яа-я]?)?)\s*-?\s*(?:uy|dom)?\.?$/i.exec(s);
  if (h && HOUSE.test(h[2].replace(/-$/, ''))) return { street: clean(h[1]), house: h[2].replace(/-$/, ''), flat, noHouse: false };
  return { street: s, house: '', flat, noHouse: false };
}

/** Bo'sh satr — hammasi joyida */
export function addressProblem(address: string, landmark: string, /** 087: lokatsiya yoqilgan do'konda mo'ljal majburiy emas */ free = false): string {
  const h = splitHouse(address);
  if (h.street.length < 3 || !/[A-Za-zА-Яа-яЎўҚқҒғҲҳ]{2}/.test(h.street)) return 'Ko‘cha nomini yozing';
  if (!h.noHouse && (!HOUSE.test(h.house) || !/[1-9]/.test(h.house))) return 'Uy raqamini yozing. Masalan: 12 yoki 12A';
  if (!free && h.noHouse && landmark.trim().length < MIN_LANDMARK) return 'Uy raqami yo‘q bo‘lsa, mo‘ljalni yozing. Masalan: 5-maktab orqasida';
  return '';
}

/** Xarita qidiruvi uchun: xonadon va "-uy" qo'shimchasi qidiruvni chalg'itadi */
export function mapAddress(address?: string | null): string {
  const h = splitHouse(address || '');
  return [h.street, h.house].filter(Boolean).join(' ');
}
