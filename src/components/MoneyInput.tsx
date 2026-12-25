'use client';

/* ------------------------------------------------------------------ */
/* Yetkazish: narx, bepul summa, tumanlar                              */
/* ------------------------------------------------------------------ */
/** So'm maydoni: "50 000" ko'rinishida yoziladi; bo'sh — null */
export function MoneyInput({ value, onChange, placeholder, label, id }: { value: number | null; onChange: (v: number | null) => void; placeholder?: string; label: string; id?: string }) {
  const show = value === null ? '' : String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return (
    <input id={id} className="input tabular money-in" type="text" inputMode="numeric" autoComplete="off" value={show} placeholder={placeholder} aria-label={label}
      onChange={(e) => { const d = e.target.value.replace(/\D/g, '').slice(0, 8); onChange(d === '' ? null : Number(d)); }} />
  );
}
