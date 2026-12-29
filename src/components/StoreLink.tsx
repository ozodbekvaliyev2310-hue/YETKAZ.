'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, type MouseEvent, type ReactNode } from 'react';
import { loadStore, setPeek, warmLater } from '@/lib/store-cache';
import type { Store } from '@/lib/types';

const DEMO = process.env.NEXT_PUBLIC_DEMO === '1';
let going = '';
/** Bosilgan do‘kon: sahifa ochilgach manzilga qo'yiladi (store/page.tsx) */
export const takeGoing = () => going;
export const clearGoing = () => { going = ''; };

/**
 * Do‘kon havolasi. Barmoq tekkan zahoti menyu so'raladi, sahifa qobig'i esa hamma do‘kon uchun bitta va oldindan tayyor —
 * shuning uchun do‘kon darhol ochiladi va har karta uchun alohida so'rov ketmaydi.
 */
export function StoreLink({ slug, store, className, children }: { slug: string; store?: Store; className?: string; children: ReactNode }) {
  const router = useRouter();
  const href = '/store/?slug=' + encodeURIComponent(slug);
  const ref = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    let t: ReturnType<typeof setTimeout> | undefined;
    // yarim soniyadan ko'p ko'rinib tursagina (tez surib o'tilgan do‘konlar uchun so'rov ketmaydi)
    const io = new IntersectionObserver((es) => { clearTimeout(t); if (es[es.length - 1].isIntersecting) t = setTimeout(() => warmLater(slug), 500); }, { threshold: 0.5 });
    io.observe(el);
    return () => { clearTimeout(t); io.disconnect(); };
  }, [slug]);
  const warm = () => { loadStore(slug, false).catch(() => undefined); };
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    setPeek(store || null);
    if (DEMO || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    going = slug;
    router.push('/store/');
  };
  return <Link ref={ref} href={href} prefetch={false} className={className} onClick={click} onPointerDown={warm} onPointerEnter={(e) => { if (e.pointerType === 'mouse') warm(); }}>{children}</Link>;
}
