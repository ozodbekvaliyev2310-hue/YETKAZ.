'use client';

import { supabase } from './supabase';

/**
 * Telefon/kompyuter bildirishnomasi. Server sozlangan bo'lsa (018) — Web Push: sayt yopiq bo'lsa ham keladi;
 * sozlanmagan bo'lsa — faqat sayt ochiq turganda.
 * iPhone'da faqat sayt "Bosh ekranga qo'shilgan" (PWA) bo'lsa ishlaydi (iOS 16.4+).
 */
export type NotifyState = 'unsupported' | 'ios-install' | 'default' | 'granted' | 'denied';

const isIos = () => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent);
const isStandalone = () => typeof window !== 'undefined' &&
  (window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);

export function notifyState(): NotifyState {
  if (typeof window === 'undefined') return 'unsupported';
  if (!('Notification' in window)) return isIos() && !isStandalone() ? 'ios-install' : 'unsupported';
  return Notification.permission as NotifyState;
}

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator) || location.protocol === 'file:') return null;
  try {
    return (await navigator.serviceWorker.getRegistration('/')) || (await navigator.serviceWorker.register('/sw.js', { scope: '/' }));
  } catch { return null; }
}

/** Ruxsat so'raydi (tugma bosilganda chaqiriladi) */
export async function enableNotify(): Promise<NotifyState> {
  const st = notifyState();
  if (st === 'unsupported' || st === 'ios-install' || st === 'denied') return st;
  const p = st === 'granted' ? 'granted' : await Notification.requestPermission();
  if (p === 'granted') await registration();
  return p as NotifyState;
}

/** Bildirishnoma ko'rsatish (ruxsat bo'lmasa — jim) */
export async function showNotify(title: string, body: string, url = '/', test = false): Promise<boolean> {
  if (notifyState() !== 'granted') return false;
  if (!test && pushed) return true; // shu qurilmaga server o'zi yuboradi — ikki marta chiqmasin
  const opts: NotificationOptions = { body, icon: '/belgi-192.png', badge: '/belgi-xabar.png', tag: title, data: { url } };
  try {
    const reg = await registration();
    if (reg) { await reg.showNotification(title, opts); return true; }
    new Notification(title, opts);
    return true;
  } catch { return false; }
}

/* ---------------- Sayt yopiq bo'lsa ham: Web Push ---------------- */
export interface NotifyInfo { key: string | null; bot: string | null }
let info: Promise<NotifyInfo> | null = null;
let pushed = false; // shu qurilma serverda yozilgan

export function notifyInfo(): Promise<NotifyInfo> {
  if (!info) {
    info = Promise.resolve(supabase.rpc('notify_info')).then(({ data, error }) => {
      if (error) throw error;
      const d = data as NotifyInfo | null;
      return { key: d?.key || null, bot: d?.bot || null };
    });
    info.catch(() => { info = null; });
  }
  return info;
}

const bytes = (b64: string) => {
  const s = atob(b64.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const sameKey = (a: ArrayBuffer | null | undefined, b: Uint8Array) => { const x = new Uint8Array(a || new ArrayBuffer(0)); return x.length === b.length && x.every((v, i) => v === b[i]); };

/**
 * Ruxsat (kerak bo'lsa so'raydi) → qurilmani serverga yozish. token — mijozning buyurtmasi; bo'lmasa — kirgan xodim.
 * 'push' — sayt yopiq bo'lsa ham keladi; 'local' — faqat ochiq turganda; 'off' — ruxsat yo'q.
 */
export async function pushOn(token?: string): Promise<'push' | 'local' | 'off'> {
  if ((await enableNotify()) !== 'granted') return 'off';
  const reg = await registration();
  if (!reg || !('pushManager' in reg)) return 'local';
  try {
    const { key } = await notifyInfo();
    if (!key) return 'local';
    await navigator.serviceWorker.ready;
    const want = bytes(key);
    let sub = await reg.pushManager.getSubscription();
    if (sub && !sameKey(sub.options?.applicationServerKey, want)) { await sub.unsubscribe(); sub = null; }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
    const j = sub.toJSON();
    const { data, error } = await supabase.rpc('push_save', { p_endpoint: sub.endpoint, p_p256dh: j.keys?.p256dh || '', p_auth: j.keys?.auth || '', p_token: token || null });
    if (error || data !== true) return 'local';
    if (!token) pushed = true;
    return 'push';
  } catch { return 'local'; }
}

/** Hisobdan chiqishdan oldin: bu qurilmaga xodim xabarlari kelmasin */
export async function pushOff(): Promise<void> {
  pushed = false;
  try {
    if (notifyState() !== 'granted') return;
    const sub = await (await registration())?.pushManager?.getSubscription();
    if (sub) await supabase.rpc('push_off', { p_endpoint: sub.endpoint });
  } catch { /* */ }
}
