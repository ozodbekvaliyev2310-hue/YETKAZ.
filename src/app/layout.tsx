import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AppProvider } from '@/lib/app';
import { FloatCart, Footer, Header, LocationModal, MobileNav } from '@/components/Chrome';
import { Resume } from '@/components/Resume';
import { RESUME_SCRIPT } from '@/lib/resume-script';
import { ConfirmHost, RouteFade, Toasts } from '@/components/ui';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://yetkaz.uz').replace(/\/$/, '');
const DESC = 'Kafe va oshxonalardan tezkor yetkazib berish. Ro‘yxatdan o‘tmasdan buyurtma bering, kuryerni jonli kuzating. O‘zbekistonning 14 ta hududi.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: 'YETKAZ — kafe va oshxonalardan yetkazib berish',
  description: DESC,
  applicationName: 'YETKAZ',
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/icon.svg', type: 'image/svg+xml' }, { url: '/icon-192.png', sizes: '192x192', type: 'image/png' }], apple: '/apple-touch-icon.png' },
  // Telegram, Instagram, WhatsApp'da havola ulashilganda chiqadigan rasm va matn
  openGraph: { type: 'website', locale: 'uz_UZ', siteName: 'YETKAZ', url: SITE + '/', title: 'YETKAZ — kafe va oshxonalardan yetkazib berish', description: DESC, images: [{ url: '/og.png', width: 1200, height: 630, alt: 'YETKAZ' }] },
  twitter: { card: 'summary_large_image', title: 'YETKAZ', description: DESC, images: ['/og.png'] },
  appleWebApp: { capable: true, title: 'YETKAZ', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#119B55',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uz">
      <body>
        {/* Chizilishdan oldin: oxirgi sahifaga qaytarish */}
        <script dangerouslySetInnerHTML={{ __html: RESUME_SCRIPT }} />
        <AppProvider>
          <Resume />
          <Toasts />
          <Header />
          <main className="main">
            <div className="container"><RouteFade>{children}</RouteFade></div>
          </main>
          <FloatCart />
          <Footer />
          <MobileNav />
          <LocationModal />
          <ConfirmHost />
        </AppProvider>
      </body>
    </html>
  );
}
