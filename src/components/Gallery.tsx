'use client';

import { tf } from '@/lib/i18n';
import { useRef, useState, type ReactNode } from 'react';
import { Img } from './ui';
import { TIcon } from './Icons';

/**
 * Taom rasmlari. Bitta bo'lsa — oddiy rasm. 2–3 ta bo'lsa barmoq bilan yonga suriladi (brauzerning o'z surishi:
 * sahifa sakramaydi va surish "bosish" hisoblanmaydi — taom oynasi adashib ochilmaydi), kompyuterda chap/o'ng tugma.
 * 2- va 3-rasm faqat surilganda yuklanadi.
 */
export function Gallery({ urls, alt, fallback, small, onOpen, children }: {
  urls: string[]; alt: string; fallback: string; small?: boolean; onOpen?: () => void; children?: ReactNode;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const [seen, setSeen] = useState(0); // shu raqamgacha bo'lgan rasmlar yuklanadi
  if (urls.length < 2) {
    const img = <Img small={small} src={urls[0]} alt={alt} fallback={fallback} />;
    return onOpen ? <button type="button" className="media-prod" onClick={onOpen} aria-label={alt}>{img}{children}</button> : <div className="media-prod">{img}{children}</div>;
  }
  const last = urls.length - 1;
  const cur = Math.min(at, last);
  const onScroll = () => {
    const el = track.current;
    if (!el || !el.clientWidth) return;
    const x = el.scrollLeft / el.clientWidth;
    if (x > 0.01) setSeen((s) => Math.max(s, Math.min(last, Math.ceil(x - 0.01))));
    setAt(Math.max(0, Math.min(last, Math.round(x))));
  };
  const go = (n: number) => {
    const el = track.current;
    if (!el) return;
    setSeen((s) => Math.max(s, n));
    el.scrollTo({ left: n * el.clientWidth, behavior: 'smooth' });
  };
  return (
    <div className="media-prod gal">
      <div className="gal-track" ref={track} onScroll={onScroll}>
        {urls.map((u, i) => {
          const img = i <= seen ? <Img small={small} src={u} alt={i ? tf('{0}, {1}-rasm', alt, (i + 1)) : alt} fallback={fallback} eager={i > 0} /> : null;
          return onOpen
            ? <button key={u + i} type="button" className="gal-slide" tabIndex={i === cur ? 0 : -1} onClick={onOpen} aria-label={i ? tf('{0}, {1}-rasm', alt, (i + 1)) : alt}>{img}</button>
            : <div key={u + i} className="gal-slide">{img}</div>;
        })}
      </div>
      {children}
      {cur > 0 && <button type="button" className="gal-nav prev" onClick={() => go(cur - 1)} aria-label="Oldingi rasm"><TIcon name="chevron-left" size={20} sw={2.4} /></button>}
      {cur < last && <button type="button" className="gal-nav next" onClick={() => go(cur + 1)} aria-label="Keyingi rasm"><TIcon name="chevron-left" size={20} sw={2.4} style={{ transform: 'rotate(180deg)' }} /></button>}
      <div className="gal-dots" aria-hidden="true">{urls.map((u, i) => <i key={u + i} className={i === cur ? 'on' : ''} />)}</div>
    </div>
  );
}
