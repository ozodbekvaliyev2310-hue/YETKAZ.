'use client';

import { useEffect, useRef, useState } from 'react';
import { TIcon } from './Icons';

/** Internet holati: brauzer hodisalari + har 15 soniyada yengil tekshiruv (Wi-Fi bor, internet yo'q holati uchun) */
export function useOnline(): boolean {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const set = () => setOnline(navigator.onLine);
    set();
    window.addEventListener('online', set);
    window.addEventListener('offline', set);
    return () => { window.removeEventListener('online', set); window.removeEventListener('offline', set); };
  }, []);
  return online;
}

/** Saytning eng tepasida: internet uzilsa qizil, qaytsa qisqa vaqt yashil yozuv */
export function NetBanner() {
  const online = useOnline();
  const [back, setBack] = useState(false);
  const was = useRef(true);
  useEffect(() => {
    if (!online) { was.current = false; setBack(false); return; }
    if (!was.current) {
      was.current = true;
      setBack(true);
      window.dispatchEvent(new Event('yetkaz:online')); // sahifalar uzilgan yuklashni qayta boshlaydi
      const t = setTimeout(() => setBack(false), 3000);
      return () => clearTimeout(t);
    }
  }, [online]);
  if (online && !back) return null;
  return (
    <div className={'net-banner ' + (online ? 'ok' : 'off')} role="status" aria-live="polite">
      <TIcon name={online ? 'check' : 'wifi-off'} size={16} sw={2.2} />
      {online ? 'Internet qaytdi — ma’lumotlar yangilanmoqda' : 'Internet yo‘q. Ulanishni tekshiring — tiklangach sahifa o‘zi davom etadi'}
    </div>
  );
}

/**
 * Ro'yxat oxiridagi "yana yuklash" nuqtasi: ekranga yaqinlashganda (300 px oldin) o'zi chaqiradi.
 * Xato bo'lsa — qayta urinish tugmasi; internet qaytsa o'zi qayta urinadi.
 */
export function LoadMore({ onMore, busy, done, error, label = 'Yana yuklash' }: {
  onMore: () => void; busy: boolean; done: boolean; error?: string | null; label?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onMore);
  cb.current = onMore;
  const state = useRef({ busy, done, error });
  state.current = { busy, done, error };
  useEffect(() => {
    const el = ref.current;
    if (!el || done || busy) return;
    const io = new IntersectionObserver((es) => {
      const s = state.current;
      if (es.some((e) => e.isIntersecting) && !s.busy && !s.done && !s.error) cb.current();
    }, { rootMargin: '300px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [done, busy, onMore]); // har yuklashdan keyin qayta tekshiriladi (javob juda tez kelib, busy o'zgarishi sezilmasa ham)
  useEffect(() => {
    const retry = () => { if (state.current.error && !state.current.busy) cb.current(); };
    window.addEventListener('yetkaz:online', retry);
    return () => window.removeEventListener('yetkaz:online', retry);
  }, []);
  if (done) return null;
  return (
    <div ref={ref} className="load-more">
      {busy ? <span className="spinner" aria-label="Yuklanmoqda" />
        : error ? (<><span className="err-text">{error}</span><button type="button" className="btn btn-outline btn-sm" onClick={onMore}>Qayta urinish</button></>)
          : <button type="button" className="btn btn-outline btn-sm" onClick={onMore}>{label}</button>}
    </div>
  );
}
