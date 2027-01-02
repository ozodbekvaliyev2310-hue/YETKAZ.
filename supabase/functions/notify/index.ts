// =====================================================================
// YETKAZGO — xabarlar: telefon bildirishnomasi (Web Push, sayt yopiq bo'lsa ham) va Telegram
// Deploy:  supabase functions deploy notify --no-verify-jwt
// Maxfiy so'z: notify_config.secret (bazaning o'zi yaratadi) yoki CRON_SECRET. Ixtiyoriy secret: TELEGRAM_BOT_TOKEN (Telegram xabarlari uchun), SITE_URL (sayt manzili o'zgarsa)
// Bazadagi trigger va jadval chaqiradi (018_bildirishnomalar.sql): { event, order_id?, store_id?, status? }
// Push kalitlarini o'zi yaratadi va notify_config'ga yozadi — qo'lda sozlash yo'q.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';
import { timingSafeEqual } from 'node:crypto';
import { no } from '../_shared/raqam.ts';
import { call, long, sender } from '../_shared/tg.ts';
import * as webpush from 'npm:web-push@4.0.0';

const BOT_TOKEN = Deno.env.get('TELEGRAM_BOT_TOKEN') ?? '';
const CRON_SECRET = Deno.env.get('CRON_SECRET') ?? '';
const SITE_URL = (Deno.env.get('SITE_URL') || 'https://yetkazgo.com').replace(/\/$/, '');

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const post = sender(db);

type Payload = {
  id: number; status: string; courier_id: string | null; store_name: string; district: string | null; mfy: string | null;
  address: string | null; total: number; payment_method: string; payment_status: string; items: string | null;
  chats: (number | string)[] | null; token?: string | null; courier_name?: string | null; courier_phone?: string | null;
  /** 032: mijoz o'zi olib ketadi; missed — kelmagani uchun yopilgan */
  pickup?: boolean; missed?: boolean;
  /** 050: do'kon yozgan rad sababi (faqat mijozga) */
  reason?: string | null;
  /** 052: do'kon telefoni (faqat kechikkan zakaz, saytning adminiga) */
  phone?: string | null;
  /** 074: 'late' xabari do'kon egasiga ketyaptimi (ulanmagan bo'lsa sayt adminiga) */
  owner?: boolean;
  /** 075: zakazni hali ola oladigan kuryerlar soni ('declined') */
  left?: number;
  /** 081: topshirish kodi (faqat mijozga) */
  code?: string | null;
  /** 059: buyurtma berilgan vaqt (xodimlarga) */
  at?: string | null;
  /** 089: mo'ljal (xodimlarga) */
  mark?: string | null;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });

function same(given: string, want: string): boolean {
  const a = new TextEncoder().encode(given);
  const b = new TextEncoder().encode(want);
  return want.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}
let kept = ''; // bazadagi maxfiy so'z (har chaqiruvda qayta o'qilmasin)
async function allowed(given: string): Promise<boolean> {
  if (!given) return false;
  if (same(given, CRON_SECRET) || same(given, kept)) return true;
  const { data } = await db.from('notify_config').select('secret').eq('id', 1).maybeSingle();
  kept = (data as { secret?: string } | null)?.secret ?? '';
  return same(given, kept);
}

