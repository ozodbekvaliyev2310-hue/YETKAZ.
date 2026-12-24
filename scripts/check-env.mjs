// Serverga chiqarishdan oldin tekshiruv: kerakli sozlamalar yo'q bo'lsa build to'xtaydi
// (aks holda sayt ochiladi-yu, ishlamaydi). Lokal .env.local ham o'qiladi.
import fs from 'node:fs';

// Next.js bilan bir xil tartib: birinchi topilgani ustun
for (const f of ['.env.production.local', '.env.local', '.env.production', '.env']) {
  if (!fs.existsSync(f)) continue;
  for (const line of fs.readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const errors = [];
const warn = [];
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
// Vercel'da yozilmasa ham manzil o'zi topiladi (domen ulansa — o'sha domen)
const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL;
const site = process.env.NEXT_PUBLIC_SITE_URL || (vercel ? 'https://' + vercel : '');

if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(url) && !/^https:\/\//.test(url)) errors.push('NEXT_PUBLIC_SUPABASE_URL — Supabase "Project URL" (https://xxxx.supabase.co)');
if (url.includes('XXXXXXXX')) errors.push('NEXT_PUBLIC_SUPABASE_URL hali namunaviy qiymatda');
if (key.length < 40) errors.push('NEXT_PUBLIC_SUPABASE_ANON_KEY — Supabase "anon public" kaliti');
if (/service_role/.test(Buffer.from((key.split('.')[1] || ''), 'base64').toString('utf8'))) errors.push('Bu service_role kaliti! Saytga faqat "anon public" kalit qo‘yiladi — service_role hech qachon brauzerga chiqmasin');
if (/^sb_secret_/.test(key)) errors.push('Bu maxfiy (sb_secret_) kalit! Saytga faqat "anon public" yoki "publishable" kalit qo‘yiladi');
if (!/^https:\/\/[^/]+/.test(site)) errors.push('NEXT_PUBLIC_SITE_URL — saytning haqiqiy manzili (https://...). QR kodlar va to‘lovdan qaytish shu manzilga ishlaydi');
const tg = process.env.NEXT_PUBLIC_TELEGRAM_BOT_ID || '';
if (tg.includes(':')) errors.push('NEXT_PUBLIC_TELEGRAM_BOT_ID ga bot TOKENI yozilgan! Bu yerga faqat ":" gacha bo‘lgan raqam yoziladi; token Supabase secret’ga qo‘yiladi');
else if (tg && !/^[0-9]{5,15}$/.test(tg)) errors.push('NEXT_PUBLIC_TELEGRAM_BOT_ID — faqat raqam (bot tokenining ":" gacha qismi)');
if (!tg) warn.push('NEXT_PUBLIC_TELEGRAM_BOT_ID bo‘sh — Telegram xabarlari tugmasi chiqmaydi (README, 10-bo‘lim)');
if (/localhost|127\.0\.0\.1/.test(site)) warn.push('NEXT_PUBLIC_SITE_URL localhost — QR kodlar faqat shu kompyuterda ishlaydi');

if (warn.length) console.warn('\n⚠  ' + warn.join('\n⚠  ') + '\n');
if (errors.length) {
  console.error('\n✖ Serverga chiqarish to‘xtatildi — .env sozlamalarini to‘ldiring:\n  - ' + errors.join('\n  - ') + '\n  (namuna: .env.example)\n');
  process.exit(1);
}
console.log('✓ Sozlamalar joyida: ' + site);
