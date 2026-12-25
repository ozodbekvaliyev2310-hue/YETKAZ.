// =====================================================================
// YETKAZ — arizani Telegramdan bir bosishda tasdiqlash
// Deploy:  supabase functions deploy admin-bot --no-verify-jwt
// Secret:  TELEGRAM_BOT_TOKEN, CRON_SECRET, SITE_URL (notify bilan bir xil — yangi secret kerak emas)
//
// Uch xil so'rov keladi:
//   1) Bazadan (005_admin_bot.sql trigger, sarlavha x-cron-secret):
//        { event: 'new_app',  store_id } — yangi ariza → Super Admin(lar)ga tugmali xabar
//        { event: 'approved', store_id } — ariza tasdiqlandi → kafe egasiga "ishga tushdi"
//   2) Bir martalik sozlash (sarlavha x-cron-secret): { event: 'setup' } — Telegram webhook'ni shu funksiyaga ulaydi
//   3) Telegram'dan (webhook, sarlavha X-Telegram-Bot-Api-Secret-Token): tugma bosilishi va /start
//
// Xavfsizlik: tugmani faqat Telegram'i profilga ulangan Super Admin bosa oladi (bazada tekshiriladi);
// Telegram so'rovi CRON_SECRET dan hosil qilingan maxfiy token bilan tekshiriladi.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createHash, timingSafeEqual } from 'node:crypto';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') ?? '').replace(/\/$/, '');
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
// Telegram secret_token faqat A-Z a-z 0-9 _ - bo'lishi kerak — CRON_SECRET'dan hex qilib olinadi
const TG_SECRET = CRON_SECRET ? createHash('sha256').update('yetkaz-admin-bot:' + CRON_SECRET).digest('hex') : '';

