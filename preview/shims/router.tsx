'use client';
// Ko'rinish (preview) rejimi uchun next/link, next/navigation va next/dynamic o'rnini bosuvchilar.
// Haqiqiy saytda Next.js'ning o'zi ishlatiladi — bu fayl faqat chat ichidagi ko'rinish uchun.
import { launchPath, readResume } from '../../src/lib/resume';
import { createContext, createElement, lazy, Suspense, useContext, useEffect, useMemo, useState, type ComponentType, type ReactNode } from 'react';

interface RouterCtx { path: string; go: (href: string, replace?: boolean) => void }
const Ctx = createContext<RouterCtx>({ path: '/', go: () => undefined });

const VIEW_BY_HASH: Record<string, string> = {
  '': '/', home: '/', store: '/store/', cart: '/cart/', orders: '/orders/', track: '/track/', pricing: '/pricing/',
  panel: '/panel/', login: '/login/', profile: '/profile/', seller: '/seller/', courier: '/courier/', admin: '/admin/',
  shartlar: '/shartlar/', maxfiylik: '/maxfiylik/', 'hisobni-ochirish': '/hisobni-ochirish/',
};

function viewName(path: string) {
  const seg = path.replace(/^\//, '').split(/[/?#]/)[0];
  return seg || 'home';
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [path, setPath] = useState(() => {
    try {
      const h = window.location.hash.replace('#', '');
      // QR havolasini sinash uchun: #store?slug=... to'g'ridan-to'g'ri o'sha kafeni ochadi
      const m = /^store\?(slug=[^&]+)/.exec(h);
      if (m) return '/store/?' + m[1];
      if (!h) return launchPath(); // sahifa yangidan ochildi — oxirgi joyidan
      const r = readResume();
      if ((h === 'store' || h === 'track') && r && viewName(r.path) === h) return r.path; // yangilanganda ham o'sha kafe
      return VIEW_BY_HASH[h] && h !== 'store' && h !== 'track' ? VIEW_BY_HASH[h] : '/';
    } catch { return '/'; }
  });
  const go = (href: string) => {
    if (/^https?:/.test(href)) { window.location.href = href; return; }
    const clean = href.startsWith('/') ? href : '/' + href;
    setPath(clean);
    try { history.replaceState(null, '', '#' + viewName(clean)); } catch { /* */ }
    try { window.scrollTo(0, 0); } catch { /* */ }
  };
  useEffect(() => {
    const h = () => {
      const k = window.location.hash.replace('#', '');
      if (VIEW_BY_HASH[k] && viewName(path) !== (k || 'home') && k !== 'store' && k !== 'track') setPath(VIEW_BY_HASH[k]);
    };
    window.addEventListener('hashchange', h);
    return () => window.removeEventListener('hashchange', h);
  }, [path]);
  const v = useMemo(() => ({ path, go }), [path]); // eslint-disable-line react-hooks/exhaustive-deps
  return createElement(Ctx.Provider, { value: v }, children);
}

export function useRoute() { return useContext(Ctx); }

// ---- next/navigation ----
export function useRouter() {
  const { go } = useContext(Ctx);
  return useMemo(() => ({ push: (h: string) => go(h), replace: (h: string) => go(h, true), back: () => go('/'), refresh: () => undefined, prefetch: () => undefined }), [go]);
}
export function usePathname() {
  const { path } = useContext(Ctx);
  return path.split('?')[0];
}
export function useSearchParams() {
  const { path } = useContext(Ctx);
  return useMemo(() => new URLSearchParams(path.split('?')[1] || ''), [path]);
}

// ---- next/link ----
type LinkProps = { href: string; children?: ReactNode; className?: string; style?: React.CSSProperties; title?: string; prefetch?: boolean; ref?: React.Ref<HTMLAnchorElement>; onPointerDown?: () => void; onPointerEnter?: (e: React.PointerEvent) => void; onClick?: (e: React.MouseEvent<HTMLAnchorElement>) => void; target?: string; rel?: string };
export function Link({ href, children, onClick, prefetch: _p, ...rest }: LinkProps) {
  const { go } = useContext(Ctx);
  return createElement('a', {
    ...rest, href: '#' + viewName(href),
    onClick: (e: React.MouseEvent<HTMLAnchorElement>) => { onClick?.(e); if (e.defaultPrevented) return; e.preventDefault(); go(href); },
  }, children);
}

// ---- next/dynamic ----
export function dynamic<P extends object>(loader: () => Promise<{ default: ComponentType<P> }>, opts?: { loading?: () => ReactNode; ssr?: boolean }) {
  const L = lazy(loader);
  return function Dyn(props: P) {
    return createElement(Suspense, { fallback: opts?.loading ? opts.loading() : null }, createElement(L as unknown as ComponentType<P>, props));
  };
}
