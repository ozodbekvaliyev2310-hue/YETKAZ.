'use client';

import { thumbUrl } from '@/lib/thumb';
import { useBack } from '@/lib/back';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useApp } from '@/lib/app';
import { IconCheck } from './Icons';
import Link from 'next/link';

/**
 * Yuklanish ko'rinishi. Aylanayotgan belgi o'rniga sahifaning o'z shaklidagi
 * kulrang "skelet" chiqadi — ma'lumot kelganda hech narsa sakramaydi.
 * inline — kichik joylar uchun (rasm, hujjat).
 */
export type LoaderKind = 'page' | 'store' | 'cards' | 'prods' | 'list' | 'inline';

function SkCards({ n = 3 }: { n?: number }) {
  return (
    <div className="grid-3">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card sk-card">
          <div className="sk sk-media" />
          <div className="sk-body"><div className="sk sk-line w70" /><div className="sk sk-line w45" /><div className="sk sk-line w55" /></div>
        </div>
      ))}
    </div>
  );
}

export function SkProds({ n = 8, grid = 'grid-prod' }: { n?: number; grid?: string }) {
  return (
    <div className={grid} aria-hidden="true">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="card sk-card">
          <div className="sk sk-square" />
          <div className="sk-body"><div className="sk sk-line w80" /><div className="sk sk-line w50" /><div className="sk sk-btn" /></div>
        </div>
      ))}
    </div>
  );
}

function SkList({ n = 4 }: { n?: number }) {
  return <div className="col g-3">{Array.from({ length: n }, (_, i) => <div key={i} className="sk sk-row" />)}</div>;
}

export function Loader({ kind = 'page' }: { kind?: LoaderKind }) {
  if (kind === 'inline') return <div className="loader-box"><span className="spinner" /></div>;
  return (
    <div className="skel" role="status" aria-busy="true" aria-label="Yuklanmoqda">
      {kind === 'store' && (
        <div className="col g-4">
          <div className="sk sk-line w20" />
          <div className="sk sk-hero" />
          <div className="sk sk-line w80" />
          <div className="sk-info">{[0, 1, 2, 3].map((i) => <div key={i} className="sk sk-box" />)}</div>
          <div className="row g-2">{[0, 1, 2].map((i) => <div key={i} className="sk sk-chip" />)}</div>
          <SkProds n={4} />
        </div>
      )}
      {kind === 'cards' && <SkCards />}
      {kind === 'prods' && <SkProds />}
      {kind === 'list' && <SkList />}
      {kind === 'page' && (
        <div className="col g-4">
          <div className="sk sk-title" />
          <div className="sk sk-block" />
          <SkList n={3} />
        </div>
      )}
    </div>
  );
}

