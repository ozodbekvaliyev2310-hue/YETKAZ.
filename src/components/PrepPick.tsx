'use client';

import { tf } from '@/lib/i18n';
import { PREP_CHOICES } from '@/lib/prep';

/** Tayyor bo'lish vaqti: tugmalar va "Boshqa" (1–180). Bosilgan tugma yana bosilsa — bo'sh bo'ladi */
export function PrepPick({ value, other, onChange, id, hint }: { value: string; other: boolean; onChange: (v: string, other: boolean) => void; id: string; hint?: string }) {
  return (
    <div className="col g-2">
      <div className="prep-chips" role="group" aria-label="Tayyor bo‘lish vaqti">
        {PREP_CHOICES.map((n) => {
          const on = !other && value === String(n);
          return <button key={n} type="button" className={'chip' + (on ? ' active' : '')} aria-pressed={on} onClick={() => onChange(on ? '' : String(n), false)}>{n ? tf('{0} daq', n) : 'Tayyor turadi'}</button>;
        })}
        <button type="button" className={'chip' + (other ? ' active' : '')} aria-pressed={other} onClick={() => onChange('', !other)}>Boshqa</button>
      </div>
      {other && <PrepInput id={id} value={value} onChange={(v) => onChange(v, true)} />}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

/** Faqat raqam yoziladi: minus, nuqta va harf qabul qilinmaydi */
export function PrepInput({ id, value, onChange, label = 'Necha daqiqa (1–180)' }: { id?: string; value: string; onChange: (v: string) => void; label?: string }) {
  return <input id={id} className="input tabular prep-other" inputMode="numeric" value={value} placeholder="1–180 daqiqa" aria-label={label}
    onChange={(e) => { if (/^\d{0,3}$/.test(e.target.value)) onChange(e.target.value); }} />;
}
