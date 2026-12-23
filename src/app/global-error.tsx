'use client';

import './globals.css';
import { Crash } from '@/components/Crash';

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return <html lang="uz"><body><Crash error={error} /></body></html>;
}
