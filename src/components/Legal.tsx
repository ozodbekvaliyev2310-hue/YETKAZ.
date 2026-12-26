import { getLang, tj } from '@/lib/i18n';
import type { ReactNode } from 'react';

/** Qonuniy matnlar uchun bir xil ko'rinish */
export function Legal({ title, date, children }: { title: string; date: string; children: ReactNode }) {
  return <article className="card legal"><h1>{title}</h1><span className="legal-date">{tj('Yangilangan: {0}', date)}</span>{getLang() !== 'uz' && <p className="hint">Tarjima qulaylik uchun. Farq chiqsa, o‘zbekcha matn asosiy hisoblanadi.</p>}{children}</article>;
}
