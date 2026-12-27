'use client';

import type { StockMode } from '@/lib/types';

/** 038: taom soni — har kuni yangilanadi, cheksiz yoki (do'kon mahsulotida) ombordagi son */
export function StockPick({ id, mode, value, shop, onChange }: { id: string; mode: StockMode; value: string; shop?: boolean; onChange: (mode: StockMode, value: string) => void }) {
  const list: [StockMode, string][] = [['KUNLIK', 'Kunlik son'], ['CHEKSIZ', 'Cheksiz'], ...(shop || mode === 'QOLDIQ' ? [['QOLDIQ', 'Ombordagi son'] as [StockMode, string]] : [])];
  return (
    <div className="col g-2">
      <span className="field-label" style={{ marginBottom: 0 }}>Nechta sotiladi</span>
      <div className="prep-chips" role="group" aria-label="Nechta sotiladi">
        {list.map(([k, l]) => <button key={k} type="button" className={'chip' + (mode === k ? ' active' : '')} aria-pressed={mode === k} onClick={() => onChange(k, value)}>{l}</button>)}
      </div>
      {mode !== 'CHEKSIZ' && <input id={id} className="input tabular" inputMode="numeric" value={value} placeholder="Masalan: 30" aria-label={mode === 'KUNLIK' ? 'Har kuni nechta' : 'Hozir nechta bor'}
        onChange={(e) => { if (/^\d{0,6}$/.test(e.target.value)) onChange(mode, e.target.value); }} />}
      <span className="hint">{mode === 'KUNLIK' ? 'Har kuni soat 05:00 da shu songa o‘zi qaytadi' : mode === 'CHEKSIZ' ? 'Sanalmaydi. Tugasa ro‘yxatda “Tugadi”ni bosasiz, ertalab o‘zi ochiladi' : 'Sotilgan sari kamayadi, o‘zi to‘lmaydi. Yangi mol kelsa sonini yozasiz'}</span>
    </div>
  );
}
