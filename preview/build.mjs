// Ko'rinish rejimini yig'ish:  node preview/build.mjs   →  preview/dist/
import * as esbuild from 'esbuild';
const TILES = process.env.PREVIEW_TILES === '1'; // ichki testlar uchun namuna hisoblar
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
// Tayyor baza ochilgani uchun initdb fayllari, boshqa kodlashlar va SQL skriptlari kerak emas: o'rni nol bilan to'ldiriladi
// (joylashuv o'zgarmaydi), siqilganda deyarli joy olmaydi
const dataBuf = Buffer.from(fs.readFileSync(path.join(pg, 'pglite.data')));
{
  const js = fs.readdirSync(pg).filter((f) => f.endsWith('.js')).map((f) => fs.readFileSync(path.join(pg, f), 'utf8')).find((t) => /loadPackage\(\{files:\[/.test(t));
  const list = js && /loadPackage\(\{files:\[(.*?)\]/.exec(js);
  if (!list) throw new Error('pglite.data ro‘yxati topilmadi');
  const drop = /\/(postgres\.bki|dict_snowball\.so|libpqwalreceiver\.so|utf8_and_[^/]+\.so|[^/]+\.sql|sql_features\.txt|errcodes\.txt|Makefile[^/]*|install-sh)$|\/pgxs\//;
  for (const m of list[1].matchAll(/filename:"([^"]+)",start:(\d+),end:(\d+)/g)) if (drop.test(m[1])) dataBuf.fill(0, Number(m[2]), Number(m[3]));
}
const pack = (buf, dst) => { const b64 = zlib.gzipSync(buf, { level: 9 }).toString('base64'); fs.writeFileSync(path.join(out, dst), b64); assetBytes += b64.length; return b64.length; };
pack(fs.readFileSync(path.join(pg, 'pglite.wasm')), 'pglite-wasm.txt');
pack(dataBuf, 'pglite-data.txt');

/** Baza arxividan ortiqchasini olib tashlash: ishlatilmaydigan template0/postgres bazalari va eski WAL */
function slimTar(tar, wal, used) {
  const parts = [];
  for (let o = 0; o + 512 <= tar.length;) {
    const h = tar.subarray(o, o + 512);
    if (h[0] === 0) break;
    const name = h.toString('utf8', 0, 100).replace(/\0.*$/s, '');
    const size = parseInt(h.toString('utf8', 124, 136).replace(/\0.*$/s, '').trim() || '0', 8);
    const len = 512 + Math.ceil(size / 512) * 512;
    const isWal = /pg_wal\/[0-9A-F]{24}$/.test(name);
    if (!/(^|\/)base\/(4|5)\/./.test(name) && !(isWal && !name.endsWith(wal))) {
      const part = Buffer.from(tar.subarray(o, o + len));
      if (isWal) part.fill(0, 512 + used, 512 + size);
      parts.push(part);
    }
    o += len;
  }
  parts.push(Buffer.alloc(1024));
  return Buffer.concat(parts);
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
    'supabase/migrations/010_aksiya_banner.sql', 'supabase/migrations/011_kuryer_ariza_va_sahifalash.sql',
    'supabase/migrations/012_jamoa_va_taklif.sql',
    'supabase/migrations/013_buyurtma_oraligi.sql',
    'supabase/migrations/014_telefon_bilan_kirish.sql',
    'supabase/migrations/015_ariza_raqami.sql']) await snap.exec(rd(f));
  // Ko'rinish bazasida pgcrypto va auth.sessions yo'q: parol sha256 bilan saqlanadi
  await snap.exec(rd('supabase/migrations/014_telefon_bilan_kirish.sql').replace(/update auth\.users set encrypted_password = .*?;/, "update auth.users set password_hash = encode(sha256(v_code::bytea), 'hex') where id = p.id;").replace('delete from auth.sessions where user_id = p.id;', ''));
  await snap.exec(rd('supabase/migrations/016_hisobni_ochirish.sql').replace('    delete from auth.sessions where user_id = me.id;\n', '').replace('    delete from auth.identities where user_id = me.id;\n', '').replace("encrypted_password = ''", 'password_hash = null'));
  await snap.exec(rd('supabase/migrations/017_tezlik.sql'));
  await snap.exec(rd('supabase/migrations/018_bildirishnomalar.sql'));
  await snap.exec(rd('supabase/migrations/019_soxta_buyurtma.sql'));
  await snap.exec(rd('supabase/migrations/020_ishonchlilik.sql'));
  await snap.exec(rd('supabase/migrations/021_kuryerni_dokon_tanlaydi.sql'));
  await snap.exec(rd('supabase/migrations/022_yakuniy_himoya.sql'));
  await snap.exec(rd('supabase/migrations/023_matn_chegaralari.sql'));
  await snap.exec(rd('supabase/migrations/024_katta_hajm.sql'));
  await snap.exec(rd('supabase/migrations/025_vaqt_rasm_korinish.sql'));
  await snap.exec(rd('supabase/migrations/026_parol_oldin.sql'));
  await snap.exec(rd('supabase/migrations/027_oddiy_admin.sql'));
  // Ko'rinish rejimida Supabase Auth yo'q: parol oddiy sha256 (bu bo'lak haqiqiy saytga kirmaydi)
  const local = (f) => rd(f)
    .replace("extensions.crypt(p_password, r.h) = r.h", "encode(sha256(p_password::bytea), 'hex') = r.h").replace('u.encrypted_password as h', 'u.password_hash as h').replace('select u.encrypted_password into h', 'select u.password_hash into h').replace('extensions.crypt(v[i], h) = h', "encode(sha256(v[i]::bytea), 'hex') = h")
    .replace(/insert into auth\.users\(instance_id[\s\S]*?now\(\), now\(\)\);\n    update profiles/, "insert into auth.users(id, email, password_hash, raw_user_meta_data) values (v_id, v_mail, encode(sha256(p_password::bytea), 'hex'), jsonb_build_object('full_name', v_name, 'own_password', '1'));\n    update profiles")
    .replace(/encrypted_password = extensions\.crypt\(p_password, extensions\.gen_salt\('bf', 10\)\), updated_at = now\(\)/, "password_hash = encode(sha256(p_password::bytea), 'hex')")
    .replace(/    delete from auth\.sessions where user_id = v_id;\n/, '')
    .replace(/update auth\.users set encrypted_password = extensions\.crypt\(v_code.*?;/, "update auth.users set password_hash = encode(sha256(v_code::bytea), 'hex') where id = p.id;").replace('  delete from auth.sessions where user_id = p.id;\n', '')
    .replace('    delete from auth.sessions where user_id = me.id;\n', '').replace('    delete from auth.identities where user_id = me.id;\n', '').replace("encrypted_password = ''", 'password_hash = null');
  await snap.exec(local('supabase/migrations/028_panel_parollari.sql'));
  await snap.exec(rd('supabase/migrations/029_dokonni_ochirish.sql'));
  await snap.exec(rd('supabase/migrations/030_buyurtma_rasmi.sql'));
  await snap.exec(rd('supabase/migrations/031_bepul_sinov.sql'));
  await snap.exec(rd('supabase/migrations/032_porsiya_olib_ketish_bonus.sql'));
  await snap.exec(local('supabase/migrations/033_panellar_vizitka_raqam.sql'));
  await snap.exec(rd('supabase/migrations/034_telegram_start.sql'));
  await snap.exec(rd('supabase/migrations/035_uzluksiz_qongiroq.sql'));
  await snap.exec(rd('supabase/migrations/036_aniq_manzil.sql'));
  const seed = rd(process.env.PREVIEW_SEED === 'full' ? 'preview/demo-seed.sql' : 'preview/demo-seed-empty.sql');
  await snap.exec('update settings set order_gap_seconds = 0'); // namuna buyurtmalari ketma-ket yoziladi
  await snap.exec('alter table stores disable trigger stores_password_trg'); // namuna egalari parolsiz yoziladi
  await snap.exec(seed.split('{{PW}}').join(crypto.createHash('sha256').update('123456').digest('hex')));
  await snap.exec('alter table stores enable trigger stores_password_trg');
  if (TILES) await snap.exec("update profiles set password_set_at = now() where role = 'customer'"); // sinov tugmalari doim bitta parol bilan kiradi
  // Tarqatiladigan nusxa: tayyor parolli hisob yo'q. Bo'sh rejimda namuna odamlar ham yo'q — faqat admin (parolini o'zi qo'yadi)
  if (!TILES || process.env.PREVIEW_GAP === '1') await snap.exec('update settings set order_gap_seconds = default');
  if (!TILES) {
    await snap.exec('update auth.users set password_hash = null');
    if (process.env.PREVIEW_SEED !== 'full') await snap.exec("delete from auth.users where email <> 'admin@yetkaz.uz'");
  }
  // Namuna kafe — faqat avtomatik sinovlar uchun (PREVIEW_NAMUNA=1). Tarqatiladigan nusxada yo'q
  if (!TILES && process.env.PREVIEW_NAMUNA === '1') await snap.exec(rd('preview/namuna.sql').split('{{PW}}').join(crypto.createHash('sha256').update('Namuna2026').digest('hex')));
  if (process.env.PREVIEW_NOGAP === '1') await snap.exec('update settings set order_gap_seconds = 0'); // faqat test
  // Ko'p kafe bilan sinash: PREVIEW_MANY=60 (faqat test)
  const many = Number(process.env.PREVIEW_MANY || 0);
  if (many) {
    await snap.exec(`insert into auth.users(id,email,raw_user_meta_data) select ('d0000000-0000-4000-8000-' || lpad(i::text,12,'0'))::uuid, 'many'||i||'@t.uz', '{}' from generate_series(1,${many}) i;
      insert into stores select (jsonb_populate_record(s, jsonb_build_object('id', ('e0000000-0000-4000-8000-' || lpad(i::text,12,'0')), 'owner_id', 'd0000000-0000-4000-8000-' || lpad(i::text,12,'0'), 'slug', 'many-'||i, 'name', 'Sinov kafe '||i, 'delivery_fee', 20000 + i*100, 'free_from', null))).* from stores s, generate_series(1,${many}) i where s.id='b0000000-0000-4000-8000-000000000003';
      insert into products(store_id,category,name,unit,price,stock) select 'e0000000-0000-4000-8000-000000000001','Ichimliklar','Taom '||lpad(i::text,3,'0'),'1 dona',10000,50 from generate_series(1,70) i`);
  }
  await snap.exec('vacuum full'); await snap.exec('vacuum analyze'); await snap.exec('select pg_switch_wal()'); await snap.exec('checkpoint');
  const w = (await snap.query(`select pg_walfile_name(pg_current_wal_lsn()) f, (pg_walfile_name_offset(pg_current_wal_lsn())).file_offset o`)).rows[0];
  const tar = Buffer.from(await (await snap.dumpDataDir('none')).arrayBuffer());
  await snap.close();
  const slim = slimTar(tar, w.f, Math.ceil((Number(w.o) + 1) / 8192) * 8192);
  define['__SNAP_BYTES__'] = String(pack(slim, 'pglite-snap.txt'));
  // Tekshiruv: kichraytirilgan baza haqiqatan ochiladi va ma'lumot joyida
  const t = await PGlite.create({ loadDataDir: new Blob([slim]), fsBundle: new Blob([dataBuf]) });
  const n = (await t.query('select (select count(*) from mahallas)::int m, (select count(*) from plans)::int p')).rows[0];
  await t.exec("create table _t(a int); insert into _t values (1); drop table _t");
  await t.close();
  if (n.m < 9000 || n.p < 3) throw new Error('Tayyor baza buzilgan: ' + JSON.stringify(n));
  console.log('baza', (slim.length / 1e6).toFixed(1) + ' MB, siqilgan yuklama jami', (assetBytes / 1e6).toFixed(1) + ' MB');
}
define['__ASSET_BYTES__'] = String(assetBytes);
define['process.env.NEXT_PUBLIC_DEMO'] = '"1"';
define['process.env.NEXT_PUBLIC_DEMO_TILES'] = TILES ? '"1"' : '""';
define['__TILES__'] = String(TILES);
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
// Bo'sh nusxada surat ham kerak emas
const WITH_IMG = TILES || process.env.PREVIEW_SEED === 'full' || process.env.PREVIEW_NAMUNA === '1';
fs.rmSync(path.join(out, 'img'), { recursive: true, force: true });
if (WITH_IMG) fs.mkdirSync(path.join(out, 'img'), { recursive: true });
if (WITH_IMG) for (const f of fs.readdirSync(path.join(here, 'img'))) fs.copyFileSync(path.join(here, 'img', f), path.join(out, 'img', f));
for (const f of fs.readdirSync(out).filter((x) => x !== 'img')) console.log(f.padEnd(14), (fs.statSync(path.join(out, f)).size / 1024).toFixed(0) + ' KB');
