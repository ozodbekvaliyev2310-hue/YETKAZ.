// =====================================================================
// YETKAZGO — kunlik zaxira nusxa (035). Baza har kuni 02:30 da (Toshkent) chaqiradi: { event: 'backup' }
// Yopiq "zaxira" papkasiga yozadi: malumot/<sana>.json.gz — hamma jadval (sayt admini yuklab oladi),
// hisoblar/<sana>.json.gz — kirish hisoblari (faqat server). Oxirgi 14 kun saqlanadi.
// 074: shu fayllar va hamma rasm Supabase'dan tashqariga — Cloudflare'ga ham ko'chiriladi (worker/index.js → /zaxira/), hech qayerda ishlatilmayotgan rasm tozalanadi.
// Deploy: supabase functions deploy zaxira --no-verify-jwt
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { timingSafeEqual } from 'node:crypto';

const KEEP = 14, SIZE = 1000;
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
function same(a: string, b: string): boolean {
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b);
  return y.length > 0 && x.length === y.length && timingSafeEqual(x, y);
}
const gzip = async (s: string) => new Uint8Array(await new Response(new Blob([s]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
const SITE = (Deno.env.get('SITE_URL') || 'https://yetkazgo.com').replace(/\/$/, '');
async function put(path: string, data: unknown): Promise<Uint8Array> {
  const file = await gzip(JSON.stringify(data));
  const { error } = await db.storage.from('zaxira').upload(path, file, { contentType: 'application/gzip', upsert: true });
  if (error) throw error;
  return file;
}

/** Bir martalik 10 daqiqalik chipta: Cloudflare uni bazadan tekshiradi, umumiy parol kerak emas */
async function ticket(): Promise<string> {
  const { data, error } = await db.from('backup_tickets').insert({}).select('id').single();
  if (error) throw error;
  return (data as { id: string }).id;
}
/** Cloudflare'ga: fayllar, keyin hali ko'chirilmagan rasmlar (bir kechada 400 tagacha) */
async function outside(files: [string, Uint8Array][]) {
  const k = await ticket();
  for (const [name, body] of files) {
    const r = await fetch(`${SITE}/zaxira/fayl?k=${k}&n=${encodeURIComponent(name)}`, { method: 'POST', body: body as BodyInit, headers: { 'Content-Type': 'application/gzip' } });
    if (!r.ok) throw new Error(`${name}: ${r.status} ${(await r.text()).slice(0, 100)}`);
  }
  let copied = 0;
  for (let i = 0; i < 20; i++) {
    const { data } = await db.rpc('backup_images', { p_limit: 20 });
    const names = (data as string[]) || [];
    if (!names.length) break;
    const r = await fetch(`${SITE}/zaxira/rasm?k=${k}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(names) });
    if (!r.ok) throw new Error(`rasm: ${r.status} ${(await r.text()).slice(0, 100)}`);
    const ok = ((await r.json()) as { ok: string[] }).ok || [];
    if (ok.length) await db.from('backup_files').upsert(ok.map((name) => ({ name })));
    copied += ok.length;
    if (ok.length < names.length) break; // ba'zisi o'tmadi: ertaga yana uriniladi
  }
  return copied;
}
/** Hech qayerda ishlatilmayotgan, 7 kundan eski va nusxasi tashqarida bor rasmlar */
async function sweep() {
  const { data } = await db.rpc('unused_images', { p_limit: 500 });
  const names = (data as string[]) || [];
  for (let i = 0; i < names.length; i += 100) { const { error } = await db.storage.from('images').remove(names.slice(i, i + 100)); if (error) throw error; }
  return names.length;
}

/** 084: 60 kundan eski mijoz cheklari yopiq ombordan o'chadi */
async function oldChecks() {
  const names = ((await db.rpc('old_order_checks', { p_limit: 200 })).data as string[]) || [];
  if (!names.length) return 0;
  const { error } = await db.storage.from('docs').remove(names); if (error) throw error;
  await db.from('order_checks').delete().in('path', names);
  return names.length;
}

/** 084: oyda 1 marta. Eng oxirgi nusxa ombordan o'qiladi, alohida sxemaga tiklanadi, soni va bog'lanishlari tekshiriladi. Jonli jadvallarga tegmaydi */
async function check() {
  const { data: list, error } = await db.storage.from('zaxira').list('malumot', { limit: 1, sortBy: { column: 'name', order: 'desc' } });
  const name = list?.[0]?.name;
  if (error || !name) throw new Error('zaxira fayli topilmadi');
  const open = async (path: string) => {
    const { data, error: e } = await db.storage.from('zaxira').download(path);
    if (e || !data) throw new Error(path + ' ochilmadi');
    return JSON.parse(await new Response(data.stream().pipeThrough(new DecompressionStream('gzip'))).text());
  };
  const all = (await open('malumot/' + name)).jadvallar as Record<string, unknown[]>;
  const users = ((await open('hisoblar/' + name)) as { id?: string }[]).map((u) => u.id).filter(Boolean);
  const step = async (fn: string, args: Record<string, unknown>) => { const r = await db.rpc(fn, args); if (r.error) throw new Error(fn + ': ' + r.error.message); return r.data; };
  await step('backup_test_start', {});
  const want: Record<string, number> = {};
  for (const [t, rows] of Object.entries(all)) {
    want[t] = rows.length;
    for (let i = 0; i < rows.length; i += SIZE) await step('backup_test_load', { p_table: t, p_rows: rows.slice(i, i + SIZE) });
  }
  return await step('backup_test_finish', { p_file: name, p_want: want, p_users: users });
}

async function backup() {
  const day = new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10);
  const { data: names, error } = await db.rpc('backup_tables');
  if (error) throw error;
  const all: Record<string, unknown[]> = {};
  let rows = 0;
  for (const t of names as string[]) {
    all[t] = [];
    for (let from = 0; ; from += SIZE) {
      const { data, error: e } = await db.rpc('backup_rows', { p_table: t, p_from: from, p_size: SIZE });
      if (e) throw e;
      const part = (data as unknown[]) || [];
      all[t].push(...part); rows += part.length;
      if (part.length < SIZE) break;
    }
  }
  const a = await put(`malumot/${day}.json.gz`, { yetkaz: 1, sana: new Date().toISOString(), jadvallar: all });
  const { data: users, error: ue } = await db.rpc('backup_users');
  if (ue) throw ue;
  const b = await put(`hisoblar/${day}.json.gz`, users);
  for (const dir of ['malumot', 'hisoblar']) {
    const { data: list } = await db.storage.from('zaxira').list(dir, { limit: 100, sortBy: { column: 'name', order: 'desc' } });
    const old = (list || []).slice(KEEP).map((f) => dir + '/' + f.name);
    if (old.length) await db.storage.from('zaxira').remove(old);
  }
  let far: string | number = 0, swept: string | number = 0;
  try { far = await outside([[`malumot/${day}.json.gz`, a], [`hisoblar/${day}.json.gz`, b]]); } catch (e) { far = 'xato: ' + String((e as Error)?.message || e).slice(0, 200); }
  if (typeof far === 'number') { try { swept = await sweep(); } catch (e) { swept = 'xato: ' + String((e as Error)?.message || e).slice(0, 200); } }
  let cheks: string | number = 0;
  try { cheks = await oldChecks(); } catch (e) { cheks = 'xato: ' + String((e as Error)?.message || e).slice(0, 200); }
  const out = { ok: true, day, tables: (names as string[]).length, rows, users: (users as unknown[]).length, far, swept, cheks };
  await db.from('backup_log').insert({ ok: typeof far === 'number', note: JSON.stringify(out) });
  return out;
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const { data } = await db.from('notify_config').select('secret').eq('id', 1).maybeSingle();
  if (!same(req.headers.get('x-cron-secret') ?? '', (data as { secret?: string } | null)?.secret ?? '')) return json({ error: 'Ruxsat yo‘q' }, 401);
  const b = await req.json().catch(() => ({})) as { event?: string };
  if (b.event === 'check') {
    try { return json(await check()); } catch (e) {
      const note = String((e as Error)?.message || e).slice(0, 300);
      await db.rpc('backup_test_finish', { p_file: 'ochilmadi: ' + note, p_want: {}, p_users: [] });
      return json({ ok: false, error: note }, 500);
    }
  }
  try { return json(await backup()); } catch (e) { return json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) }, 500); }
});
