// Ko'rinish rejimini yig'ish:  node preview/build.mjs   →  preview/dist/
import * as esbuild from 'esbuild';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const out = path.join(here, 'dist');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

const aliasPlugin = {
  name: 'yetkaz-alias',
  setup(b) {
    // PGlite Node.js uchun modullarni dinamik chaqiradi — brauzerda ular kerak emas
    b.onResolve({ filter: /^(node:)?(fs|path|crypto|module|url|worker_threads|child_process|perf_hooks|os|fs\/promises|zlib|stream|util)$/ }, (a) => ({ path: a.path, namespace: 'empty' }));
    b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: 'export default {}; export const promises = {};', loader: 'js' }));
    b.onResolve({ filter: /^\.\/supabase$/ }, (a) => (a.importer.includes(path.join('src', 'lib')) ? { path: path.join(here, 'local-supabase.ts') } : null));
    b.onResolve({ filter: /^@\/lib\/supabase$/ }, () => ({ path: path.join(here, 'local-supabase.ts') }));
    b.onResolve({ filter: /^next\/link$/ }, () => ({ path: path.join(here, 'shims/next-link.ts') }));
    b.onResolve({ filter: /^next\/navigation$/ }, () => ({ path: path.join(here, 'shims/next-navigation.ts') }));
    b.onResolve({ filter: /^next\/dynamic$/ }, () => ({ path: path.join(here, 'shims/next-dynamic.ts') }));
    b.onResolve({ filter: /^@\// }, async (a) => {
      const base = path.join(root, 'src', a.path.slice(2));
      for (const ext of ['.ts', '.tsx', '/index.ts', '/index.tsx', '']) if (fs.existsSync(base + ext) && fs.statSync(base + ext).isFile()) return { path: base + ext };
      return null;
    });
  },
};

const env = ['NEXT_PUBLIC_SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SITE_URL', 'NEXT_PUBLIC_PAYME_MERCHANT_ID',
  'NEXT_PUBLIC_CLICK_SERVICE_ID', 'NEXT_PUBLIC_CLICK_MERCHANT_ID', 'NEXT_PUBLIC_MAP_TILE_URL', 'NEXT_PUBLIC_MAP_ATTRIBUTION'];
const define = { 'process.env.NODE_ENV': '"production"' };
for (const k of env) define['process.env.' + k] = '""';
// Onlayn to'lov tugmalarini sinash uchun: PREVIEW_PAY=1 node preview/build.mjs (soxta merchant ID)
if (process.env.PREVIEW_PAY) {
  define['process.env.NEXT_PUBLIC_PAYME_MERCHANT_ID'] = '"test-payme-merchant"';
  define['process.env.NEXT_PUBLIC_CLICK_SERVICE_ID'] = '"11111"';
  define['process.env.NEXT_PUBLIC_CLICK_MERCHANT_ID'] = '"22222"';
}

// PGlite fayllari: gzip + base64 → .txt (hosting faqat ma'lum turlarni beradi)
import zlib from 'zlib';
const pg = path.join(root, 'node_modules/@electric-sql/pglite/dist');
let assetBytes = 0;
for (const [src, dst] of [['pglite.wasm', 'pglite-wasm.txt'], ['pglite.data', 'pglite-data.txt']]) {
  const b64 = zlib.gzipSync(fs.readFileSync(path.join(pg, src)), { level: 9 }).toString('base64');
  fs.writeFileSync(path.join(out, dst), b64);
  assetBytes += b64.length;
}
// Tayyor baza (snapshot): migratsiyalar va namuna ma'lumotlar build paytida bir marta bajariladi —
// telefon birinchi ochilishda SQL'ni qayta ishlatmaydi, tayyor bazani ochadi
{
  const { PGlite } = await import('@electric-sql/pglite');
  const crypto = await import('crypto');
  const rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  const snap = await PGlite.create();
  await snap.exec(`set timezone = 'UTC'`);
  for (const f of ['preview/stubs.sql', 'supabase/migrations/001_schema.sql', 'supabase/migrations/002_payments.sql',
    'supabase/migrations/003_seed.sql', 'supabase/migrations/004_hududlar_mfy.sql', 'supabase/migrations/005_admin_bot.sql',
    'supabase/migrations/006_guvohnomasiz.sql', 'supabase/migrations/007_mijoz_telegram.sql',
    'supabase/migrations/008_kunlik_hisobot.sql', 'supabase/migrations/009_qulayliklar.sql',
    'supabase/migrations/010_aksiya_banner.sql']) await snap.exec(rd(f));
  const seed = rd(process.env.PREVIEW_SEED === 'full' ? 'preview/demo-seed.sql' : 'preview/demo-seed-empty.sql');
  await snap.exec(seed.split('{{PW}}').join(crypto.createHash('sha256').update('123456').digest('hex')));
  await snap.exec('vacuum analyze'); await snap.exec('checkpoint');
  const tgz = Buffer.from(await (await snap.dumpDataDir('gzip')).arrayBuffer());
  await snap.close();
  const b64 = tgz.toString('base64');
  fs.writeFileSync(path.join(out, 'pglite-snap.txt'), b64);
  assetBytes += b64.length;
  define['__SNAP_BYTES__'] = String(b64.length);
}
define['__ASSET_BYTES__'] = String(assetBytes);
define['process.env.NEXT_PUBLIC_DEMO'] = '"1"';
define['__DEMO_FULL__'] = process.env.PREVIEW_SEED === 'full' ? 'true' : 'false'; // faqat ko'rinish rejimi: rasm mualliflari ro'yxati

await esbuild.build({
  entryPoints: [path.join(here, 'main.tsx')],
  bundle: true,
  format: 'esm',
  target: 'es2020',
  outfile: path.join(out, 'app.js'),
  minify: true,
  jsx: 'automatic',
  define,
  loader: { '.sql': 'text', '.png': 'dataurl', '.svg': 'dataurl' },
  plugins: [aliasPlugin],
  banner: { js: 'var process = globalThis.process || { env: {} };' },
  platform: 'browser',
  logLevel: 'warning',
});

fs.copyFileSync(path.join(here, 'index.html'), path.join(out, 'index.html'));
// Ko'rinish uchun taom suratlari (Wikimedia Commons, erkin litsenziya) — faqat preview/img → dist/img; sayt build'iga kirmaydi
fs.mkdirSync(path.join(out, 'img'), { recursive: true });
for (const f of fs.readdirSync(path.join(here, 'img'))) fs.copyFileSync(path.join(here, 'img', f), path.join(out, 'img', f));
for (const f of fs.readdirSync(out).filter((x) => x !== 'img')) console.log(f.padEnd(14), (fs.statSync(path.join(out, f)).size / 1024).toFixed(0) + ' KB');
