// =====================================================================
// YETKAZGO — arizani Telegramdan bir bosishda tasdiqlash
// Deploy:  supabase functions deploy admin-bot --no-verify-jwt
// Secret:  faqat TELEGRAM_BOT_TOKEN. Bazaning maxfiy so'zi notify_config.secret dan o'qiladi; SITE_URL ixtiyoriy
//
// Uch xil so'rov keladi:
//   1) Bazadan (005_admin_bot.sql trigger, sarlavha x-cron-secret):
//        { event: 'new_app',  store_id } — yangi ariza → Super Admin(lar)ga tugmali xabar
//        { event: 'approved', store_id } — ariza tasdiqlandi → do‘kon egasiga "ishga tushdi"
//        { event: 'limit', items } — rasm yoki baza joyi 80% dan oshdi → Super Admin'ga (047)
//        { event: 'site_error', msg, page, device } — mijozda sahifa buzildi → Super Admin'ga (053, kuniga ko'pi bilan 5 ta)
//   2) Bir martalik sozlash (sarlavha x-cron-secret): { event: 'setup' } — botni shu funksiyaga ulaydi, menyusi va tavsifini yozadi (034: baza o'zi chaqiradi)
//   Botdan foydalanish uchun avval @yetkazgoo kanaliga obuna bo'linadi (060). Bot kanalda admin bo'lmasa tekshiruv o'chiq turadi — hech kim to'silmaydi.
//   3) Telegram'dan (webhook, sarlavha X-Telegram-Bot-Api-Secret-Token): tugma bosilishi, /start, /holat, /stop
//
// Xavfsizlik: tugmani faqat Telegram'i profilga ulangan Super Admin bosa oladi (bazada tekshiriladi);
// Telegram so'rovi bazadagi maxfiy so'zdan hosil qilingan maxfiy token bilan tekshiriladi.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createHash, timingSafeEqual } from 'node:crypto';
import { no as orderNo } from '../_shared/raqam.ts';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://yetkazgo.com').replace(/\/$/, '');
const CHANNEL = Deno.env.get('CHANNEL') || 'yetkazgoo'; // kanal nomi, @ siz
const CHANNEL_URL = 'https://t.me/' + CHANNEL;
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
const db = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

let kept = ''; // bazadagi maxfiy so'z (har chaqiruvda qayta o'qilmasin)
async function dbSecret(fresh = false): Promise<string> {
  if (!kept || fresh) kept = ((await db.from('notify_config').select('secret').eq('id', 1).maybeSingle()).data as { secret?: string } | null)?.secret ?? '';
  return kept;
}
// Telegram secret_token faqat A-Z a-z 0-9 _ - bo'lishi kerak — maxfiy so'zdan hex qilib olinadi
const tgSecretOf = (k: string) => k ? createHash('sha256').update('yetkaz-admin-bot:' + k).digest('hex') : '';
/** so'z almashgan bo'lsa bir marta qayta o'qiydi */
async function matches(given: string, make: (k: string) => string): Promise<boolean> {
  return same(given, make(await dbSecret())) || same(given, make(await dbSecret(true)));
}

