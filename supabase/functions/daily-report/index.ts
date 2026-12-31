// =====================================================================
// YETKAZGO — do‘kon egasiga kunlik hisobot (Telegram)
// Deploy:  supabase functions deploy daily-report --no-verify-jwt
// Secret:  faqat TELEGRAM_BOT_TOKEN (maxfiy so'z notify_config.secret dan o'qiladi)
// Har kech 23:50 da (Toshkent) Supabase Cron chaqiradi — README 16-bo'lim.
// Qo'lda sinash: body {"day":"2026-12-22"} — o'sha kun uchun (har do‘konga kuniga bitta xabar).
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { esc, long, sender } from '../_shared/tg.ts';
import { timingSafeEqual } from 'node:crypto';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://yetkazgo.com').replace(/\/$/, '');

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Row = {
  store_id: string; store_name: string; delivered: number; cancelled: number; in_progress: number;
  sales: number; prev_sales: number; top_name: string | null; top_qty: number | null; chats: (number | string)[] | null;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

async function allowed(given: string): Promise<boolean> {
  const { data } = await db.from('notify_config').select('secret').eq('id', 1).maybeSingle();
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode((data as { secret?: string } | null)?.secret ?? '');
  return b.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

const num = (n: number) => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const som = (n: number) => num(n) + ' so‘m';
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];

/** Toshkent (UTC+5, yozgi vaqt yo'q) bo'yicha bugungi sana: YYYY-MM-DD */
function tashkentToday(): string {
  return new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
}
const dayLabel = (d: string) => `${Number(d.slice(8, 10))}-${MONTHS[Number(d.slice(5, 7)) - 1]}`;

export function reportText(r: Row, day: string): string {
  const avg = r.delivered ? r.sales / r.delivered : 0;
  let trend = '';
  if (r.prev_sales > 0) {
    const pct = Math.round(((r.sales - r.prev_sales) / r.prev_sales) * 100);
    trend = pct > 0 ? `📈 Kechagidan +${pct}%` : pct < 0 ? `📉 Kechagidan ${pct}%` : 'Kechagidek';
  } else if (r.sales > 0) {
    trend = 'Kecha savdo bo‘lmagan';
  }
  return `📊 <b>${esc(r.store_name)}</b> — ${dayLabel(day)} hisoboti\n\n` +
    `✅ Yetkazildi: <b>${r.delivered} ta</b>` + (r.cancelled ? ` • ❌ bekor/rad: ${r.cancelled} ta` : '') + '\n' +
    (r.in_progress ? `⏳ Hali yakunlanmagan: ${r.in_progress} ta\n` : '') +
    `💰 Savdo: <b>${som(r.sales)}</b>\n` +
    (r.delivered ? `🧾 O‘rtacha chek: ${som(avg)}\n` : '') +
    (trend ? trend + '\n' : '') +
    (r.top_name ? `🏆 Eng ko‘p sotilgan: ${esc(r.top_name)} — ${r.top_qty} ta\n` : '') +
    `\n<i>Savdo — yetkazilgan buyurtmalardagi mahsulotlar puli (chegirmadan keyin), yetkazish puli qo‘shilmagan.</i>` +
    `\nBatafsil: ${SITE_URL}/seller/`;
}

const post = sender(db);

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!(await allowed(req.headers.get('x-cron-secret') ?? ''))) return json({ error: 'Ruxsat yo‘q' }, 401);
  if (!BOT_TOKEN) return json({ sent: 0, skipped: 'TELEGRAM_BOT_TOKEN hali qo‘yilmagan' });

  let day = tashkentToday();
  try {
    const b = await req.json();
    if (b?.day !== undefined) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.day)) || Number.isNaN(Date.parse(String(b.day)))) return json({ error: 'day: YYYY-MM-DD' }, 400);
      day = String(b.day);
    }
  } catch { /* bo'sh body — bugun */ }

  const { data, error } = await db.rpc('daily_report_payload', { p_day: day });
  if (error) return json({ error: 'Bazadan o‘qib bo‘lmadi' }, 500);
  const rows = (data as Row[]) || [];
  // 10 tadan navbat bilan: minglab do'konda ham ulguradi. Telegram ololmagani navbatda qoladi va o'zi qayta ketadi
  return json(await long(async () => {
    let sent = 0, failed = 0, i = 0;
    await Promise.all(Array.from({ length: Math.min(10, rows.length) }, async () => {
      while (i < rows.length) {
        const r = rows[i++], text = reportText(r, day);
        let got = 0, down = 0;
        for (const chat of r.chats || []) {
          const s = await post.send(chat, { text, parse_mode: 'HTML', disable_web_page_preview: true });
          if (s.ok) { sent++; got++; } else if (s.queued) got++; else if (s.status === 0 || s.status === 429 || s.status >= 500) down++;
        }
        // Telegram ham, navbat ham ishlamagan bo'lsa "yuborildi" deb belgilanmaydi. Boshqa holatda bir kunga bitta hisobot
        if (got || !down) await db.rpc('mark_daily_report', { p_store: r.store_id, p_day: day }); else failed++;
      }
    }));
    return { day, stores: rows.length, sent, failed };
  }));
});
