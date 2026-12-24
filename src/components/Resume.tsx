'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef } from 'react';
import { launchPath, readResume, saveResume } from '@/lib/resume';

/** Oxirgi sahifa va joyini yozib boradi; qayta ochilganda o'sha joygacha suradi (ma'lumot yuklanishini kutib) */
export function Resume() { return <Suspense fallback={null}><Track /></Suspense>; }

function Track() {
  const path = usePathname();
  const qs = useSearchParams().toString();
  const here = path + (qs ? '?' + qs : '');
  const router = useRouter();
  const first = useRef(true);
  const restoring = useRef(false);

  useEffect(() => { (window as unknown as { __ykUp?: number }).__ykUp = 1; }, []); // sayt jonlandi (rescue-script shuni ko'radi)
  useEffect(() => {
    // Telefon ilovasi har safar bosh sahifadan ochiladi — oxirgi sahifaga o'tamiz (joyi keyingi chaqiruvda tiklanadi)
    if (first.current && 'Capacitor' in window && here === '/') {
      const p = launchPath();
      if (p !== '/') { router.replace(p); return; }
    }
    let stop = () => undefined as void;
    if (first.current) {
      first.current = false;
      const r = readResume();
      if (r && r.path === here && r.y > 0) {
        restoring.current = true;
        const until = Date.now() + 15000;
        const user = () => stop();
        const evs = ['touchstart', 'wheel', 'keydown', 'mousedown'] as const;
        const t = setInterval(() => {
          const max = document.documentElement.scrollHeight - window.innerHeight;
          window.scrollTo(0, Math.min(r.y, max));
          if (max >= r.y || Date.now() > until) stop();
        }, 120);
        stop = () => { clearInterval(t); restoring.current = false; evs.forEach((e) => window.removeEventListener(e, user)); };
        evs.forEach((e) => window.addEventListener(e, user, { passive: true }));
      }
    }
    if (!restoring.current) saveResume(here, window.scrollY);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const put = () => { clearTimeout(timer); timer = undefined; if (!restoring.current) saveResume(here, window.scrollY); };
    const onScroll = () => { if (!timer) timer = setTimeout(put, 400); };
    const onHide = () => { if (document.visibilityState === 'hidden') put(); };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('pagehide', put);
    document.addEventListener('visibilitychange', onHide);
    return () => { stop(); clearTimeout(timer); window.removeEventListener('scroll', onScroll); window.removeEventListener('pagehide', put); document.removeEventListener('visibilitychange', onHide); };
  }, [here, router]);
  return null;
}