type App = { app_no?: number | null; id: string; name: string; category: string; status: 'PENDING' | 'APPROVED' | 'BLOCKED'; plan_name: string; amount: number | null;
  is_trial: boolean; period_days: number | null; phone: string; owner_name: string; address: string;
  plan_paid_until: string | null; created_at: string; admin_chats: (number | string)[] | null; owner_chats: (number | string)[] | null;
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

/** Xabar yuborish. Odam botni bloklagan bo'lsa — ulanishi uziladi */
async function say(chat: number | string, text: string, keys?: Btn[][]): Promise<boolean> {
  const body = { chat_id: chat, text, parse_mode: 'HTML', disable_web_page_preview: true, ...(keys ? { reply_markup: { inline_keyboard: keys } } : {}) };
  let r = await tg('sendMessage', body);
  if (!r || r.status === 429 || r.status >= 500) { await new Promise((z) => setTimeout(z, 1000)); r = await tg('sendMessage', body); }
  if (r?.status === 403) await db.rpc('bot_unlink_chat', { p_chat: chat });
  return !!r?.ok;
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
  return `🆕 <b>Yangi do‘kon arizasi ${code(a)}</b>\n\n` +
    `Do‘kon: <b>${esc(a.name)}</b> • ${esc(a.category)}\n` +
    `Tarif: ${esc(a.plan_name)}${a.amount !== null ? ' — <b>' + (a.is_trial && !a.amount ? 'bepul' : som(a.amount)) + '</b>' : ' — kelishiladi'}\n` +
    `Egasi: ${esc(a.owner_name || '—')} • ${esc(phone(a.phone))}\n` +
    `Manzil: ${esc(a.address || '—')}\n` +
    `Yuborilgan: ${when(a.created_at)}\n\n` +
    (a.is_trial && !a.amount ? 'Telegramingizga joylashuv, taomlar, yetkazish, rasm va video kelgach ' : 'Chek kelgach ') + `<b>✅ Tasdiqlash</b>ni bosing — do‘kon shu zahoti ishga tushadi (+${period}).`;
}

const appKeyboard = (id: string): Btn[][] => [
  [{ text: '✅ Tasdiqlash', callback_data: 'ok:' + id }, { text: '❌ Rad etish', callback_data: 'no:' + id }],
  [{ text: 'Suratlarini panelda ko‘rish', url: SITE_URL + '/admin/?b=apps' }],
];
const confirmRejectKeyboard = (id: string): Btn[][] => [
  [{ text: 'Ha, rad etilsin', callback_data: 'nx:' + id }, { text: '↩ Orqaga', callback_data: 'bk:' + id }],
];

/** Bepul sinov: joylashuv, rasm va video ko'rilmaguncha ochilmaydi (joylar soni cheklangan) */
const confirmTrialKeyboard = (id: string): Btn[][] => [
  [{ text: '✅ Ha, rasm va videoni ko‘rdim. Ochilsin', callback_data: 'ox:' + id }],
  [{ text: '↩ Orqaga', callback_data: 'bk:' + id }],
];

/** Yangi ariza → har bir Super Admin'ga tugmali xabar */
async function onNewApp(storeId: string) {
  const a = await loadApp(storeId);
  if (!a || a.status !== 'PENDING') return json({ sent: 0, skipped: true });
  let sent = 0;
  for (const chat of a.admin_chats || []) {
    if (await say(chat, appText(a), appKeyboard(a.id))) sent++;
  }
  return json({ sent });
}

/** Ariza tasdiqlandi (botdan yoki paneldan) → do‘kon egasiga xabar */
async function onApproved(storeId: string) {
  const a = await loadApp(storeId);
  if (!a || a.status !== 'APPROVED' || !a.owner_chats?.length) return json({ sent: 0, skipped: true });
  const slug = ((await db.from('stores').select('slug').eq('id', storeId).maybeSingle()).data as { slug?: string } | null)?.slug;
  const link = slug ? `${SITE_URL}/${slug}` : '';
  const text = `🎉 <b>«${esc(a.name)}» ishga tushdi!</b>\n\n` +
    (a.is_trial && !a.amount ? '' : 'To‘lov qabul qilindi. ') + `Do‘kon mijozlarga ko‘rinmoqda.` + (a.plan_paid_until ? `\nTarif: ${esc(a.plan_name)} — ${day(a.plan_paid_until)} gacha.` : '') +
    (link ? `\n\n🔗 <b>Do‘koningiz havolasi</b> (Instagram bioga qo‘ying):\n${link}` : '') +
    `\n\n<b>Endi 2 ish:</b>\n1. Sotuvchi panelida taomlarni qo‘shing.\n2. Sotuvchi va Kuryer panellarida ham “Telegramni ulash”ni bosing — yangi buyurtma shunda telefonga keladi.\n\n🎁 <b>1 oy bepul:</b> 2 ta tanish do‘konni olib keling. Ular oylikni to‘lasa, sizga 1 oy bepul. Havola: panel → Do‘kon → 1 oy bepul olish.`;
  let sent = 0;
  for (const chat of a.owner_chats) {
    if (await say(chat, text, [[{ text: 'Panelni ochish', url: SITE_URL + '/panel/' }]])) sent++;
  }
  return json({ sent });
}

type Limit = { kind: string; pct: number; used: number; max: number };
/** Bepul joy tugayapti (047) → Super Admin'ga */
async function onLimit(items: Limit[]) {
  const { data } = await db.rpc('admin_telegram_chats');
  const mb = (n: number) => String(Math.round(Number(n))).replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' MB';
  const text = '⚠️ <b>YETKAZGO: joy tugayapti</b>\n\n' + items.map((i) => `${i.kind === 'rasm' ? 'Rasmlar' : 'Baza'}: <b>${Number(i.pct)}%</b> (${mb(i.used)} / ${mb(i.max)})`).join('\n') +
    '\n\nTo‘lib qolsa yangi rasm yoki zakaz saqlanmasligi mumkin. Yopilgan do‘konlarni o‘chiring yoki Supabase’da pullik tarifga o‘ting (Billing → Upgrade). O‘tgach, Sozlamalarda chegarani oshiring.';
  let sent = 0;
  for (const chat of (data as (number | string)[] | null) || []) if (await say(chat, text, [[{ text: 'Sozlamalarni ochish', url: SITE_URL + '/admin/?b=settings' }]])) sent++;
  return json({ sent });
}

/** Saytda xato chiqdi (053) → Super Admin'ga. Matn begona telefondan keladi: <code> ichida, havola bo'lib ochilmaydi */
async function onSiteError(msg: string, page: string, device: string) {
  if (!msg) return json({ sent: 0 });
  const { data } = await db.rpc('admin_telegram_chats');
  const phone = /iPhone|iPad/.test(device) ? 'iPhone' : /Android/.test(device) ? 'Android' : /Windows|Macintosh|Linux/.test(device) ? 'Kompyuter' : 'Noma’lum';
  const text = `🛠 <b>YETKAZGO: saytda xato chiqdi</b>\n\nSahifa: <code>${esc(page || '/')}</code>\nQurilma: ${phone}\nXato: <code>${esc(msg.slice(0, 250))}</code>\n\nShu xabarni nusxalab Claude’ga yuboring, tuzatib beradi. Bir xil xato kuniga 1 marta keladi.`;
  let sent = 0;
  for (const chat of (data as (number | string)[] | null) || []) if (await say(chat, text)) sent++;
  return json({ sent });
}

/* ---------------- 063: murojaatlar (YETKAZGO bilan suhbat) ---------------- */
type Help = { no: number; name: string; phone: string; store: string; kind: string; ask: string | null; admins: (number | string)[] | null };
const WHO: Record<string, string> = { mijoz: 'Mijoz', dokon: 'Do‘kon', kuryer: 'Kuryer' };
/** Yangi murojaat → Super Admin'ga. Javob: shu xabarga “Javob berish” (reply) yoki tugma */
async function onHelp(id: string) {
  const h = (await db.rpc('bot_help', { p_id: id })).data as Help | null;
  if (!h?.ask) return json({ sent: 0, skipped: true });
  const text = `💬 <b>Murojaat #${h.no}</b>\n${WHO[h.kind] || 'Mijoz'}: <b>${esc(h.name)}</b>${h.store ? ' • ' + esc(h.store) : ''}${h.phone ? '\n' + esc(phone(h.phone)) : ''}\n\n${esc(h.ask)}\n\n<i>Shu xabarga javob (reply) yozsangiz, o‘sha odamga boradi.</i>`;
  let sent = 0;
  for (const chat of h.admins || []) if (await say(chat, text, [[{ text: '✍️ Javob yozish', callback_data: 'hr:' + id }, { text: '✅ Hal bo‘ldi', callback_data: 'hd:' + id }], [{ text: 'Suhbatni ochish', url: SITE_URL + '/admin/?b=help' }]])) sent++;
  return json({ sent });
}
/** Admin murojaat xabariga javob yozdi. true — bu shunday xabar edi */
async function helpReply(m: NonNullable<Update['message']>, text: string): Promise<boolean> {
  const to = m.reply_to_message;
  const no = to?.from?.is_bot ? /^(?:💬|✍️) Murojaat #(\d{1,12})\b/u.exec(to.text || '')?.[1] : undefined;
  if (!no || text.startsWith('/')) return false;
  if (!text) { await say(m.chat.id, 'Faqat matn yuboriladi. Javobni yozib yuboring.'); return true; }
  const { data, error } = await db.rpc('bot_help_act', { p_chat: m.chat.id, p_no: Number(no), p_id: null, p_body: text });
  await say(m.chat.id, error ? '⚠️ Yuborilmadi: ' + esc(error.message || 'xato') : data === 'sent' ? `✅ Javob #${no} ga yuborildi.` : data === 'forbidden' ? 'Ruxsat yo‘q.' : 'Bu suhbat topilmadi (o‘chirilgan).');
  return true;
}

/* ---------------- 060: avval kanalga obuna ---------------- */
const seen = new Map<number, number>(); // obuna bo'lganlar (10 daqiqa qayta so'ralmaydi)
const IN = ['creator', 'administrator', 'member'];
type Member = { status: string; is_member?: boolean; user: { id: number } };
const joined = (m?: Member | null) => !!m && (IN.includes(m.status) || (m.status === 'restricted' && !!m.is_member));
/** true — obuna, false — obuna emas, null — tekshirib bo'lmadi (bot kanalda admin emas yoki Telegram javob bermadi): odam to'silmaydi */
async function subscribed(user: number): Promise<boolean | null> {
  if ((seen.get(user) || 0) > Date.now()) return true;
  const r = await tg('getChatMember', { chat_id: '@' + CHANNEL, user_id: user });
  const d = await r?.json().catch(() => null) as { ok: boolean; result?: Member; description?: string } | null;
  if (!d) return null;
  if (!d.ok) return /user not found|participant_id_invalid|user_id_invalid/i.test(d.description || '') ? false : null;
  const yes = joined(d.result);
  if (yes) seen.set(user, Date.now() + 10 * 60000); else seen.delete(user);
  return yes;
}
/** Obuna so'raladi. Nima uchun kelgani saqlanadi: obuna bo'lgach qaytadan tugma bosmaydi */
async function askJoin(chat: number, payload: string): Promise<boolean> {
  const { data: old } = await db.from('tg_gate').select('message_id').eq('chat_id', chat).maybeSingle();
  const { error } = await db.from('tg_gate').upsert({ chat_id: chat, payload: payload.slice(0, 64), message_id: null, created_at: new Date().toISOString() });
  if (error) return false;
  const r = await tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', disable_web_page_preview: true,
    text: '📢 <b>Avval kanalimizga obuna bo‘ling</b>\n\nPastdagi tugmani bosib qo‘shiling. Obuna bo‘lishingiz bilan bot o‘zi davom etadi.',
    reply_markup: { inline_keyboard: [[{ text: '📢 Kanalga obuna bo‘lish', url: CHANNEL_URL }], [{ text: '✅ Obuna bo‘ldim', callback_data: 'sub' }]] } });
  const id = (await r?.json().catch(() => null))?.result?.message_id;
  if (!id) return false;
  await db.from('tg_gate').update({ message_id: id }).eq('chat_id', chat);
  const before = (old as { message_id: number | null } | null)?.message_id;
  if (before) await tg('deleteMessage', { chat_id: chat, message_id: before });
  return true;
}
/** Obuna bo'ldi: kutib turgan ishi davom etadi. Yozuv bir marta olinadi — tugma va Telegram xabari birga kelsa ham ikki marta bajarilmaydi */
async function passJoin(chat: number): Promise<boolean> {
  const { data } = await db.from('tg_gate').delete().eq('chat_id', chat).select('payload,message_id');
  const g = ((data as { payload: string; message_id: number | null }[] | null) || [])[0];
  if (!g) return false;
  if (g.message_id) await tg('deleteMessage', { chat_id: chat, message_id: g.message_id });
  await onTelegram({ message: { chat: { id: chat, type: 'private' }, text: g.payload || '/start' } });
  return true;
}
/** Kanal holati: setup javobida va Super Admin /holat yozganda ko'rinadi */
async function channelState(): Promise<{ title: string | null; type: string | null; admin: boolean; error?: string }> {
  const get = async (r: Response | null) => r ? await r.json().catch(() => null) : null;
  const c = await get(await tg('getChat', { chat_id: '@' + CHANNEL }));
  const me = await get(await tg('getMe', {}));
  const m = await get(await tg('getChatMember', { chat_id: '@' + CHANNEL, user_id: me?.result?.id }));
  return { title: c?.result?.title ?? null, type: c?.result?.type ?? null, admin: m?.result?.status === 'administrator', ...(m?.ok ? {} : { error: String(m?.description || c?.description || '').slice(0, 120) }) };
}
const channelLine = (admin: boolean) => admin ? `📢 Kanal obunasi: <b>yoqiq</b> (@${CHANNEL})`
  : `⚠️ Kanal obunasi hali <b>ishlamayapti</b>. @${CHANNEL} kanalida: Administratorlar → Admin qo‘shish → shu botni tanlang → Saqlash. Keyin o‘zi yoqiladi.`;