/** Buyurtma berilgan aniq vaqt (Toshkent): 29.12.2026, 20:42 */
const clock = (iso: string) => { const d = new Date(new Date(iso).getTime() + 5 * 36e5).toISOString(); return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)}, ${d.slice(11, 16)}`; };
const when = (o: Payload) => o.at ? `🕒 Buyurtma vaqti: ${clock(o.at)}\n` : '';
const timeOf = async (id: number) => ((await db.from('orders').select('created_at').eq('id', id).maybeSingle()).data as { created_at?: string } | null)?.created_at ?? null;
/** 081: kuryer kutilyaptimi (qaytarilgan, almashtirilgan yoki do'kon tasdiqlagan zakaz) */
const seeks = async (id: number) => !!((await db.from('orders').select('seek_at,courier_id').eq('id', id).maybeSingle()).data as { seek_at?: string | null; courier_id?: string | null } | null)?.seek_at;
const isPaid = (o: { payment_status: string }) => o.payment_status === 'NAQD_OLINDI' || o.payment_status === 'KARTA_KELDI';
/** Mijoz buyurtmani olganda aytadigan kod */
const codeLine = (o: Payload) => o.code ? `\n\n🔑 Topshirish kodi: <b>${o.code}</b>\nBuyurtmani olganda ${o.pickup ? 'do‘konga' : 'kuryerga'} ayting. Oldin aytmang.` : '';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const som = (n: number) => new Intl.NumberFormat('ru-RU').format(n).replace(/\u00a0/g, ' ') + ' so‘m';
const PAY: Record<string, string> = { CASH: 'Naqd', TRANSFER: 'Do‘kon kartasiga o‘tkazma', CLICK: 'Click', PAYME: 'Payme' };

/** 038: o'tkazma hali tasdiqlanmagan — "To'langan" deb yozilmaydi */
const waitCard = (o: Payload) => o.payment_method === 'TRANSFER' && !isPaid(o);
const shop = (o: Payload) => [o.district, o.mfy, o.address].filter(Boolean).join(', ');

function newOrderText(o: Payload): string {
  return `🔔 <b>Yangi buyurtma ${no(o.id)}</b>\n${when(o)}\n` +
    (o.items ? `${esc(o.items.slice(0, 2500))}\n` : '') +
    `Jami: <b>${som(o.total)}</b> • ${PAY[o.payment_method] || o.payment_method}\n` +
    (o.pickup ? `🏪 <b>Olib ketish</b> — mijoz o‘zi keladi\n` : `Manzil: ${esc([o.district, o.mfy, o.address].filter(Boolean).join(', ') || '—')}\n${o.mark ? `Mo‘ljal: ${esc(o.mark.slice(0, 200))}\n` : ''}`) +
    `\nMijoz kutyapti.`;
}

function readyText(o: Payload): string {
  const cash = o.payment_method === 'CASH' && !isPaid(o);
  return `🛵 <b>Yangi buyurtma ${no(o.id)}</b>\n${when(o)}\n` +
    `Olish: ${esc(o.store_name)}\n` +
    `Yetkazish: ${esc([o.district, o.mfy].filter(Boolean).join(', ') || '—')}\n` +
    (cash ? `Naqd olinadi: <b>${som(o.total)}</b>\n` : waitCard(o) ? `Kartaga o‘tkazma: chekini so‘rang, naqd olinmaydi\n` : `To‘langan — pul olinmaydi\n`) +
    `\nBirinchi qabul qilgan oladi.`;
}

/** Mijoz xaritada belgilagan aniq nuqta; belgilamagan bo'lsa null */
async function pinOf(order: number): Promise<string | null> {
  const p = (await db.rpc('order_pin', { p_order: order })).data as { lat: number; lng: number } | null;
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? `https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=${Number(p.lat).toFixed(6)},${Number(p.lng).toFixed(6)}` : null;
}
const mark = (order: number, kind: 'new' | 'ready', sent: number, all = false) => db.rpc('ring_mark', { p_order: order, p_kind: kind, p_sent: sent, p_all: all });

/** Mijozga: holatga qarab qisqa va aniq xabar. Status — trigger yuborgan (o'sha paytdagi) holat. */
function customerText(o: Payload, status: string): string | null {
  const head = `<b>${no(o.id)}</b> • ${esc(o.store_name)}`;
  const cash = o.payment_method === 'CASH' && !isPaid(o);
  const paidOnline = o.payment_status === 'KARTA_KELDI' || o.payment_status === 'REFUND_NEEDED';
  switch (status) {
    case 'TASDIQLANDI':
      return `✅ Buyurtmangiz qabul qilindi\n${head}\n\nDo‘kon tayyorlashni boshladi. ${o.pickup ? 'Tayyor bo‘lganda' : 'Kuryer yo‘lga chiqqanda'} yana xabar beramiz.` + (waitCard(o) ? `\n\n💳 Endi do‘kon kartasiga <b>${som(o.total)}</b> o‘tkazing. Karta raqami buyurtma sahifasida.` : '');
    case 'TAYYOR':
      return o.pickup ? `🛍 Buyurtmangiz tayyor! Olib ketishingiz mumkin\n${head}\n\nManzil: ${esc(shop(o))}\n` + (isPaid(o) ? 'To‘langan' : `To‘lov: <b>${som(o.total)}</b> • ${PAY[o.payment_method] || o.payment_method}`) + codeLine(o) : null;
    case 'KURYERDA':
      return `🛵 Kuryer yo‘lda!\n${head}\n\n` +
        (o.courier_name ? `Kuryer: ${esc(o.courier_name)}${o.courier_phone ? ' • ' + esc(o.courier_phone) : ''}\n` : '') +
        (cash ? `Naqd tayyorlab qo‘ying: <b>${som(o.total)}</b>` : waitCard(o) ? `Do‘kon kartasiga o‘tkazma: <b>${som(o.total)}</b>. Chek rasmini buyurtma sahifasida yuboring.` : `To‘langan — kuryerga pul berilmaydi.`) + codeLine(o);
    case 'YETKAZILDI':
      return `🎉 Buyurtma ${o.pickup ? 'olib ketildi' : 'yetkazildi'}. Xaridingiz uchun rahmat!\n${head}\n\nDo‘konni baholab qo‘ying — boshqalarga yordam beradi.`;
    case 'RAD_ETILDI':
      if (o.pickup && o.missed) return `⚠️ Buyurtma olib ketilmadi va yopildi\n${head}`;
      return `❌ Do‘kon buyurtmani qabul qila olmadi\n${head}\n\n` + (o.reason ? `Sabab: ${esc(o.reason)}\n` : '') +
        (paidOnline ? 'To‘lagan pulingiz qaytariladi.' : 'Boshqa do‘kondan buyurtma berib ko‘ring.');
    case 'BEKOR':
      return `⚠️ Buyurtma bekor qilindi\n${head}` + (paidOnline ? '\n\nTo‘lagan pulingiz qaytariladi.' : '');
    default:
      return null;
  }
}

type Msg = { title: string; body: string; url: string; tag: string; urgent?: boolean };
type Dev = { endpoint: string; p256dh: string; auth: string };
const items = (o: Payload) => (o.items || '').slice(0, 300);
const place = (o: Payload) => o.pickup ? 'Olib ketish — mijoz o‘zi keladi' : [o.district, o.mfy].filter(Boolean).join(', ');

/** 038: zakaz bir holatda turib qoldi — sotuvchi nima qilishi kerak */
const STUCK: Record<string, (o: Payload) => string> = {
  TASDIQLANDI: (o) => o.pickup ? 'Qabul qilingan, lekin tayyorlash boshlanmagan. Mijoz kutyapti.' : 'Mijoz kutyapti. Mahsulotni olib, “Oldim — yo‘ldaman”ni bosing.',
  TAYYORLANMOQDA: (o) => o.pickup ? 'Tayyor bo‘lish vaqti o‘tdi. Tayyor bo‘lsa “Tayyor”ni bosing.' : 'Mijoz kutyapti. Mahsulotni olib, “Oldim — yo‘ldaman”ni bosing.',
  KURYERDA: () => 'Yetkazilgan bo‘lsa, mijozdagi kodni yozib “Yetkazildi”ni bosing.',
};

/** Telefon ekranidagi qisqa matn */
function pushMsg(event: string, o: Payload, status: string): Msg | null {
  const n = no(o.id), tag = 'yk-' + o.id;
  const cash = o.payment_method === 'CASH' && !isPaid(o);
  switch (event) {
    case 'new': return { title: `🔔 Yangi buyurtma ${n} — ${som(o.total)}`, body: `${when(o)}${items(o)}\n${place(o)}\nMijoz kutyapti.`, url: '/panel/', tag, urgent: true };
    case 'waiting': return { title: `⏰ Buyurtma ${n} kutyapti`, body: `${items(o)}\nHali qabul qilinmadi.`, url: '/panel/', tag, urgent: true };
    case 'late': return { title: `⚠️ ${o.store_name}: buyurtma ${n} qabul qilinmadi`, body: o.owner ? '10 daqiqadan beri hech kim qabul qilmadi. Kuryeringizga qo‘ng‘iroq qiling: 30 daqiqada buyurtma o‘zi yopiladi.' : `10 daqiqadan beri javob yo‘q, egasi botga ulanmagan. Do‘konga qo‘ng‘iroq qiling${o.phone ? ': ' + o.phone : '.'}`, url: o.owner ? '/panel/' : '/admin/', tag, urgent: true };
    case 'wait': return { title: `⏳ ${n}: kuryer hali olib ketmadi`, body: `${o.store_name}\nBuyurtmangiz kechikyapti.${o.phone ? ` Do‘konga qo‘ng‘iroq qiling: ${o.phone}` : ''}`, url: o.token ? '/track/?t=' + o.token : '/orders/', tag, urgent: true };
    case 'closed': return { title: `⚠️ Buyurtma ${n} yopildi`, body: `${o.store_name}: 12 soat ichida natijasi belgilanmadi.${o.phone ? ` Olmagan bo‘lsangiz, do‘konga qo‘ng‘iroq qiling: ${o.phone}` : ''}`, url: o.token ? '/track/?t=' + o.token : '/orders/', tag, urgent: true };
    case 'slow': return { title: `⏳ ${n}: do‘kon hali qabul qilmadi`, body: `${o.store_name}\n5 daqiqadan beri javob yo‘q.${o.phone ? ` Qo‘ng‘iroq qiling: ${o.phone}` : ''}`, url: o.token ? '/track/?t=' + o.token : '/orders/', tag, urgent: true };
    case 'ready': return { title: `🛵 Yangi buyurtma ${n}`, body: `${when(o)}${o.store_name} → ${place(o)}\n${cash ? 'Naqd olinadi: ' + som(o.total) : waitCard(o) ? 'Kartaga o‘tkazma: pulni do‘kon egasi tekshiradi' : 'To‘langan'}. Birinchi qabul qilgan oladi.`, url: '/courier/', tag, urgent: true };
    case 'nocourier': return { title: `🛵 ${n}: kuryer hali olmadi`, body: 'Kuryerga qo‘ng‘iroq qiling.', url: '/panel/', tag, urgent: true };
    case 'stuck': return { title: `⏰ Zakaz ${n} unutildimi?`, body: STUCK[o.status]?.(o) || 'Holatini belgilang.', url: '/panel/', tag, urgent: true };
    case 'declined': return { title: `🙅 ${n}: kuryer ololmayman dedi`, body: o.left ? `${place(o)}\nZakaz boshqa kuryerlarda turibdi.` : `${place(o)}\nBoshqa ishdagi kuryer yo‘q. Kuryerga qo‘ng‘iroq qiling yoki o‘zingiz yetkazing.`, url: '/panel/', tag, urgent: !o.left };
    case 'paid': return { title: `💳 ${n}: mijoz ${som(o.total)} o‘tkazdim dedi`, body: 'Chekini va kartangizni tekshirib, “Pul tushdi”ni bosing. Zakaz kutmaydi.', url: '/seller/', tag, urgent: true };
    case 'refund': return { title: `💳 ${n}: pulni qaytaring — ${som(o.total)}`, body: 'Buyurtma yopildi, mijoz esa pul o‘tkazgan. Qaytargach “Pulni qaytardim”ni bosing.', url: '/seller/', tag, urgent: true };
    case 'go': return { title: `🛵 ${n}: 5 daqiqada tayyor`, body: `${o.store_name}\nDo‘konga yo‘lga chiqing va panelda “Yo‘lga chiqdim”ni bosing.`, url: '/courier/', tag, urgent: true };
    case 'stopped': return { title: `⚠️ Buyurtma ${n} bekor bo‘ldi`, body: `${o.store_name}\nYetkazmang. Mahsulot sizda bo‘lsa, do‘konga qaytaring.`, url: '/courier/', tag, urgent: true };
    case 'cancelled': return { title: `⚠️ Buyurtma ${n} bekor qilindi`, body: `${items(o)}\nTayyorlash va yetkazishni to‘xtating.`, url: '/panel/', tag, urgent: true };
  }
  const url = o.token ? '/track/?t=' + o.token : '/orders/';
  switch (status) {
    case 'TASDIQLANDI': return { title: '✅ Buyurtmangiz qabul qilindi', body: waitCard(o) ? `${o.store_name}: endi do‘kon kartasiga ${som(o.total)} o‘tkazing. Karta raqami shu yerda.` : `${o.store_name} tayyorlashni boshladi.`, url, tag };
    case 'KURYERDA': return { title: '🛵 Kuryer yo‘lda!', body: (o.code ? `Topshirish kodi: ${o.code}\n` : '') + (o.courier_name ? `${o.courier_name}${o.courier_phone ? ' • ' + o.courier_phone : ''}\n` : '') + (cash ? `Naqd tayyorlab qo‘ying: ${som(o.total)}` : waitCard(o) ? 'Kartaga o‘tkazma: chek rasmini buyurtma sahifasida yuboring.' : 'To‘langan — kuryerga pul berilmaydi.'), url, tag, urgent: true };
    case 'TAYYOR': return o.pickup ? { title: '🛍 Buyurtmangiz tayyor!', body: `${o.store_name}: ${shop(o)}\nKelib olib ketishingiz mumkin.${o.code ? `\nTopshirish kodi: ${o.code}` : ''}`, url, tag, urgent: true } : null;
    case 'YETKAZILDI': return { title: o.pickup ? '🎉 Olib ketildi. Xaridingiz uchun rahmat!' : '🎉 Yetkazildi. Xaridingiz uchun rahmat!', body: `${o.store_name}ni baholab qo‘ying.`, url, tag };
    case 'RAD_ETILDI': if (o.pickup && o.missed) return { title: `⚠️ Buyurtma ${n} olib ketilmadi`, body: `${o.store_name}: buyurtma yopildi.`, url, tag };
      return { title: '❌ Do‘kon buyurtmani qabul qila olmadi', body: (o.reason ? `Sabab: ${o.reason}\n` : '') + (o.payment_status === 'REFUND_NEEDED' ? 'To‘lagan pulingiz qaytariladi.' : 'Boshqa do‘kondan buyurtma berib ko‘ring.'), url, tag, urgent: true };
    case 'BEKOR': return { title: `⚠️ Buyurtma ${n} bekor qilindi`, body: o.store_name, url, tag, urgent: true };
  }
  return null;
}

/** Yangi hodisalar uchun Telegram matni — push matnining o'zi */
const plain = (m: Msg) => `<b>${esc(m.title)}</b>\n\n${esc(m.body)}`;
/** Xabar ostidagi tugma: qaysi sahifa ochilishini aytadi */
/** Xodimga: panel Telegram ichida parolsiz ochiladi. Kuryer uchun tepasida “Qabul qilaman” (071) */
type Key = { text: string; url?: string; callback_data?: string; web_app?: { url: string } };
const keysFor = (url: string, map?: string | null, take?: number | null): Key[][] => [
  ...(take ? [[{ text: '✅ Qabul qilaman', callback_data: 'ka:' + take }], [{ text: '🙅 Men ololmayman', callback_data: 'kn:' + take }]] : []),
  [/^\/(panel|seller|courier)\//.test(url) ? { text: btnText(url), web_app: { url: SITE_URL + '/tg/?q=panel&p=' + encodeURIComponent(url) } } : { text: btnText(url), url: SITE_URL + url }],
  ...(map ? [[{ text: MAP_BTN, url: map }]] : []),
];
const couriersOf = async (order: number): Promise<Set<number>> => new Set((((await db.rpc('order_courier_chats', { p_order: order })).data as number[] | null) || []).map(Number));
const btnText = (url: string) => url.startsWith('/track') || url.startsWith('/orders') ? 'Buyurtmani ko‘rish' : url.startsWith('/yordam') ? 'Suhbatni ochish' : url.startsWith('/courier') ? 'Kuryer paneli' : url.startsWith('/admin') ? 'Admin panel' : 'Panelni ochish';

async function vapid(): Promise<{ publicKey: string; privateKey: string } | null> {
  const read = async () => (await db.from('notify_config').select('vapid_public,vapid_private').eq('id', 1).maybeSingle()).data as { vapid_public: string | null; vapid_private: string | null } | null;
  let c = await read();
  if (!c) return null;
  if (!c.vapid_public || !c.vapid_private) {
    const k = webpush.generateVAPIDKeys();
    // ikki chaqiruv birga kelsa ham bitta kalit qoladi
    await db.from('notify_config').update({ vapid_public: k.publicKey, vapid_private: k.privateKey }).eq('id', 1).is('vapid_public', null);
    c = await read();
  }
  return c?.vapid_public && c.vapid_private ? { publicKey: c.vapid_public, privateKey: c.vapid_private } : null;
}

async function sendPush(event: string, m: Msg, order?: number, store?: string): Promise<number> {
  const { data } = await db.rpc('push_targets', { p_event: event, p_order: order ?? null, p_store: store ?? null });
  return pushTo((data as Dev[]) || [], m);
}

async function pushTo(list: Dev[], m: Msg): Promise<number> {
  if (!list.length) return 0;
  const k = await vapid();
  if (!k) return 0;
  const done = await Promise.all(list.map(async (d) => {
    try {
      const r = await webpush.generateRequestDetails({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, JSON.stringify(m), {
        vapidDetails: { subject: SITE_URL.startsWith('https://') ? SITE_URL : 'https://t.me/ozodbekvaliyevv', ...k }, TTL: 3600, urgency: m.urgent ? 'high' : 'normal',
      });
      const send = () => fetch(r.endpoint, { method: 'POST', headers: r.headers as Record<string, string>, body: r.body as BodyInit });
      let a = await send();
      if (a.status === 429 || a.status >= 500) { await new Promise((z) => setTimeout(z, 700)); a = await send(); }
      // ruxsat bekor qilingan yoki brauzer o'chirilgan — yozuv tozalanadi
      if (a.status === 404 || a.status === 410) await db.from('push_devices').delete().eq('endpoint', d.endpoint);
      return a.ok ? 1 : 0;
    } catch { return 0; }
  }));
  return done.reduce((x: number, y: number) => x + y, 0);
}

/** opt: zakaz va holat — Telegram hozir ololmasa xabar navbatda kutadi, zakaz holati o'zgarsa ketmaydi. Qaytadi: yetgan (yoki navbatga olingan) chatlar soni */
async function sendTelegram(chats: (number | string)[] | null, text: string | null, url?: string, map?: string | null, opt: { order?: number; need?: string | null; take?: Set<number>; join?: boolean } = {}): Promise<number> {
  if (!BOT_TOKEN || !text || !chats?.length) return 0;
  const { take, ...rest } = opt;
  const body = (chat: number) => ({ text, parse_mode: 'HTML', disable_web_page_preview: true, ...(url ? { reply_markup: { inline_keyboard: keysFor(take?.has(chat) ? '/courier/' : url, map, take?.has(chat) ? opt.order : null) } } : {}) });
  const done = await Promise.all([...new Set(chats.map(Number))].map((chat) => post.send(chat, body(chat), rest).catch(() => null)));
  return done.filter((r) => r && (r.ok || r.queued)).length;
}

const storeChats = async (store: string, who: 'egasi' | 'admin') => ((await db.rpc('store_chats', { p_store: store, p_who: who })).data as number[] | null) || [];

/* ---------------- 035: qabul qilinmaguncha takrorlanadi ---------------- */
const drop = (chat: number, message: number) => call('deleteMessage', { chat_id: chat, message_id: message });

const MAP_BTN = '📍 Mijoz joyi: aniq nuqta';
type Ring = { order_id: number; kind: 'new' | 'ready'; since: string; cnt: number };
async function ringOne(r: Ring): Promise<number> {
  const { data } = await db.rpc('order_notify_payload', { p_order: r.order_id, p_event: r.kind });
  const o = ((data as Payload[]) || [])[0];
  if (!o || (r.kind === 'new' ? o.status !== 'YANGI' : o.courier_id || !(await seeks(o.id)))) return 0;
  o.at = await timeOf(o.id);
  const min = Math.floor((Date.now() - new Date(r.since).getTime()) / 60000);
  const more = r.cnt > 1 ? ` va yana ${r.cnt - 1} ta` : '';
  const m: Msg = r.kind === 'new'
    ? { title: `🔔 QABUL QILING: ${no(o.id)}${more} — ${som(o.total)}`, body: `${min ? min + ' daqiqadan beri' : 'Mijoz'} kutyapti.\n${when(o)}${items(o)}`, url: '/panel/', tag: 'yk-' + o.id, urgent: true }
    : { title: `🛵 OLIB KETING: ${no(o.id)}${more}`, body: `${when(o)}${o.store_name} → ${place(o)}\n${min ? min + ' daqiqadan beri' : 'Buyurtma'} kuryer kutyapti.`, url: '/courier/', tag: 'yk-' + o.id, urgent: true };
  if ((await db.rpc('ring_claim', { p_order: o.id, p_kind: r.kind })).data === false) return 0; // boshqa chaqiruv hozirgina yubordi
  const [map, take] = await Promise.all([pinOf(o.id), couriersOf(o.id)]);
  const tg = (o.chats || []).map(async (c) => {
    const chat = Number(c);
    const { data: old } = await db.from('tg_rings').select('message_id').eq('order_id', o.id).eq('chat_id', chat).maybeSingle();
    const s = await post.send(chat, { ring: 1, text: plain(m), parse_mode: 'HTML', reply_markup: { inline_keyboard: keysFor(take.has(chat) ? '/courier/' : m.url, map, take.has(chat) ? o.id : null) } }, { order: o.id, need: r.kind === 'new' ? 'YANGI' : 'KUTADI' });
    if (s.queued) return 1;
    if (!s.ok || !s.id) return 0;
    await db.from('tg_rings').upsert({ order_id: o.id, chat_id: chat, message_id: s.id, created_at: new Date().toISOString() });
    if (old) await drop(chat, (old as { message_id: number }).message_id);
    return 1;
  });
  const [push, ...sent] = await Promise.all([sendPush(r.kind, m, o.id), ...tg]);
  const n = push + sent.reduce((a: number, b: number) => a + b, 0);
  await mark(o.id, r.kind, n, true);
  return n;
}
/** Hammasi birdan emas: 8 tadan navbat bilan, 45 soniyagacha. Ulgurmagani 15 soniyadan keyingi chaqiruvda ketadi */
async function each<T>(list: T[], n: number, end: number, f: (x: T) => Promise<number>): Promise<number[]> {
  const out: number[] = []; let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (i < list.length && Date.now() < end) { const x = list[i++]; out.push(await f(x).catch(() => 0)); } }));
  return out;
}
async function onRing() {
  if ((await db.rpc('bot_lease', { p_name: 'ring', p_sec: 90 })).data === false) return { ring: 0, sent: 0, cleaned: 0, busy: true };
  try {
    const end = Date.now() + 45000;
    const [{ data: list }, { data: stale }] = await Promise.all([db.rpc('ring_list'), db.rpc('ring_stale')]);
    // eng ko'p kutgan mijoz birinchi
    const rings = ((list as Ring[]) || []).sort((a, b) => a.since < b.since ? -1 : 1);
    const [sent, cleaned] = await Promise.all([each(rings, 8, end, ringOne),
      each((stale as { order_id: number; chat_id: number; message_id: number }[]) || [], 8, end, async (s) => {
        const d = await drop(s.chat_id, s.message_id);
        if (d.status === 429 || d.status === 0) return 0; // keyingi safar o'chadi
        await db.from('tg_rings').delete().eq('order_id', s.order_id).eq('chat_id', s.chat_id);
        return 1;
      })]);
    return { ring: sent.length, sent: sent.reduce((a, b) => a + b, 0), cleaned: cleaned.reduce((a, b) => a + b, 0) };
  } finally { await db.rpc('bot_lease', { p_name: 'ring', p_sec: 0 }); }
}

/** Xodim "Sinab ko'rish"ni bosdi: 8 soniyadan keyin 3 marta — telefonni qulflab ulguradi */
async function onTest(user: string) {
  if (!/^[0-9a-f-]{36}$/.test(user)) return json({ error: 'user_id kerak' }, 400);
  const run = async () => {
    const { data: p } = await db.from('profiles').select('role').eq('id', user).maybeSingle();
    const url = (p as { role?: string } | null)?.role === 'courier' ? '/courier/' : '/seller/';
    let last: Record<number, number> = {};
    await new Promise((z) => setTimeout(z, TEST_WAIT));
    for (let i = 1; i <= 3; i++) {
      const m: Msg = { title: `🔔 Sinov ${i}/3: zakaz shunday keladi`, body: 'Haqiqiy zakazda qabul qilinmaguncha takrorlanadi.', url, tag: 'yk-sinov', urgent: true };
      const [{ data: devs }, { data: links }] = await Promise.all([db.from('push_devices').select('endpoint,p256dh,auth').eq('user_id', user), db.from('tg_links').select('chat_id').eq('user_id', user)]);
      const next: Record<number, number> = {};
      await Promise.all([pushTo((devs as Dev[]) || [], m), ...((links as { chat_id: number }[]) || []).map(async ({ chat_id }) => {
        const s = await call('sendMessage', { chat_id, text: plain(m), parse_mode: 'HTML' });
        if (s.id) next[chat_id] = s.id;
        if (last[chat_id]) await drop(chat_id, last[chat_id]);
      })]);
      last = next;
      if (i < 3) await new Promise((z) => setTimeout(z, TEST_WAIT));
    }
  };
  const rt = (globalThis as unknown as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } }).EdgeRuntime;
  if (rt) rt.waitUntil(run().catch(() => undefined)); else await run();
  return json({ ok: true });
}
const TEST_WAIT = Number(Deno.env.get('TEST_WAIT_MS') ?? 8000);

/** 050: do'kon kuryerni almashtirdi — zakaz endi eski kuryerda emas (courier_id bo'shagan), shuning uchun unga alohida yoziladi */
async function onReleased(order: number, user: string) {
  if (!Number.isInteger(order) || order <= 0 || !/^[0-9a-f-]{36}$/.test(user)) return json({ error: 'order_id va user_id kerak' }, 400);
  const { data } = await db.from('orders').select('id,store_name,courier_id').eq('id', order).maybeSingle();
  const o = data as { id: number; store_name: string; courier_id: string | null } | null;
  if (!o || o.courier_id === user) return json({ sent: 0, skipped: true });
  const m: Msg = { title: `↩️ Buyurtma ${no(o.id)} sizdan olindi`, body: `${o.store_name} kuryerni almashtirdi. Bormang. Mahsulot sizda bo‘lsa, do‘konga qaytaring.`, url: '/courier/', tag: 'yk-olindi-' + o.id, urgent: true };
  const [{ data: devs }, { data: links }] = await Promise.all([db.from('push_devices').select('endpoint,p256dh,auth').eq('user_id', user), db.from('tg_links').select('chat_id').eq('user_id', user)]);
  const [push, telegram] = await Promise.all([pushTo((devs as Dev[]) || [], m), sendTelegram(((links as { chat_id: number }[]) || []).map((l) => l.chat_id), plain(m), m.url)]);
  return json({ sent: push + telegram, push, telegram });
}

/** 075: do'kon ochiq, kuryeri esa dam olyapti. Egasiga — zakaz olinmayapti; kuryerga — bir bosishda "Ishdaman" */
async function onRest(store: string) {
  if (!/^[0-9a-f-]{36}$/.test(store)) return json({ error: 'store_id kerak' }, 400);
  const { data } = await db.from('stores').select('name,courier_rest').eq('id', store).maybeSingle();
  const s = data as { name: string; courier_rest: boolean } | null;
  if (!s?.courier_rest) return json({ sent: 0, skipped: true });
  const [boss, { data: c }] = await Promise.all([storeChats(store, 'admin'), db.rpc('rest_chats', { p_store: store })]);
  const riders = ((c as number[] | null) || []).map(Number), owners = boss.map(Number).filter((x) => !riders.includes(x));
  const a: Msg = { title: `☕ «${s.name}» zakaz olmayapti`, body: 'Kuryer dam olyapti. U “Ishdaman”ni bossa, do‘kon o‘zi ochiladi.', url: '/panel/', tag: 'yk-dam-' + store, urgent: true };
  const w: Msg = { title: `🛵 «${s.name}» ochiq. Ishga chiqdingizmi?`, body: 'Siz dam olyapsiz, shuning uchun do‘kon zakaz olmayapti. Ishga chiqqan bo‘lsangiz, “Ishdaman”ni bosing.', url: '/courier/', tag: 'yk-ish-' + store, urgent: true };
  const [p1, p2, t1, ...t2] = await Promise.all([sendPush('rest', a, undefined, store), sendPush('wake', w, undefined, store), sendTelegram(owners, plain(a), a.url),
    ...riders.map((chat) => post.send(chat, { text: plain(w), parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '🟢 Ishdaman', callback_data: 'kd:1' }]] } }).then((r) => (r.ok || r.queued ? 1 : 0), () => 0))]);
  const telegram = t1 + t2.reduce((x: number, y: number) => x + y, 0);
  return json({ sent: p1 + p2 + telegram, push: p1 + p2, telegram });
}

/** 063: YETKAZGO murojaatga javob berdi → yozgan odamning telefoni va Telegrami */
async function onHelpReply(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'thread kerak' }, 400);
  const [{ data: h }, { data: t }] = await Promise.all([db.rpc('bot_help', { p_id: id }), db.from('help_threads').select('user_id').eq('id', id).maybeSingle()]);
  const a = h as { answer: string | null; chats: number[] | null } | null, user = (t as { user_id: string | null } | null)?.user_id;
  if (!a?.answer || !user) return json({ sent: 0, skipped: true }); // hisobsiz odam javobni saytda ko'radi
  const { data: devs } = await db.from('push_devices').select('endpoint,p256dh,auth').eq('user_id', user);
  const m: Msg = { title: '💬 YETKAZGO javob berdi', body: a.answer.slice(0, 300), url: '/yordam/', tag: 'yk-yordam', urgent: true };
  const [push, telegram] = await Promise.all([pushTo((devs as Dev[]) || [], m), sendTelegram(a.chats, plain({ ...m, body: a.answer }), m.url)]);
  return json({ sent: push + telegram, push, telegram });
}

/** Push kaliti. Telegram botni admin-bot o'zi ulaydi (034) */
async function setup() {
  return json({ push: !!(await vapid()) });
}

/** Ariza hodisalari: admin va do‘kon egasi */
async function onApp(event: string, b: Record<string, unknown>) {
  if (event === 'courier_new') {
    const m: Msg = { title: '🛵 Yangi kuryer arizasi', body: [b.name, b.district].filter(Boolean).join(' • ').slice(0, 160), url: '/admin/?b=couriers', tag: 'yk-kuryer', urgent: true };
    const { data } = await db.rpc('admin_telegram_chats');
    const [push, telegram] = await Promise.all([sendPush(event, m), sendTelegram(data as number[] | null, plain(m), m.url)]);
    return json({ sent: push + telegram, push, telegram });
  }
  const id = String(b.store_id || '');
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'store_id kerak' }, 400);
  const { data } = await db.from('stores').select('name,app_no').eq('id', id).maybeSingle();
  const s = data as { name: string; app_no: number | null } | null;
  if (!s) return json({ sent: 0, skipped: true });
  if (event === 'courier_app') {
    const c: Msg = { title: '🛵 Kuryer bo‘lmoqchi', body: `${[b.name, b.district].filter(Boolean).join(' • ').slice(0, 160)}\nJamoa bo‘limida ko‘rib, o‘zingiz tanlang.`, url: '/seller/?b=staff', tag: 'yk-kuryer-' + id, urgent: true };
    // 062: jamoani egasi boshqaradi (eski Admin paroli ham)
    const [push, telegram] = await Promise.all([sendPush(event, c, undefined, id), sendTelegram(await storeChats(id, 'admin'), plain(c), c.url)]);
    return json({ sent: push + telegram, push, telegram });
  }
  if (event === 'plan') {
    // Matn bazada tayyor turadi (027): saytdagi eslatma va telefondagi xabar bir xil
    const { data: nt } = await db.from('store_notices').select('body').eq('store_id', id).order('created_at', { ascending: false }).limit(1).maybeSingle();
    const body = (nt as { body?: string } | null)?.body;
    if (!body) return json({ sent: 0, skipped: true });
    const p: Msg = { title: body.includes('1 oy bepul') ? '🎁 Sizga bonus' : body.includes('sinov boshlandi') ? '🚀 Sinov boshlandi' : body.includes('tasdiqlanmadi') ? '⚠️ To‘lov tasdiqlanmadi' : '⏰ Tarif eslatmasi', body, url: '/panel/', tag: 'yk-tarif-' + id, urgent: true };
    const [push, telegram] = await Promise.all([sendPush(event, p, undefined, id), sendTelegram(await storeChats(id, 'egasi'), plain(p), p.url)]);
    return json({ sent: push + telegram, push, telegram });
  }
  const m: Msg = event === 'app_new'
    ? { title: `🆕 Yangi do‘kon arizasi #${s.app_no ?? ''}`, body: `${s.name}\nArizani ko‘rib, tasdiqlang.`, url: '/admin/?b=apps', tag: 'yk-ariza-' + id, urgent: true }
    : event === 'app_ok'
      ? { title: `🎉 «${s.name}» tasdiqlandi!`, body: 'Do‘koningiz ochildi. Panelda mahsulotlarni qo‘shing.', url: '/panel/', tag: 'yk-ariza-' + id, urgent: true }
      : { title: `«${s.name}» arizasi rad etildi`, body: 'Sababini adminga yozib so‘rang.', url: '/panel/', tag: 'yk-ariza-' + id };
  // app_new va app_ok Telegram xabarini admin-bot yuboradi (tugmalari bilan)
  const [push, telegram] = await Promise.all([sendPush(event, m, undefined, id), event === 'app_no' ? sendTelegram(await storeChats(id, 'egasi'), plain(m), m.url) : 0]);
  return json({ sent: push + telegram, push, telegram });
}

