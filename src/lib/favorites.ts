'use client';

import { useCallback, useEffect, useState } from 'react';

/**
 * Sevimli kafelar — brauzerda saqlanadi (mehmon ham foydalanadi, ro'yxatdan o'tish shart emas).
 * Bir sahifadagi barcha yurakchalar va boshqa ochiq oynalar bir-biri bilan sinxron.
 */
const KEY = 'yetkaz:fav';
const EVT = 'yetkaz:fav-change';
const MAX = 60;

function read(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, MAX) : [];
  } catch { return []; }
}

function write(ids: string[]) {
  try { localStorage.setItem(KEY, JSON.stringify(ids.slice(0, MAX))); } catch { /* maxfiy rejim — faqat shu sahifada */ }
  window.dispatchEvent(new CustomEvent(EVT));
}

export function useFavorites() {
  const [ids, setIds] = useState<string[]>([]);
  useEffect(() => {
    const sync = () => setIds(read());
    sync();
    const onStorage = (e: StorageEvent) => { if (e.key === KEY) sync(); };
    window.addEventListener(EVT, sync);
    window.addEventListener('storage', onStorage);
    return () => { window.removeEventListener(EVT, sync); window.removeEventListener('storage', onStorage); };
  }, []);
  const has = useCallback((id: string) => ids.includes(id), [ids]);
  /** Qaytaradi: true — qo'shildi, false — olib tashlandi */
  const toggle = useCallback((id: string) => {
    const cur = read();
    const on = !cur.includes(id);
    write(on ? [id, ...cur] : cur.filter((x) => x !== id));
    return on;
  }, []);
  return { ids, has, toggle };
}
