import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://yetkaz.uz').replace(/\/$/, '');

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE + '/', changeFrequency: 'daily', priority: 1 },
    { url: SITE + '/pricing/', changeFrequency: 'monthly', priority: 0.6 },
  ];
}
