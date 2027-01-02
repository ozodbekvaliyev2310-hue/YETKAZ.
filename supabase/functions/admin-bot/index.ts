// =====================================================================
// YETKAZGO — arizani Telegramdan bir bosishda tasdiqlash
// Deploy:  supabase functions deploy admin-bot --no-verify-jwt
// Secret:  faqat TELEGRAM_BOT_TOKEN. Bazaning maxfiy so'zi notify_config.secret dan o'qiladi; SITE_URL ixtiyoriy
//
// Uch xil so'rov keladi:
//   1) Bazadan (005_admin_bot.sql trigger, sarlavha x-cron-secret):
//        { event: 'new_app',  store_id } — yangi ariza → Super Admin(lar)ga tugmali xabar
//        { event: 'plan_check', store_id } — tarif to'lovi cheki keldi → Super Admin(lar)ga: rasm, summa, vaqt, karta (081)
//        { event: 'approved', store_id } — ariza tasdiqlandi → do‘kon egasiga "ishga tushdi"
//        { event: 'limit', items } — rasm yoki baza joyi 80% dan oshdi → Super Admin'ga (047)
//        { event: 'site_error', msg, page, device } — mijozda sahifa buzildi → Super Admin'ga (053, kuniga ko'pi bilan 5 ta)
//   2) Bir martalik sozlash (sarlavha x-cron-secret): { event: 'setup' } — botni shu funksiyaga ulaydi, menyusi va tavsifini yozadi (034: baza o'zi chaqiradi)
//   Kanalga (@yetkazgoo) obuna faqat do'kon arizasi yuborilgandan keyin so'raladi (081). Hech kim to'silmaydi.
//   3) Telegram'dan (webhook, sarlavha X-Telegram-Bot-Api-Secret-Token): tugma bosilishi, /start, /holat, /stop
//
// Xavfsizlik: tugmani faqat Telegram'i profilga ulangan Super Admin bosa oladi (bazada tekshiriladi);
// Telegram so'rovi bazadagi maxfiy so'zdan hosil qilingan maxfiy token bilan tekshiriladi.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { createHash, timingSafeEqual } from 'node:crypto';
import { no as orderNo } from '../_shared/raqam.ts';
import { whoIs } from '../_shared/initdata.ts';
import { call, esc, sender, teamLine, type News, type State } from '../_shared/tg.ts';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://yetkazgo.com').replace(/\/$/, '');
const CHANNEL = Deno.env.get('CHANNEL') || 'yetkazgoo'; // kanal nomi, @ siz
const CHANNEL_URL = 'https://t.me/' + CHANNEL;
const SUPABASE_URL = (Deno.env.get('SUPABASE_URL') ?? '').replace(/\/$/, '');
const db = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const post = sender(db);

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
  trial_wait_until?: string | null; plan_paid_until: string | null; created_at: string; admin_chats: (number | string)[] | null; owner_chats: (number | string)[] | null;
};
type Btn = { text: string; callback_data?: string; url?: string; web_app?: { url: string } };
/** Telegramdan chiqmay ochiladigan sahifa */
const appBtn = (text: string, path: string): Btn => ({ text, web_app: { url: SITE_URL + path } });
const APPLY = '/tg/?q=ariza', PANEL = '/tg/?q=panel';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function same(given: string, want: string): boolean {
  if (!want) return false;
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

const som = (n: number) => new Intl.NumberFormat('ru-RU').format(n).replace(/\u00a0/g, ' ') + ' so‘m';
const code = (a: App) => '#' + (a.app_no ?? a.id.replace(/-/g, '').slice(0, 6).toUpperCase());
const phone = (p: string) => { const d = p.replace(/\D/g, ''); return d.length === 12 ? `+${d.slice(0, 3)} ${d.slice(3, 5)} ${d.slice(5, 8)} ${d.slice(8, 10)} ${d.slice(10)}` : p; };
// Server ICU'sida o'zbekcha oy nomlari bo'lmasligi mumkin — sana qo'lda yoziladi (Toshkent UTC+5, yozgi vaqt yo'q)
const MONTHS = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
const tash = (iso: string) => new Date(new Date(iso).getTime() + 5 * 3600e3);
const day = (iso: string) => { const d = tash(iso); return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const when = (iso: string) => { const d = tash(iso); return `${day(iso)}, ${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const tg = (method: string, body: Record<string, unknown>) => call(method, body);

type Keyboard = { keyboard: { text: string }[][]; resize_keyboard: true; is_persistent: true } | { remove_keyboard: true };
/** Xabar yuborish. keys — xabar ostidagi tugmalar yoki pastdagi doimiy menyu. Telegram hozir ololmasa navbatda kutadi */
async function say(chat: number | string, text: string, keys?: Btn[][] | Keyboard): Promise<boolean> {
  const r = await post.send(chat, { text, parse_mode: 'HTML', disable_web_page_preview: true, ...(keys ? { reply_markup: Array.isArray(keys) ? { inline_keyboard: keys } : keys } : {}) });
  return r.ok || !!r.queued;
}

async function loadApp(storeId: string): Promise<App | null> {
  const { data, error } = await db.rpc('store_app_payload', { p_store: storeId });
  if (error) return null;
  const a = ((data as App[]) || [])[0] || null;
  if (a) { const x = (await db.from('stores').select('app_no, trial_wait_until').eq('id', storeId).maybeSingle()).data as { app_no?: number; trial_wait_until?: string } | null; a.app_no = x?.app_no ?? null; a.trial_wait_until = x?.trial_wait_until ?? null; } // 015, 078
  return a;
}

/** 078: sinov do'kon tayyor bo'lganda boshlanadi */
const waits = (a: App | null) => !!a?.trial_wait_until && new Date(a.trial_wait_until).getTime() > Date.now();
function appText(a: App): string {
  const period = a.period_days ? a.period_days + ' kun' : '1 oy';
  return `🆕 <b>Yangi do‘kon arizasi ${code(a)}</b>\n\n` +
    `Do‘kon: <b>${esc(a.name)}</b> • ${esc(a.category)}\n` +
    `Tarif: ${esc(a.plan_name)}${a.amount !== null ? ' — <b>' + (a.is_trial && !a.amount ? 'bepul' : som(a.amount)) + '</b>' : ' — kelishiladi'}\n` +
    `Egasi: ${esc(a.owner_name || '—')} • ${esc(phone(a.phone))}\n` +
    `Manzil: ${esc(a.address || '—')}\n` +
    `Yuborilgan: ${when(a.created_at)}\n\n` +
    (a.is_trial && !a.amount ? 'Telegramingizga joylashuv, mahsulotlar, yetkazish, rasm va video kelgach ' : 'Egasi chekni saytda yuboradi, u shu yerga keladi. Summa, vaqt va karta to‘g‘ri bo‘lsa, ') + `<b>✅ Tasdiqlash</b>ni bosing — do‘kon shu zahoti ishga tushadi` + (a.is_trial ? `. ${period} muddat birinchi mahsulot joylangach boshlanadi (ko‘pi bilan 3 kun kutiladi).` : ` (+${period}).`);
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
  // 081: kanalga obuna ariza tugagandan keyin so'raladi
  for (const chat of a.owner_chats || []) await askJoin(Number(chat));
  return json({ sent });
}

/* ---------------- 081: tarif to'lovi cheki ---------------- */
type Pay = { id: number; amount: number; paid_at: string; card_mask: string; check_path: string | null };
const lastPay = async (store: string): Promise<Pay | null> => (await db.from('plan_payments').select('id,amount,paid_at,card_mask,check_path').eq('store_id', store).eq('state', 'YANGI').order('id', { ascending: false }).limit(1).maybeSingle()).data as Pay | null;
const payLow = (p: Pay, must: number | null) => must !== null && p.amount < must;
const payText = (p: Pay, must: number | null) => `Summa: <b>${som(p.amount)}</b>${must !== null && must !== p.amount ? ` ⚠️ tarif narxi ${som(must)}${payLow(p, must) ? '. Summa kam, tasdiqlanmaydi: panelda chekni rad eting' : ''}` : ''}\nVaqt: <b>${when(p.paid_at)}</b>\nKarta: <b>${esc(p.card_mask)}</b>`;
/** Chek keldi → Super Admin'ga: rasm va uch qiymat. Yangi arizani shu yerda, uzaytirishni panelda tasdiqlaydi */
async function onPlanCheck(storeId: string) {
  const [a, p] = await Promise.all([loadApp(storeId), lastPay(storeId)]);
  if (!a || !p) return json({ sent: 0, skipped: true });
  const fresh = a.status === 'PENDING';
  const due = fresh ? a.amount : Number(((await db.rpc('store_due', { p_store: storeId })).data as { amount?: number } | null)?.amount) || null;
  const text = `💳 <b>Tarif cheki keldi</b>\n«${esc(a.name)}» ${code(a)}${fresh ? ' • yangi ariza' : ' • uzaytirish'}\n\n${payText(p, due)}\n\nUchalasini chek va bank ilovangiz bilan solishtiring.`;
  const keys: Btn[][] = [...(fresh && !payLow(p, due) ? [[{ text: '✅ Uchalasi to‘g‘ri, tasdiqlash', callback_data: 'ox:' + a.id }]] : []), [{ text: 'Panelda tekshirish', url: SITE_URL + '/admin/?b=' + (fresh ? 'apps' : 'shops') }]];
  const url = p.check_path ? (await db.storage.from('docs').createSignedUrl(p.check_path, 86400)).data?.signedUrl : null;
  let sent = 0;
  for (const chat of await admins()) {
    const r = url ? await tg('sendPhoto', { chat_id: chat, photo: url, caption: text, parse_mode: 'HTML', reply_markup: { inline_keyboard: keys } }) : null;
    if (r?.ok || await say(chat, text, url ? [[{ text: 'Chek rasmi', url }], ...keys] : keys)) sent++;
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
    (a.is_trial && !a.amount ? '' : 'To‘lov qabul qilindi. ') + `Do‘kon mijozlarga ko‘rinmoqda.` + (waits(a) ? `\nTarif: ${esc(a.plan_name)}. ${a.period_days || 10} kun birinchi mahsulotni joylaganingizdan keyin sanaladi (ko‘pi bilan 3 kun kutamiz).` : a.plan_paid_until ? `\nTarif: ${esc(a.plan_name)} — ${day(a.plan_paid_until)} gacha.` : '') +
    (link ? `\n\n🔗 <b>Do‘koningiz havolasi</b> (Instagram bioga qo‘ying):\n${link}` : '') +
    `\n\n<b>Endi 2 ish:</b>\n1. Panelda mahsulotlarni qo‘shing.\n2. “Do‘kon” → “Jamoa”da sotuvchi va kuryerga alohida hisob oching. Ular ham “Telegramni ulash”ni bossin: yangi buyurtma shunda telefonga keladi.\n\n🎁 <b>1 oy bepul:</b> 2 ta tanish do‘konni olib keling. Ular 2 oydan to‘lasa, sizga 1 oy bepul. Havola: panel → Do‘kon → 1 oy bepul olish.`;
  let sent = 0;
  for (const chat of a.owner_chats) {
    if (await say(chat, text, [[{ text: 'Panelni ochish', web_app: { url: SITE_URL + PANEL } }]])) sent++;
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
  if (!r.ok) return /user not found|participant_id_invalid|user_id_invalid/i.test(r.why || '') ? false : null;
  const yes = joined(r.result as Member);
  if (yes) seen.set(user, Date.now() + 10 * 60000); else seen.delete(user);
  return yes;
}
/** Ariza yuborildi: kanalga obuna so'raladi (081). Obuna bo'lgan odamga so'ralmaydi, obuna bo'lmasa ham hech narsa to'silmaydi */
async function askJoin(chat: number): Promise<void> {
  if (await subscribed(chat)) return;
  const { data: old } = await db.from('tg_gate').select('message_id').eq('chat_id', chat).maybeSingle();
  if (old) return; // allaqachon so'ralgan
  const r = await tg('sendMessage', { chat_id: chat, parse_mode: 'HTML', disable_web_page_preview: true,
    text: '✅ <b>Arizangiz yuborildi</b>\n\nJavobi shu yerga keladi. Yangiliklarni o‘tkazib yubormaslik uchun kanalimizga obuna bo‘ling.',
    reply_markup: { inline_keyboard: [[{ text: '📢 Kanalga obuna bo‘lish', url: CHANNEL_URL }], [{ text: '✅ Obuna bo‘ldim', callback_data: 'sub' }]] } });
  if (r.id) await db.from('tg_gate').upsert({ chat_id: chat, payload: '', message_id: r.id, created_at: new Date().toISOString() });
}
/** Obuna bo'ldi: so'rov xabari o'rniga rahmat chiqadi */
async function passJoin(chat: number): Promise<boolean> {
  const { data } = await db.from('tg_gate').delete().eq('chat_id', chat).select('payload,message_id');
  const g = ((data as { payload: string; message_id: number | null }[] | null) || [])[0];
  if (!g) return false;
  if (g.message_id) await tg('editMessageText', { chat_id: chat, message_id: g.message_id, text: '✅ Rahmat, obuna bo‘ldingiz. Ariza javobi shu yerga keladi.' });
  return true;
}
/** Kanal holati: setup javobida va Super Admin /holat yozganda ko'rinadi */
async function channelState(): Promise<{ title: string | null; type: string | null; admin: boolean; error?: string }> {
  const c = await tg('getChat', { chat_id: '@' + CHANNEL });
  const me = await tg('getMe', {});
  const m = await tg('getChatMember', { chat_id: '@' + CHANNEL, user_id: me.result?.id });
  return { title: c.result?.title ?? null, type: c.result?.type ?? null, admin: m.result?.status === 'administrator', ...(m.ok ? {} : { error: String(m.why || c.why || '').slice(0, 120) }) };
}
const channelLine = (admin: boolean) => admin ? `📢 Kanal obunasi: <b>yoqiq</b> (@${CHANNEL})`
  : `⚠️ Kanal obunasi hali <b>ishlamayapti</b>. @${CHANNEL} kanalida: Administratorlar → Admin qo‘shish → shu botni tanlang → Saqlash. Keyin o‘zi yoqiladi.`;
const admins = async () => ((await db.rpc('admin_telegram_chats')).data as (number | string)[] | null) || [];

/** Botni ishga tushirish: webhook, menyu, tavsif. Hammasi joyida bo'lgandagina bot nomi bazaga yoziladi va saytda tugma chiqadi */
async function setup() {
  const me = await tg('getMe', {});
  const name = me.result?.username as string | undefined;
  if (!name) return json({ ok: false, error: 'Bot kaliti noto‘g‘ri yoki Telegram javob bermadi' }, 502);
  const hook = await tg('setWebhook', {
    url: SUPABASE_URL + '/functions/v1/admin-bot', secret_token: tgSecretOf(await dbSecret(true)),
    allowed_updates: ['callback_query', 'message', 'chat_member', 'my_chat_member'], max_connections: 40,
  });
  if (!hook.ok) return json({ ok: false, error: 'Webhook ulanmadi', telegram: hook.why }, 502);
  await tg('setMyCommands', { commands: [
    { command: 'menu', description: 'Bo‘limlar' },
    { command: 'dokon', description: 'Do‘kon ochish (ariza)' },
    { command: 'sayt', description: 'Saytni ochish' },
    { command: 'zakaz', description: 'Ochiq zakazlar' },
    { command: 'bugun', description: 'Bugungi hisob' },
    { command: 'ish', description: 'Kuryer: ishdaman yoki dam olaman' },
    { command: 'holat', description: 'Qaysi panellarga ulangan' },
    { command: 'ovoz', description: 'Baland qo‘ng‘iroq ovozi' },
    { command: 'yordam', description: 'Bot nima qiladi' },
    { command: 'stop', description: 'Xabarlarni to‘xtatish' },
  ] });
  await tg('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Saytni ochish', web_app: { url: SITE_URL + '/' } } });
  await tg('setMyDescription', { description: 'YETKAZGO: do‘kon va oshxonalardan yetkazib berish.\n\n🏪 Do‘kon ochish: ariza shu yerda, Telegramdan chiqmasdan\n🔔 Yangi zakaz xabari: kuryer bir bosishda qabul qiladi\n📊 Bugungi savdo, jamoa va panel\n\nKanalimiz: @' + CHANNEL });
  await tg('setMyShortDescription', { short_description: 'YETKAZGO — buyurtma va do‘kon xabarlari' });
  const { error } = await db.from('notify_config').update({ bot: name }).eq('id', 1);
  await db.from('tg_gate').delete().lt('created_at', new Date(Date.now() - 7 * 864e5).toISOString());
  return json({ ok: !error, bot: name, channel: await channelState() }, error ? 500 : 200);
}

type Update = {
  callback_query?: { id: string; from: { id: number }; data?: string; message?: { chat: { id: number }; message_id: number; text?: string; caption?: string; reply_markup?: { inline_keyboard?: Btn[][] } } };
  message?: { chat: { id: number; type: string }; from?: { id: number }; text?: string; contact?: { phone_number: string; user_id?: number; first_name?: string; last_name?: string }; reply_to_message?: { text?: string; from?: { is_bot?: boolean } } };
  chat_member?: { chat: { username?: string }; old_chat_member?: Member; new_chat_member?: Member };
  my_chat_member?: { chat: { username?: string }; new_chat_member?: Member };
};

type Account = { kind: string; store: string | null };
const GETS: Record<string, string> = {
  super: 'yangi do‘kon arizalari (shu yerda tasdiqlaysiz) va 10 daqiqa qabul qilinmagan buyurtmalar',
  pro: 'har yangi buyurtma, tarif eslatmasi va kunlik hisobot', admin: 'har yangi buyurtma va kuryer bo‘lmoqchi bo‘lganlar arizasi', sotuvchi: 'har yangi buyurtma',
  kuryer: 'yangi zakaz tushgani va yetkazishga tayyor buyurtmalar', ariza: 'arizangiz natijasi, keyin har yangi buyurtma va tarif eslatmasi', mijoz: 'buyurtmangiz holati',
};
const TITLE: Record<string, string> = { super: 'YETKAZGO boshqaruvi', pro: 'Egasi', admin: 'Egasi', sotuvchi: 'Sotuvchi', kuryer: 'Kuryer', ariza: 'Do‘kon egasi', mijoz: 'Mijoz' };
const accLine = (a: Account) => `<b>${TITLE[a.kind] || 'YETKAZGO'}</b>${a.store && a.kind !== 'super' ? ' • ' + esc(a.store) : ''}\nKeladi: ${GETS[a.kind] || 'xabarlar'}`;
/** Baland qo'ng'iroq: Telegram shu chatga 5 soniyagacha o'z ovozini qo'yishga ruxsat beradi */
async function sendTone(chat: number) {
  await tg('sendAudio', { chat_id: chat, audio: SITE_URL + '/ovoz/yetkaz-kuy.mp3', title: 'YETKAZGO qo‘ng‘iroq', performer: 'Zakaz ovozi', parse_mode: 'HTML',
    caption: '🔊 <b>Zakaz baland ovoz bilan kelsin</b>\n\n1. Shu ovoz ustiga bosib turing → <b>Save for Notifications</b> (Сохранить для уведомлений).\n2. Tepadagi bot nomini bosing → <b>Mute</b> (Звук / Уведомления) → <b>Customize</b> → <b>Sound</b>.\n3. Ro‘yxatdan <b>YETKAZGO qo‘ng‘iroq</b>ni tanlang va saqlang.\n\nTelefon ovozini oxirigacha ko‘taring, “Ovozsiz” va “Bezovta qilmang” rejimlarini o‘chiring.' });
}
const HELP = 'Bu <b>YETKAZGO</b> boti. Yangi buyurtma, buyurtma holati, ariza va tarif xabarlari shu yerga keladi.\n\n<b>Ulash:</b> saytda o‘z panelingizga kiring va “Telegramni ulash”ni bosing. Bitta Telegramga bir nechta panel ulash mumkin.\n\n/menu — bo‘limlar\n/holat — qayerga ulangansiz\n/ovoz — baland qo‘ng‘iroq ovozi\n/ish — kuryer: ishdaman yoki dam olaman\n/stop — xabarlarni to‘xtatish';

/* ---------------- 070: bo'limlar (pastdagi doimiy tugmalar). Har kim faqat o'z panelidagini ko'radi ---------------- */
type Section = 'ish' | 'dokon' | 'sayt' | 'zakaz' | 'bugun' | 'jamoa' | 'ariza' | 'panel' | 'ovoz' | 'holat' | 'yordam' | 'menu';
const LABEL: Record<Exclude<Section, 'menu'>, string> = { ish: '🛵 Ishdaman / Dam olaman', dokon: '🏪 Do‘kon ochish', sayt: '🛍 Saytni ochish', zakaz: '📦 Zakazlar', bugun: '📊 Bugun', jamoa: '👥 Jamoa', ariza: '🆕 Arizalar', panel: '🖥 Panelni ochish', ovoz: '🔊 Zakaz ovozi', holat: '🔗 Qayerga ulangan', yordam: '❓ Yordam' };
const sectionOf = (t: string): Section | null => {
  const c = /^\/(menu|ish|dokon|sayt|zakaz|bugun|jamoa|ariza|panel|ovoz|holat|yordam|help)\b/.exec(t)?.[1];
  if (/^\/start dokon\b/.test(t)) return 'dokon';
  return c ? (c === 'help' ? 'yordam' : c as Section) : (Object.keys(LABEL) as (keyof typeof LABEL)[]).find((k) => LABEL[k] === t) ?? null;
};
const STAFF = ['pro', 'admin', 'sotuvchi', 'kuryer'];
/** Rolga qarab menyu. Bir odam bir nechta panelga ulangan bo'lsa hammasi qo'shiladi */
function menuFor(list: Account[]): Keyboard {
  const has = (...k: string[]) => list.some((a) => k.includes(a.kind));
  const all: (keyof typeof LABEL)[] = [];
  if (has('super')) all.push('ariza');
  if (!has('super', 'ariza', ...STAFF)) all.push('dokon', 'sayt');
  if (has('kuryer')) all.push('ish');
  if (has(...STAFF) || !has('super')) all.push('zakaz');
  if (has('super', ...STAFF)) all.push('bugun');
  if (has('pro')) all.push('jamoa');
  if (list.length) all.push('panel');
  if (has('super', ...STAFF)) all.push('ovoz');
  if (list.length) all.push('holat');
  if (has('super', 'ariza', ...STAFF)) all.push('sayt');
  all.push('yordam');
  const rows: { text: string }[][] = [];
  for (let i = 0; i < all.length; i += 2) rows.push(all.slice(i, i + 2).map((k) => ({ text: LABEL[k] })));
  return { keyboard: rows, resize_keyboard: true, is_persistent: true };
}
/** null — baza javob bermadi: "ulanmagansiz" deb yolg'on aytilmaydi */
const accounts = async (chat: number): Promise<Account[] | null> => { const { data, error } = await db.rpc('bot_chat_accounts', { p_chat: chat }); return error ? null : (data as Account[] | null) || []; };
const PANEL_URL: Record<string, string> = { super: '/admin/', pro: '/panel/', admin: '/panel/', sotuvchi: '/panel/', kuryer: '/courier/', ariza: '/panel/', mijoz: '/orders/' };
/** Panel tugmalari: Telegram ichida, parolsiz ochiladi. Admin panel esa har doim parol bilan (saytda) */
const panelKeys = (list: Account[]): Btn[][] => {
  const seenUrl = new Set<string>();
  return list.filter((a) => !seenUrl.has(PANEL_URL[a.kind]) && seenUrl.add(PANEL_URL[a.kind])).map((a) => a.kind === 'super' ? [{ text: 'Admin panel', url: SITE_URL + '/admin/' }]
    : a.kind === 'mijoz' ? [appBtn('Buyurtmalarim', '/orders/')] : [appBtn(a.kind === 'kuryer' ? 'Kuryer paneli' : 'Do‘kon paneli', PANEL + '&p=' + encodeURIComponent(PANEL_URL[a.kind]))]);
};
const STATUS: Record<string, string> = { YANGI: '🔔 Yangi, qabul qilinmagan', TASDIQLANDI: '✅ Qabul qilingan', TAYYORLANMOQDA: '👨‍🍳 Tayyorlanmoqda', KURYERDA: '🛵 Kuryerda' };
const PAY: Record<string, string> = { CASH: 'Naqd', TRANSFER: 'Kartaga o‘tkazma', CLICK: 'Click', PAYME: 'Payme' };
const ago = (iso: string) => { const m = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000)); return m < 1 ? 'hozirgina' : m < 60 ? `${m} daqiqa oldin` : m < 1440 ? `${Math.floor(m / 60)} soat oldin` : day(iso); };
type Open = { id: number; who: 'dokon' | 'menda' | 'yangi' | 'mijoz'; status: string; store: string; total: number; pickup: boolean; pay: string; paid: boolean; courier: string | null; at: string; place: string; token: string | null; items: string | null };
type Today = {
  owner: { store: string; sum: number; n: number; was: number; open: number; until: string | null }[]; seller: { store: string; done: number; open: number; out: number }[];
  courier: { store: string; done: number; fee: number; cash: number }[]; super: { stores: number; apps: number; orders: number; done: number; nolink: number } | null;
};
const BUSY = 'Hozir ma’lumot olib bo‘lmadi. Bir daqiqadan keyin yana bosing.';

async function openOrders(chat: number, list: Account[]): Promise<void> {
  const { data, error } = await db.rpc('bot_open_orders', { p_chat: chat });
  if (error) { await say(chat, BUSY); return; }
  const d = data as { total: number; list: Open[] };
  if (!d.total) { await say(chat, list.some((a) => STAFF.includes(a.kind)) ? '📦 <b>Ochiq zakaz yo‘q</b>\n\nYangi zakaz tushsa, shu yerga darrov xabar keladi.' : '📦 <b>Hozir ochiq buyurtmangiz yo‘q</b>\n\nBuyurtma sahifasidagi “Telegramda” tugmasini bossangiz, holati shu yerga keladi.'); return; }
  const text = `📦 <b>Ochiq zakazlar: ${d.total} ta</b>\n\n` + d.list.map((o) =>
    `<b>${orderNo(o.id)}</b> • ${ago(o.at)}\n${o.who === 'yangi' ? '🟢 Kuryer kutyapti' : STATUS[o.status] || o.status}${o.who === 'menda' ? ' (sizda)' : o.who === 'dokon' && o.courier ? ' • ' + esc(o.courier) : ''}\n` +
    (o.items ? esc(o.items.slice(0, 160)) + '\n' : '') + `${som(o.total)} • ${o.paid ? 'To‘langan' : PAY[o.pay] || o.pay}` +
    (o.who === 'mijoz' ? `\n${esc(o.store)}` : `\n${o.pickup ? '🏪 Olib ketish' : '📍 ' + esc(o.place || '—')}`)).join('\n\n') +
    (d.total > d.list.length ? `\n\nYana ${d.total - d.list.length} ta. Hammasi panelda.` : '');
  const mine = d.list.filter((o) => o.token).map((o) => [{ text: `${orderNo(o.id)} ni ko‘rish`, url: `${SITE_URL}/track/?t=${o.token}` }]);
  await say(chat, text, [...panelKeys(list.filter((a) => STAFF.includes(a.kind))), ...mine]);
}
async function today(chat: number): Promise<void> {
  const { data, error } = await db.rpc('bot_today', { p_chat: chat });
  if (error) { await say(chat, BUSY); return; }
  const t = data as Today, out: string[] = [];
  if (t.super) out.push(`<b>YETKAZGO</b>\nIshlayotgan do‘kon: <b>${t.super.stores}</b>\nKutayotgan ariza: <b>${t.super.apps}</b>\nBugungi zakaz: <b>${t.super.orders}</b>, yetkazildi: <b>${t.super.done}</b>` + (t.super.nolink ? `\n⚠️ Kuryeriga xabar bormaydigan do‘kon: <b>${t.super.nolink}</b>` : ''));
  for (const o of t.owner) out.push(`<b>${esc(o.store)}</b> • Egasi\n💰 Savdo: <b>${som(o.sum)}</b>\n✅ Yetkazildi: ${o.n} ta\n⏳ Ochiq zakaz: ${o.open} ta\nKecha: ${som(o.was)}` + (o.until ? `\nTarif: ${day(o.until)} gacha` : ''));
  for (const o of t.seller) out.push(`<b>${esc(o.store)}</b> • Sotuvchi\n✅ Yetkazildi: ${o.done} ta\n⏳ Ochiq zakaz: ${o.open} ta` + (o.out ? `\n⚠️ Tugagan mahsulot: ${o.out} ta. Panelda yangilang.` : ''));
  for (const o of t.courier) out.push(`${o.store ? `<b>${esc(o.store)}</b> • ` : ''}Kuryer\n✅ Yetkazdingiz: <b>${o.done} ta</b>\n🛵 Yetkazish puli: ${som(o.fee)}` + (o.cash ? `\n💵 Do‘konga topshiriladigan naqd: <b>${som(o.cash)}</b>` : ''));
  await say(chat, out.length ? '📊 <b>Bugun</b>\n\n' + out.join('\n\n') : 'Bu bo‘lim panelga ulanganlar uchun. Saytda o‘z panelingizga kiring va “Telegramni ulash”ni bosing.');
}
async function team(chat: number): Promise<void> {
  const { data, error } = await db.rpc('bot_team', { p_chat: chat });
  if (error) { await say(chat, BUSY); return; }
  const list = (data as State[]) || [];
  if (!list.length) { await say(chat, 'Bu bo‘lim faqat do‘kon egasi uchun.'); return; }
  const miss = list.some((s) => !s.sotuvchi || !s.kuryer);
  await say(chat, '👥 <b>Jamoa: kimga zakaz xabari boradi</b>\n\n' + list.map((s) => `<b>${esc(s.store)}</b>\n${teamLine(s)}`).join('\n\n') +
    (miss ? '\n\n<b>Ulash:</b> u odam o‘z telefonida paneliga kiradi va “Telegramni ulash”ni bosadi. Ulangani shu yerda sizga ham aytiladi.' : ''), [[{ text: 'Do‘kon paneli', web_app: { url: SITE_URL + PANEL } }]]);
}
/** 075: kuryer ishda yoki dam olyapti */
type Duty = { courier: boolean; on: boolean; closed: string[]; left?: number };
const openLeft = async (chat: number) => Number((await db.rpc('chat_open_orders', { p_chat: chat })).data) || 0;
const dutyText = (d: Duty) => d.on ? '🟢 <b>Siz ishdasiz</b>\n\nYangi zakazlar shu yerga keladi. Dam olsangiz, pastdagi tugmani bosing.'
  : '☕ <b>Siz dam olyapsiz</b>\n\nSizga yangi zakaz kelmaydi.' + (d.left ? ` Qo‘lingizda <b>${d.left} ta zakaz</b> bor: uni yetkazib qo‘ying.` : '') + (d.closed.length ? ` Boshqa kuryer ishda emas: <b>${d.closed.map(esc).join(', ')}</b> hozir yetkazishga zakaz olmayapti.` : ' Zakazlar boshqa kuryerga boradi.') + '\n\nIshga chiqsangiz, “Ishdaman”ni bosing.';
const dutyKeys = (d: Duty): Btn[][] => [[d.on ? { text: '☕ Dam olaman', callback_data: 'kd:0' } : { text: '🟢 Ishdaman', callback_data: 'kd:1' }]];
async function duty(chat: number): Promise<void> {
  const { data, error } = await db.rpc('bot_duty', { p_chat: chat });
  const d = data as Duty | null;
  if (d?.courier && !d.on) d.left = await openLeft(chat);
  await say(chat, error || !d ? BUSY : d.courier ? dutyText(d) : 'Bu bo‘lim faqat kuryer uchun.', d?.courier ? dutyKeys(d) : undefined);
}
async function onDuty(q: NonNullable<Update['callback_query']>, on: boolean) {
  const { data, error } = await db.rpc('bot_duty', { p_chat: q.message!.chat.id, p_on: on });
  const d = data as Duty | null;
  if (error || !d?.courier) { await tg('answerCallbackQuery', { callback_query_id: q.id, text: error || !d ? 'Hozir bo‘lmadi. Yana bosing.' : 'Bu tugma faqat kuryer uchun', show_alert: true }); return json({ ok: false }); }
  if (!d.on) d.left = await openLeft(q.message!.chat.id);
  await Promise.all([tg('answerCallbackQuery', { callback_query_id: q.id, text: d.on ? 'Siz ishdasiz' : d.left ? `Qo‘lingizda ${d.left} ta zakaz bor` : 'Dam oling' }),
    tg('editMessageText', { chat_id: q.message!.chat.id, message_id: q.message!.message_id, text: dutyText(d), parse_mode: 'HTML', reply_markup: { inline_keyboard: dutyKeys(d) } })]);
  return json({ ok: true });
}
/** Kutayotgan arizalar: har biri o'z tugmalari bilan */
async function pending(chat: number): Promise<void> {
  if (!(await admins()).map(Number).includes(chat)) { await say(chat, 'Bu bo‘lim faqat YETKAZGO boshqaruvi uchun.'); return; }
  const { data, count, error } = await db.from('stores').select('id', { count: 'exact' }).eq('status', 'PENDING').order('created_at').limit(5);
  if (error) { await say(chat, BUSY); return; }
  const ids = (data as { id: string }[]) || [];
  if (!ids.length) { await say(chat, '🆕 <b>Kutayotgan ariza yo‘q</b>\n\nYangi ariza kelsa, shu yerga darrov xabar keladi.'); return; }
  for (const { id } of ids) { const a = await loadApp(id); if (a) await say(chat, appText(a), appKeyboard(id)); }
  if ((count || 0) > ids.length) await say(chat, `Yana ${(count || 0) - ids.length} ta ariza bor.`, [[{ text: 'Hammasini ko‘rish', url: SITE_URL + '/admin/?b=apps' }]]);
}
async function section(chat: number, k: Section): Promise<void> {
  if (k === 'ovoz') return sendTone(chat);
  const list = await accounts(chat);
  if (!list) { await say(chat, BUSY); return; }
  if (k === 'sayt') { await say(chat, '🛍 <b>YETKAZGO</b>\n\nDo‘kon va oshxonalardan uyingizgacha yetkazib berish. Sayt shu yerning o‘zida ochiladi.\n\nBrauzer uchun: ' + SITE_URL.replace('https://', ''), [[appBtn('🛍 Saytni ochish', '/')]]); return; }
  if (k === 'dokon' || (k === 'menu' && !list.length)) return welcome(chat, list, k === 'dokon');
  if (k === 'ish') return duty(chat);
  if (k === 'zakaz') return openOrders(chat, list);
  if (k === 'bugun') return today(chat);
  if (k === 'jamoa') return team(chat);
  if (k === 'ariza') return pending(chat);
  if (k === 'panel') { await say(chat, list.length ? '🖥 Qaysi panelni ochamiz?' : HELP, list.length ? panelKeys(list) : [[appBtn('Do‘kon ochish', APPLY)], [appBtn('Saytni ochish', '/')]]); return; }
  if (k === 'yordam') { await say(chat, HELP, menuFor(list)); return; }
  await say(chat, list.length ? '<b>Ulangan:</b>\n\n' + list.map(accLine).join('\n\n') : k === 'holat' ? 'Hali ulanmagansiz. Saytda o‘z panelingizga kiring va “Telegramni ulash”ni bosing.' : HELP, menuFor(list));
  if (k === 'holat' && list.some((a) => a.kind === 'super')) await say(chat, channelLine((await channelState()).admin));
}
/** Yangi odam yoki "Do'kon ochish": ariza Telegramdan chiqmasdan to'ldiriladi */
async function welcome(chat: number, list: Account[], ask: boolean): Promise<void> {
  if (ask && list.some((a) => ['pro', 'ariza'].includes(a.kind))) { await say(chat, 'Sizda do‘kon bor: <b>' + esc(list.find((a) => ['pro', 'ariza'].includes(a.kind))!.store || 'do‘koningiz') + '</b>. Holati va sozlamasi panelda.', [[appBtn('Panelni ochish', PANEL)]]); return; }
  const { data } = await db.from('plans').select('price,period_days').eq('id', 'TRIAL').maybeSingle();
  const t = data as { price: number; period_days: number } | null;
  const left = t && !t.price ? Number((await db.rpc('trial_left', {})).data ?? 0) : 0; // 080: joy to'lgan bo'lsa bepul deb aytilmaydi
  const free = t && left > 0 ? `${t.period_days} kun bepul ishlaysiz. ` : '';
  if (!ask) await say(chat, 'Assalomu alaykum! 👋\nBu <b>YETKAZGO</b> boti: do‘kon va oshxonalardan yetkazib berish.', menuFor(list));
  await say(chat, `🏪 <b>Do‘koningizni YETKAZGO’ga qo‘shing</b>\n\n${free}Ariza shu yerda, Telegramdan chiqmasdan to‘ldiriladi:\n\n1. “Do‘kon ochish”ni bosing\n2. Telefon raqamingizni bir bosishda yuboring\n3. Do‘kon nomi, manzili va rasmini kiriting\n\nJavobi shu botga keladi.` + (ask ? '' : '\n\nBuyurtma bermoqchimisiz? “Saytni ochish”ni bosing.'),
    [[appBtn('🏪 Do‘kon ochish', APPLY)], ...(ask ? [] : [[appBtn('🛍 Saytni ochish', '/')], [appBtn('🔑 Panelim bor, kirish', PANEL)]])]);
}
/** Ulandi: rahmat, nima kelishi va (egasiga) jamoasidan kim ulanmagani */
async function thanks(chat: number, r: Linked): Promise<void> {
  const a = r.account!, list = (await accounts(chat)) || [a];
  const name = r.name && !/^(sotuvchi|kuryer|admin|egasi)\b/i.test(r.name) ? ', ' + esc(r.name.trim().split(/\s+/)[0]) : '';
  const what: Record<string, string[]> = {
    super: ['yangi do‘kon arizalari (shu yerda tasdiqlaysiz)', '10 daqiqa qabul qilinmagan zakazlar', 'mijoz va do‘kon murojaatlari'], pro: ['har yangi zakaz', 'har kuni kechqurun savdo hisoboti', 'tarif eslatmasi'],
    admin: ['har yangi zakaz', 'kuryer bo‘lmoqchi bo‘lganlar arizasi'], sotuvchi: ['har yangi zakaz', 'zakaz bekor bo‘lsa yoki turib qolsa'], kuryer: ['har yangi zakaz, manzili va xaritasi bilan', 'zakaz bekor bo‘lsa yoki sizdan olinsa'],
    ariza: ['arizangiz javobi', 'tasdiqlangach har yangi zakaz'], mijoz: ['buyurtmangiz holati'],
  };
  let text = `🎉 <b>Rahmat${name}! Ulandingiz</b>\n\n<b>${TITLE[a.kind] || 'YETKAZGO'}</b>${a.store && a.kind !== 'super' ? ' • ' + esc(a.store) : ''}\n\nEndi shu yerga keladi:\n${(what[a.kind] || ['xabarlar']).map((x) => '• ' + x).join('\n')}\n\nSayt yopiq bo‘lsa ham keladi. Bu chat ovozini o‘chirmang.`;
  if (a.kind === 'kuryer') text += '\n\n☕ Dam olsangiz pastdagi “🛵 Ishdaman / Dam olaman”ni bosing: siz yo‘qligingizda do‘konga zakaz tushmaydi.';
  if (a.kind === 'pro') {
    const { data } = await db.rpc('bot_team', { p_chat: chat });
    const t = ((data as State[]) || []).filter((s) => s.store === a.store);
    if (t.length) text += `\n\n👥 <b>Jamoangiz</b>\n${teamLine(t[0])}`;
  }
  await say(chat, text + '\n\nPastdagi tugmalar — bo‘limlar 👇', menuFor(list));
  if (['sotuvchi', 'kuryer'].includes(a.kind)) await sendTone(chat);
  if (a.kind === 'ariza') await askJoin(chat);
}
type Linked = { ok: boolean; why?: string; account?: Account; name?: string | null; fresh?: boolean; news?: News | null };
const uuidOf = (hex: string) => hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');

/** 089: bir xabarda bir necha zakaz. Faqat bosilgan zakazning yozuvi va tugmalari o'zgaradi, qolganlari turadi */
function many(q: NonNullable<Update['callback_query']>, order: number): ((mark: string, keys?: Btn[]) => Promise<unknown>) | null {
  const text = q.message!.text || '', rows = q.message!.reply_markup?.inline_keyboard || [];
  if (!/^🔔 \d+ ta yangi buyurtma/.test(text)) return null;
  const mine = (row: Btn[]) => row.some((b) => new RegExp(`^k[abn]:${order}$`).test(b.callback_data || ''));
  return (mark, keys) => {
    const head = new RegExp(`(Yangi buyurtma ${orderNo(order)})(?!\\d)[^\\n]*`);
    const at = rows.findIndex(mine), rest = rows.filter((row) => !mine(row));
    if (keys) rest.splice(at < 0 ? 0 : at, 0, keys);
    return tg('editMessageText', { chat_id: q.message!.chat.id, message_id: q.message!.message_id, text: esc(text).replace(head, (_, h) => `<b>${h}</b> — ${mark}`), parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: rest } });
  };
}

/** Kuryer xabar ostidagi “Qabul qilaman”ni bosdi. Yangi raqamda avval qo'ng'iroq so'raladi (paneldagi qoida) */
async function onTake(q: NonNullable<Update['callback_query']>, order: number, called: boolean) {
  const chat = q.message!.chat.id, mid = q.message!.message_id;
  const { data, error } = await db.rpc('bot_accept', { p_chat: chat, p_order: order, p_called: called });
  const r = data as { ok: boolean; why?: string; text?: string; phone?: string; name?: string } | null;
  const rest = (q.message!.reply_markup?.inline_keyboard || []).filter((row) => !row.some((b) => /^k[abn]:/.test(b.callback_data || '')));
  const old = esc((q.message!.text || '').split('\n\n📞 ')[0]);
  const edit = (text: string, keys: Btn[][]) => tg('editMessageText', { chat_id: chat, message_id: mid, text, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: keys } });
  const note = (text: string, alert = false) => tg('answerCallbackQuery', { callback_query_id: q.id, text: text.slice(0, 190), show_alert: alert });
  if (error || !r) { await note('Hozir bo‘lmadi. Yana bosing yoki panelda qabul qiling.', true); return json({ ok: false }); }
  const part = many(q, order);
  if (part && r.why !== 'begona') {
    if (r.ok) await Promise.all([note('Qabul qilindi'), part('✅ siz oldingiz')]);
    else if (r.why === 'call') await Promise.all([note('Yangi raqam: avval qo‘ng‘iroq qiling'), part(`📞 ${esc(r.name || 'Mijoz')}: ${esc(phone(r.phone || ''))}`, [{ text: '✅ Gaplashdim: ' + orderNo(order), callback_data: 'kb:' + order }, { text: '🙅 Ololmayman', callback_data: 'kn:' + order }])]);
    else await Promise.all([note(r.text || 'Zakaz topilmadi', true), part('⚪️ ' + esc(r.text || 'Zakaz topilmadi'))]);
    return json({ ok: true });
  }
  if (r.ok) { await Promise.all([note('Qabul qilindi'), edit(old + '\n\n✅ <b>Siz qabul qildingiz</b>\nOlganingizda va yetkazganingizda panelda belgilang.', rest)]); return json({ ok: true }); }
  if (r.why === 'call') {
    await Promise.all([note('Yangi raqam: avval qo‘ng‘iroq qiling'), edit(old + `\n\n📞 <b>Yangi raqam. Avval qo‘ng‘iroq qiling:</b>\n${esc(r.name || 'Mijoz')}: ${esc(phone(r.phone || ''))}`, [[{ text: '✅ Gaplashdim, qabul qilaman', callback_data: 'kb:' + order }], [{ text: '🙅 Men ololmayman', callback_data: 'kn:' + order }], ...rest])]);
    return json({ ok: true });
  }
  if (r.why === 'begona') { await note('Bu zakaz sizga tegishli emas', true); return json({ ok: true }); }
  await Promise.all([note(r.text || 'Zakaz topilmadi', true), edit(old + '\n\n⚪️ ' + esc(r.text || 'Zakaz topilmadi'), rest.filter((row) => row.some((b) => b.web_app)))]);
  return json({ ok: true });
}

/** 075: “Men ololmayman” — zakaz yopilmaydi, boshqa kuryerlarda qoladi */
async function onDecline(q: NonNullable<Update['callback_query']>, order: number) {
  const chat = q.message!.chat.id, mid = q.message!.message_id;
  const { data, error } = await db.rpc('bot_decline', { p_chat: chat, p_order: order });
  const r = data as { ok: boolean; why?: string; text?: string; left?: number } | null;
  if (error || !r) { await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Hozir bo‘lmadi. Yana bosing.', show_alert: true }); return json({ ok: false }); }
  const old = esc((q.message!.text || '').split('\n\n📞 ')[0]);
  const rest = (q.message!.reply_markup?.inline_keyboard || []).filter((row) => !row.some((b) => /^k[abn]:/.test(b.callback_data || '')));
  const edit = (text: string, keys: Btn[][]) => tg('editMessageText', { chat_id: chat, message_id: mid, text, parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: keys } });
  const part = many(q, order);
  if (part && (r.ok || r.text)) {
    await Promise.all([tg('answerCallbackQuery', { callback_query_id: q.id, text: (r.ok ? (r.left ? 'Boshqa kuryerlarda qoldi' : 'Do‘konga aytdik') : r.text!).slice(0, 190), show_alert: !r.ok }),
      r.ok ? part('🙅 ololmayman dedingiz', [{ text: '✅ Fikrim o‘zgardi: ' + orderNo(order), callback_data: 'ka:' + order }]) : part('⚪️ ' + esc(r.text!))]);
    return json({ ok: true });
  }
  if (!r.ok) { await Promise.all([tg('answerCallbackQuery', { callback_query_id: q.id, text: (r.text || 'Bu zakaz sizga tegishli emas').slice(0, 190), show_alert: true }), ...(r.text ? [edit(old + '\n\n⚪️ ' + esc(r.text), rest.filter((row) => row.some((b) => b.web_app)))] : [])]); return json({ ok: true }); }
  await Promise.all([tg('answerCallbackQuery', { callback_query_id: q.id, text: r.left ? 'Boshqa kuryerlarda qoldi' : 'Do‘konga aytdik' }),
    edit(old + `\n\n🙅 <b>Ololmasligingizni aytdingiz</b>\n${r.left ? 'Zakaz boshqa kuryerlarda qoldi.' : 'Do‘konga aytdik, u boshqa kuryer topadi.'}`, [[{ text: '✅ Fikrim o‘zgardi, qabul qilaman', callback_data: 'ka:' + order }]])]);
  return json({ ok: true });
}

/* ---------------- 071: Telegram ichida ochilgan sayt (/tg/) ---------------- */
const CORS = { 'Access-Control-Allow-Origin': SITE_URL, 'Access-Control-Allow-Headers': 'content-type,x-tg-init,apikey,authorization', 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
type AppState = { accounts: { id: string; kind: string; store: string | null }[]; phone: string | null; name: string | null; taken: string | null; free: boolean };
/** Kirish kaliti: bir martalik, faqat shu odamning o'ziga (Telegram imzosi tekshirilgan) */
async function ticket(user: string): Promise<string | null> {
  const { data: u } = await db.auth.admin.getUserById(user);
  if (!u?.user?.email) return null;
  const { data } = await db.auth.admin.generateLink({ type: 'magiclink', email: u.user.email });
  return data?.properties?.hashed_token ?? null;
}
async function onApp(req: Request): Promise<Response> {
  const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
  const me = whoIs(req.headers.get('x-tg-init') || '', BOT_TOKEN);
  if (!me) return out({ ok: false, why: 'eski' }, 401);
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* */ }
  const { data, error } = await db.rpc('bot_app_state', { p_chat: me.id });
  if (error) return out({ ok: false, why: 'baza' }, 503);
  const s = data as AppState;
  if (b.a === 'holat') return out({ ok: true, accounts: s.accounts, phone: s.phone, name: s.name || [me.first_name, me.last_name].filter(Boolean).join(' '), taken: !!s.taken, free: s.free });
  if (b.a === 'kir') {
    const a = s.accounts.find((x) => x.id === b.id);
    if (!a) return out({ ok: false, why: 'begona' }, 403);
    if (a.kind === 'super') return out({ ok: false, why: 'parol' }, 403); // boshqaruv paneli faqat parol bilan
    const t = await ticket(a.id);
    return t ? out({ ok: true, ticket: t, kind: a.kind }) : out({ ok: false, why: 'baza' }, 503);
  }
  // Raqamda do'konsiz hisob bor va raqamni Telegram tasdiqlagan: arizasini davom ettiradi
  if (b.a === 'davom') {
    if (!s.taken || !s.free) return out({ ok: false, why: 'parol' }, 403);
    const t = await ticket(s.taken);
    return t ? out({ ok: true, ticket: t }) : out({ ok: false, why: 'baza' }, 503);
  }
  // Hisobiga kirgan odam: shu Telegram o'zi ulanadi
  if (b.a === 'ula') {
    const { data: u } = await db.auth.getUser(String(b.jwt || ''));
    if (!u?.user) return out({ ok: false, why: 'kirish' }, 401);
    const { data: l, error: e } = await db.rpc('bot_link_user', { p_user: u.user.id, p_chat: me.id });
    const r = l as Linked | null;
    if (e || !r) return out({ ok: false, why: 'baza' }, 503);
    if (r.ok && r.fresh && r.account!.kind !== 'mijoz') { await thanks(me.id, r); if (r.news) await post.tellOwner(r.news, true); }
    return out({ ok: r.ok, why: r.why, kind: r.account?.kind });
  }
  return out({ ok: false }, 400);
}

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
  // Ariza oynasida “Raqamni yuborish” bosildi: Telegram odamning o'z raqamini yuboradi (birovniki qabul qilinmaydi)
  if (u.message?.contact && u.message.chat.type === 'private') {
    const c = u.message.contact, mine = c.user_id === u.message.chat.id;
    const ok = mine && (await db.rpc('bot_phone_save', { p_chat: u.message.chat.id, p_phone: c.phone_number.replace(/\D/g, ''), p_name: [c.first_name, c.last_name].filter(Boolean).join(' ') })).data === true;
    if (!ok) await say(u.message.chat.id, mine ? 'Faqat O‘zbekiston raqami (+998) qabul qilinadi. Arizada raqamingizni qo‘lda yozing.' : 'O‘zingizning raqamingizni yuboring.', [[appBtn('🏪 Arizani ochish', APPLY)]]);
    return json({ ok });
  }
  if (u.message && u.message.chat.type !== 'private') return json({ ok: true }); // guruhda jim turadi
  if (u.message && await helpReply(u.message, text)) return json({ ok: true }); // 063
  // Panel: "Telegramni ulash" → /start u<bir martalik kod>
  const link = /^\/start u([0-9a-f]{32})$/.exec(text)?.[1];
  if (u.message && link) {
    const { data, error } = await db.rpc('bot_link_account', { p_code: uuidOf(link), p_chat: u.message.chat.id });
    const r = data as Linked | null, chat = u.message.chat.id;
    if (error || !r) await say(chat, 'Hozir ulab bo‘lmadi. Bir daqiqadan keyin saytdagi tugmani yana bosing.');
    else if (!r.ok) await say(chat, r.why === 'many' ? 'Bu panelga 5 ta Telegram ulangan. Avval birida /stop yozing.' : 'Havola eskirgan. Saytga qayting, sahifani yangilang va “Telegramni ulash”ni yana bosing.');
    else if (r.fresh === false) await say(chat, `✅ <b>Siz allaqachon ulangansiz</b>\n\n${accLine(r.account!)}`, menuFor((await accounts(chat)) || [r.account!]));
    else { await thanks(chat, r); if (r.news) await post.tellOwner(r.news, true); }
    return json({ ok: true });
  }
  if (u.message && /^\/stop\b/.test(text)) {
    const n = await post.lost(u.message.chat.id);
    await say(u.message.chat.id, n === null ? 'Hozir bajarilmadi. Birozdan keyin yana yozing.' : n > 0 ? 'Xabarlar to‘xtatildi. Qayta yoqish: paneldagi “Telegramni ulash”.' : 'Siz hech qaysi panelga ulanmagansiz.', n ? { remove_keyboard: true } : undefined);
    return json({ ok: true });
  }
  if (u.message && !/^\/start [0-9a-f]{32}$/.test(text)) {
    await section(u.message.chat.id, sectionOf(text) || 'menu');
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
    await tg('answerCallbackQuery', { callback_query_id: q.id, ...(yes === false ? { text: 'Hali obuna bo‘lmagansiz. Avval “Kanalga obuna bo‘lish”ni bosing.', show_alert: true } : { text: 'Rahmat!' }) });
    if (yes !== false) await passJoin(q.message.chat.id);
    return json({ ok: true });
  }
  const take = /^k([ab]):(\d{1,15})$/.exec(q.data);
  if (take) return onTake(q, Number(take[2]), take[1] === 'b');
  const no = /^kn:(\d{1,15})$/.exec(q.data);
  if (no) return onDecline(q, Number(no[1]));
  if (q.data === 'kd:0' || q.data === 'kd:1') return onDuty(q, q.data === 'kd:1');
  const [act, id] = q.data.split(':');
  if (!UUID.test(id || '')) { await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Noto‘g‘ri tugma' }); return json({ ok: true }); }
  const chat = q.message.chat.id, mid = q.message.message_id;
  const pic = !q.message.text && !!q.message.caption; // chek rasmi: matni rasm ostida turadi
  const original = esc(q.message.text || q.message.caption || '');
  const rewrite = (text: string) => tg(pic ? 'editMessageCaption' : 'editMessageText', { chat_id: chat, message_id: mid, ...(pic ? { caption: text } : { text }), parse_mode: 'HTML', disable_web_page_preview: true });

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
      await tg('editMessageText', { chat_id: chat, message_id: mid, text: appText(t) + '\n\nBepul joylar tugadi, ariza 15 kunlik tarifga o‘tdi.', parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: appKeyboard(id) } });
      await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Bepul joy tugagan. Endi bu ariza to‘lovli: ' + som(t.amount) + '. Chek kelgach qayta bosing.', show_alert: true });
      return json({ ok: true });
    }
    if (act === 'ok' && t && t.status === 'PENDING' && t.is_trial && !t.amount) {
      await tg('editMessageReplyMarkup', { chat_id: chat, message_id: mid, reply_markup: { inline_keyboard: confirmTrialKeyboard(id) } });
      await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Do‘kon joylashuvi, rasmi va videosini ko‘rdingizmi?' });
      return json({ ok: true });
    }
    // 081: to'lovli ariza cheksiz ochilmaydi; avval uch qiymat ko'rsatiladi
    if (act === 'ok' && t && t.status === 'PENDING' && t.amount !== 0) {
      const p = await lastPay(id);
      if (!p) { await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Chek hali kelmagan. Telegramda kelgan bo‘lsa, panelda summa, vaqt va kartani yozib tasdiqlang.', show_alert: true }); return json({ ok: true }); }
      await tg('editMessageText', { chat_id: chat, message_id: mid, text: appText(t) + '\n\n💳 <b>Chek</b>\n' + payText(p, t.amount), parse_mode: 'HTML', disable_web_page_preview: true, reply_markup: { inline_keyboard: [...(payLow(p, t.amount) ? [] : [[{ text: '✅ Uchalasi to‘g‘ri, tasdiqlash', callback_data: 'ox:' + id }]]), [{ text: '↩ Orqaga', callback_data: 'bk:' + id }]] } });
      await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Summa, vaqt va kartani chek bilan solishtiring' });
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
    await rewrite(original + '\n\n⚠️ Ariza topilmadi (o‘chirilgan).');
    await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Ariza topilmadi' });
    return json({ ok: true });
  }

  const a = await loadApp(id);
  const stamp = when(new Date().toISOString());
  let tail = '', alert = '';
  if (res === 'approved') {
    tail = `✅ <b>Tasdiqlandi</b> — ${stamp}\nDo‘kon ishga tushdi` + (waits(a) ? '. Muddat birinchi mahsulot joylangach boshlanadi.' : a?.plan_paid_until ? `, tarif ${day(a.plan_paid_until)} gacha.` : '.');
    alert = 'Tasdiqlandi — do‘kon ishga tushdi';
  } else if (res === 'rejected') {
    tail = `❌ <b>Rad etildi</b> — ${stamp}`; alert = 'Ariza rad etildi';
  } else if (res === 'already_approved') {
    tail = '✅ Bu ariza allaqachon tasdiqlangan' + (a?.plan_paid_until && !waits(a) ? ` (tarif ${day(a.plan_paid_until)} gacha).` : '.'); alert = 'Allaqachon tasdiqlangan';
  } else if (res === 'already_blocked') {
    tail = '❌ Bu ariza allaqachon rad etilgan / bloklangan.'; alert = 'Allaqachon rad etilgan';
  } else {
    await tg('answerCallbackQuery', { callback_query_id: q.id, text: 'Bajarib bo‘lmadi' });
    return json({ ok: false });
  }
  await rewrite(original + '\n\n' + tail);
  await tg('answerCallbackQuery', { callback_query_id: q.id, text: alert });
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (req.headers.has('x-tg-init')) return onApp(req).catch(() => new Response('{"ok":false,"why":"baza"}', { status: 503, headers: CORS }));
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
  if (event === 'plan_check') return onPlanCheck(storeId);
  return json({ error: 'event: new_app, plan_check, approved yoki setup' }, 400);
});
