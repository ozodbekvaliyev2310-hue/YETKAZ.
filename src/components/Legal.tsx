'use client';

import { useApp } from '@/lib/app';
import { getLang, tj } from '@/lib/i18n';
import type { ReactNode } from 'react';

/** Qonuniy matnlar uchun bir xil ko'rinish */
export function Legal({ title, date, children }: { title: string; date: string; children: ReactNode }) {
  return <article className="card legal"><h1>{title}</h1><span className="legal-date">{tj('Yangilangan: {0}', date)}</span>{getLang() === 'ru' && <p className="hint">Tarjima qulaylik uchun. Farq chiqsa, o‘zbekcha matn asosiy hisoblanadi.</p>}{children}</article>;
}

/** YaTT yoki MChJ nomi va STIR (074): admin Sozlamalarda yozsa chiqadi */
export function LegalLine() {
  const { settings: s } = useApp();
  if (!s.legal_name) return null;
  return <p><strong data-raw="">{s.legal_name}</strong>{s.legal_stir ? <> • STIR <span className="tabular" data-raw="">{s.legal_stir}</span></> : null}</p>;
}