const admins = async () => ((await db.rpc('admin_telegram_chats')).data as (number | string)[] | null) || [];

/** Botni ishga tushirish: webhook, menyu, tavsif. Hammasi joyida bo'lgandagina bot nomi bazaga yoziladi va saytda tugma chiqadi */
async function setup() {
  const get = async (r: Response | null) => r ? await r.json().catch(() => null) : null;
  const me = await get(await tg('getMe', {}));
  const name = me?.result?.username as string | undefined;
  if (!name) return json({ ok: false, error: 'Bot kaliti noto‘g‘ri yoki Telegram javob bermadi' }, 502);
  const hook = await get(await tg('setWebhook', {
    url: SUPABASE_URL + '/functions/v1/admin-bot', secret_token: tgSecretOf(await dbSecret(true)),
    allowed_updates: ['callback_query', 'message', 'chat_member', 'my_chat_member'], max_connections: 40,
  }));
  if (!hook?.ok) return json({ ok: false, error: 'Webhook ulanmadi', telegram: hook?.description }, 502);
  await tg('setMyCommands', { commands: [
    { command: 'holat', description: 'Qaysi panellarga ulangan' },
    { command: 'ovoz', description: 'Baland qo‘ng‘iroq ovozi' },
    { command: 'yordam', description: 'Bot nima qiladi' },
    { command: 'stop', description: 'Xabarlarni to‘xtatish' },
  ] });
  await tg('setMyDescription', { description: 'YETKAZGO xabarlari: yangi buyurtma, tayyor taom, ariza va tarif eslatmasi.\n\nUlash: YETKAZGO panelingizda “Telegramni ulash”ni bosing. Kanalimiz: @' + CHANNEL });
  await tg('setMyShortDescription', { short_description: 'YETKAZGO — buyurtma va do‘kon xabarlari' });
  const { error } = await db.from('notify_config').update({ bot: name }).eq('id', 1);
  await db.from('tg_gate').delete().lt('created_at', new Date(Date.now() - 7 * 864e5).toISOString());
  return json({ ok: !error, bot: name, channel: await channelState() }, error ? 500 : 200);
}

