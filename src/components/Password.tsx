'use client';

import { useState } from 'react';

/** Parol talabi hamma joyda bitta: kamida 8 belgi, harf va raqam. Xato bo'lmasa — bo'sh matn */
export function passwordError(p1: string, p2: string): string {
  if (p1.length < 8) return 'Parol kamida 8 ta belgi bo‘lsin';
  if (!/\p{L}/u.test(p1) || !/\d/.test(p1)) return 'Parolda harf ham, raqam ham bo‘lsin';
  if (p1 !== p2) return 'Parollar bir xil emas';
  return '';
}

export function PasswordInput({ id, label, value, onChange, fresh, hint, error }: { id: string; label: string; value: string; onChange: (v: string) => void; fresh?: boolean; hint?: string; error?: string }) {
  const [show, setShow] = useState(false);
  return (
    <div>
      <label className="field-label" htmlFor={id}>{label}</label>
      <div className="op-pass">
        <input id={id} className={'input' + (error ? ' bad' : '')} type={show ? 'text' : 'password'} value={value} onChange={(e) => onChange(e.target.value)} autoComplete={fresh ? 'new-password' : 'current-password'} autoCapitalize="none" placeholder={hint} />
        <button type="button" className="op-eye" onClick={() => setShow(!show)} aria-label={show ? 'Parolni yashirish' : 'Parolni ko‘rsatish'}>{show ? 'Yashirish' : 'Ko‘rsatish'}</button>
      </div>
      {error && <span className="field-err" role="alert">{error}</span>}
    </div>
  );
}

/** Yangi parol: ikki marta yoziladi */
export function NewPassword({ id, p1, p2, onP1, onP2, e1, e2, hint = 'Kamida 8 belgi: harf va raqam' }: { hint?: string; id: string; p1: string; p2: string; onP1: (v: string) => void; onP2: (v: string) => void; e1?: string; e2?: string }) {
  return (
    <>
      <PasswordInput id={id + '-1'} label="O‘zingiz parol qo‘ying" value={p1} onChange={onP1} fresh hint={hint} error={e1} />
      <PasswordInput id={id + '-2'} label="Parolni takrorlang" value={p2} onChange={onP2} fresh error={e2} />
    </>
  );
}