const db = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type App = { app_no?: number | null; id: string; name: string; category: string; status: 'PENDING' | 'APPROVED' | 'BLOCKED'; plan_name: string; amount: number | null;
  is_trial: boolean; period_days: number | null; phone: string; owner_name: string; address: string;
  plan_paid_until: string | null; created_at: string; admin_chats: (number | string)[] | null; owner_chat: number | string | null;
};
type Btn = { text: string; callback_data?: string; url?: string };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function same(given: string, want: string): boolean {
  if (!want) return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const som = (n: number) => new Intl.NumberFormat('ru-RU').format(n).replace(/\u00a0/g, ' ') + ' so‘m';
const code = (a: App) => '#' + (a.app_no ?? a.id.replace(/-/g, '').slice(0, 6).toUpperCase());
const phone = (p: string) => { const d = p.replace(/\D/g, ''); return d.length === 12 ? `+${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : p; };
// Server ICU'sida o'zbekcha oy nomlari bo'lmasligi mumkin — sana qo'lda yoziladi (Toshkent UTC+5, yozgi vaqt yo'q)
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const tash = (iso: string) => new Date(new Date(iso).getTime() + 5 * 3600e3);
const day = (iso: string) => { const d = tash(iso); return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const when = (iso: string) => { const d = tash(iso); return `${day(iso)}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

async function tg(method: string, body: Record<string, unknown>): Promise<Response | null> {
  try {
    return await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
  } catch { return null; }
}

async function loadApp(storeId: string): Promise<App | null> {
  const { data, error } = await db.rpc('store_app_payload', { p_store: storeId });
  if (error) return null;
  const a = ((data as App[]) || [])[0] || null;
  if (a) a.app_no = (await db.from('stores').select('app_no').eq('id', storeId).maybeSingle()).data?.app_no ?? null; // 015
  return a;
}

function appText(a: App): string {
  const period = a.is_trial ? (a.period_days || 7) + ' kun' : '1 oy';
  return `🆕 <b>Yangi kafe arizasi ${code(a)}</b>\n\n` +
    `Kafe: <b>${esc(a.name)}</b> • ${esc(a.category)}\n` +
    `Tarif: ${esc(a.plan_name)}${a.amount !== null ? ' — <b>' + (a.is_trial && !a.amount ? 'bepul' : som(a.amount)) + '</b>' : ' — kelishiladi'}\n` +
    `Egasi: ${esc(a.owner_name || '—')} • ${esc(phone(a.phone))}\n` +
    `Manzil: ${esc(a.address || '—')}\n` +
    `Yuborilgan: ${when(a.created_at)}\n\n` +
    (a.is_trial && !a.amount ? '' : 'Chek kelgach ') + `<b>✅ Tasdiqlash</b>ni bosing — kafe shu zahoti ishga tushadi (+${period}).`;
}

const appKeyboard = (id: string): Btn[][] => [
  [{ text: '✅ Tasdiqlash', callback_data: 'ok:' + id }, { text: '❌ Rad etish', callback_data: 'no:' + id }],
  ...(SITE_URL ? [[{ text: 'Suratlar va hujjat — panelda', url: SITE_URL + '/admin/' }]] : []),
];
const confirmRejectKeyboard = (id: string): Btn[][] => [
  [{ text: 'Ha, rad etilsin', callback_data: 'nx:' + id }, { text: '↩ Orqaga', callback_data: 'bk:' + id }],
];

/** Yangi ariza → har bir Super Admin'ga tugmali xabar */
async function onNewApp(storeId: string) {
  const a = await loadApp(storeId);
  if (!a || a.status !== 'PENDING') return json({ sent: 0, skipped: true });
  let sent = 0;
  for (const chat of a.admin_chats || []) {
    const r = await tg('sendMessage', {
      chat_id: chat, text: appText(a), parse_mode: 'HTML', disable_web_page_preview: true,
      reply_markup: { inline_keyboard: appKeyboard(a.id) },
    });
    if (r?.ok) sent++;
  }
  return json({ sent });
}

/** Ariza tasdiqlandi (botdan yoki paneldan) → kafe egasiga xabar */
async function onApproved(storeId: string) {
  const a = await loadApp(storeId);
  if (!a || a.status !== 'APPROVED' || !a.owner_chat) return json({ sent: 0, skipped: true });
  const text = `🎉 <b>«${esc(a.name)}» ishga tushdi!</b>\n\n` +
    (a.is_trial && !a.amount ? '' : 'To‘lov qabul qilindi. ') + `Kafe mijozlarga ko‘rinmoqda.` + (a.plan_paid_until ? `\nTarif: ${esc(a.plan_name)} — ${day(a.plan_paid_until)} gacha.` : '') +
    `\n\nEndi panelda menyuni qo‘shing va QR kodni stolga qo‘ying.` + (SITE_URL ? `\n${SITE_URL}/seller/` : '');
  const r = await tg('sendMessage', { chat_id: a.owner_chat, text, parse_mode: 'HTML', disable_web_page_preview: true });
  return json({ sent: r?.ok ? 1 : 0 });
}

/** Webhook'ni shu funksiyaga ulash (bir marta) */
async function setup() {
  if (!SUPABASE_URL) return json({ error: 'SUPABASE_URL yo‘q' }, 500);
  const r = await tg('setWebhook', {
    url: SUPABASE_URL + '/functions/v1/admin-bot', secret_token: TG_SECRET,
    allowed_updates: ['callback_query', 'message'], drop_pending_updates: true,
  });
  const body = r ? await r.json().catch(() => null) : null;
  return json({ ok: !!body?.ok, telegram: body }, body?.ok ? 200 : 502);
}

type Update = {
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { chat: { id: number }; message_id: number; text?: string } };
  message?: { chat: { id: number; type: string }; text?: string };
};

async function onTelegram(u: Update) {
  // /start — foydalanuvchi botga yozdi (xabar olishga ruxsat beradi)
  if (u.message?.text?.startsWith('/start') && u.message.chat.type === 'private') {
    // Mijoz: "Telegramda xabar olish" → /start <buyurtma kaliti>
    const k = /^\/start ([0-9a-f]{32})$/.exec(u.message.text.trim())?.[1];
    if (k) {
      const { data } = await db.rpc('bot_link_order', { p_token: k.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5'), p_chat: u.message.chat.id });
      const o = data as { id: number; store: string; status: string; token: string } | null;
      const over = !!o && ['YETKAZILDI', 'BEKOR', 'RAD_ETILDI'].includes(o.status);
      await tg('sendMessage', {
        chat_id: u.message.chat.id, parse_mode: 'HTML', disable_web_page_preview: true,
        text: !o ? 'Buyurtma topilmadi. Saytdagi tugmani qayta bosing.'
          : over ? `Buyurtma <b>#${String(o.id).replace(/(\d{3})$/, ' $1')}</b> allaqachon yakunlangan.`
          : `✅ Buyurtma <b>#${String(o.id).replace(/(\d{3})$/, ' $1')}</b> • ${esc(o.store)}\n\nKafe qabul qilsa, kuryer yo‘lga chiqsa va yetkazilganda shu yerga xabar keladi.` + (SITE_URL ? `\n${SITE_URL}/track/?t=${o.token}` : ''),
      });
      return json({ ok: true });
    }
    await tg('sendMessage', {
      chat_id: u.message.chat.id, parse_mode: 'HTML',
      text: 'Assalomu alaykum! Bu <b>YETKAZ</b> boti. Buyurtma, ariza va tarif xabarlari shu yerga keladi.' +
        (SITE_URL ? `\nXabar olish uchun saytda “Telegramni ulash”ni bosing: ${SITE_URL}/profile/` : ''),
    });
    return json({ ok: true });
  }

  const q = u.callback_query;
  if (!q?.data || !q.message) return json({ ok: true });
  const [act, id] = q.data.split(':');
  if (!UUID.test(id || '')) { await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Noto‘g‘ri tugma' }); return json({ ok: true }); }
  const chat = q.message.chat.id, mid = q.message.message_id;
  const original = esc(q.message.text || '');

  // Rad etish ikki bosqichli — tasodifan bosilmasin
  if (act === 'no') {
    await tg('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: confirmRejectKeyboard(id) } });
    await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Rostdan rad etilsinmi?' });
    return json({ ok: true });
  }
  if (act === 'bk') {
    await tg('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: appKeyboard(id) } });
    await tg('answerCallbackQuery', { callback_query_id: q.id });
    return json({ ok: true });
  }
  if (act !== 'ok' && act !== 'nx') { await tg('answerCallbackQuery', { callback_query_id: q.id }); return json({ ok: true }); }

  const { data, error } = await db.rpc('bot_set_store_status', { p_admin_tg: q.from.id, p_store: id, p_action: act === 'ok' ? 'approve' : 'reject' });
  if (error) {
    // masalan: sinov tarifidan foydalanilgan — panelda tarifni o'zgartirish kerak
    await tg('answerCallbackQuery', { callback_query_id: q.id, text: (error.message || 'Xato').slice(0, 190), show_alert: true });
    return json({ ok: false });
  }
  const res = String(data);
  if (res === 'forbidden') {
    await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Ruxsat yo‘q: faqat Telegram’i ulangan Super Admin tasdiqlay oladi', show_alert: true });
    return json({ ok: false });
  }
  if (res === 'not_found') {
    await tg('editMessageText', { chat_id: chat, message_id: mid, text: original + '\n\n⚠️ Ariza topilmadi (o‘chirilgan).', parse_mode: 'HTML' });
    await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Ariza topilmadi' });
    return json({ ok: true });
  }

  const a = await loadApp(id);
  const stamp = when(new Date().toISOString());
  let tail = '', alert = '';
  if (res === 'approved') {
    tail = `✅ <b>Tasdiqlandi</b> — ${stamp}\nKafe ishga tushdi` + (a?.plan_paid_until ? `, tarif ${day(a.plan_paid_until)} gacha.` : '.');
    alert = 'Tasdiqlandi — kafe ishga tushdi';
  } else if (res === 'rejected') {
    tail = `❌ <b>Rad etildi</b> — ${stamp}`; alert = 'Ariza rad etildi';
  } else if (res === 'already_approved') {
    tail = '✅ Bu ariza allaqachon tasdiqlangan' + (a?.plan_paid_until ? ` (tarif ${day(a.plan_paid_until)} gacha).` : '.'); alert = 'Allaqachon tasdiqlangan';
  } else if (res === 'already_blocked') {
    tail = '❌ Bu ariza allaqachon rad etilgan / bloklangan.'; alert = 'Allaqachon rad etilgan';
  } else {
    await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Bajarib bo‘lmadi' });
    return json({ ok: false });
  }
  await tg('editMessageText', { chat_id: chat, message_id: mid, text: original + '\n\n' + tail, parse_mode: 'HTML', disable_web_page_preview: true });
  await tg('answerCallbackQuery', { callback_query_id: q.id, text: alert });
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!BOT_TOKEN || !CRON_SECRET) return json({ error: 'TELEGRAM_BOT_TOKEN yoki CRON_SECRET qo‘yilmagan' }, 503);

  // Telegram webhook
  const tgSecret = req.headers.get('x-telegram-bot-api-secret-token');
  if (tgSecret !== null) {
    if (!same(tgSecret, TG_SECRET)) return json({ error: 'Ruxsat yo‘q' }, 401);
    let u: Update = {};
    try { u = await req.json(); } catch { /* */ }
    try { return await onTelegram(u); } catch { return json({ ok: false }); } // Telegram qayta-qayta yubormasligi uchun doim 200
  }

  // Bazadan yoki sozlash
  if (!same(req.headers.get('x-cron-secret') ?? '', CRON_SECRET)) return json({ error: 'Ruxsat yo‘q' }, 401);
  let event = '', storeId = '';
  try { const b = await req.json(); event = String(b?.event || ''); storeId = String(b?.store_id || ''); } catch { /* */ }
  if (event === 'setup') return setup();
  if (!UUID.test(storeId)) return json({ error: 'store_id kerak' }, 400);
  if (event === 'new_app') return onNewApp(storeId);
  if (event === 'approved') return onApproved(storeId);
  return json({ error: 'event: new_app, approved yoki setup' }, 400);
});
