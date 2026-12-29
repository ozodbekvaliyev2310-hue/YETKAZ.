'use client';

import { useEffect, useState } from 'react';
import { langWaiting } from './i18n';
import { ALIVE_KEY, HOUR, PAGES, PANELS, PATH_KEY, RESUME_HOURS } from './resume-script';

/**
 * "Chiqib ketgan joyidan davom etish" — hammasi faqat shu qurilmada (localStorage) saqlanadi.
 * 1) oxirgi sahifa va qayergacha surilgani; 2) yozib tugatilmagan ma'lumotlar (qoralama). Parol hech qachon saqlanmaydi.
 */
const DRAFT = 'yetkaz_d_';

export interface ResumePoint { path: string; y: number; at: number }

/** Faqat o'z sahifalarimiz: "/cart/", "/store/?slug=..." */
const OWN = new RegExp('^/((' + PAGES + ')/)?(\\?|$)');
let lost = ''; // topilmagan do'kon yoki zakaz: qayta ochilganda bu yerga qaytarilmaydi

/** Sahifa "topilmadi" deb turibdi: keyingi safar sayt bosh sahifadan ochiladi */
export function useDeadEnd(on: boolean) {
  useEffect(() => {
    if (!on) return;
    lost = window.location.pathname + window.location.search;
    try { localStorage.setItem(PATH_KEY, JSON.stringify({ path: '/', y: 0, at: Date.now() })); } catch { /* xotira yopiq */ }
    return () => { lost = ''; };
  }, [on]);
}

export function readResume(): ResumePoint | null {
  try {
    const r = JSON.parse(localStorage.getItem(PATH_KEY) || 'null') as ResumePoint | null;
    return r && OWN.test(r.path) && Date.now() - r.at < RESUME_HOURS * HOUR ? { ...r, path: r.path.replace(/&panel=[^&]*/, '') } : null;
  } catch { return null; }
}
export function saveResume(path: string, y: number) {
  if (path === lost || !OWN.test(path)) return;
  try { localStorage.setItem(PATH_KEY, JSON.stringify({ path: path.replace('/admin/?b=apps', '/admin/').replace(/([?&])panel=[^&]*&?/, '$1').replace(/[?&]$/, ''), y: Math.max(0, Math.round(y)), at: Date.now() })); } catch { /* xotira yopiq */ }
}

/** Ko'rinish (demo) rejimi uchun: RESUME_SCRIPT bilan bir xil qoida */
export function launchPath(): string {
  try {
    if (sessionStorage.getItem(ALIVE_KEY)) return '/';
    sessionStorage.setItem(ALIVE_KEY, '1');
    const p = readResume()?.path || '/';
    return new RegExp('^/(' + PANELS + ')/(\\?|$)').test(p) ? p : '/';
  } catch { return '/'; }
}

/** Qoralama yozish/o'qish/o'chirish */
export function readDraft<T>(key: string, hours = RESUME_HOURS): T | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT + key) || 'null') as { at: number; v: T } | null;
    return d && Date.now() - d.at < hours * HOUR ? d.v : null;
  } catch { return null; }
}
export function writeDraft(key: string, v: unknown) { try { localStorage.setItem(DRAFT + key, JSON.stringify({ at: Date.now(), v })); } catch { /* xotira to'la */ } }
export function clearDraft(key: string) { try { localStorage.removeItem(DRAFT + key); } catch { /* */ } }

const taken = new Map<string, unknown>();
/** Til almashganda sahifa qayta chiziladi: yozib turilgani qoralamadan qaytsin */
export const retake = () => taken.clear();
/**
 * Sayt qayta ochilgandagi holat — bir marta beriladi; sayt ichida yurganda odatdagi boshlang'ich holat qoladi.
 * React sahifani ochishda birinchi chizishni takrorlashi mumkin — shu bir soniya ichida o'sha qiymat qaytadi (aks holda yo'qolardi).
 */
export function takeDraft<T>(key: string): T | null {
  if (typeof window === 'undefined') return null;
  if (taken.has(key)) return taken.get(key) as T | null;
  const v = readDraft<T>(key);
  taken.set(key, v);
  const end = () => { if (langWaiting()) setTimeout(end, 500); else taken.set(key, null); }; // til yuklangach sahifa qayta chiziladi
  setTimeout(end, 1000);
  return v;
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
