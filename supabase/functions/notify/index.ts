// =====================================================================
// YETKAZ — buyurtma bildirishnomalari (Telegram)
// Deploy:  supabase functions deploy notify --no-verify-jwt
// Secret:  CRON_SECRET, TELEGRAM_BOT_TOKEN, SITE_URL (plan-reminders bilan bir xil)
// Chaqiradi: bazadagi orders_notify_event trigger (pg_net):
//   { event: 'new',   order_id } — yangi buyurtma kafega keldi → kafe egasi va xodimlariga
//   { event: 'ready', order_id } — buyurtma tayyor, kuryer olmagan → shu hududdagi kuryerlarga
//   { event: 'customer', order_id, status } — holat o'zgardi → Telegram ulagan mijozga (007_mijoz_telegram.sql)
// Xabar faqat "Telegramni ulash"ni bosganlarga ketadi.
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
  address: string | null; total: number; payment_method: string; payment_status: string; items: string | null;
  chats: (number | string)[] | null; token?: string | null; courier_name?: string | null; courier_phone?: string | null;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function sameSecret(given: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(CRON_SECRET);
  return a.length === b.length && timingSafeEqual(a, b);
}

const no = (id: number) => '#' + String(id).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const som = (n: number) => new Intl.NumberFormat('ru-RU').format(n).replace(/\u00a0/g, ' ') + ' so‘m';
const PAY: Record<string, string> = { CASH: 'Naqd', TRANSFER: 'Kafe kartasiga o‘tkazma', CLICK: 'Click', PAYME: 'Payme' };

function newOrderText(o: Payload): string {
  return `🔔 <b>Yangi buyurtma ${no(o.id)}</b>\n\n` +
    (o.items ? `${esc(o.items).slice(0, 600)}\n` : '') +
    `Jami: <b>${som(o.total)}</b> • ${PAY[o.payment_method] || o.payment_method}\n` +
    `Manzil: ${esc([o.district, o.mfy, o.address].filter(Boolean).join(', ') || '—')}\n` +
    `\nTasdiqlang — mijoz kutyapti.` + (SITE_URL ? `\n${SITE_URL}/seller/` : '');
}

function readyText(o: Payload): string {
  const cash = o.payment_method === 'CASH' && o.payment_status !== 'PAID';
  return `🛵 <b>Yangi buyurtma ${no(o.id)}</b>\n\n` +
    `Olish: ${esc(o.store_name)}\n` +
    `Yetkazish: ${esc([o.district, o.mfy].filter(Boolean).join(', ') || '—')}\n` +
    (cash ? `Naqd olinadi: <b>${som(o.total)}</b>\n` : `To‘langan — pul olinmaydi\n`) +
    `\nBirinchi qabul qilgan oladi.` + (SITE_URL ? `\n${SITE_URL}/courier/` : '');
}

/** Mijozga: holatga qarab qisqa va aniq xabar. Status — trigger yuborgan (o'sha paytdagi) holat. */
function customerText(o: Payload, status: string): string | null {
  const head = `<b>${no(o.id)}</b> • ${esc(o.store_name)}`;
  const link = SITE_URL && o.token ? `\n\nKuzatish: ${SITE_URL}/track/?t=${o.token}` : '';
  const cash = o.payment_method === 'CASH' && o.payment_status !== 'PAID';
  const paidOnline = o.payment_status === 'PAID' || o.payment_status === 'REFUND_NEEDED';
  switch (status) {
    case 'TASDIQLANDI':
      return `✅ Buyurtmangiz qabul qilindi\n${head}\n\nKafe tayyorlashni boshladi. Kuryer yo‘lga chiqqanda yana xabar beramiz.` + link;
    case 'ON_THE_WAY':
      return `🛵 Kuryer yo‘lda!\n${head}\n\n` +
        (o.courier_name ? `Kuryer: ${esc(o.courier_name)}${o.courier_phone ? ' • ' + esc(o.courier_phone) : ''}\n` : '') +
        (cash ? `Naqd tayyorlab qo‘ying: <b>${som(o.total)}</b>` : `To‘langan — kuryerga pul berilmaydi.`) + link;
    case 'YETKAZILDI':
      return `🎉 Buyurtma yetkazildi. Yoqimli ishtaha!\n${head}\n\nKafeni baholab qo‘ying — boshqalarga yordam beradi.` + link;
    case 'RAD_ETILDI':
      return `❌ Kafe buyurtmani qabul qila olmadi\n${head}\n\n` +
        (paidOnline ? 'To‘lagan pulingiz qaytariladi.' : 'Boshqa kafedan buyurtma berib ko‘ring.') + link;
    case 'BEKOR':
      return `⚠️ Buyurtma bekor qilindi\n${head}` + (paidOnline ? '\n\nTo‘lagan pulingiz qaytariladi.' : '') + link;
    default:
      return null;
  }
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!CRON_SECRET || !sameSecret(req.headers.get('x-cron-secret') ?? '')) return json({ error: 'Ruxsat yo‘q' }, 401);
  if (!BOT_TOKEN) return json({ error: 'TELEGRAM_BOT_TOKEN qo‘yilmagan' }, 503);

  let orderId = 0; let event = ''; let status = '';
  try { const b = await req.json(); orderId = Number(b?.order_id); event = String(b?.event || 'ready'); status = String(b?.status || ''); } catch { /* */ }
  if (!Number.isInteger(orderId) || orderId <= 0) return json({ error: 'order_id kerak' }, 400);
  if (event !== 'new' && event !== 'ready' && event !== 'customer') return json({ error: 'event: new, ready yoki customer' }, 400);

  const { data, error } = await db.rpc('order_notify_payload', { p_order: orderId, p_event: event });
  if (error) return json({ error: 'Bazadan o‘qib bo‘lmadi' }, 500);
  const o = ((data as Payload[]) || [])[0];
  if (!o) return json({ sent: 0, skipped: true });
  // Holat o'zgargan yoki kuryer allaqachon olgan bo'lsa — xabar kerak emas
  if (event === 'ready' && (o.status !== 'TAYYOR' || o.courier_id)) return json({ sent: 0, skipped: true });
  if (event === 'new' && o.status !== 'YANGI') return json({ sent: 0, skipped: true });

  const text = event === 'new' ? newOrderText(o) : event === 'ready' ? readyText(o) : customerText(o, status || o.status);
  if (!text) return json({ sent: 0, skipped: true });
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
