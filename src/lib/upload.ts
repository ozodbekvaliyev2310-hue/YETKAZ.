import { supabase } from './supabase';
import { thumbUrl } from './thumb';
import { hasSmall, prepareImage, type ImageKind } from './image';

const BUCKET = 'images';
const PUBLIC_MARK = '/storage/v1/object/public/' + BUCKET + '/';

function uid(): string {
  try { return crypto.randomUUID(); } catch { return Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
}

/**
 * Rasmni tayyorlab (kesish + siqish) Supabase Storage'ga yuklaydi va ochiq havolasini qaytaradi.
 * folder: "<storeId>" yoki "avatars/<userId>". Fayllar oylar bo'yicha papkalarga bo'linadi:
 * <folder>/<YYYY-MM>/<uuid>.webp — 100 000+ faylda ham ro'yxat va zaxira nusxa qulay.
 */
export async function uploadToImages(folder: string, file: File, kind: ImageKind = 'product'): Promise<string> {
  const ready = await prepareImage(file, kind);
  if (ready.size > 900 * 1024) throw new Error('Rasm siqilgandan keyin ham 900 KB dan katta');
  const ext = ready.name.split('.').pop() || 'webp';
  const month = new Date().toISOString().slice(0, 7);
  const base = `${folder}/${month}/${uid()}`;
  const opts = { cacheControl: '31536000', upsert: false, contentType: ready.type };
  // Kichik nusxa avval yuklanadi: nomi "-t" bilan tugagan rasmning "-t-s" nusxasi doim bor. Bo'lmasa — bitta rasm bilan davom etamiz
  let mark = '';
  if (hasSmall(kind)) {
    try {
      const mini = await prepareImage(file, kind, true);
      if (mini.type === ready.type && !(await supabase.storage.from(BUCKET).upload(`${base}-t-s.${ext}`, mini, opts)).error) mark = '-t';
    } catch { /* */ }
  }
  const path = `${base}${mark}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, ready, opts);
  if (error) throw error;
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

/** Bizning omborimizdagi rasm havolasidan fayl yo'lini ajratadi (boshqa havolalar uchun null) */
export function storagePath(url: string | null | undefined): string | null {
  if (!url) return null;
  const i = url.indexOf(PUBLIC_MARK);
  if (i < 0) return null;
  return decodeURIComponent(url.slice(i + PUBLIC_MARK.length).split('?')[0]);
}

/** Endi ishlatilmaydigan rasmlarni ombordan o'chiradi (xato bo'lsa jim o'tadi — asosiy amal to'xtamaydi) */
export async function removeImages(urls: (string | null | undefined)[]): Promise<void> {
  const main = urls.map(storagePath).filter((x): x is string => !!x);
  const paths = Array.from(new Set([...main, ...main.filter((p) => thumbUrl(p) !== p).map((p) => thumbUrl(p) as string)]));
  if (!paths.length) return;
  try { await supabase.storage.from(BUCKET).remove(paths); } catch { /* */ }
}

export async function uploadAvatar(userId: string, file: File, previous?: string | null): Promise<string> {
  const url = await uploadToImages('avatars/' + userId, file, 'avatar');
  const { error } = await supabase.from('profiles').update({ avatar_url: url }).eq('id', userId);
  if (error) { await removeImages([url]); throw error; }
  if (previous && previous !== url) await removeImages([previous]);
  return url;
}

/**
 * Guvohnoma kabi hujjatlar — yopiq 'docs' omboriga (ochiq havola yo'q). Qaytadi: fayl yo'li "<userId>/<uuid>.webp".
 * Ko'rish uchun docSignedUrl() — faqat egasi va admin uchun ishlaydi (ombor qoidasi).
 */
export async function uploadDoc(userId: string, file: File, mark = ''): Promise<string> {
  const ready = await prepareImage(file, 'document');
  const path = `${userId}/${mark}${uid()}.${ready.name.split('.').pop() || 'webp'}`;
  const { error } = await supabase.storage.from('docs').upload(path, ready, { upsert: false, contentType: ready.type });
  if (error) throw error;
  return path;
}

export async function docSignedUrl(path: string): Promise<string | null> {
  const { data, error } = await supabase.storage.from('docs').createSignedUrl(path, 600);
  return error ? null : data?.signedUrl || null;
}

export async function removeDoc(path: string | null | undefined): Promise<void> {
  if (!path) return;
  try { await supabase.storage.from('docs').remove([path]); } catch { /* */ }
}

/** 084: mijoz chekini yuboradi. Joyi bazadan olinadi (tasodifiy nom, 15 daqiqa), rasmni faqat do'kon egasi ocha oladi */
export async function sendOrderCheck(token: string, file: File): Promise<void> {
  const ready = await prepareImage(file, 'document');
  const { data: path, error } = await supabase.rpc('order_check_new', { p_token: token, p_ext: (ready.name.split('.').pop() || 'webp').toLowerCase() });
  if (error) throw error;
  const up = await supabase.storage.from('docs').upload(path as string, ready, { upsert: false, contentType: ready.type });
  if (up.error) throw up.error;
  const done = await supabase.rpc('order_check_done', { p_token: token, p_path: path });
  if (done.error) throw done.error;
}
