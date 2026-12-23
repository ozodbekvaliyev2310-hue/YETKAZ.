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

function uuid(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return [h.slice(0, 8), h.slice(8, 12), h.slice(12, 16), h.slice(16, 20), h.slice(20)].join('-');
}

/** Javob kelmagan (server rad etmagan): buyurtma o'tgan bo'lishi ham mumkin */
const lost = (e: { message?: string; code?: string } | null) => !!e && /Failed to fetch|NetworkError|Load failed|timeout|abort|network connection/i.test(e.message || '');
const retryable = (e: { message?: string; code?: string } | null) => lost(e) || e?.code === '40P01' || e?.code === '40001';

/** Oldingi urinish aslida o'tganmi? true/false aniq javob; null — hali bilib bo'lmadi */
export async function findPending(): Promise<Placed | null> {
  const p = read();
  if (!p) return null;
  const { data, error } = await supabase.rpc('track_order', { p_token: p.key });
  if (error) return null;
  const o = (data as { order?: { id: number } } | null)?.order;
  if (!o) { if (Date.now() - p.at > 60_000) write(null); return null; } // yaqinda yuborilgan bo'lsa server hali yozayotgan bo'lishi mumkin
  write(null);
  return { id: Number(o.id), token: p.key };
}

export async function placeOrderOnce(args: Record<string, unknown>): Promise<{ data: Placed | null; error: { message?: string } | null; lost: boolean; earlier?: boolean }> {
  const sig = JSON.stringify(args);
  let p = read();
  if (p && p.sig !== sig) {
    // savat o'zgargan, lekin oldingi urinish javobsiz qolgan edi: avval o'shani aniqlaymiz
    const was = await findPending();
    if (was) return { data: was, error: null, lost: false, earlier: true };
    p = null;
  }
  if (!p) p = { key: uuid(), sig, at: Date.now() };
  for (let i = 0; ; i++) {
    write(p);
    const { data, error } = await supabase.rpc('place_order_once', { p_key: p.key, ...args });
    if (!error) { write(null); return { data: data as Placed, error: null, lost: false }; }
    if (!retryable(error) || i >= 2) { const l = lost(error); if (!l) write(null); return { data: null, error, lost: l }; }
    await new Promise((r) => setTimeout(r, 700 * (i + 1)));
  }
}
