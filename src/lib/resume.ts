'use client';

import { useEffect, useState } from 'react';
import { ALIVE_KEY, HOUR, PATH_KEY, RESUME_HOURS } from './resume-script';

/**
 * "Chiqib ketgan joyidan davom etish" — hammasi faqat shu qurilmada (localStorage) saqlanadi.
 * 1) oxirgi sahifa va qayergacha surilgani; 2) yozib tugatilmagan ma'lumotlar (qoralama). Parol hech qachon saqlanmaydi.
 */
const DRAFT = 'yetkaz_d_';

export interface ResumePoint { path: string; y: number; at: number }

/** Faqat o'z sahifalarimiz: "/cart/", "/store/?slug=..." */
const OWN = /^\/([a-z-]+\/)?(\?|$)/;

export function readResume(): ResumePoint | null {
  try {
    const r = JSON.parse(localStorage.getItem(PATH_KEY) || 'null') as ResumePoint | null;
    return r && OWN.test(r.path) && Date.now() - r.at < RESUME_HOURS * HOUR ? r : null;
  } catch { return null; }
}
export function saveResume(path: string, y: number) {
  try { localStorage.setItem(PATH_KEY, JSON.stringify({ path, y: Math.max(0, Math.round(y)), at: Date.now() })); } catch { /* xotira yopiq */ }
}

/** Ko'rinish (demo) rejimi uchun: RESUME_SCRIPT bilan bir xil qoida */
export function launchPath(): string {
  try {
    if (sessionStorage.getItem(ALIVE_KEY)) return '/';
    sessionStorage.setItem(ALIVE_KEY, '1');
    return readResume()?.path || '/';
  } catch { return '/'; }
}

/** Qoralama yozish/o'qish/o'chirish */
export function readDraft<T>(key: string, hours = 24 * 7): T | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT + key) || 'null') as { at: number; v: T } | null;
    return d && Date.now() - d.at < hours * HOUR ? d.v : null;
  } catch { return null; }
}
export function writeDraft(key: string, v: unknown) { try { localStorage.setItem(DRAFT + key, JSON.stringify({ at: Date.now(), v })); } catch { /* xotira to'la */ } }
export function clearDraft(key: string) { try { localStorage.removeItem(DRAFT + key); } catch { /* */ } }

const taken = new Set<string>();
/** Sayt qayta ochilgandagi holat — bir marta beriladi; sayt ichida yurganda odatdagi boshlang'ich holat qoladi */
export function takeDraft<T>(key: string): T | null {
  if (typeof window === 'undefined' || taken.has(key)) return null;
  taken.add(key);
  return readDraft<T>(key, RESUME_HOURS);
}

/** Hisobdan chiqilganda: keyingi odamga avvalgisining sahifasi va yozganlari ko'rinmaydi */
export function clearResume() {
  try {
    localStorage.removeItem(PATH_KEY);
    for (const k of Object.keys(localStorage)) if (k.startsWith(DRAFT)) localStorage.removeItem(k);
  } catch { /* */ }
}

/** Panel bo'limi: sayt qayta ochilganda o'sha bo'lim, sayt ichida — odatdagi birinchi bo'lim */
export function useSection(key: string, first: string): [string, (s: string) => void] {
  const [v, setV] = useState(() => takeDraft<string>('bolim_' + key) || first);
  useEffect(() => { writeDraft('bolim_' + key, v); }, [key, v]);
  return [v, setV];
}
