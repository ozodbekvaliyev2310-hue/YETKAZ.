'use client';

import { tj } from '@/lib/i18n';
import { useEffect, useState } from 'react';

const DOTS = Array.from({ length: 16 }, (_, i) => i);

/** Zakaz berilgandagi bayramona oyna (069: egasi tanladi). Bosilsa yoki 4 soniyada o'zi yopiladi, sahifa yangilansa qayta chiqmaydi */
export function Thanks({ no, store }: { no: string; store: string }) {
  const [on, setOn] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setOn(false), 4000);
    try { const u = new URL(location.href); u.searchParams.delete('yangi'); window.history.replaceState(window.history.state, '', u); } catch { /* */ }
    return () => clearTimeout(t);
  }, []);
  if (!on) return null;
  return (
    <div className="ty" role="status" onClick={() => setOn(false)}>
      <div className="ty-card">
        <div className="ty-ring">
          <svg viewBox="0 0 52 52" width="104" height="104" aria-hidden="true"><circle cx="26" cy="26" r="25" /><path d="M15 27.2 22.8 35 38 18.6" /></svg>
          {DOTS.map((i) => <i key={i} aria-hidden="true" style={{ ['--a' as string]: i * 22.5 + 'deg', ['--d' as string]: 84 + (i % 3) * 16 + 'px' }} />)}
        </div>
        <h2>Rahmat!</h2>
        <p>{tj('{0} zakazingiz yuborildi: {1}.', <strong className="nowrap">{no}</strong>, <strong>{store}</strong>)}</p>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => setOn(false)}>Zakazni kuzatish</button>
      </div>
    </div>
  );
}
