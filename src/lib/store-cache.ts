'use client';

import { fastRpc } from './fast';
import type { Product, Store } from './types';

export interface StoreBundle { store: Store | null; total: number; cats: Record<string, number>; products: Product[] }
interface Entry { slug: string; at: number; data: StoreBundle }

const KEY = 'yetkaz_kafelar_v1';
const KEEP = 3; // telefonda oxirgi 3 ta do‘kon menyusi turadi
const DAY = 864e5;
const mem = new Map<string, Entry>();
const flying = new Map<string, Promise<{ data: StoreBundle | null; error: unknown; old?: boolean }>>();
let disk: Entry[] | null = null;
const readDisk = (): Entry[] => { if (!disk) { try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); disk = Array.isArray(v) ? v : []; } catch { disk = []; } } return disk; };

/** Bosilgan do‘kon kartasidagi ma'lumot — sahifa tepasi kutmasdan chiqadi */
let peek: Store | null = null;
export const setPeek = (s: Store | null) => { peek = s; };
export const getPeek = (slug: string) => (peek?.slug === slug ? peek : null);

export function cachedStore(slug: string): StoreBundle | null {
  const e = mem.get(slug) || readDisk().find((x) => x.slug === slug);
  return e && Date.now() - e.at < DAY && e.data?.store ? e.data : null;
}

/** Yangi ma'lumot. fresh=false — 30 soniyadan yangi bo'lsa so'rov yuborilmaydi */
export function loadStore(slug: string, fresh = true): Promise<{ data: StoreBundle | null; error: unknown; old?: boolean }> {
  const e = mem.get(slug);
  if (e && Date.now() - e.at < (fresh ? 5000 : 30000)) return Promise.resolve({ data: e.data, error: null });
  const f = flying.get(slug);
  if (f) return f;
  const p = fastRpc<StoreBundle>('store_page', { p_slug: slug, p_limit: 120 }).then((r) => {
    if (r.data && !r.error) {
      const n = { slug, at: r.old ? 0 : Date.now(), data: r.data };
      mem.set(slug, n);
      if (mem.size > 30) mem.delete(mem.keys().next().value as string);
    }
    return r;
  }).finally(() => flying.delete(slug));
  flying.set(slug, p);
  return p;
}

/** Ekranda turgan do‘konlar menyusi oldindan olinadi (bittadan, navbat bilan) — bosilganda kutish yo'q. Trafik tejash yoqilgan bo'lsa olinmaydi */
const line: string[] = [];
let working = false;
export function warmLater(slug: string) {
  const net = (navigator as unknown as { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  if (net?.saveData || /2g/.test(net?.effectiveType || '') || mem.has(slug) || line.includes(slug)) return;
  line.push(slug);
  if (working) return;
  working = true;
  (async () => {
    while (line.length) { const s = line.shift() as string; if (!mem.has(s) && document.visibilityState === 'visible') await loadStore(s, false).catch(() => undefined); }
    working = false;
  })();
}

/** Ochilgan do‘konni telefonda eslab qolish (keyingi kirishda darhol ko'rinadi) */
export function keepStore(slug: string, data: StoreBundle) {
  disk = [{ slug, at: Date.now(), data }, ...readDisk().filter((x) => x.slug !== slug)].slice(0, KEEP);
  try { localStorage.setItem(KEY, JSON.stringify(disk)); } catch { /* xotira to'la */ }
}
