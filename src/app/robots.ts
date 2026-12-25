import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://yetkaz-delta.vercel.app').replace(/\/$/, '');

// Qidiruv tizimlari: ochiq sahifalar indekslanadi, panellar va shaxsiy sahifalar yopiq
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin/', '/seller/', '/courier/', '/panel/', '/profile/', '/login/', '/cart/', '/track/', '/orders/'] }],
    sitemap: SITE + '/sitemap.xml',
  };
}
