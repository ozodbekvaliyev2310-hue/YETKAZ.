import type { MetadataRoute } from 'next';

export const dynamic = 'force-static';

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || 'https://yetkazgo.com').replace(/\/$/, '');

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: SITE + '/', changeFrequency: 'daily', priority: 1 },
    { url: SITE + '/pricing/', changeFrequency: 'monthly', priority: 0.6 },
    { url: SITE + '/qanday/', changeFrequency: 'monthly', priority: 0.6 },
    { url: SITE + '/yordam/', changeFrequency: 'monthly', priority: 0.5 },
    { url: SITE + '/shartlar/', changeFrequency: 'yearly', priority: 0.2 },
    { url: SITE + '/maxfiylik/', changeFrequency: 'yearly', priority: 0.2 },
    { url: SITE + '/hisobni-ochirish/', changeFrequency: 'yearly', priority: 0.2 },
  ];
}
