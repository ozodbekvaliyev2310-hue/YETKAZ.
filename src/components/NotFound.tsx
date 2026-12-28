'use client';

import Link from 'next/link';
import { useDeadEnd } from '@/lib/resume';

// Mavjud bo'lmagan sahifa (masalan, noto'g'ri yozilgan havola)
export function NotFoundBody() {
  useDeadEnd(true);
  return (
    <div className="card col g-3" style={{ padding: 32, maxWidth: 460, margin: '24px auto', textAlign: 'center', alignItems: 'center' }}>
      <strong style={{ fontSize: 40, color: 'var(--green-text)', lineHeight: 1 }}>404</strong>
      <strong style={{ fontSize: 18 }}>Bunday sahifa yo‘q</strong>
      <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>Havola noto‘g‘ri yozilgan yoki sahifa o‘chirilgan bo‘lishi mumkin.</p>
      <Link href="/" className="btn btn-primary">Bosh sahifaga qaytish</Link>
    </div>
  );
}
