'use client';

import { report } from '@/lib/report';
import { useEffect, useState } from 'react';

/** Buzuq fayllarni xotirani chetlab qayta oladi va sahifani ochadi (rescue-script.ts). ask: har fayl daqiqada bir marta */
const heal = (e: Error, ask: boolean) => {
  const f = (window as { __ykHeal?: (file: string, ask: boolean) => boolean }).__ykHeal;
  if (f) return f(/\/_next\/static\/[^\s'")]+/.exec(e?.message || '')?.[0] || '', ask);
  if (!ask) window.location.reload();
  return false;
};
/** Sayt yangilangan, ochiq sahifa esa eski faylni so'rayapti — bir marta o'zi qayta ochiladi */
const isOldFile = (e: Error) => /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|module script failed|Failed to load chunk/i.test((e?.name || '') + ' ' + (e?.message || ''));

export function Crash({ error }: { error: Error }) {
  const [wait, setWait] = useState(() => isOldFile(error));
  useEffect(() => {
    if (!isOldFile(error)) { report('sahifa ochilmadi', error); return; }
    // Yangilash paytida kirgan bo'lsa "topilmadi" javobi telefon xotirasida qolib ketadi
    if (!heal(error, true)) setWait(false);
  }, [error]);
  if (wait) return <div style={{ padding: 40, textAlign: 'center' }}>Sayt yangilandi, qayta ochilmoqda...</div>;
  return (
    <div className="card col g-3" style={{ padding: 24, maxWidth: 440, margin: '40px auto', textAlign: 'center' }}>
      <h1 style={{ fontSize: 20, fontWeight: 800 }}>Sahifa ochilmadi</h1>
      <p style={{ fontSize: 14, color: 'var(--ink-2)' }}>Internetni tekshirib, qayta oching. Savatingiz va buyurtmalaringiz saqlangan.</p>
      <button type="button" className="btn btn-primary" onClick={() => heal(error, false)}>Qayta ochish</button>
      <a className="btn btn-outline" href="/">Bosh sahifa</a>
    </div>
  );
}
