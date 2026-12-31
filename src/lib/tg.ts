'use client';

/**
 * Sayt Telegram ichida ochilganda (071): kim ochganini Telegram imzosi bildiradi, uni bot (admin-bot) tekshiradi.
 * Telegramning o'z kodi faqat Telegram ichida yuklanadi; oddiy brauzerda hech narsa qo'shilmaydi.
 */
const KEY = 'yk_tg';

interface WebApp { initData: string; requestContact?: (cb: (ok: boolean) => void) => void; openTelegramLink?: (u: string) => void; openLink?: (u: string) => void; close: () => void;
  BackButton?: { show: () => void; hide: () => void; onClick: (f: () => void) => void; offClick: (f: () => void) => void } }
export const webApp = (): WebApp | null => (typeof window === 'undefined' ? null : (window as unknown as { Telegram?: { WebApp?: WebApp } }).Telegram?.WebApp || null);
export const tgData = (): string => { try { return sessionStorage.getItem(KEY) || ''; } catch { return ''; } };
export const inTg = (): boolean => !!tgData();
/** Telegram kodi yuklanguncha kutadi (ko'pi bilan 6 soniya) */
export const tgReady = (): Promise<WebApp | null> => new Promise((ok) => {
  if (webApp()) { ok(webApp()); return; }
  const done = () => { clearTimeout(t); window.removeEventListener('yetkaz:tg', done); ok(webApp()); };
  const t = setTimeout(done, 6000); window.addEventListener('yetkaz:tg', done);
});

export interface TgAccount { id: string; kind: 'super' | 'pro' | 'admin' | 'sotuvchi' | 'kuryer' | 'ariza' | 'mijoz'; store: string | null }
export interface TgState { ok: boolean; why?: string; accounts?: TgAccount[]; phone?: string | null; name?: string; taken?: boolean; free?: boolean; ticket?: string; kind?: TgAccount['kind'] }
const BASE = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').replace(/\/$/, '');
const FN = process.env.NEXT_PUBLIC_TG_FN || BASE + '/functions/v1/admin-bot';
/** a: holat (kim), kir (o'z paneliga), davom (yarim arizasi), ula (shu Telegramni hisobga) */
export async function tgAsk(a: 'holat' | 'kir' | 'davom' | 'ula', more: Record<string, string> = {}): Promise<TgState> {
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(FN, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-tg-init': tgData() }, body: JSON.stringify({ a, ...more }), signal: AbortSignal.timeout(12000) });
      const d = await r.json() as TgState;
      if (d.why !== 'baza' || i > 1) return d;
    } catch { if (i > 1) return { ok: false, why: 'internet' }; }
    await new Promise((z) => setTimeout(z, 700 * (i + 1)));
  }
}
