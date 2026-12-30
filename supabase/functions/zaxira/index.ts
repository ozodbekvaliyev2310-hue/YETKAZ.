// =====================================================================
// YETKAZGO — kunlik zaxira nusxa (035). Baza har kuni 02:30 da (Toshkent) chaqiradi: { event: 'backup' }
// Yopiq "zaxira" papkasiga yozadi: malumot/<sana>.json.gz — hamma jadval (sayt admini yuklab oladi),
// hisoblar/<sana>.json.gz — kirish hisoblari (faqat server). Oxirgi 14 kun saqlanadi.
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
async function put(path: string, data: unknown) {
  const { error } = await db.storage.from('zaxira').upload(path, await gzip(JSON.stringify(data)), { contentType: 'application/gzip', upsert: true });
  if (error) throw error;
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
  await put(`malumot/${day}.json.gz`, { yetkaz: 1, sana: new Date().toISOString(), jadvallar: all });
  const { data: users, error: ue } = await db.rpc('backup_users');
  if (ue) throw ue;
  await put(`hisoblar/${day}.json.gz`, users);
  for (const dir of ['malumot', 'hisoblar']) {
    const { data: list } = await db.storage.from('zaxira').list(dir, { limit: 100, sortBy: { column: 'name', order: 'desc' } });
    const old = (list || []).slice(KEEP).map((f) => dir + '/' + f.name);
    if (old.length) await db.storage.from('zaxira').remove(old);
  }
  return { ok: true, day, tables: (names as string[]).length, rows, users: (users as unknown[]).length };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const { data } = await db.from('notify_config').select('secret').eq('id', 1).maybeSingle();
  if (!same(req.headers.get('x-cron-secret') ?? '', (data as { secret?: string } | null)?.secret ?? '')) return json({ error: 'Ruxsat yo‘q' }, 401);
  try { return json(await backup()); } catch (e) { return json({ ok: false, error: String((e as Error)?.message || e).slice(0, 300) }, 500); }
});
