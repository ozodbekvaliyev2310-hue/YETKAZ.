// =====================================================================
// Ko'rinish rejimi: supabase-js o'rnini bosuvchi lokal mijoz.
// Brauzer ichida haqiqiy PostgreSQL (PGlite) ishlaydi va loyihaning AYNAN o'sha
// SQL fayllari (jadvallar, RLS qoidalari, RPC funksiyalar) yuklanadi.
// Haqiqiy saytda bu fayl ishlatilmaydi — u yerda src/lib/supabase.ts (Supabase) ishlaydi.
// =====================================================================
import { PGlite, types } from '@electric-sql/pglite';
declare const __DEMO_FULL__: boolean;
const DB_NAME = __DEMO_FULL__ ? 'idb://yetkaz-preview-full-v24' : 'idb://yetkaz-preview-v24';
const SESSION_KEY = 'yetkaz_preview_session_v24';
const BOOT_KEY = (__DEMO_FULL__ ? 'yetkaz_preview_full_boot_v24' : 'yetkaz_preview_boot_v24');
export const DEMO_PASSWORD = '123456';

type Row = Record<string, unknown>;
interface PgErr { message: string; code?: string }
interface Result<T = unknown> { data: T | null; error: PgErr | null }

// ------------------------------------------------------------------ init
let db: PGlite | null = null;
let ready: Promise<PGlite> | null = null;
const colTypes = new Map<string, Map<string, string>>();
const fnArgs = new Map<string, { names: string[]; types: string[] }>();

function tsParser(v: string) {
  const d = new Date(v.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00'));
  return isNaN(d.getTime()) ? v : d.toISOString();
}

async function fetchWithProgress(url: string, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Fayl yuklanmadi (' + res.status + '). Internetni tekshiring.');
  if (!res.body) return res.arrayBuffer();
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value); got += value.length; onBytes(value.length);
  }
  const out = new Uint8Array(got);
  let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return out.buffer;
}

declare const __ASSET_BYTES__: number;
declare const __SNAP_BYTES__: number;

/** Hosting faqat ma'lum fayl turlarini beradi — shuning uchun baza fayllari gzip + base64 (.txt) ko'rinishida */
/** base64 → baytlar. Tarmoq so'rovisiz: chat ichidagi sahifa "data:" manzillarni bloklaydi. Bo'laklab — ekran qotmaydi */
async function fromB64(b64: string): Promise<Uint8Array<ArrayBuffer>> {
  const native = (Uint8Array as unknown as { fromBase64?: (s: string) => Uint8Array<ArrayBuffer> }).fromBase64;
  if (native) return native.call(Uint8Array, b64);
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((b64.length / 4) * 3 - pad);
  const STEP = 1 << 19; // 4 ga karrali
  let o = 0;
  for (let i = 0; i < b64.length; i += STEP) {
    const bin = atob(b64.slice(i, i + STEP));
    for (let k = 0; k < bin.length; k++) out[o++] = bin.charCodeAt(k);
    await new Promise((r) => setTimeout(r, 0));
  }
  return out;
}

async function loadPacked(url: string, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const buf = await fetchWithProgress(url, onBytes);
  const gz = await fromB64(new TextDecoder().decode(buf).trim());
  return new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}

/** Brauzer xotirasi javob bermay qolsa, abadiy kutib turmaslik uchun */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('Brauzer xotirasi javob bermadi')), ms);
    p.then((v) => { clearTimeout(t); res(v); }, (e) => { clearTimeout(t); rej(e); });
  });
}

