'use client';

import { useLayoutEffect, useRef } from 'react';

/** Faqat 9 ta raqam (kod + nomer). "+998 70 888 88 88", "998708888888" yoki "708888888" joylansa ham to'g'ri oladi */
export const phoneDigits = (v: string) => { const d = v.replace(/\D/g, ''); return (d.length >= 12 && d.startsWith('998') ? d.slice(3) : d).slice(0, 9); };
const stored = (v: string) => v.replace(/\D/g, '').replace(/^998/, '').slice(0, 9); // qiymat doim +998 bilan saqlanadi
/** 708888888 → "70 888 88 88" */
export const phoneMask = (d: string) => [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' ');

/** To'lgach keyingi katakka o'tadi. Keyingisi yozuv katagi bo'lmasa bo'lsa — klaviatura yopiladi */
export function focusNext(el: HTMLElement) {
  const box = el.closest('form, .modal, .checkout, main') || document.body;
  const all = Array.from(box.querySelectorAll<HTMLElement>('input, select, textarea')).filter((x) => x.offsetParent !== null && !(x as HTMLInputElement).disabled && (x as HTMLInputElement).type !== 'hidden');
  const next = all[all.indexOf(el) + 1] as HTMLInputElement | undefined;
  if (next && next.tagName !== 'SELECT' && !/^(checkbox|radio|file|submit|button)$/.test(next.type) && next.getAttribute('role') !== 'combobox') next.focus();
  else el.blur();
}

/** Telefon katagi: +998 doim turadi, joylar o'zi qo'yiladi — "+998 70 888 88 88" */
export function PhoneInput({ id, value, onChange, bad, login, label }: { id?: string; value: string; onChange: (v: string) => void; bad?: boolean; login?: boolean; label?: string }) {
  const digits = stored(value);
  const ref = useRef<HTMLInputElement>(null);
  const caret = useRef(-1); // kursordan oldingi raqamlar soni: o'rtadagi raqam tuzatilsa, kursor joyida qoladi
  useLayoutEffect(() => {
    const el = ref.current; const n = caret.current; caret.current = -1;
    if (!el || n < 0 || document.activeElement !== el) return;
    let i = 0;
    for (let c = 0; i < el.value.length && c < n; i++) if (/\d/.test(el.value[i])) c++;
    el.setSelectionRange(i, i);
  });
  return (
    <div className={'phone-in' + (digits.length === 9 ? ' full' : '')}>
      <span className="phone-pre">+998</span>
      <input ref={ref} id={id} className={'input tabular' + (bad ? ' bad' : '')} type="tel" inputMode="numeric" autoComplete={login ? 'username' : 'tel-national'} aria-label={label} value={phoneMask(digits)} placeholder="70 888 88 88"
        onChange={(e) => {
          const el = e.target; const raw = el.value; const pos = el.selectionStart ?? raw.length;
          let d = phoneDigits(raw); let before = raw.slice(0, pos).replace(/\D/g, '').length;
          // faqat joy (probel) o'chirilgan bo'lsa — undan oldingi raqam o'chadi
          if (d === digits && raw.length === phoneMask(digits).length - 1 && before > 0) { d = d.slice(0, before - 1) + d.slice(before); before--; }
          if (pos < raw.length) caret.current = Math.min(before, d.length);
          onChange('+998 ' + phoneMask(d));
          if (d.length === 9 && digits.length < 9) focusNext(el); // darhol: iPhone klaviaturasi yopilib qolmaydi
        }} />
      <span className="phone-ok" aria-hidden="true">✓</span>
    </div>
  );
}
