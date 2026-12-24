const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
// Bo'sh qatorda env umuman qo'yilmaydi: .env.local dagi qiymat ishlayveradi
const site = process.env.NEXT_PUBLIC_SITE_URL || (vercel ? 'https://' + vercel : '');

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Statik eksport: Vercel, Netlify yoki istalgan hostingda ishlaydi,
  // keyinchalik Capacitor orqali Android / iOS ilovaga o'raladi.
  output: 'export',
  images: { unoptimized: true },
  trailingSlash: true,
  reactStrictMode: true,
  // Haqiqiy saytda ko'rinish (demo) qismi yo'q: '0' build vaqtida qo'yiladi va demo kodi to'liq olib tashlanadi
  env: { NEXT_PUBLIC_DEMO: '0', ...(site ? { NEXT_PUBLIC_SITE_URL: site } : {}) },
};
export default nextConfig;