async function sha256(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function initLocalDb(onProgress: (label: string, pct: number) => void): Promise<PGlite> {
  if (ready) return ready;
  ready = (async () => {
    let stored = false;
    try { stored = localStorage.getItem(BOOT_KEY) === '1'; } catch { /* */ }
    const TOTAL = __ASSET_BYTES__ - (stored ? __SNAP_BYTES__ : 0);
    let loaded = 0;
    const tick = (n: number) => { loaded += n; onProgress('Baza yuklanmoqda', Math.min(90, Math.round((loaded / TOTAL) * 90))); };
    // Tayyor baza faqat birinchi ochilishda kerak — keyingi safar brauzer xotirasidan ochiladi
    let snapP: Promise<ArrayBuffer> | null = null;
    const snap = () => (snapP ||= loadPacked('./pglite-snap.txt', tick));
    if (!stored) snap().catch(() => undefined); // xato pastda, kutilgan joyda ushlanadi
    const [wasmBuf, dataBuf] = await Promise.all([loadPacked('./pglite-wasm.txt', tick), loadPacked('./pglite-data.txt', tick), stored ? null : snap()]);
    const wasmModule = await WebAssembly.compile(wasmBuf);
    const fsBundle = new Blob([dataBuf]);
    const parsers = {
      [types.NUMERIC]: (v: string) => Number(v),
      [types.TIMESTAMPTZ]: tsParser,
      [types.TIMESTAMP]: tsParser,
      [types.INT8]: (v: string) => Number(v),
    };
    // relaxedDurability: brauzer xotirasiga yozish fonda — har so'rovdan keyin ekran qotmaydi
    const base = { wasmModule, fsBundle, parsers, relaxedDurability: true };
    // Tayyor baza (build paytida yaratilgan) — faqat brauzerda hali baza bo'lmasa ochiladi
    const fresh = async () => ({ ...base, loadDataDir: new Blob([await snap()], { type: 'application/x-tar' }) });
    onProgress('Ochilmoqda', 93);
    const usable = async (i: PGlite) => { await i.exec(`set timezone = 'UTC'`); await i.query('select 1 from public.stores limit 1'); return i; };
    const open = async (name: string | null, opts: Awaited<ReturnType<typeof fresh>> | typeof base) => usable(name ? await PGlite.create(name, opts) : await PGlite.create(opts));
    let inst: PGlite | null = null;
    // 1) avval ochilgan bo'lsa — brauzer xotirasidagi baza
    if (stored) { try { inst = await within(open(DB_NAME, base), 12000); } catch { try { localStorage.removeItem(BOOT_KEY); } catch { /* */ } } }
    // 2) birinchi marta — tayyor baza xotiraga saqlanadi   3) xotira ishlamasa — saqlamasdan, faqat shu ochilish uchun
    let kept = !!inst;
    if (!inst && !stored) { try { inst = await within(open(DB_NAME, await fresh()), 15000); kept = true; } catch { /* */ } }
    if (!inst) {
      if (stored) { try { indexedDB.deleteDatabase(DB_NAME.replace('idb://', '/pglite/')); } catch { /* */ } }
      inst = await open(null, await fresh());
    }
    if (kept) try { localStorage.setItem(BOOT_KEY, '1'); } catch { /* */ }
    // Ustun va funksiya turlari (parametrlarni to'g'ri turga o'tkazish uchun)
    const cols = await inst.query<{ t: string; c: string; ty: string }>(
      `select c.relname t, a.attname c, format_type(a.atttypid, a.atttypmod) ty
         from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
        where n.nspname = 'public' and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped`);
    for (const r of cols.rows) {
      if (!colTypes.has(r.t)) colTypes.set(r.t, new Map());
      colTypes.get(r.t)!.set(r.c, r.ty);
    }
    const fns = await inst.query<{ f: string; names: string[] | null; tys: string[] }>(
      `select p.proname f, p.proargnames names, array(select format_type(x, null) from unnest(p.proargtypes::oid[]) x) tys
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`);
    for (const r of fns.rows) fnArgs.set(r.f, { names: r.names || [], types: r.tys || [] });
    onProgress('Tayyor', 100);
    db = inst;
    return inst;
  })();
  return ready;
}

export async function resetLocalDb() {
  try { await db?.close(); } catch { /* */ }
  try { indexedDB.deleteDatabase(DB_NAME.replace('idb://', '/pglite/')); } catch { /* */ }
  try { localStorage.removeItem(SESSION_KEY); localStorage.removeItem(BOOT_KEY); } catch { /* */ }
}

// ------------------------------------------------------------------ query runner
let chain: Promise<unknown> = Promise.resolve();
function locked<T>(fn: () => Promise<T>): Promise<T> {
  const r = chain.then(fn, fn);
  chain = r.then(() => undefined, () => undefined);
  return r;
}

let curUid: string | null = null, curRole = '';
let session: { access_token: string; user: { id: string; email: string } } | null = null;
try { session = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null'); } catch { session = null; }

async function run<T extends Row = Row>(sql: string, params: unknown[] = [], asSuper = false) {
  const inst = await (ready || Promise.reject(new Error('Baza tayyor emas')));
  return locked(async () => {
    const uid = asSuper ? '' : session?.user.id || '';
    const role = asSuper ? 'super' : uid ? 'authenticated' : 'anon';
    if (uid !== curUid || role !== curRole) {
      if (uid && !/^[0-9a-f-]{36}$/i.test(uid)) throw new Error('Sessiya buzilgan');
      // Bitta so'rov bilan: foydalanuvchi va rol (faqat o'zgarganda)
      await inst.exec(`select set_config('test.uid', '${uid}', false); ${role === 'super' ? 'reset role' : 'set role ' + role}`);
      curUid = uid; curRole = role;
    }
    return inst.query<T>(sql, params);
  });
}

function pgErr(e: unknown): PgErr {
  const m = (e as { message?: string })?.message || String(e);
  return { message: m, code: (e as { code?: string })?.code };
}

const ident = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error('Noto‘g‘ri nom: ' + s);
  return s;
};

function ser(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

function pgArray(arr: unknown[]): string {
  return '{' + arr.map((x) => (x === null ? 'NULL' : '"' + String(x).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"')).join(',') + '}';
}

// ------------------------------------------------------------------ realtime (lokal hodisalar)
interface Sub { table: string; cb: (p: unknown) => void }
const channels = new Set<LocalChannel>();
class LocalChannel {
  subs: Sub[] = [];
  constructor(public name: string) {}
  on(_type: string, cfg: { table?: string }, cb: (p: unknown) => void) { this.subs.push({ table: cfg.table || '*', cb }); return this; }
  subscribe() { channels.add(this); return this; }
}
function emitChange() {
  setTimeout(() => {
    channels.forEach((ch) => ch.subs.forEach((s) => { try { s.cb({ eventType: 'UPDATE', new: {}, old: {} }); } catch { /* */ } }));
  }, 60);
}

// ------------------------------------------------------------------ query builder
const RELS: Record<string, { table: string; many: boolean; on: string }> = {
  'orders.order_items': { table: 'order_items', many: true, on: 'c.order_id = t.id' },
  'orders.order_events': { table: 'order_events', many: true, on: 'c.order_id = t.id' },
  'stores.profiles': { table: 'profiles', many: false, on: 'c.id = t.owner_id' },
};
const PK: Record<string, string> = { product_costs: 'product_id', courier_locations: 'courier_id', settings: 'id', store_docs: 'store_id', store_payout: 'store_id', favorites: 'user_id,store_id' };

function splitTop(s: string): string[] {
  const out: string[] = []; let depth = 0, cur = '';
  for (const ch of s) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = ''; } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function colList(alias: string, cols: string) {
  const parts = splitTop(cols).filter((p) => !p.includes('('));
  if (!parts.length || parts.includes('*')) return alias + '.*';
  return parts.map((p) => alias + '.' + ident(p)).join(', ');
}

type Filter = { sql: (n: () => string) => string; vals: unknown[] };

class Query<T = Row> implements PromiseLike<Result<T>> {
  private op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select';
  private cols = '*';
  private returning: string | null = null;
  private filters: Filter[] = [];
  private orders: string[] = [];
  private lim: number | null = null;
  private off = 0;
  private mode: 'many' | 'single' | 'maybe' = 'many';
  private payload: Row | Row[] | null = null;
  private upsertOpts: { onConflict?: string; ignoreDuplicates?: boolean } = {};

  constructor(private table: string) { ident(table); }

  private type(col: string) { return colTypes.get(this.table)?.get(col) || 'text'; }

  select(cols = '*') {
    if (this.op === 'select') this.cols = cols; else this.returning = cols;
    return this;
  }
  insert(v: Row | Row[]) { this.op = 'insert'; this.payload = v; return this; }
  upsert(v: Row | Row[], o: { onConflict?: string; ignoreDuplicates?: boolean } = {}) { this.op = 'upsert'; this.payload = v; this.upsertOpts = o; return this; }
  update(v: Row) { this.op = 'update'; this.payload = v; return this; }
  delete() { this.op = 'delete'; return this; }

  private cmp(col: string, op: string, v: unknown) {
    const ty = this.type(ident(col));
    this.filters.push({ sql: (n) => `t.${col} ${op} ${n()}::text::${ty}`, vals: [ser(v)] });
    return this;
  }
  eq(c: string, v: unknown) { return this.cmp(c, '=', v); }
  neq(c: string, v: unknown) { return this.cmp(c, '<>', v); }
  gt(c: string, v: unknown) { return this.cmp(c, '>', v); }
  gte(c: string, v: unknown) { return this.cmp(c, '>=', v); }
  lt(c: string, v: unknown) { return this.cmp(c, '<', v); }
  lte(c: string, v: unknown) { return this.cmp(c, '<=', v); }
  ilike(c: string, pattern: string) {
    ident(c);
    this.filters.push({ sql: (n) => `t.${c}::text ilike ${n()}::text`, vals: [pattern] });
    return this;
  }
  is(c: string, v: null | boolean) {
    ident(c);
    this.filters.push({ sql: () => `t.${c} is ${v === null ? 'null' : v ? 'true' : 'false'}`, vals: [] });
    return this;
  }
  in(c: string, arr: unknown[]) {
    const ty = this.type(ident(c));
    this.filters.push({ sql: (n) => `t.${c} = any(${n()}::text::${ty}[])`, vals: [pgArray(arr)] });
    return this;
  }
  not(c: string, op: string, v: string) {
    const ty = this.type(ident(c));
    if (op === 'in') {
      const arr = v.replace(/^\(|\)$/g, '').split(',').map((x) => x.trim()).filter(Boolean);
      this.filters.push({ sql: (n) => `not (t.${c} = any(${n()}::text::${ty}[]))`, vals: [pgArray(arr)] });
    } else if (op === 'is') {
      this.filters.push({ sql: () => `t.${c} is not null`, vals: [] });
    } else {
      this.filters.push({ sql: (n) => `not (t.${c} = ${n()}::text::${ty})`, vals: [ser(v)] });
    }
    return this;
  }
  order(c: string, o: { ascending?: boolean } = {}) { this.orders.push(`t.${ident(c)} ${o.ascending === false ? 'desc' : 'asc'} nulls last`); return this; }
  limit(n: number) { this.lim = Math.max(0, Math.floor(n)); return this; }
  range(from: number, to: number) { this.off = Math.max(0, Math.floor(from)); this.lim = Math.max(0, Math.floor(to) - this.off + 1); return this; }
  single() { this.mode = 'single'; return this; }
  maybeSingle() { this.mode = 'maybe'; return this; }

  private buildWhere(params: unknown[]) {
    const n = () => '$' + params.length;
    const parts = this.filters.map((f) => {
      let i = 0;
      return f.sql(() => { params.push(f.vals[i++]); return n(); });
    });
    return parts.length ? ' where ' + parts.join(' and ') : '';
  }

  private embeds(cols: string) {
    return splitTop(cols).filter((p) => p.includes('(')).map((p) => {
      const m = p.match(/^(?:([a-z_]+):)?([a-z_]+)(?:!([a-z_]+))?\((.*)\)$/);
      if (!m) throw new Error('Tushunarsiz select: ' + p);
      const [, alias, rel, , inner] = m;
      const r = RELS[this.table + '.' + rel];
      if (!r) throw new Error('Bog‘lanish topilmadi: ' + rel);
      const inCols = colList('c', inner);
      const name = ident(alias || rel);
      return r.many
        ? `(select coalesce(json_agg(e), '[]'::json) from (select ${inCols} from ${r.table} c where ${r.on} order by 1) e) as ${name}`
        : `(select row_to_json(e) from (select ${inCols} from ${r.table} c where ${r.on}) e) as ${name}`;
    });
  }

  private async exec(): Promise<Result<T>> {
    try {
      const params: unknown[] = [];
      let sql = '';
      const t = this.table;
      if (this.op === 'select') {
        const sel = [colList('t', this.cols), ...this.embeds(this.cols)].join(', ');
        sql = `select ${sel} from ${t} t${this.buildWhere(params)}`;
        if (this.orders.length) sql += ' order by ' + this.orders.join(', ');
        if (this.lim !== null) sql += ' limit ' + this.lim;
        if (this.off) sql += ' offset ' + this.off;
      } else if (this.op === 'insert' || this.op === 'upsert') {
        const rows = Array.isArray(this.payload) ? this.payload : [this.payload as Row];
        const keys = Array.from(new Set(rows.flatMap((r) => Object.keys(r)))).map(ident);
        const values = rows.map((r) => '(' + keys.map((k) => { params.push(ser(r[k])); return `$${params.length}::text::${this.type(k)}`; }).join(', ') + ')');
        sql = `insert into ${t} as t (${keys.join(', ')}) values ${values.join(', ')}`;
        if (this.op === 'upsert') {
          const target = (this.upsertOpts.onConflict || PK[t] || 'id').split(',').map((x) => ident(x.trim()));
          const upd = keys.filter((k) => !target.includes(k));
          sql += ` on conflict (${target.join(', ')}) ` + (this.upsertOpts.ignoreDuplicates || !upd.length ? 'do nothing' : 'do update set ' + upd.map((k) => `${k} = excluded.${k}`).join(', '));
        }
        if (this.returning) sql += ' returning ' + colList('t', this.returning);
      } else if (this.op === 'update') {
        const p = this.payload as Row;
        const sets = Object.keys(p).map((k) => { ident(k); params.push(ser(p[k])); return `${k} = $${params.length}::text::${this.type(k)}`; });
        sql = `update ${t} as t set ${sets.join(', ')}${this.buildWhere(params)}`;
        if (this.returning) sql += ' returning ' + colList('t', this.returning);
      } else {
        sql = `delete from ${t} as t${this.buildWhere(params)}`;
        if (this.returning) sql += ' returning ' + colList('t', this.returning);
      }
      const res = await run(sql, params);
      if (this.op !== 'select') emitChange();
      let data: unknown = this.op === 'select' || this.returning ? res.rows : null;
      if (this.mode !== 'many') {
        const rows = (data as Row[]) || [];
        if (this.mode === 'single' && rows.length !== 1) return { data: null, error: { message: 'JSON object requested, multiple (or no) rows returned', code: 'PGRST116' } };
        data = rows[0] ?? null;
      }
      return { data: data as T, error: null };
    } catch (e) {
      return { data: null, error: pgErr(e) };
    }
  }

  then<A = Result<T>, B = never>(ok?: ((v: Result<T>) => A | PromiseLike<A>) | null, bad?: ((r: unknown) => B | PromiseLike<B>) | null) {
    return this.exec().then(ok, bad);
  }
}

// ------------------------------------------------------------------ auth
type AuthCb = (event: string, s: typeof session) => void;
const authCbs = new Set<AuthCb>();
function setSession(s: typeof session, event: string) {
  session = s;
  try { if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s)); else localStorage.removeItem(SESSION_KEY); } catch { /* */ }
  authCbs.forEach((cb) => setTimeout(() => cb(event, s), 0));
}

const auth = {
  /** Sinov sahifasi: admin parolini birinchi kirgan odam o'zi qo'yadi (bir marta) */
  demoAdmin: {
    async hasPassword(email: string) { return (await run<{ h: boolean }>(`select password_hash is not null as h from auth.users where email = $1`, [email], true)).rows[0]?.h ?? true; },
    async setPassword(email: string, p: string) { await run(`update auth.users set password_hash = $1 where email = $2 and password_hash is null`, [await sha256(p), email], true); },
    async reset() { await resetLocalDb(); location.hash = ''; location.reload(); },
  },
  async getSession() { return { data: { session }, error: null }; },
  onAuthStateChange(cb: AuthCb) {
    authCbs.add(cb);
    return { data: { subscription: { unsubscribe: () => authCbs.delete(cb) } } };
  },
  async signInWithPassword({ email, password }: { email: string; password: string }) {
    try {
      const h = await sha256(password);
      const r = await run<{ id: string; email: string; password_hash: string }>(`select id, email, password_hash from auth.users where lower(email) = lower($1)`, [email], true);
      const u = r.rows[0];
      if (!u || u.password_hash !== h) return { data: { session: null, user: null }, error: { message: 'Invalid login credentials' } };
      const s = { access_token: 'local', user: { id: u.id, email: u.email } };
      setSession(s, 'SIGNED_IN');
      return { data: { session: s, user: s.user }, error: null };
    } catch (e) { return { data: { session: null, user: null }, error: pgErr(e) }; }
  },
  async signUp({ email, password, options }: { email: string; password: string; options?: { data?: Row } }) {
    try {
      if (password.length < 6) return { data: { session: null, user: null }, error: { message: 'Password should be at least 6 characters' } };
      const ex = await run(`select 1 from auth.users where lower(email) = lower($1)`, [email], true);
      if (ex.rows.length) return { data: { session: null, user: null }, error: { message: 'User already registered' } };
      const h = await sha256(password);
      const r = await run<{ id: string }>(`insert into auth.users (email, raw_user_meta_data, password_hash) values ($1, $2::text::jsonb, $3) returning id`,
        [email.trim(), JSON.stringify(options?.data || {}), h], true);
      const s = { access_token: 'local', user: { id: r.rows[0].id, email: email.trim() } };
      setSession(s, 'SIGNED_IN');
      return { data: { session: s, user: s.user }, error: null };
    } catch (e) { return { data: { session: null, user: null }, error: pgErr(e) }; }
  },
  async signOut() { setSession(null, 'SIGNED_OUT'); return { error: null }; },
  async updateUser({ password }: { password?: string }) {
    if (!session) return { data: null, error: { message: 'Avval tizimga kiring' } };
    if (password) await run(`update auth.users set password_hash = $1 where id = $2::text::uuid`, [await sha256(password), session.user.id], true);
    return { data: { user: session.user }, error: null };
  },
  async resetPasswordForEmail() {
    return { data: null, error: { message: 'Bu sinov sahifasi: email yuborilmaydi. Haqiqiy saytda parolni tiklash havolasi emailga boradi' } };
  },
};

// ------------------------------------------------------------------ storage (rasmlar brauzerda data: URL sifatida saqlanadi)
const files = new Map<string, string>();
const storage = {
  from(_bucket: string) {
    return {
      async upload(path: string, file: File) {
        const url = await new Promise<string>((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(file); });
        files.set(path, url);
        return { data: { path }, error: null };
      },
      getPublicUrl(path: string) { return { data: { publicUrl: files.get(path) || '' } }; },
      async remove(paths: string[]) { paths.forEach((x) => files.delete(x)); return { data: paths, error: null }; },
      async createSignedUrl(path: string) {
        const u = files.get(path);
        return u ? { data: { signedUrl: u }, error: null } : { data: null, error: { message: 'Fayl topilmadi' } };
      },
    };
  },
};

// ------------------------------------------------------------------ rpc
async function rpc(name: string, args: Row = {}): Promise<Result> {
  try {
    const meta = fnArgs.get(ident(name));
    if (!meta) return { data: null, error: { message: 'Funksiya topilmadi: ' + name } };
    const params: unknown[] = [];
    const parts = Object.keys(args).map((k) => {
      const i = meta.names.indexOf(k);
      params.push(ser(args[k]));
      return `${ident(k)} => $${params.length}::text::${i >= 0 ? meta.types[i] : 'text'}`;
    });
    const res = await run<{ r: unknown }>(`select ${name}(${parts.join(', ')}) as r`, params);
    if (!['track_order', 'find_order', 'check_promo', 'store_stats', 'admin_stats', 'order_counts', 'store_today', 'store_customers', 'home_stores', 'home_products', 'couriers_wanted', 'my_courier_application', 'invite_info'].includes(name)) emitChange();
    const r = res.rows[0]?.r;
    return { data: r === '' ? null : (r as unknown), error: null };
  } catch (e) {
    return { data: null, error: pgErr(e) };
  }
}

// ------------------------------------------------------------------ public API (supabase-js bilan bir xil)
export const supabase = {
  from: (t: string) => new Query(t),
  rpc,
  auth,
  storage,
  channel: (name: string) => new LocalChannel(name),
  removeChannel: (ch: LocalChannel) => { channels.delete(ch); return Promise.resolve('ok'); },
};

export const supabaseConfigured = true;

export function errText(e: unknown): string {
  if (!e) return 'Noma’lum xato';
  if (typeof e === 'string') return e;
  const m = (e as { message?: string }).message || '';
  if (m.includes('Invalid login credentials')) return 'Email yoki parol noto‘g‘ri';
  if (m.includes('User already registered')) return 'Bu email bilan allaqachon ro‘yxatdan o‘tilgan';
  if (m.includes('Password should be')) return 'Parol kamida 6 ta belgidan iborat bo‘lsin';
  if (m.includes('row-level security') || m.includes('permission denied')) return 'Bu amalga ruxsat yo‘q';
  return m || 'Xato yuz berdi';
}

export function currentUserId() { return session?.user.id || null; }
