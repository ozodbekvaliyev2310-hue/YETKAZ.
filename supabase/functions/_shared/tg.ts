/**
 * Telegramga yuborishning yagona yo'li (070). Qoidasi bitta: xabar yo'qolmaydi, ikkitalashmaydi va begonaga bormaydi.
 *  - butun bot sekundiga ko'pi bilan 25 ta yuboradi (Telegram chegarasi 30): navbat bazada, hamma nusxa uchun bitta;
 *  - "sekinlash" (429), 5xx yoki aloqa uzilsa: bir marta darrov, keyin navbat (tg_outbox) orqali qayta;
 *  - odam botni bloklagan bo'lsa (403): ulanishi uziladi va xodim bo'lsa do'kon egasiga aytiladi.
 */
// deno-lint-ignore-file no-explicit-any
const TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const GAP = Number(Deno.env.get('TG_GAP_MS') ?? 40);
const WAIT = Number(Deno.env.get('TG_TIMEOUT_MS') ?? 8000);
const pause = (ms: number) => new Promise((z) => setTimeout(z, ms));
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

let slot = 0, held = 0; // held — Telegram "to'xta" degan vaqtgacha hech narsa yuborilmaydi
let ask: ((hold: number) => Promise<number | null>) | null = null; // bazadagi umumiy navbat
/** Navbat: har yuborish oldingisidan 40 ms keyin. false — navbat juda uzun, xabar keyinga qoldirilsin */
async function turn(): Promise<boolean> {
  const w = ask ? await ask(0) : null;
  if (w !== null && w > 15000) return false;
  if (w !== null) { await pause(Math.max(w, held - Date.now(), 0)); if (held > Date.now()) await pause(held - Date.now() + Math.random() * 500); return true; }
  const t = Math.max(Date.now(), slot); slot = t + GAP; // baza javob bermasa: faqat shu nusxa ichida
  if (t > Date.now()) await pause(t - Date.now());
  return true;
}
export type Sent = { ok: boolean; status: number; id?: number; wait: number; result?: any; why?: string };
/** Bitta chaqiruv. status 0 — Telegram javob bermadi */
export async function call(method: string, body: Record<string, unknown>): Promise<Sent> {
  if (!TOKEN) return { ok: false, status: 400, wait: 0 };
  if (/^send/.test(method) && !(await turn())) return { ok: false, status: 429, wait: 5 };
  try {
    const r = await fetch(`https://api.telegram.org/bot${TOKEN}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(WAIT) });
    const d = await r.json().catch(() => null);
    if (r.status === 429) held = Math.max(held, Date.now() + Math.min(5, Number(d?.parameters?.retry_after) || 1) * 1000);
    if (r.status === 429 && ask) await ask(Math.min(5, Number(d?.parameters?.retry_after) || 1)); // hamma nusxa bir oz to'xtaydi (bitta chat sabab bo'lsa ham boshqalar uzoq kutmaydi)
    return { ok: r.ok && d?.ok !== false, status: r.status, id: d?.result?.message_id, wait: Number(d?.parameters?.retry_after) || 0, result: d?.result, why: d?.description };
  } catch { return { ok: false, status: 0, wait: 0 }; }
}
const later = (s: Sent) => s.status === 0 || s.status === 429 || s.status >= 500;

/** Uzoq ish: baza javobni 20 soniya kutadi, ish esa oxirigacha boradi */
export async function long<T>(f: () => Promise<T>): Promise<T | { running: true }> {
  const p = f(), rt = (globalThis as any).EdgeRuntime;
  if (!rt?.waitUntil) return await p;
  rt.waitUntil(p.catch(() => undefined));
  return await Promise.race([p, pause(20000).then(() => ({ running: true as const }))]);
}

type Db = { rpc: (f: string, b?: any) => PromiseLike<{ data: any; error: any }>; from: (t: string) => any };
export type State = { store: string; slug: string; status: string; egasi: number; sotuvchi: number; kuryer: number };
export type News = { kind: 'sotuvchi' | 'kuryer'; name: string | null; state: State; chats: number[] };
const WHO = { sotuvchi: 'Sotuvchi', kuryer: 'Kuryer' }, YOUR = { sotuvchi: 'Sotuvchingiz', kuryer: 'Kuryeringiz' };
/** Jamoa qatori: kim ulangan, kim ulanmagan */
export function teamLine(s: State): string {
  const miss = (['sotuvchi', 'kuryer'] as const).filter((k) => !s[k]);
  return (['sotuvchi', 'kuryer'] as const).map((k) => `${s[k] ? '✅' : '❌'} ${WHO[k]}: ${s[k] ? 'ulangan' + (s[k] > 1 ? ` (${s[k]} ta telefon)` : '') : 'ulanmagan'}`).join('\n') +
    (miss.length ? '' : '\n\n🎉 Jamoa to‘liq ulangan. Har yangi zakaz hammaga boradi.');
}

export function sender(db: Db) {
  ask = async (hold) => { const { data, error } = await db.rpc('tg_turn', { p_hold: hold }); return error || typeof data !== 'number' ? null : data; };
  /** Xabarni yuborish. queue — Telegram hozir ololmasa navbatga qo'yilsinmi; order/need — zakaz shu holatda qolsagina keyin yuboriladi */
  async function send(chat: number | string, body: Record<string, unknown>, opt: { queue?: boolean; order?: number; need?: string | null } = {}): Promise<Sent & { queued?: boolean }> {
    const { ring: _, ...clean } = body;
    let r = await call('sendMessage', { chat_id: chat, ...clean });
    if (later(r) && r.wait <= 2) { await pause((r.wait || 1) * 1000); r = await call('sendMessage', { chat_id: chat, ...clean }); }
    if (r.status === 403) await lost(chat);
    if (!later(r) || opt.queue === false) return r;
    const { error } = await db.from('tg_outbox').insert({ chat_id: Number(chat), body, order_id: opt.order ?? null, need: opt.need ?? null, try_at: new Date(Date.now() + Math.max(3, r.wait) * 1000).toISOString() });
    return { ...r, queued: !error };
  }
  /** Xodim ulandi yoki uzildi → do'kon egasiga */
  async function tellOwner(n: News, on: boolean) {
    if (!n?.chats?.length) return;
    const text = `${on ? '✅' : '⚠️'} <b>${YOUR[n.kind]} ${on ? 'botga ulandi' : 'botdan uzildi'}</b>\n${esc(n.state.store)}\n\n` +
      (on ? 'Endi har yangi zakaz uning Telegramiga ham boradi.\n\n' : 'Unga endi zakaz xabari bormaydi. O‘z panelida “Telegramni ulash”ni qayta bossin.\n\n') + teamLine(n.state);
    await Promise.all(n.chats.map((c) => send(c, { text, parse_mode: 'HTML' })));
  }
  /** Botni blokladi yoki /stop bosdi. null — bazaga yozib bo'lmadi */
  async function lost(chat: number | string): Promise<number | null> {
    const { data, error } = await db.rpc('bot_lost', { p_chat: Number(chat) });
    if (error) return null;
    for (const n of (data?.news as News[]) || []) await tellOwner(n, false);
    return Number(data?.n) || 0;
  }
  /** Navbatda qolganlarni yuborish: bazadagi soat har 15 soniyada chaqiradi */
  async function outbox(): Promise<{ sent: number; left: number }> {
    if ((await db.rpc('bot_lease', { p_name: 'outbox', p_sec: 60 })).data !== true) return { sent: 0, left: 0 };
    let sent = 0, left = 0;
    const end = Date.now() + 40000;
    try {
      while (Date.now() < end) {
        const { data } = await db.rpc('outbox_take', { p_limit: 50 });
        const list = (data as { id: number; chat_id: number; body: Record<string, unknown>; order_id: number | null; need: string | null }[]) || [];
        if (!list.length) break;
        const one = async (m: typeof list[number]) => {
          const { ring, ...body } = m.body;
          let r = await call('sendMessage', { chat_id: m.chat_id, ...body });
          for (let k = 0; k < 3 && r.status === 429 && Date.now() < end; k++) r = await call('sendMessage', { chat_id: m.chat_id, ...body });
          if (later(r)) { left++; return; } // vaqti bazada surilgan, keyingi safar
          await db.from('tg_outbox').delete().eq('id', m.id);
          if (r.status === 403) await lost(m.chat_id);
          if (r.ok) sent++;
          // jiringlash xabari bo'lsa: zakaz qabul qilingach o'chirish uchun eslab qolinadi
          if (r.ok && r.id && m.order_id && ring) await db.from('tg_rings').upsert({ order_id: m.order_id, chat_id: m.chat_id, message_id: r.id, created_at: new Date().toISOString() });
        };
        let i = 0;
        await Promise.all(Array.from({ length: Math.min(8, list.length) }, async () => { while (i < list.length) await one(list[i++]); }));
      }
    } finally { await db.rpc('bot_lease', { p_name: 'outbox', p_sec: 0 }); }
    return { sent, left };
  }
  return { send, lost, tellOwner, outbox };
}
