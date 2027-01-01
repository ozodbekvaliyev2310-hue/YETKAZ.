import { isLost as lost, uuid } from './sure';
import { supabase } from './supabase';

/**
 * Buyurtma yuborish: internet uzilib javob kelmay qolsa ham buyurtma na yo'qoladi, na ikki marta ketadi.
 * Har buyurtmaga kalit (keyinchalik kuzatish kaliti) telefonda yaratiladi. Qayta yuborilsa — baza birinchisini qaytaradi.
 */
const KEY = 'yetkaz_pending_order_v1';
type Pending = { key: string; sig: string; at: number };
export type Placed = { id: number; token: string };

const read = (): Pending | null => {
  try { const p = JSON.parse(localStorage.getItem(KEY) || 'null') as Pending | null; return p && p.key && Date.now() - p.at < 864e5 ? p : null; } catch { return null; }
};
const write = (p: Pending | null) => { try { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); } catch { /* */ } };

const retryable = (e: { message?: string; code?: string } | null) => lost(e) || e?.code === '40P01' || e?.code === '40001';

/** Oldingi urinish aslida o'tganmi? unknown — internet yo'q, hali bilib bo'lmadi */
async function askPending(): Promise<{ order: Placed | null; unknown?: { message?: string } }> {
  const p = read();
  if (!p) return { order: null };
  const { data, error } = await supabase.rpc('track_order', { p_token: p.key });
  if (error) return { order: null, unknown: error };
  const o = (data as { order?: { id: number } } | null)?.order;
  if (!o) { if (Date.now() - p.at > 60_000) write(null); return { order: null }; } // yaqinda yuborilgan bo'lsa server hali yozayotgan bo'lishi mumkin
  write(null);
  return { order: { id: Number(o.id), token: p.key } };
}
export const findPending = async (): Promise<Placed | null> => (await askPending()).order;

/** tokens — shu telefondagi oldingi zakaz kalitlari: bonus faqat raqamning haqiqiy egasiga beriladi (074) */
export async function placeOrderOnce(args: Record<string, unknown>, tokens: string[] = [], /** 088: xaritadagi nuqta yoki manzilsiz zakaz */ point?: { src: string; name?: string | null }): Promise<{ data: Placed | null; error: { message?: string } | null; lost: boolean; earlier?: boolean }> {
  const sig = JSON.stringify(point ? [args, point] : args);
  let p = read();
  if (p && p.sig !== sig) {
    // savat o'zgargan, lekin oldingi urinish javobsiz qolgan edi: avval o'shani aniqlaymiz
    const was = await askPending();
    if (was.order) return { data: was.order, error: null, lost: false, earlier: true };
    // Bilib bo'lmasa yangisi yuborilmaydi: aks holda do‘konga ikkita zakaz tushib qolardi
    if (was.unknown) return { data: null, error: was.unknown, lost: true };
    p = null;
  }
  if (!p) p = { key: uuid(), sig, at: Date.now() };
  for (let i = 0; ; i++) {
    write(p);
    const { data, error } = await supabase.rpc(point ? 'place_order_map' : 'place_order_proof', { ...(point ? { p_point: point } : {}), p_key: p.key, ...args, p_tokens: tokens });
    if (!error) { write(null); return { data: data as Placed, error: null, lost: false }; }
    if (!retryable(error) || i >= 2) { const l = lost(error); if (!l) write(null); return { data: null, error, lost: l }; }
    await new Promise((r) => setTimeout(r, 700 * (i + 1)));
  }
}