type Update = {
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { chat: { id: number }; message_id: number; text?: string } };
  message?: { chat: { id: number; type: string }; text?: string; reply_to_message?: { text?: string; from?: { is_bot?: boolean } } };
  chat_member?: { chat: { username?: string }; old_chat_member?: Member; new_chat_member?: Member };
  my_chat_member?: { chat: { username?: string }; new_chat_member?: Member };
};

type Account = { kind: string; store: string | null };
const GETS: Record<string, string> = {
  super: 'yangi do‘kon arizalari (shu yerda tasdiqlaysiz) va 10 daqiqa qabul qilinmagan buyurtmalar',
  pro: 'har yangi buyurtma, tarif eslatmasi va kunlik hisobot', admin: 'har yangi buyurtma va kuryer bo‘lmoqchi bo‘lganlar arizasi', sotuvchi: 'har yangi buyurtma',
  kuryer: 'yangi zakaz tushgani va yetkazishga tayyor buyurtmalar', ariza: 'arizangiz natijasi, keyin har yangi buyurtma va tarif eslatmasi', mijoz: 'buyurtmangiz holati',
};
const TITLE: Record<string, string> = { super: 'YETKAZGO boshqaruvi', pro: 'Egasi', admin: 'Egasi (Admin paroli)', sotuvchi: 'Sotuvchi', kuryer: 'Kuryer', ariza: 'Do‘kon egasi', mijoz: 'Mijoz' };
const accLine = (a: Account) => `<b>${TITLE[a.kind] || 'YETKAZGO'}</b>${a.store && a.kind !== 'super' ? ' • ' + esc(a.store) : ''}\nKeladi: ${GETS[a.kind] || 'xabarlar'}`;
/** Baland qo'ng'iroq: Telegram shu chatga 5 soniyagacha o'z ovozini qo'yishga ruxsat beradi */
async function sendTone(chat: number) {
  await tg('sendAudio', { chat_id: chat, audio: SITE_URL + '/ovoz/yetkaz-qongiroq.mp3', title: 'YETKAZGO qo‘ng‘iroq', performer: 'Zakaz ovozi', parse_mode: 'HTML',
    caption: '🔊 <b>Zakaz baland ovoz bilan kelsin</b>\n\n1. Shu ovoz ustiga bosib turing → <b>Save for Notifications</b> (Сохранить для уведомлений).\n2. Tepadagi bot nomini bosing → <b>Mute</b> (Звук / Уведомления) → <b>Customize</b> → <b>Sound</b>.\n3. Ro‘yxatdan <b>YETKAZGO qo‘ng‘iroq</b>ni tanlang va saqlang.\n\nTelefon ovozini oxirigacha ko‘taring, “Ovozsiz” va “Bezovta qilmang” rejimlarini o‘chiring.' });
}
const HELP = 'Bu <b>YETKAZGO</b> boti. Yangi buyurtma, tayyor taom, ariza va tarif xabarlari shu yerga keladi.\n\n<b>Ulash:</b> saytda o‘z panelingizga kiring va “Telegramni ulash”ni bosing. Bitta Telegramga bir nechta panel ulash mumkin.\n\n/holat — qayerga ulangansiz\n/ovoz — baland qo‘ng‘iroq ovozi\n/stop — xabarlarni to‘xtatish';
const uuidOf = (hex: string) => hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

