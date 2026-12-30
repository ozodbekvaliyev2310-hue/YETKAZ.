// supabase/migrations → ikkita tayyor fayl (Supabase SQL Editor'ga nusxalash uchun). Ishga tushirish: npm run sql
import fs from 'node:fs';
const D = 'supabase/migrations/', OUT = 'supabase/ORNATISH/';
const all = fs.readdirSync(D).filter((f) => f.endsWith('.sql')).sort();
const join = (fs_, title) => `-- ${title}\n-- Bu fayl avtomatik yig'iladi (npm run sql). O'zgartirishni supabase/migrations ichida qiling.\n\n` + fs_.map((f) => `-- ===== ${f} =====\n` + fs.readFileSync(D + f, 'utf8').trim() + '\n').join('\n');
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(OUT + '1_asosiy.sql', join(all.filter((f) => !f.startsWith('004')), "YETKAZGO — 1-fayl: butun baza. Supabase → SQL Editor → New query → joylashtiring → Run"));
fs.writeFileSync(OUT + '2_mahallalar.sql', join(all.filter((f) => f.startsWith('004')), 'YETKAZGO — 2-fayl: tuman va mahallalar. 1-fayldan KEYIN ishga tushiring'));
for (const f of fs.readdirSync(OUT)) console.log(f, Math.round(fs.statSync(OUT + f).size / 1024) + ' KB');
