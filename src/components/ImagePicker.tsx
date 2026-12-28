'use client';

import { useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText } from '@/lib/supabase';
import { Img } from './ui';
import { usePhotoEditor } from './PhotoEditor';
import { TIcon } from './Icons';

/**
 * Rasm tanlash: bosish yoki sudrab tashlash. Rasm avtomatik kesiladi va siqiladi (lib/image.ts),
 * so'ng yuklanadi. Yuklashdan oldin joylash oynasi ochiladi (PhotoEditor). ratio — ko'rinish nisbati (mahsulot 1/1, banner 16/7).
 */
export function ImagePicker({ value, fallback, ratio, upload, onChange, label, hint, tip }: {
  value: string | null; fallback: string; ratio: string; label: string; hint: string; tip?: string;
  upload: (f: File) => Promise<string>; onChange: (url: string | null) => void;
}) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const { edit, editor } = usePhotoEditor();
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const take = async (file?: File | null) => {
    if (!file || busy) return;
    try {
      const [a, b] = ratio.split('/').map(Number);
      const ready = await edit(file, a / b, label.replace(/ ?\*| ?\(.*\)/g, ''), tip);
      if (!ready) return;
      setBusy(true); onChange(await upload(ready)); toast('Rasm yuklandi');
    }
    catch (e) { toast(errText(e), 'error'); }
    finally { setBusy(false); if (input.current) input.current.value = ''; }
  };

  return (
    <div className="col g-2">
      <span className="field-label" style={{ marginBottom: 0 }}>{label}</span>
      <div
        className={'img-pick' + (drag ? ' drag' : '')}
        style={{ aspectRatio: ratio }}
        onClick={() => input.current?.click()}
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => { e.preventDefault(); setDrag(false); take(e.dataTransfer.files?.[0]); }}
        role="button" tabIndex={0} aria-label={label}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); input.current?.click(); } }}
      >
        <Img src={value} alt="" fallback={fallback} />
        <div className={'img-pick-over' + (value ? '' : ' empty')}>
          {busy ? <span className="spinner" /> : (
            <span className="img-pick-cta"><TIcon name="plus" size={18} sw={2.4} />{value ? 'Rasmni almashtirish' : 'Rasm yuklash'}</span>
          )}
        </div>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => take(e.target.files?.[0])} />
      </div>
      {editor}
      <div className="between" style={{ fontSize: 11.5, color: 'var(--muted)' }}>
        <span>{hint}</span>
        {value && !busy && <button type="button" className="img-off" style={{ color: 'var(--red)', fontWeight: 700 }} onClick={() => onChange(null)}>Olib tashlash</button>}
      </div>
    </div>
  );
}
