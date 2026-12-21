'use client';

import { supabase } from './supabase';

/**
 * "Telegram orqali kirish".
 * NEXT_PUBLIC_TELEGRAM_BOT_ID — bot tokenining ':' gacha bo'lgan raqami (masalan 7123456789:AA... → 7123456789).
 * Bot tokenining o'zi faqat serverda (Supabase Edge Function "telegram-auth"), brauzerda emas.
 */
export const TELEGRAM_BOT_ID = Number(process.env.NEXT_PUBLIC_TELEGRAM_BOT_ID || 0);
const DEMO = process.env.NEXT_PUBLIC_DEMO === '1';
export const telegramConfigured = DEMO || TELEGRAM_BOT_ID > 0;

type TgUser = Record<string, string | number>;
interface TgLogin { auth: (o: { bot_id: number; request_access?: string }, cb: (u: TgUser | false) => void) => void }
declare global { interface Window { Telegram?: { Login?: TgLogin } } }

const SRC = 'https://telegram.org/js/telegram-widget.js?22';
let loading: Promise<void> | null = null;

/** Skriptni oldindan yuklab qo'yamiz: Telegram oynasi tugma bosilgan zahoti ochilishi kerak (aks holda brauzer bloklaydi) */
export function preloadTelegram(): Promise<void> {
  if (DEMO || !TELEGRAM_BOT_ID || typeof window === 'undefined') return Promise.resolve();
  if (window.Telegram?.Login) return Promise.resolve();
  if (!loading) {
    loading = new Promise<void>((ok, fail) => {
      const s = document.createElement('script');
      s.src = SRC; s.async = true;
      s.onload = () => ok();
      s.onerror = () => { loading = null; fail(new Error('Telegram bilan bog‘lanib bo‘lmadi. Internetni tekshiring')); };
      document.head.appendChild(s);
    });
  }
  return loading;
}

async function finishWithServer(user: TgUser) {
  const { data, error } = await supabase.functions.invoke('telegram-auth', { body: user });
  if (error) {
    let msg = 'Telegram orqali kirib bo‘lmadi';
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* */ }
    throw new Error(msg);
  }
  const token_hash = (data as { token_hash?: string } | null)?.token_hash;
  if (!token_hash) throw new Error('Telegram orqali kirib bo‘lmadi');
  const { error: e2 } = await supabase.auth.verifyOtp({ type: 'magiclink', token_hash });
  if (e2) throw e2;
}

/**
 * Tugma bosilganda chaqiriladi. 'ok' — kirildi, 'cancel' — foydalanuvchi oynani yopdi.
 * Ko'rinish (demo) rejimida Telegram o'rniga namuna mijoz hisobiga kiradi.
 */
export function telegramLogin(): Promise<'ok' | 'cancel'> {
  if (DEMO) {
    return supabase.auth.signInWithPassword({ email: 'mijoz@yetkaz.uz', password: '123456' })
      .then(({ error }) => { if (error) throw error; return 'ok' as const; });
  }
  if (!TELEGRAM_BOT_ID) return Promise.reject(new Error('Telegram orqali kirish hali sozlanmagan'));
  const login = window.Telegram?.Login;
  if (!login) {
    // Skript hali yuklanmagan — yuklaymiz va qayta bosishni so'raymiz (oyna bloklanmasligi uchun)
    return preloadTelegram().then(() => { throw new Error('Telegram tayyor — tugmani yana bir bor bosing'); });
  }
  return new Promise((resolve, reject) => {
    login.auth({ bot_id: TELEGRAM_BOT_ID, request_access: 'write' }, (user) => {
      if (!user) { resolve('cancel'); return; }
      finishWithServer(user).then(() => resolve('ok'), reject);
    });
  });
}
