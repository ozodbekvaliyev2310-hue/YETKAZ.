import type { Metadata } from 'next';

// Hamma do'kon bitta /store/ sahifasida (?slug=...): umumiy manzil yozilsa, Google hammasini bitta sahifa deb hisoblardi
export const metadata: Metadata = { alternates: { canonical: null } };

export default function Layout({ children }: { children: React.ReactNode }) { return children; }
