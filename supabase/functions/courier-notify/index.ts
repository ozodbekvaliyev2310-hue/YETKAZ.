// =====================================================================
// YETKAZ — kuryerlarga "yangi tayyor buyurtma" Telegram xabari
// Deploy:  supabase functions deploy courier-notify --no-verify-jwt
// Secret:  CRON_SECRET, TELEGRAM_BOT_TOKEN, SITE_URL (plan-reminders bilan bir xil)
// Chaqiradi: bazadagi orders_notify_courier trigger (buyurtma "Tayyor" bo'lib, kuryer olmaganda).
// Xabar shu hududdagi, Telegramni ulagan barcha kuryerlarga ketadi. Birinchi "Qabul qilish"ni bosgan oladi.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { timingSafeEqual } from 'node:crypto';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Payload = {
  id: number; status: string; courier_id: string | null; store_name: string; district: string | null; mfy: string | null;
  total: number; payment_method: string; payment_status: string; chats: (number | string)[] | null;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function sameSecret(given: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(CRON_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const som = (n: number) => new Intl.NumberFormat('ru-RU').format(n).replace(/\u00a0/g, ' ') + ' so‘m';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!CRON_SECRET || !sameSecret(req.headers.get('x-cron-secret') ?? '')) return json({ error: 'Ruxsat yo‘q' }, 401);
  if (!BOT_TOKEN) return json({ error: 'TELEGRAM_BOT_TOKEN qo‘yilmagan' }, 503);

  let orderId = 0;
  try { orderId = Number((await req.json())?.order_id); } catch { /* */ }
  if (!Number.isInteger(orderId) || orderId <= 0) return json({ error: 'order_id kerak' }, 400);

  const { data, error } = await db.rpc('courier_notify_payload', { p_order: orderId });
  if (error) return json({ error: 'Bazadan o‘qib bo‘lmadi' }, 500);
  const o = ((data as Payload[]) || [])[0];
  // Allaqachon olingan yoki holati o'zgargan bo'lsa — xabar kerak emas
  if (!o || o.status !== 'TAYYOR' || o.courier_id) return json({ sent: 0, skipped: true });

  const cash = o.payment_method === 'CASH' && o.payment_status !== 'PAID';
  const text =
    `🛵 <b>Yangi buyurtma #${o.id}</b>\n\n` +
    `Olish: ${esc(o.store_name)}\n` +
    `Yetkazish: ${esc([o.district, o.mfy].filter(Boolean).join(', ') || '—')}\n` +
    (cash ? `Naqd olinadi: <b>${som(o.total)}</b>\n` : `To‘langan — pul olinmaydi\n`) +
    `\nBirinchi qabul qilgan oladi.` + (SITE_URL ? `\n${SITE_URL}/courier/` : '');

  let sent = 0;
  for (const chat of o.chats || []) {
    try {
      const r = await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/sendMessage`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      });
      if (r.ok) sent++;
    } catch { /* */ }
  }
  return json({ sent });
});
