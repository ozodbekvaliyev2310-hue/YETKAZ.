/**
 * Yuklanadigan rasmni brauzerda tayyorlash: markazdan kesish, kichraytirish va siqish.
 * Telefon kamerasidagi 5–10 MB surat odatda ~100–300 KB ga tushadi — sahifa tez ochiladi.
 */
export type ImageKind = 'product' | 'banner' | 'avatar' | 'logo' | 'storefront' | 'document';

/**
 * O'lcham va hajm chegarasi. 100 000+ rasmda ham ombor va trafik kichik qolishi uchun:
 * mahsulot ≤ 800 px va ≤ 150 KB, muqova ≤ 1400 px va ≤ 260 KB, profil ≤ 320 px va ≤ 40 KB.
 */
const SPEC: Record<ImageKind, { ratio: number | null; maxW: number; maxBytes: number }> = {
  product: { ratio: 1, maxW: 800, maxBytes: 150 * 1024 },        // 1:1 kvadrat
  banner: { ratio: 16 / 7, maxW: 1400, maxBytes: 260 * 1024 },   // do'kon muqovasi
  avatar: { ratio: 1, maxW: 320, maxBytes: 40 * 1024 },
  logo: { ratio: 1, maxW: 400, maxBytes: 60 * 1024 },
  storefront: { ratio: 4 / 3, maxW: 1200, maxBytes: 220 * 1024 }, // kafening tashqi ko'rinishi
  document: { ratio: null, maxW: 1600, maxBytes: 450 * 1024 },    // guvohnoma — kesilmaydi, matn o'qiladigan bo'lib qoladi
};
/** Kartalar uchun kichik nusxa: ro'yxat tez ochiladi, to'liq rasm faqat kattalashtirilganda yuklanadi */
const SMALL: Partial<Record<ImageKind, { maxW: number; maxBytes: number }>> = {
  product: { maxW: 420, maxBytes: 32 * 1024 },
  banner: { maxW: 760, maxBytes: 70 * 1024 },
  storefront: { maxW: 420, maxBytes: 32 * 1024 },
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
    let ext = 'webp';
    // Hajm chegarasiga tushguncha: avval sifatni, keyin o'lchamni pasaytiramiz
    for (let attempt = 0; attempt < 4 && (!blob || blob.size > maxBytes); attempt++) {
      const outH = Math.round(outW / r);
      const c = document.createElement('canvas');
      c.width = outW; c.height = outH;
      const ctx = c.getContext('2d');
      if (!ctx) throw new Error('Brauzer rasmni qayta ishlay olmadi');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(src.img, sx, sy, sw, sh, 0, 0, outW, outH);
      for (const q of [0.8, 0.7, 0.6]) {
        blob = await toBlob(c, 'image/webp', q);
        ext = 'webp';
        if (!blob || blob.type !== 'image/webp') { blob = await toBlob(c, 'image/jpeg', q + 0.05); ext = 'jpg'; }
        if (blob && blob.size <= maxBytes) break;
      }
      c.width = 0; c.height = 0; // xotirani bo'shatish (telefonlarda muhim)
      outW = Math.round(outW * 0.8);
    }
    if (!blob) throw new Error('Rasmni saqlab bo‘lmadi');
    if (blob.size > 900 * 1024) throw new Error('Rasmni yetarlicha siqib bo‘lmadi — boshqa surat tanlang');
    const base = (file.name.replace(/\.[^.]+$/, '') || 'rasm').replace(/[^\w-]+/g, '-').slice(0, 40);
    return new File([blob], `${base}.${ext}`, { type: blob.type });
  } finally {
    src.close();
  }
}
