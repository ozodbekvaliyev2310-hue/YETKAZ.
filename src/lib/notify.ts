'use client';

/**
 * Telefon/kompyuter bildirishnomasi (sayt yoki panel ochiq turgan qurilmada).
 * Android Chrome'da service worker orqali, kompyuterda oddiy Notification bilan.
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
export async function showNotify(title: string, body: string, url = '/'): Promise<boolean> {
  if (notifyState() !== 'granted') return false;
  const opts: NotificationOptions = { body, icon: '/icon-192.png', badge: '/icon-192.png', tag: title, data: { url } };
  try {
    const reg = await registration();
    if (reg) { await reg.showNotification(title, opts); return true; }
    new Notification(title, opts);
    return true;
  } catch { return false; }
}
