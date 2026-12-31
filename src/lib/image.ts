/**
 * Yuklanadigan rasmni brauzerda tayyorlash: markazdan kesish, kichraytirish va siqish.
 * Telefon kamerasidagi 5–10 MB surat ~100–300 KB ga tushadi: sahifa tez ochiladi, lekin rasm uch barobar zich (iPhone) ekranda ham tiniq turadi.
 */
export type ImageKind = 'product' | 'banner' | 'avatar' | 'logo' | 'storefront' | 'document';

/**
 * O'lcham va hajm chegarasi. 100 000+ rasmda ham ombor va trafik kichik qolishi uchun:
 * mahsulot ≤ 1080 px va ≤ 170 KB (kartadagi nusxasi 720 px, 70 KB), muqova ≤ 1600 px va ≤ 240 KB, profil ≤ 320 px va ≤ 40 KB.
 */
const SPEC: Record<ImageKind, { ratio: number | null; maxW: number; maxBytes: number }> = {
  product: { ratio: 1, maxW: 1080, maxBytes: 170 * 1024 },       // 1:1 kvadrat
  banner: { ratio: 2, maxW: 1600, maxBytes: 260 * 1024 },        // do'kon rasmi (073): karta, do'kon sahifasi va ramka bir xil 2:1, hech joyda qirqilmaydi
  avatar: { ratio: 1, maxW: 320, maxBytes: 40 * 1024 },
  logo: { ratio: 1, maxW: 480, maxBytes: 50 * 1024 },
  storefront: { ratio: 4 / 3, maxW: 1280, maxBytes: 200 * 1024 }, // do‘konning tashqi ko'rinishi
  document: { ratio: null, maxW: 1600, maxBytes: 450 * 1024 },    // guvohnoma — kesilmaydi, matn o'qiladigan bo'lib qoladi
};
/** Kartalar uchun kichik nusxa: ro'yxat tez ochiladi, to'liq rasm faqat kattalashtirilganda yuklanadi */
const SMALL: Partial<Record<ImageKind, { maxW: number; maxBytes: number }>> = {
  product: { maxW: 720, maxBytes: 70 * 1024 },
  banner: { maxW: 1080, maxBytes: 90 * 1024 },
  storefront: { maxW: 600, maxBytes: 50 * 1024 },
};
export const hasSmall = (kind: ImageKind) => !!SMALL[kind];

async function decode(file: File): Promise<{ img: CanvasImageSource; w: number; h: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
      return { img: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch { /* quyidagi usulga o'tamiz */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const el = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Rasmni o‘qib bo‘lmadi')); i.src = url;
    });
    return { img: el, w: el.naturalWidth, h: el.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) { URL.revokeObjectURL(url); throw e; }
}

function toBlob(c: HTMLCanvasElement, type: string, q: number): Promise<Blob | null> {
  return new Promise((res) => c.toBlob((b) => res(b), type, q));
}

/** Safari WebP yoza olmaydi (o'rniga og'ir PNG qaytaradi): bir marta aniqlanadi, har urinishda qayta sinalmaydi */
let webp: Promise<boolean> | null = null;
const canWebp = () => (webp ??= (async () => {
  const c = document.createElement('canvas'); c.width = 2; c.height = 2; c.getContext('2d');
  return (await toBlob(c, 'image/webp', 0.8))?.type === 'image/webp';
})());

/**
 * Kichraytirish: 12 MP suratni birdan 600 px ga tushirsa mayda chiziqlar g'ijimlanadi yoki xira chiqadi.
 * Shuning uchun ikki barobardan bosqichma-bosqich, oxirida yengil o'tkirlash.
 */
function shrink(img: CanvasImageSource, sx: number, sy: number, sw: number, sh: number, W: number, H: number): HTMLCanvasElement {
  const paper = (w: number, h: number) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d'); if (!g) throw new Error('Brauzer rasmni qayta ishlay olmadi');
    g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, w, h);
    return { c, g };
  };
  let n = 0; while (sw / 2 ** (n + 1) >= W && n < 4) n++;
  let from: CanvasImageSource = img, x = sx, y = sy, w = sw, h = sh, old: HTMLCanvasElement | null = null;
  // Birinchi qadam 2048 px dan oshmaydi: eski telefon xotirasi to'lib qolmasin
  for (let k = n; k > 0; k--) {
    const nw = W * 2 ** (k - 1), nh = H * 2 ** (k - 1);
    if (k > 1 && nw > 2048) continue;
    if (k === 1) break;
    const p = paper(nw, nh); p.g.drawImage(from, x, y, w, h, 0, 0, nw, nh);
    if (old) { old.width = 0; old.height = 0; }
    from = p.c; old = p.c; x = 0; y = 0; w = nw; h = nh;
  }
  const last = paper(W, H); last.g.drawImage(from, x, y, w, h, 0, 0, W, H);
  if (old) { old.width = 0; old.height = 0; }
  if (sw > W * 1.15) sharpen(last.g, W, H);
  return last.c;
}

