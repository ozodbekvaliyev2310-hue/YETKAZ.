'use client';

import { tf } from '@/lib/i18n';
import { useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText } from '@/lib/supabase';
import { MAX_PHOTOS } from '@/lib/prep';
import { Img } from './ui';
import { usePhotoEditor } from './PhotoEditor';
import { TIcon } from './Icons';

/**
 * Taomga 1–3 ta rasm. Bir nechtasini birdan tanlasa bo'ladi. Birinchisi — asosiy.
 * upload null qaytarsa — oyna shu orada yopilgan, rasm qo'shilmaydi.
 */
export function PhotoSlots({ value, upload, onChange, onBusy, wide }: {
  /** Menyuda rasm 4:3 ko'rinadigan do'kon (A): tepa va pastdan kesiladigan joyi oynada ko'rsatiladi */ wide?: boolean;
  value: string[]; upload: (f: File) => Promise<string | null>; onChange: (fn: (old: string[]) => string[]) => void; onBusy: (b: boolean) => void;
}) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(0); // hali yuklanayotganlari
  const [swap, setSwap] = useState<string | null>(null); // almashtirilayotgan rasm
  const { edit, editor } = usePhotoEditor();
  const input = useRef<HTMLInputElement>(null);
  const target = useRef<string | null>(null);

  const pick = (old: string | null) => {
    if (busy || !input.current) return;
    target.current = old;
    input.current.multiple = !old;
    input.current.click();
  };
  const take = async (list: FileList | null) => {
    const all = Array.from(list || []);
    if (!all.length || busy) return;
    const old = target.current;
    target.current = null;
    const files = all.slice(0, old ? 1 : MAX_PHOTOS - value.length);
    if (all.length > files.length) toast(tf('Bitta mahsulotga 3 tagacha rasm. {0} tasi qo‘shilmadi', (all.length - files.length)), 'info');
    if (!files.length) return;
    // Avval hammasi joylab olinadi, keyin birdan yuklanadi
    const ready: File[] = [];
    for (let i = 0; i < files.length; i++) {
      try { const r = await edit(files[i], 1, files.length > 1 ? tf('Rasm {0} / {1}', (i + 1), files.length) : 'Mahsulot rasmi', wide ? 'Mahsulotni ikki chiziq orasiga joylang: do‘konda shu joyi ko‘rinadi.' : undefined, wide ? 4 / 3 : undefined, true, true); if (r) ready.push(r); } catch (e) { toast(errText(e), 'error'); }
    }
    if (input.current) input.current.value = '';
    if (!ready.length) return;
    setBusy(ready.length); setSwap(old); onBusy(true);
    let done = 0;
    for (const f of ready) {
      try {
        const u = await upload(f);
        if (u === null) return;
        onChange((x) => (old && x.includes(old) ? x.map((y, j) => (j === x.indexOf(old) ? u : y)) : [...x, u].slice(0, MAX_PHOTOS)));
        done++;
      } catch (e) { toast(errText(e), 'error'); }
      setBusy((n) => n - 1);
    }
    setBusy(0); setSwap(null); onBusy(false);
    if (input.current) input.current.value = '';
    if (done) toast(done === 1 ? 'Rasm yuklandi' : tf('{0} ta rasm yuklandi', done));
  };

  return (
    <div className="col g-2">
      <span className="field-label" style={{ marginBottom: 0 }}>Rasmlar (3 tagacha, ixtiyoriy)</span>
      <div className="ph-slots" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); target.current = null; take(e.dataTransfer.files); }}>
        {Array.from({ length: MAX_PHOTOS }, (_, i) => {
          const u = value[i];
          if (u) {
            return (
              <div key={u + i} className="ph">
                <button type="button" className="ph-img" onClick={() => pick(u)} aria-label={tf('{0}-rasmni almashtirish', (i + 1))}>
                  <Img small src={u} alt="" fallback="" />
                  {swap === u && <span className="ph-busy"><span className="spinner" /></span>}
                </button>
                <button type="button" className="ph-x" disabled={!!busy} onClick={() => onChange((x) => x.filter((_, j) => j !== i))} aria-label={tf('{0}-rasmni o‘chirish', (i + 1))}><TIcon name="x" size={16} sw={2.6} /></button>
                {i === 0 ? <span className="ph-first on">Asosiy</span>
                  : <button type="button" className="ph-first" disabled={!!busy} onClick={() => onChange((x) => [u, ...x.filter((_, j) => j !== i)])} aria-label={tf('{0}-rasmni asosiy qilish', (i + 1))}>Asosiy qilish</button>}
              </div>
            );
          }
          const loading = !swap && i < value.length + busy;
          return (
            <div key={'b' + i} className="ph">
              <button type="button" className="ph-img ph-add" disabled={!!busy} onClick={() => pick(null)} aria-label={tf('{0}-rasm qo‘shish', (i + 1))}>
                {loading ? <span className="spinner" /> : <><TIcon name="plus" size={22} sw={2.2} /><span>{i === 0 ? 'Rasm' : tf('{0}-rasm', i + 1)}</span></>}
              </button>
            </div>
          );
        })}
      </div>
      {editor}
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={(e) => take(e.target.files)} />
      <span className="hint">Rasmni bossangiz almashtiriladi. Birdan 3 ta tanlasangiz ham bo‘ladi.</span>
    </div>
  );
}
