import type { ReactNode } from 'react';

/** Qonuniy matnlar uchun bir xil ko'rinish */
export function Legal({ title, date, children }: { title: string; date: string; children: ReactNode }) {
  return <article className="card legal"><h1>{title}</h1><span className="legal-date">Yangilangan: {date}</span>{children}</article>;
}
