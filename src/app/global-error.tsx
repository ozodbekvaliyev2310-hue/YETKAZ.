'use client';

import './globals.css';
import { Crash } from '@/components/Crash';

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  return <html lang="uz" style={{ colorScheme: 'only light' }}><body><Crash error={error} /></body></html>;
}