const toCustomer = (e: string) => ['slow', 'wait', 'closed'].includes(e);
/** Xabar navbatda qolsa: zakaz shu holatdan o'tgach u eskirgan bo'ladi va yuborilmaydi */
const NEED = (event: string, status: string) => ['new', 'waiting', 'late', 'slow'].includes(event) ? 'YANGI' : ['ready', 'nocourier'].includes(event) ? 'KUTADI' : event === 'customer' ? (status === 'TAYYOR' ? 'TAYYORLANMOQDA' : status) : null;

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  if (!(await allowed(req.headers.get('x-cron-secret') ?? ''))) return json({ error: 'Ruxsat yo‘q' }, 401);
  let b: Record<string, unknown> = {};
  try { b = await req.json(); } catch { /* */ }
  const event = String(b.event || ''), status = String(b.status || ''), orderId = Number(b.order_id);
  if (event === 'setup') return setup();
  if (event === 'ring') return json(await long(onRing));
  if (event === 'outbox') return json(await long(post.outbox));
  if (event === 'test') return onTest(String(b.user_id || ''));
  if (event === 'help_reply') return onHelpReply(String(b.thread || ''));
  if (event === 'rest') return onRest(String(b.store_id || ''));
  if (event === 'released') return onReleased(orderId, String(b.user_id || ''));
  if (['app_new', 'app_ok', 'app_no', 'courier_new', 'courier_app', 'plan'].includes(event)) return onApp(event, b);
  if (!['new', 'waiting', 'late', 'ready', 'nocourier', 'cancelled', 'stopped', 'customer', 'stuck', 'paid', 'refund', 'slow', 'wait', 'closed', 'declined', 'go'].includes(event)) return json({ error: 'Noma’lum event' }, 400);
  if (!Number.isInteger(orderId) || orderId <= 0) return json({ error: 'order_id kerak' }, 400);

  const { data, error } = await db.rpc('order_notify_payload', { p_order: orderId, p_event: toCustomer(event) ? 'customer' : event });
  if (error) return json({ error: 'Bazadan o‘qib bo‘lmadi' }, 500);
  const o = ((data as Payload[]) || [])[0];
  if (!o) return json({ sent: 0, skipped: true });
  // Holat o'zgargan yoki kuryer allaqachon olgan bo'lsa — xabar kerak emas
  if ((event === 'ready' || event === 'nocourier') && (o.courier_id || !(await seeks(orderId)))) return json({ sent: 0, skipped: true });
  if (['new', 'waiting', 'late', 'slow'].includes(event) && o.status !== 'YANGI') return json({ sent: 0, skipped: true });

  if (event === 'customer' && (status === 'KURYERDA' || status === 'TAYYOR')) o.code = ((await db.from('order_codes').select('code').eq('order_id', orderId).is('how', null).maybeSingle()).data as { code?: string } | null)?.code;
  if (event === 'go' && (!o.courier_id || o.status !== 'TAYYORLANMOQDA')) return json({ sent: 0, skipped: true });
  if (event === 'stuck' && o.status !== status) return json({ sent: 0, skipped: true });

  if (event === 'customer' && (status || o.status) === 'RAD_ETILDI') o.reason = ((await db.from('orders').select('reject_reason').eq('id', orderId).maybeSingle()).data as { reject_reason?: string | null } | null)?.reject_reason?.slice(0, 200);
  if (event === 'wait' && (o.pickup || !['TASDIQLANDI', 'TAYYORLANMOQDA'].includes(o.status))) return json({ sent: 0, skipped: true });
  if (event === 'late') o.owner = !((await db.rpc('admin_telegram_chats')).data as (number | string)[] | null || []).map(Number).some((c) => (o.chats || []).map(Number).includes(c)) && !!o.chats?.length;
  if (['late', 'slow', 'wait', 'closed'].includes(event)) {
    const s = ((await db.from('orders').select('stores(phone,delivery_phone)').eq('id', orderId).maybeSingle()).data as { stores?: { phone?: string | null; delivery_phone?: string | null } | null } | null)?.stores;
    o.phone = s?.delivery_phone || s?.phone;
  }
  if (event === 'declined') {
    if (o.courier_id || !['YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA'].includes(o.status)) return json({ sent: 0, skipped: true });
    o.left = Number((await db.rpc('couriers_left', { p_order: orderId })).data) || 0;
  }
  if (event === 'new' || event === 'ready') {
    // 089: baza javobni kutib qayta chaqirsa ham ikkinchi xabar ketmaydi. Chala qolsa, 12 soniyadan keyin jiringlash yetkazadi
    if ((await db.rpc('notify_once', { p_order: orderId, p_event: event })).data === false) return json({ sent: 0, skipped: true });
    const x = (await db.from('orders').select('created_at,landmark').eq('id', orderId).maybeSingle()).data as { created_at?: string; landmark?: string | null } | null;
    o.at = x?.created_at ?? null; o.mark = x?.landmark?.trim() || null;
  }
  const m = pushMsg(event, o, status || o.status);
  if (!m) return json({ sent: 0, skipped: true });
  // Yangi raqam: do‘kon avval mijoz bilan gaplashishi kerak (019)
  const call = (event === 'new' || event === 'waiting') && (await db.rpc('order_new_phone', { p_order: orderId })).data === true;
  if (call) m.body = m.body.replace(/(Mijoz kutyapti|Hali qabul qilinmadi)\.$/, 'Yangi raqam: avval qo‘ng‘iroq qiling.');
  const text = event === 'new' ? (call ? newOrderText(o).replace('Mijoz kutyapti.', '📞 Yangi raqam: avval qo‘ng‘iroq qiling.') : newOrderText(o)) : event === 'ready' ? readyText(o) : event === 'customer' ? customerText(o, status || o.status) : plain(m);
  // Kuryeriga xabar bormaydigan do'kon: egasi va sotuvchi buni shu zakazning o'zida biladi
  const alone = event === 'new' && (await db.rpc('order_courier_reached', { p_order: orderId })).data === false ? '\n\n⚠️ <b>Kuryeringizga xabar bormaydi</b>: u botga ulanmagan. Zakazni unga o‘zingiz ayting.' : '';
  const [push, telegram] = await Promise.all([sendPush(toCustomer(event) ? 'customer' : event, m, orderId), sendTelegram(o.chats, text && text + alone, m.url, event === 'new' || event === 'ready' ? await pinOf(orderId) : null, { take: ['new', 'waiting', 'ready', 'nocourier'].includes(event) ? await couriersOf(orderId) : undefined, order: orderId, need: NEED(event, status || o.status), join: event === 'new' || event === 'ready' })]);
  if (event === 'new' || event === 'ready') {
    await mark(orderId, event, push + telegram);
    // ketma-ket tushganlari navbatda yig'ildi: 1,3 soniyadan keyin birga ketadi
    if (telegram) await long(async () => { await new Promise((z) => setTimeout(z, 1300)); return post.outbox(); });
  }
  return json({ sent: push + telegram, push, telegram });
});
