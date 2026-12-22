// =====================================================================
// YETKAZ — kafe egasiga kunlik hisobot (Telegram)
// Deploy:  supabase functions deploy daily-report --no-verify-jwt
// Secret:  CRON_SECRET, TELEGRAM_BOT_TOKEN, SITE_URL (plan-reminders bilan bir xil — yangisi kerak emas)
// Har kech 23:50 da (Toshkent) Supabase Cron chaqiradi — README 16-bo'lim.
// Qo'lda sinash: body {"day":"2026-12-22"} — o'sha kun uchun (har kafega kuniga bitta xabar).
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { timingSafeEqual } from 'node:crypto';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Row = {
  store_id: string; store_name: string; delivered: number; cancelled: number; in_progress: number;
  sales: number; prev_sales: number; top_name: string | null; top_qty: number | null; chats: (number | string)[] | null;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function sameSecret(given: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(CRON_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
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
    `\n<i>Savdo — yetkazilgan buyurtmalardagi taomlar (chegirmadan keyin), yetkazish va xizmat haqisiz.</i>` +
    (SITE_URL ? `\nBatafsil: ${SITE_URL}/seller/` : '');
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!CRON_SECRET || !sameSecret(req.headers.get('x-cron-secret') ?? '')) return json({ error: 'Ruxsat yo‘q' }, 401);
  if (!BOT_TOKEN) return json({ error: 'TELEGRAM_BOT_TOKEN qo‘yilmagan' }, 503);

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
  let sent = 0;
  for (const r of rows) {
    const text = reportText(r, day);
    for (const chat of r.chats || []) {
      try {
        const res = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }),
        });
        if (res.ok) sent++;
      } catch { /* */ }
    }
    // Bir kunga bitta urinish: bot bloklangan bo'lsa ham qayta-qayta yuborilmaydi
    await db.rpc('mark_daily_report', { p_store: r.store_id, p_day: day });
  }
  return json({ day, stores: rows.length, sent });
});