/** Server/internet xatosi: tushunarli matn va "Qayta urinish" (cheksiz yuklanish o'rniga) */
export function ErrorBox({ text, onRetry }: { text: string; onRetry: () => void }) {
  const again = useRef(onRetry);
  again.current = onRetry;
  useEffect(() => { const f = () => again.current(); window.addEventListener('yetkaz:online', f); return () => window.removeEventListener('yetkaz:online', f); }, []); // internet qaytsa o'zi yuklaydi
  return (
    <div className="card col g-3" role="alert" style={{ padding: 28, maxWidth: 460, margin: '0 auto', textAlign: 'center', alignItems: 'center', width: '100%' }}>
      <strong style={{ fontSize: 17 }}>Ma’lumot yuklanmadi</strong>
      <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{text}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>Qayta urinish</button>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="card empty-box" style={{ gridColumn: '1/-1' }}>{children}</div>;
}

/** Ochiq oynalar navbati. Fon faqat oxirgisi yopilganda bo'shaydi; Escape faqat eng ustidagisini yopadi */
const opened: symbol[] = [];

export function Modal({ open, onClose, wide, children }: { open: boolean; onClose: () => void; wide?: boolean; children: ReactNode }) {
  // Yopilganda 160 ms silliq yo'qolish uchun oyna biroz saqlanib turadi
  const [shown, setShown] = useState(open);
  const last = useRef<ReactNode>(children);
  if (open) last.current = children;
  useEffect(() => {
    if (open) { setShown(true); return; }
    const t = setTimeout(() => setShown(false), 160);
    return () => clearTimeout(t);
  }, [open]);
  const close = useRef(onClose);
  close.current = onClose;
  useBack(open, onClose);
  useEffect(() => {
    if (!open) return;
    const me = Symbol('oyna');
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape' && opened[opened.length - 1] === me) close.current(); };
    opened.push(me);
    window.addEventListener('keydown', h);
    document.documentElement.style.overflow = 'hidden'; // orqa fon aylanmasin
    return () => {
      window.removeEventListener('keydown', h);
      opened.splice(opened.indexOf(me), 1);
      if (!opened.length) document.documentElement.style.overflow = '';
    };
  }, [open]);
  if (!open && !shown) return null;
  return (
    <div className={'backdrop' + (open ? '' : ' closing')} onMouseDown={(e) => { if (open && e.target === e.currentTarget) onClose(); }}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true" ref={(el) => { const t = el?.querySelector('h2,h3')?.textContent; if (el && t) el.setAttribute('aria-label', t); }}>{open ? children : last.current}</div>
    </div>
  );
}

export function ModalHead({ title, onClose, sub }: { title: string; onClose: () => void; sub?: string }) {
  return (
    <div className="between" style={{ marginBottom: 14 }}>
      <div style={{ minWidth: 0 }}>
        <h3 style={{ fontSize: 18, fontWeight: 800 }}>{title}</h3>
        {sub && <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>{sub}</p>}
      </div>
      <button type="button" className="btn btn-outline btn-sm" onClick={onClose}>Yopish</button>
    </div>
  );
}

export function Toasts() {
  const { toasts, dismissToast } = useApp();
  const path = usePathname();
  const onCart = path?.startsWith('/cart');
  // savat sahifasiga o'tilganda "Savatga o'tish" xabari keraksiz — darhol yopiladi
  useEffect(() => {
    if (onCart) toasts.filter((t) => t.withCart).forEach((t) => dismissToast(t.id));
  }, [onCart, toasts, dismissToast]);
  return (
    <div className="toast-root" aria-live="polite">
      {toasts.filter((t) => !(onCart && t.withCart)).map((t) => (
        <div key={t.id} className={'toast ' + t.type} onClick={() => dismissToast(t.id)}>
          <div className="row g-2" style={{ minWidth: 0 }}>
            <span style={{ flexShrink: 0, display: 'inline-flex' }}>{t.type === 'error' ? <strong className="toast-x" aria-hidden="true">!</strong> : <IconCheck />}</span>
            <span>{t.msg}</span>
          </div>
          {t.withCart && (
            <Link href="/cart/" style={{ textDecoration: 'underline', fontWeight: 800, whiteSpace: 'nowrap' }}>Savatga o‘tish</Link>
          )}
        </div>
      ))}
    </div>
  );
}

export function Stepper({ qty, onMinus, onPlus, wide }: { qty: number; onMinus: () => void; onPlus: () => void; wide?: boolean }) {
  return (
    <div className="stepper" style={wide ? { height: 42, justifyContent: 'space-between', padding: '0 10px' } : undefined}>
      <button type="button" className="st-minus" onClick={onMinus} aria-label="Kamaytirish">−</button>
      <span className="st-val tabular">{qty}{wide ? ' ta' : ''}</span>
      <button type="button" className="st-plus" onClick={onPlus} aria-label="Ko‘paytirish">+</button>
    </div>
  );
}

/** small — kartalar uchun kichik nusxa (bo'lsa); eager — ekranning tepasidagi rasm, kutmasdan yuklanadi */
export function Img({ src, alt, fallback, style, className, small, eager }: { src: string | null | undefined; alt: string; fallback: string; style?: React.CSSProperties; className?: string; small?: boolean; eager?: boolean }) {
  // Rasm yuklanguncha joyi kulrang turadi, keyin silliq paydo bo'ladi (birdan "yalt" etmaydi)
  const ref = useRef<HTMLImageElement>(null);
  const [ok, setOk] = useState(false);
  const url = (small ? thumbUrl(src) : src) || fallback;
  useEffect(() => {
    const el = ref.current;
    setOk(!!el && el.complete && el.naturalWidth > 0);
  }, [url]);
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={url}
      alt={alt}
      style={style}
      className={'img-fade' + (ok ? ' ok' : '') + (className ? ' ' + className : '')}
      loading={eager ? 'eager' : 'lazy'}
      fetchPriority={eager ? 'high' : undefined}
      decoding="async"
      onLoad={() => setOk(true)}
      onError={(e) => { const t = e.currentTarget; if (small && src && url !== src && t.dataset.fb === undefined) { t.dataset.fb = '0'; t.src = src; } else if (t.dataset.fb !== '1') { t.dataset.fb = '1'; t.src = fallback; } else setOk(true); }}
    />
  );
}

export function StatCard({ label, value, color }: { label: string; value: ReactNode; color?: string }) {
  return (
    <div className="card stat">
      <span>{label}</span>
      <strong className="tabular" style={{ color }}>{value}</strong>
    </div>
  );
}

export function ConfirmHost() {
  const { confirmState, answerConfirm } = useApp();
  return (
    <Modal open={!!confirmState} onClose={() => answerConfirm(false)}>
      <div className="col g-4">
        <h3 style={{ fontSize: 17, fontWeight: 800 }}>Tasdiqlang</h3>
        <p style={{ fontSize: 14, color: 'var(--ink-2)' }}>{confirmState?.message}</p>
        <div className="grid-2">
          <button type="button" className="btn btn-outline" onClick={() => answerConfirm(false)}>Yo‘q</button>
          <button type="button" className="btn btn-primary" autoFocus onClick={() => answerConfirm(true)}>{confirmState?.okLabel}</button>
        </div>
      </div>
    </Modal>
  );
}

/** Har sahifa ochilganda yengil paydo bo'lish (faqat shaffoflik — hech narsa siljimaydi) */
export function RouteFade({ children }: { children: ReactNode }) {
  const path = usePathname();
  return <div key={path} className="route-in">{children}</div>;
}
