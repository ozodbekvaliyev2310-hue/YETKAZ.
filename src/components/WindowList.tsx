'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/** Bitta bo'lak: ekrandan ancha uzoqlashsa ichi olib tashlanadi (balandligi saqlanadi), yaqinlashsa qayta chiziladi */
function Chunk({ className, children }: { className: string; children: () => ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [h, setH] = useState<number | null>(null); // null — ko'rinib turibdi
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((es) => {
      const near = es[es.length - 1].isIntersecting;
      // klaviatura fokusi shu bo'lakda bo'lsa — yo'qotmaymiz
      setH((cur) => (near ? null : cur ?? (el.contains(document.activeElement) ? null : el.offsetHeight || null)));
    }, { rootMargin: '1000px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={h === null ? className : undefined} style={h === null ? undefined : { height: h }}>{h === null ? children() : null}</div>;
}

/**
 * Uzun ro'yxat telefonni sekinlashtirmasligi uchun: sahifada faqat ekran atrofidagi bo'laklar turadi.
 * chunk — ustunlar soniga bo'linadigan son bo'lsin (do‘konlar 1/2/3 ustun → 6, taomlar 2/3/4 ustun → 12).
 */
export function WindowList<T>({ items, chunk, className, render }: { items: T[]; chunk: number; className: string; render: (x: T) => ReactNode }) {
  const parts: T[][] = [];
  for (let i = 0; i < items.length; i += chunk) parts.push(items.slice(i, i + chunk));
  return <div className="win-list">{parts.map((p, i) => <Chunk key={i} className={className}>{() => p.map(render)}</Chunk>)}</div>;
}
