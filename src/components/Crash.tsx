'use client';

import { report } from '@/lib/report';
import { useEffect, useState } from 'react';

const KEY = 'yetkaz_reload_at';
/** Sayt yangilangan, ochiq sahifa esa eski faylni so'rayapti — bir marta o'zi qayta ochiladi */
const isOldFile = (e: Error) => /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|module script failed|Failed to load chunk/i.test((e?.name || '') + ' ' + (e?.message || ''));

export function Crash({ error }: { error: Error }) {
  const [wait, setWait] = useState(() => isOldFile(error));
  useEffect(() => {
    if (!isOldFile(error)) { report('sahifa ochilmadi', error); return; }
    let last = 0;
    try { last = Number(sessionStorage.getItem(KEY)) || 0; sessionStorage.setItem(KEY, String(Date.now())); } catch { last = Date.now(); }
    if (Date.now() - last <= 60_000) { setWait(false); return; }
    // Yangilash paytida kirgan bo'lsa "topilmadi" javobi telefon xotirasida qolib ketadi: buzuq fayl xotirani chetlab qayta olinadi, keyin sahifa ochiladi
    const bad = /\/_next\/static\/[^\s'")]+/.exec(error.message || '')?.[0];
    const files = bad ? [bad] : [...document.scripts].map((x) => x.src).filter((x) => x.includes('/_next/static/'));
    const again = () => window.location.reload();
    const t = setTimeout(again, 8000);
    Promise.all(files.map((f) => fetch(f, { cache: 'reload' }).catch(() => undefined))).then(() => { clearTimeout(t); again(); });
  }, [error]);
  if (wait) return <div style={{ padding: 40, textAlign: 'center' }}>Sayt yangilandi, qayta ochilmoqda...</div>;
  return (
    <div className="card col g-3" style={{ padding: 24, maxWidth: 440, margin: '40px auto', textAlign: 'center' }}>
      <h1 style={{ fontSize: 20, fontWeight: 800 }}>Sahifa ochilmadi</h1>
      <p style={{ fontSize: 14, color: 'var(--ink-2)' }}>Internetni tekshirib, qayta oching. Savatingiz va buyurtmalaringiz saqlangan.</p>
      <button type="button" className="btn btn-primary" onClick={() => window.location.reload()}>Qayta ochish</button>
      <a className="btn btn-outline" href="/">Bosh sahifa</a>
    </div>
  );
}