/** Yengil o'tkirlash (unsharp mask): faqat haqiqiy qirralar, tekis joydagi shovqinga tegmaydi */
function sharpen(g: CanvasRenderingContext2D, W: number, H: number) {
  let px: ImageData; try { px = g.getImageData(0, 0, W, H); } catch { return; }
  const d = px.data, row = W * 4, s = new Uint8ClampedArray(d);
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const i = y * row + x * 4;
    // yorug'lik farqi uch rangga birdek qo'shiladi: rang buzilmaydi
    const at = (j: number) => s[j] * 0.3 + s[j + 1] * 0.59 + s[j + 2] * 0.11;
    const me = at(i), soft = (at(i - 4) + at(i + 4) + at(i - row) + at(i + row)) * 0.15 + (at(i - row - 4) + at(i - row + 4) + at(i + row - 4) + at(i + row + 4)) * 0.1;
    const diff = me - soft;
    if (diff < 2 && diff > -2) continue;
    const add = Math.max(-12, Math.min(12, diff * 0.3));
    d[i] = s[i] + add; d[i + 1] = s[i + 1] + add; d[i + 2] = s[i + 2] + add;
  }
  g.putImageData(px, 0, 0);
}

export async function prepareImage(file: File, kind: ImageKind, small = false): Promise<File> {
  if (!file.type.startsWith('image/')) throw new Error('Faqat rasm fayli tanlang (JPG, PNG, WEBP)');
  if (file.size > 20 * 1024 * 1024) throw new Error('Rasm juda katta (20 MB dan oshmasin)');
  const { ratio, maxW, maxBytes } = { ...SPEC[kind], ...(small ? SMALL[kind] : null) };
  const src = await decode(file);
  try {
    if (src.w < 200 || src.h < 120) throw new Error('Rasm juda kichik — kamida 200 piksel bo‘lsin');
    // markazdan kerakli nisbatda kesish
    const r = ratio ?? src.w / src.h; // hujjat: asl nisbat saqlanadi
    let sw = src.w, sh = Math.round(src.w / r);
    if (sh > src.h) { sh = src.h; sw = Math.round(src.h * r); }
    const sx = Math.round((src.w - sw) / 2), sy = Math.round((src.h - sh) / 2);
    let outW = Math.min(maxW, sw);
    let blob: Blob | null = null;
    const type = (await canWebp()) ? 'image/webp' : 'image/jpeg', ext = type === 'image/webp' ? 'webp' : 'jpg';
    // Hajm chegarasiga tushguncha: avval sifatni, keyin o'lchamni pasaytiramiz
    for (let attempt = 0; attempt < 4 && (!blob || blob.size > maxBytes); attempt++) {
      const outH = Math.round(outW / r);
      const c = shrink(src.img, sx, sy, sw, sh, outW, outH);
      // Zich ekranda 0.76 dan yuqorisi ko'zga bilinmaydi, hajmi esa ikki barobar: tiniqlikni o'lcham beradi, sifat raqami emas
      for (const q of [0.76, 0.7, 0.64]) {
        blob = await toBlob(c, type, q);
        if (blob && blob.size <= maxBytes) break;
      }
      c.width = 0; c.height = 0; // xotirani bo'shatish (telefonlarda muhim)
      outW = Math.round(outW * 0.88);
    }
    if (!blob) throw new Error('Rasmni saqlab bo‘lmadi');
    if (blob.size > 900 * 1024) throw new Error('Rasmni yetarlicha siqib bo‘lmadi — boshqa surat tanlang');
    const base = (file.name.replace(/\.[^.]+$/, '') || 'rasm').replace(/[^\w-]+/g, '-').slice(0, 40);
    return new File([blob], `${base}.${ext}`, { type: blob.type });
  } finally {
    src.close();
  }
}
