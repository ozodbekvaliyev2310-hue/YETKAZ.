import { supabase } from './supabase';

/** Javob kelmagan (server rad etmagan): yozuv o'tgan bo'lishi ham mumkin */
export const isLost = (e: { message?: string } | null | undefined) => !!e && /Failed to fetch|NetworkError|Load failed|timeout|abort|network connection/i.test(e.message || '');

export function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}

/** Taom qo'shishda internet uzilsa yoki tugma qayta bosilsa: shu taomlar bazaga allaqachon yozilganmi? (id telefonda yaratiladi) */
export async function alreadySaved(ids: string[], e: { message?: string; code?: string }): Promise<boolean> {
  if (!isLost(e) && e.code !== '23505') return false;
  const { data } = await supabase.from('products').select('id').in('id', ids);
  return (data || []).length === ids.length;
}