async function onTelegram(u: Update) {
  // Kanalga kimdir qo'shildi yoki chiqdi (bot kanalda admin bo'lsa keladi)
  const cm = u.chat_member || u.my_chat_member;
  if (cm) {
    if (cm.chat.username?.toLowerCase() !== CHANNEL.toLowerCase()) return json({ ok: true });
    if (u.my_chat_member) { const on = cm.new_chat_member?.status === 'administrator'; for (const c of await admins()) await say(c, channelLine(on)); return json({ ok: true }); }
    const id = cm.new_chat_member?.user.id;
    if (!id) return json({ ok: true });
    if (joined(cm.new_chat_member)) { seen.set(id, Date.now() + 10 * 60000); await passJoin(id); } else seen.delete(id);
    return json({ ok: true });
  }
  const text = (u.message?.text || '').trim();
  if (u.message && u.message.chat.type !== 'private') return json({ ok: true }); // guruhda jim turadi
  if (u.message && await helpReply(u.message, text)) return json({ ok: true }); // 063
  // 060: avval kanal. /stop doim ishlaydi; allaqachon ulanganlarga zakaz xabari obunasiz ham boraveradi
  if (u.message && !/^\/stop\b/.test(text) && (await subscribed(u.message.chat.id)) === false && await askJoin(u.message.chat.id, /^\/(start|holat|ovoz|yordam)\b/.test(text) ? text : '')) return json({ ok: true });
  // Panel: "Telegramni ulash" → /start u<bir martalik kod>
  const link = /^\/start u([0-9a-f]{32})$/.exec(text)?.[1];
  if (u.message && link) {
    const { data, error } = await db.rpc('bot_link_account', { p_code: uuidOf(link), p_chat: u.message.chat.id });
    const r = data as { ok: boolean; why?: string; account?: Account } | null;
    await say(u.message.chat.id, error || !r ? 'Hozir ulab bo‘lmadi. Bir daqiqadan keyin saytdagi tugmani yana bosing.'
      : r.ok ? `✅ <b>Ulandi!</b>\n\n${accLine(r.account!)}\n\nEndi sayt yopiq bo‘lsa ham xabar shu yerga keladi. Bu chat ovozini o‘chirib qo‘ymang.`
      : r.why === 'many' ? 'Bu panelga 5 ta Telegram ulangan. Avval birida /stop yozing.'
      : 'Havola eskirgan. Saytga qayting, sahifani yangilang va “Telegramni ulash”ni yana bosing.');
    if (r?.ok && ['sotuvchi', 'kuryer'].includes(r.account!.kind)) await sendTone(u.message.chat.id);
    return json({ ok: true });
  }
  if (u.message && /^\/ovoz\b/.test(text)) { await sendTone(u.message.chat.id); return json({ ok: true }); }
  if (u.message && /^\/stop\b/.test(text)) {
    const { data, error } = await db.rpc('bot_unlink_chat', { p_chat: u.message.chat.id });
    await say(u.message.chat.id, error ? 'Hozir bajarilmadi. Birozdan keyin yana yozing.' : Number(data) > 0 ? 'Xabarlar to‘xtatildi. Qayta yoqish: paneldagi “Telegramni ulash”.' : 'Siz hech qaysi panelga ulanmagansiz.');
    return json({ ok: true });
  }
  if (u.message && !/^\/start [0-9a-f]{32}$/.test(text)) {
    const { data } = await db.rpc('bot_chat_accounts', { p_chat: u.message.chat.id });
    const list = (data as Account[] | null) || [];
    await say(u.message.chat.id, list.length && /^\/(holat|start)\b/.test(text) ? '<b>Ulangan:</b>\n\n' + list.map(accLine).join('\n\n') : /^\/holat\b/.test(text) ? 'Hali ulanmagansiz. Saytda o‘z panelingizga kiring va “Telegramni ulash”ni bosing.' : HELP,
      [[{ text: 'YETKAZGO’ni ochish', url: SITE_URL + '/' }]]);
    if (/^\/holat\b/.test(text) && (await admins()).map(Number).includes(u.message.chat.id)) await say(u.message.chat.id, channelLine((await channelState()).admin));
    return json({ ok: true });
  }
  // Mijoz: buyurtma sahifasidagi "Telegramda" → /start <buyurtma kaliti>
  if (u.message) {
    const { data } = await db.rpc('bot_link_order', { p_token: uuidOf(text.slice(7)), p_chat: u.message.chat.id });
    const o = data as { id: number; store: string; status: string; token: string } | null;
    const over = !!o && ['YETKAZILDI', 'BEKOR', 'RAD_ETILDI'].includes(o.status);
    const no = o ? `<b>${orderNo(o.id)}</b>` : '';
    await say(u.message.chat.id, !o ? 'Buyurtma topilmadi. Saytdagi tugmani qayta bosing.'
      : over ? `Buyurtma ${no} allaqachon yakunlangan.`
      : `✅ Buyurtma ${no} • ${esc(o.store)}\n\nHolati o‘zgarsa shu yerga xabar keladi: qabul qilinganda, tayyor bo‘lib yo‘lga chiqqanda va yakunlanganda.`,
      o ? [[{ text: 'Buyurtmani ko‘rish', url: `${SITE_URL}/track/?t=${o.token}` }]] : undefined);
    return json({ ok: true });
  }

  const q = u.callback_query;
  if (!q?.data || !q.message) return json({ ok: true });
  if (q.data === 'sub') {
    const yes = await subscribed(q.from.id);
    await tg('answerCallbackQuery', { callback_query_id: q.id, ...(yes === false ? { text: 'Hali obuna bo‘lmagansiz. Avval “Kanalga obuna bo‘lish”ni bosing.', show_alert: true } : { text: 'Rahmat! Davom etamiz' }) });
    if (yes !== false) await passJoin(q.message.chat.id);
    return json({ ok: true });
  }
  const [act, id] = q.data.split(':');
  if (!UUID.test(id || '')) { await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Noto‘g‘ri tugma' }); return json({ ok: true }); }
  const chat = q.message.chat.id, mid = q.message.message_id;
  const original = esc(q.message.text || '');

  // 063: murojaat tugmalari
  if (act === 'hr' || act === 'hd') {
    const ok = (await admins()).map(Number).includes(q.from.id);
    const h = ok ? (await db.rpc('bot_help', { p_id: id })).data as Help | null : null;
    if (!h) { await tg('answerCallbackQuery', { callback_query_id: q.id, text: ok ? 'Suhbat topilmadi' : 'Ruxsat yo‘q', show_alert: true }); return json({ ok: true }); }
    if (act === 'hd') {
      const { data } = await db.rpc('bot_help_act', { p_chat: q.from.id, p_no: null, p_id: id, p_body: null });
      if (data === 'done') await tg('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: [[{ text: '✅ Hal bo‘ldi', callback_data: 'hr:' + id }]] } });
      await tg('answerCallbackQuery', { callback_query_id: q.id, text: data === 'done' ? 'Hal bo‘ldi deb belgilandi' : 'Bajarilmadi' });
    } else {
      await tg('sendMessage', { chat_id: chat, text: `✍️ Murojaat #${h.no}\n${h.name} ga javobingizni yozing:`, reply_markup: { force_reply: true, input_field_placeholder: 'Javobingiz' } });
      await tg('answerCallbackQuery', { callback_query_id: q.id });
    }
    return json({ ok: true });
  }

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
  if (act === 'ok' || act === 'ox') {
    const t = await loadApp(id);
    // Xabar bepul sinov deb kelgan, lekin bepul joy tugab ariza to'lovli sinovga o'tgan (048): chek so'ralmasdan ochilib ketmasin
    if (t && t.status === 'PENDING' && t.amount && /— bepul/.test(q.message.text || '')) {
      await tg('editMessageText', { chat_id: chat, message_id: mid, text: appText(t) + '\n\nBepul joylar tugadi, ariza to‘lovli sinovga o‘tdi.', parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: appKeyboard(id) } });
      await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Bepul joy tugagan. Endi bu ariza to‘lovli: ' + som(t.amount) + '. Chek kelgach qayta bosing.', show_alert: true });
      return json({ ok: true });
    }
    if (act === 'ok' && t && t.status === 'PENDING' && t.is_trial && !t.amount) {
      await tg('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: confirmTrialKeyboard(id) } });
      await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Do‘kon joylashuvi, rasmi va videosini ko‘rdingizmi?' });
      return json({ ok: true });
    }
  }
  if (act !== 'ok' && act !== 'ox' && act !== 'nx') { await tg('answerCallbackQuery', { callback_query_id: q.id }); return json({ ok: true }); }

  const { data, error } = await db.rpc('bot_set_store_status', { p_admin_tg: q.from.id, p_store: id, p_action: act === 'nx' ? 'reject' : 'approve' });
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
    tail = `✅ <b>Tasdiqlandi</b> — ${stamp}\nDo‘kon ishga tushdi` + (a?.plan_paid_until ? `, tarif ${day(a.plan_paid_until)} gacha.` : '.');
    alert = 'Tasdiqlandi — do‘kon ishga tushdi';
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
  if (!BOT_TOKEN) return json({ ok: false, skipped: 'TELEGRAM_BOT_TOKEN hali qo‘yilmagan' });

  // Telegram webhook
  const tgSecret = req.headers.get('x-telegram-bot-api-secret-token');
  if (tgSecret !== null) {
    if (!(await matches(tgSecret, tgSecretOf))) return json({ error: 'Ruxsat yo‘q' }, 401);
    let u: Update = {};
    try { u = await req.json(); } catch { /* */ }
    try { return await onTelegram(u); } catch { return json({ ok: false }); } // Telegram qayta-qayta yubormasligi uchun doim 200
  }

  // Bazadan yoki sozlash
  if (!(await matches(req.headers.get('x-cron-secret') ?? '', (k) => k))) return json({ error: 'Ruxsat yo‘q' }, 401);
  let event = '', storeId = '', items: Limit[] = [], body: Record<string, unknown> = {};
  try { const b = await req.json(); body = b ?? {}; event = String(b?.event || ''); storeId = String(b?.store_id || ''); if (Array.isArray(b?.items)) items = b.items; } catch { /* */ }
  if (event === 'setup') return setup();
  if (event === 'site_error') return onSiteError(String(body.msg || ''), String(body.page || ''), String(body.device || ''));
  if (event === 'limit') return items.length ? onLimit(items.slice(0, 5)) : json({ sent: 0 });
  if (event === 'help_new') return UUID.test(String(body.thread || '')) ? onHelp(String(body.thread)) : json({ error: 'thread kerak' }, 400);
  if (!UUID.test(storeId)) return json({ error: 'store_id kerak' }, 400);
  if (event === 'new_app') return onNewApp(storeId);
  if (event === 'approved') return onApproved(storeId);
  return json({ error: 'event: new_app, approved yoki setup' }, 400);
});
