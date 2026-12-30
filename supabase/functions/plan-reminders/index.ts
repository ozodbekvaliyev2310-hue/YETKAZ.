// =====================================================================
// YETKAZGO — obuna tugashidan 1 kun oldin eslatma (Telegram)
// Deploy:  supabase functions deploy plan-reminders --no-verify-jwt
// Secret:  supabase secrets set CRON_SECRET=<o'zingiz o'ylab topgan uzun maxfiy so'z>
//          (TELEGRAM_BOT_TOKEN va SITE_URL telegram-auth uchun allaqachon qo'yilgan)
// Har 10 daqiqada Supabase Cron chaqiradi (README, 12-bo'lim).
// Ishlash tartibi:
//   1) Tarifi 24 soat ichida tugaydigan va shu muddat uchun hali eslatilmagan do‘konlarni oladi.
//   2) Do‘kon egasi va xodimlariga (Telegramni ulaganlarga) xabar yuboradi:
//      "Obunani uzaytiring — tarif ertaga soat 20:21 da tugaydi".
//   3) Super Adminlarga qisqa ro'yxat yuboradi.
//   4) Do‘konni "eslatildi" deb belgilaydi — bir muddat uchun bitta xabar (muddat uzaytirilsa, keyingisida yana eslatadi).
// Saytdagi ogohlantirish (panel tepasida qizil yozuv) bundan qat'i nazar har doim chiqadi.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { timingSafeEqual } from 'node:crypto';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');
const SUPPORT = '@ozodbekvaliyevv';
const TZ = 'Asia/Tashkent';

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Due = { store_id: string; store_name: string; plan_name: string; paid_until: string; chats: (number | string)[] | null };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function sameSecret(given: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(CRON_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Toshkent vaqti bo'yicha: "bugun soat 20:21" / "ertaga soat 20:21" / "22-dekabr soat 20:21" */
function whenText(iso: string): string {
  const d = new Date(iso);
  const day = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(x);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  const now = new Date();
  const tomorrow = new Date(now.getTime() + 864e5);
  if (day(d) === day(now)) return 'bugun soat ' + time;
  if (day(d) === day(tomorrow)) return 'ertaga soat ' + time;
  const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
  const [, m, dd] = day(d).split('-').map(Number);
  return `${dd}-${months[m - 1]} soat ${time}`;
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function send(chat: number | string, text: string): Promise<boolean> {
  try {
    const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }),
    });
    return r.ok;
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!CRON_SECRET || !sameSecret(req.headers.get('x-cron-secret') ?? '')) return json({ error: 'Ruxsat yo‘q' }, 401);
  if (!BOT_TOKEN) return json({ error: 'TELEGRAM_BOT_TOKEN qo‘yilmagan' }, 503);

  const { data, error } = await db.rpc('due_plan_reminders');
  if (error) return json({ error: 'Bazadan o‘qib bo‘lmadi' }, 500);
  const due = (data as Due[]) || [];
  if (!due.length) return json({ stores: 0, sent: 0 });

  let sent = 0;
  const adminLines: string[] = [];
  for (const s of due) {
    const when = whenText(s.paid_until);
    const text =
      `⏰ <b>Obunani uzaytiring</b>\n\n` +
      `«${esc(s.store_name)}» — ${esc(s.plan_name)} tarifi <b>${when}</b> da tugaydi.\n` +
      `Muddat tugasa, do‘kon mijozlarga ko‘rinmay qoladi.\n\n` +
      `To‘lov va savollar: ${SUPPORT}` +
      (SITE_URL ? `\nPanel: ${SITE_URL}/seller/` : '');
    for (const chat of s.chats || []) if (await send(chat, text)) sent++;
    adminLines.push(`• ${esc(s.store_name)} — ${when}`);
    // Xabar ketmagan bo'lsa ham belgilaymiz: har 10 daqiqada qayta-qayta yuborilmasin
    await db.rpc('mark_plan_reminded', { p_store: s.store_id, p_until: s.paid_until });
  }

  const { data: admins } = await db.rpc('admin_telegram_chats');
  for (const chat of (admins as (number | string)[] | null) || []) {
    if (await send(chat, `📋 <b>Obunasi tugayotgan do‘konlar</b>\n\n${adminLines.join('\n')}`)) sent++;
  }

  return json({ stores: due.length, sent });
});
