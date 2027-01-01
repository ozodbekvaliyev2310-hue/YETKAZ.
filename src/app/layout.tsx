import type { Metadata, Viewport } from 'next';
import './globals.css';
import { AppProvider } from '@/lib/app';
import { Keyboard } from '@/components/Keyboard';
import { FloatCart, Footer, Header, LocationModal, MobileNav } from '@/components/Chrome';
import { LangGate } from '@/components/Lang';
import { LANG_SCRIPT } from '@/lib/lang-script';
import { OrderBell } from '@/components/OrderBell';
import { HelpNotice } from '@/components/HelpChat';
import { Resume } from '@/components/Resume';
import { Yol } from '@/components/Yol';
import { earlyScript } from '@/lib/early';
import { TG_SCRIPT } from '@/lib/tg-script';
import { TgShell } from '@/components/TgShell';
import { DOMAIN_SCRIPT } from '@/lib/domain-script';
import { RESUME_SCRIPT } from '@/lib/resume-script';
import { STATS_SCRIPT } from '@/lib/stats-script';
import { RESCUE_SCRIPT } from '@/lib/rescue-script';
import { INSTALL_SCRIPT } from '@/lib/install-script';
import { OLD_SCRIPT } from '@/lib/old-script';
import { InstallHost } from '@/components/Install';
import { NewPasswords } from '@/components/NewPasswords';
import { ConfirmHost, RouteFade, Toasts } from '@/components/ui';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://yetkazgo.com').replace(/\/$/, '');
const SB = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const EARLY = earlyScript(SB, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '');
const DESC = 'Do‘kon va oshxonalardan tezkor yetkazib berish. Ro‘yxatdan o‘tmasdan buyurtma bering, holatini kuzatib boring.';

export const metadata: Metadata = {
  metadataBase: new URL(SITE),
  title: 'YETKAZGO — do‘kon va oshxonalardan yetkazib berish',
  description: DESC,
  // Har sahifaning asosiy manzili — o'zi (yetkazgo.com da): eski manzildagi nusxasi Google'da alohida sayt bo'lib chiqmaydi
  alternates: { canonical: './' },
  applicationName: 'YETKAZGO',
  manifest: '/manifest.webmanifest',
  icons: { icon: [{ url: '/belgi.svg', type: 'image/svg+xml' }, { url: '/belgi-192.png', sizes: '192x192', type: 'image/png' }], apple: '/belgi-apple.png' },
  // Telegram, Instagram, WhatsApp'da havola ulashilganda chiqadigan rasm va matn
  openGraph: { type: 'website', locale: 'uz_UZ', siteName: 'YETKAZGO', title: 'YETKAZGO — do‘kon va oshxonalardan yetkazib berish', description: DESC, images: [{ url: '/ulashish.png', width: 1200, height: 630, alt: 'YETKAZGO' }] },
  twitter: { card: 'summary_large_image', title: 'YETKAZGO', description: DESC, images: ['/ulashish.png'] },
  appleWebApp: { capable: true, title: 'YETKAZGO', statusBarStyle: 'default' },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#FFFFFF',
  colorScheme: 'only light', // telefon qora rejimda bo'lsa ham brauzer saytni o'zicha qoraytirmaydi
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uz" suppressHydrationWarning>
      <head><meta name="darkreader-lock" />{SB && <link rel="preconnect" href={SB} crossOrigin="anonymous" />}</head>
      <body>
        {/* Chizilishdan oldin: oxirgi sahifaga qaytarish */}
        {DOMAIN_SCRIPT && <script dangerouslySetInnerHTML={{ __html: DOMAIN_SCRIPT }} />}
        <script dangerouslySetInnerHTML={{ __html: TG_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: OLD_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: LANG_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: RESUME_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: RESCUE_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INSTALL_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: STATS_SCRIPT }} />
        {EARLY && <script dangerouslySetInnerHTML={{ __html: EARLY }} />}
        <AppProvider><LangGate>
          <Resume />
          <TgShell />
          <Toasts />
          <Keyboard />
          <OrderBell />
          <HelpNotice />
          <Header />
          <main className="main">
            <div className="container"><Yol /><RouteFade>{children}</RouteFade></div>
          </main>
          <FloatCart />
          <Footer />
          <MobileNav />
          <LocationModal />
          <NewPasswords />
          <InstallHost />
          <ConfirmHost />
        </LangGate></AppProvider>
      </body>
    </html>
  );
}
