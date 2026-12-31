'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { inTg, tgReady, webApp } from '@/lib/tg';

/** Telegram ichida: tepadagi "Orqaga" tugmasi ishlaydi, Telegram havolalari Telegramning o'zida ochiladi. Oddiy brauzerda hech narsa qilmaydi */
export function TgShell() {
  const path = usePathname() || '/';
  useEffect(() => {
    if (!inTg()) return;
    const back = () => { if (window.history.length > 1) window.history.back(); else window.location.assign('/'); };
    let off = () => {};
    let on = true;
    tgReady().then((w) => {
      const b = w?.BackButton;
      if (!on || !b) return;
      if (path === '/' || path.startsWith('/tg')) { b.hide(); return; }
      b.onClick(back); b.show(); off = () => b.offClick(back);
    });
    return () => { on = false; off(); };
  }, [path]);
  useEffect(() => {
    if (!inTg()) return;
    const f = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null, w = webApp();
      if (!a || !w || e.defaultPrevented) return;
      if (/^https:\/\/t\.me\//.test(a.href) && w.openTelegramLink) { e.preventDefault(); w.openTelegramLink(a.href); }
      else if (a.target === '_blank' && /^https?:/.test(a.href) && w.openLink) { e.preventDefault(); w.openLink(a.href); }
    };
    document.addEventListener('click', f);
    return () => document.removeEventListener('click', f);
  }, []);
  return null;
}
