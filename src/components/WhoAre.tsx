'use client';

import Link from 'next/link';
import { TIcon } from './Icons';
import type { Kim } from '@/lib/yol';

export const WHO: [Kim, string, string, string][] = [
  ['mijoz', 'shopping-cart', 'Zakaz bermoqchiman', '5 qadam, rasmlari bilan'],
  ['dokon', 'building-store', 'Do‘kon ochmoqchiman', 'Arizadan birinchi zakazgacha'],
  ['kuryer', 'motorbike', 'Kuryer bo‘lmoqchiman', 'Arizadan zakaz topshirguncha'],
];

/** 086: kirgan odam kimligini tanlaydi, o'ziga kerak qadamlar ochiladi */
export function WhoAre() {
  return (
    <section className="col g-3" aria-label="Qanday ishlaydi">
      <h2 className="how-h">Qanday ishlaydi? Kimligingizni tanlang</h2>
      <div className="card how who">
        {WHO.map(([k, ic, t, d]) => (
          <Link key={k} href={'/qanday/?kim=' + k} prefetch={false}><span><TIcon name={ic} size={22} sw={2} /></span><div><strong>{t}</strong><small>{d}</small></div><TIcon name="arrow-right" size={20} sw={2.2} /></Link>
        ))}
      </div>
    </section>
  );
}
