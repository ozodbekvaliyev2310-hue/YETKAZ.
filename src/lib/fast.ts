import { supabase } from './supabase';

type Early = Record<string, Promise<unknown> | undefined>;

/**
 * Tez so'rov: sahifa kodi yuklanib ulgurmasdan <head> dagi kichik kod (early.ts) so'rovni yuborib qo'ygan bo'lsa — o'sha javob olinadi.
 * Bo'lmasa yoki xato bo'lsa — odatdagi so'rov.
 */
export async function fastRpc<T>(name: string, args: Record<string, unknown>): Promise<{ data: T | null; error: unknown; /** Cloudflare xotirasidagi nusxa: ko'rsatib, orqada yangisini so'rash kerak */ old?: boolean }> {
  if (typeof window !== 'undefined') {
    const w = window as unknown as { __yk?: Early };
    const key = name + JSON.stringify(args);
    const p = w.__yk?.[key];
    if (p) {
      delete w.__yk![key];
      const d = await Promise.race([p, new Promise((r) => setTimeout(r, 8000))]);
      if (d !== undefined && d !== null) { const y = (d as { _yosh?: number })._yosh; if (y !== undefined) delete (d as { _yosh?: number })._yosh; return { data: d as T, error: null, old: (y ?? 0) > 0 }; }
    }
  }
  const { data, error } = await supabase.rpc(name, args);
  return { data: data as T | null, error };
}
