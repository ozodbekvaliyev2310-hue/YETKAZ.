import { nowDate, nowMs } from './clock';
import { joy, tf, tr } from '@/lib/i18n';
import type { DaySchedule, DeliveryArea, District, OrderStatus, Plan, Store } from './types';

/** Ovqatlanish joyi turlari (do'kon kategoriyasi) */
export const STORE_TYPES = ['Milliy taomlar', 'Fast food', 'Kafe', 'Pitsa', 'Choyxona', 'Qandolat', 'Do‘kon'];
export const CATEGORIES = ['Barchasi', ...STORE_TYPES];
/** Menyu bo'limlari (taom kategoriyasi) */
export const MENU_SECTIONS = ['Birinchi taomlar', 'Ikkinchi taomlar', 'Kaboblar', 'Fast food', 'Pitsa', 'Salatlar', 'Non va somsa', 'Ichimliklar', 'Shirinliklar'];
/** "Do‘kon" turidagilar uchun bo'limlar */
export const SHOP_SECTIONS = ['Ichimliklar', 'Shirinliklar', 'Non mahsulotlari', 'Sut mahsulotlari', 'Meva va sabzavot', 'Go‘sht va kolbasa', 'Oziq-ovqat', 'Gigiyena', 'Uy uchun', 'Boshqa'];

/** Mijoz ko'radigan 4 bosqich. Panel ichidagi mayda holatlar (tasdiqlandi, tayyor...) shularga birlashadi */
export const TRACK_STEPS = ['Qabul qilindi', 'Tayyorlanmoqda', 'Kuryerda', 'Yetkazildi'] as const;
export const PICKUP_STEPS = ['Qabul qilindi', 'Tayyorlanmoqda', 'Tayyor', 'Olib ketildi'] as const;

/** step: 0 — do‘kon hali qabul qilmagan, 1–4 — TRACK_STEPS bo'yicha; -1 — bekor / rad / to'lov kutilmoqda */
export function trackState(status: OrderStatus, courier?: string | null, pickup?: boolean, reason?: string | null, ready?: boolean, call?: boolean): { step: number; title: string; sub: string } {
  if (pickup) {
    if (status === 'TAYYORLANMOQDA' && ready) return { step: 3, title: 'Tayyor', sub: 'Kelib olib ketishingiz mumkin' };
    if (status === 'YETKAZILDI') return { step: 4, title: 'Olib ketildi', sub: 'Xaridingiz uchun rahmat!' };
    if (status === 'RAD_ETILDI' && /olib ketmadi/.test(reason || '')) return { step: -1, title: 'Olib ketilmadi', sub: '' };
  }
  switch (status) {
    case 'YANGI': return call ? { step: 0, title: 'Tasdiq kutilmoqda', sub: 'Do‘kon sizga qo‘ng‘iroq qilib tasdiqlaydi' } : { step: 0, title: 'Do‘konga yuborildi', sub: 'Do‘kon qabul qilishini kutyapmiz' };
    case 'TASDIQLANDI': return { step: 1, title: 'Qabul qilindi', sub: 'Do‘kon buyurtmangizni qabul qildi' };
    case 'TAYYORLANMOQDA': return { step: 2, title: 'Tayyorlanmoqda', sub: 'Do‘kon buyurtmangizni tayyorlayapti' };
    case 'KURYERDA': return { step: 3, title: 'Kuryerda', sub: courier ? tf('{0} sizga olib boryapti', courier) : 'Kuryer sizga olib boryapti' };
    case 'YETKAZILDI': return { step: 4, title: 'Yetkazildi', sub: 'Xaridingiz uchun rahmat!' };
    case 'BEKOR': return { step: -1, title: 'Bekor qilindi', sub: '' };
    default: return { step: -1, title: /^Mijoz buyurtmani olmadi/.test(reason || '') ? 'Buyurtma topshirilmadi' : /natijasini belgilamadi/.test(reason || '') ? 'Buyurtma yopildi' : 'Do‘kon qabul qila olmadi', sub: '' };
  }
}

export const STATUS_LABEL: Record<OrderStatus, string> = {
  YANGI: 'Yangi',
  TASDIQLANDI: 'Tasdiqlandi',
  TAYYORLANMOQDA: 'Tayyorlanmoqda',
  KURYERDA: 'Kuryerda',
  YETKAZILDI: 'Yetkazildi',
  BEKOR: 'Bekor qilindi',
  RAD_ETILDI: 'Rad etildi',
};

/** Panel uchun holat nomi: olib ketishda "Yetkazildi" o'rniga "Olib ketildi" */
export const statusOf = (o: { status: OrderStatus; pickup?: boolean; reject_reason?: string | null; ready_at?: string | null }, s: OrderStatus = o.status): string =>
  o.pickup && o.ready_at && s === 'TAYYORLANMOQDA' ? 'Tayyor' : o.pickup && s === 'YETKAZILDI' ? 'Olib ketildi' : o.pickup && s === 'RAD_ETILDI' && /olib ketmadi/.test(o.reject_reason || '') ? 'Kelmadi' : s === 'RAD_ETILDI' && /^Mijoz buyurtmani olmadi/.test(o.reject_reason || '') ? 'Mijoz olmadi' : STATUS_LABEL[s];

export const PAY_LABEL = { CASH: 'Naqd pul', TRANSFER: 'Do‘kon kartasiga o‘tkazma', CLICK: 'Click', PAYME: 'Payme' } as const;
/** 081: to'lov holat emas, alohida belgi */
export const isPaid = (o: { payment_status: string }) => o.payment_status === 'NAQD_OLINDI' || o.payment_status === 'KARTA_KELDI';
export const PAY_STATUS_LABEL = { TOLANMADI: 'To‘lanmagan', NAQD_OLINDI: 'Naqd olindi', KARTA_KELDI: 'Kartaga keldi', REFUND_NEEDED: 'Qaytarish kerak', REFUNDED: 'Qaytarildi' } as const;

/** 084: mijoz chek yubordi, do'kon egasi hali tasdiqlamadi. Zakaz to'xtamaydi */
export const payChecking = (o: { payment_method: string; payment_status: string; transfer_at?: string | null; transfer_no_at?: string | null }) => o.payment_method === 'TRANSFER' && o.payment_status === 'TOLANMADI' && !!o.transfer_at && !o.transfer_no_at;
export const payStatus = (o: { payment_method: string; payment_status: keyof typeof PAY_STATUS_LABEL; transfer_at?: string | null; transfer_no_at?: string | null }): string => payChecking(o) ? 'Tekshirilmoqda' : PAY_STATUS_LABEL[o.payment_status];
/** 084: mahsulot tayyor bo'ladigan vaqt (qabul qilingandan boshlab). Bazadagi order_due() bilan bir xil */
export const dueAt = (o: { accepted_at?: string | null; prep_minutes?: number | null }): Date | null => o.accepted_at && o.prep_minutes ? new Date(new Date(o.accepted_at).getTime() + o.prep_minutes * 60000) : null;
/** 084: do'kon ochish arizasi va chek tekshirilishi */
export const CHECK_TIME = 'Ish vaqtida 1 soat ichida tasdiqlanadi.';

export const COURIER_TRANSPORT: Record<string, string> = { PIYODA: 'Piyoda', VELOSIPED: 'Velosiped', SKUTER: 'Skuter / moto', MASHINA: 'Mashina' };
export const COURIER_HOURS: Record<string, string> = { '2-4': 'Kuniga 2–4 soat', '4-8': 'Kuniga 4–8 soat', TOLIQ: 'To‘liq kun', DAM: 'Faqat dam olish kunlari' };

/** Bazadan kelgan matndagi oddiy tutuqni to'g'ri belgiga: bo'ldi → bo‘ldi, ma'lumot → ma’lumot */
export const uz = (t: string) => t.replace(/([oOgG])['`ʻʼ]/g, '$1‘').replace(/([A-Za-z])['`ʼ](?=[A-Za-z])/g, '$1’');

/** Mahallalar qatori: ko'p bo'lsa bir nechtasi va qolganining soni */
export function mfyLine(names: string[], max = 5): string {
  const l = names.map((n) => joy(n.replace(/\s+MFY$/i, '')));
  return l.length <= max + 1 ? l.join(', ') : tf('{0} va yana {1} ta', l.slice(0, max).join(', '), (l.length - max));
}

/** Panelda odam emas, panelning o'zi (admin/sotuvchi/kuryer umumiy hisobi) yoki do‘kon egasi aniq ko'rinsin */
export const roleName = (p: { role: keyof typeof ROLE_LABEL; panel?: string | null }) =>
  p.panel ? ({ admin: 'Admin paneli', sotuvchi: 'Sotuvchi paneli', kuryer: 'Kuryer paneli' }[p.panel] || ROLE_LABEL[p.role]) : ROLE_LABEL[p.role];

export const ROLE_LABEL = {
  customer: 'Mijoz', seller: 'Do‘kon egasi', manager: 'Sotuvchi', courier: 'Kuryer',
  pro_admin: 'Pro Admin', super_admin: 'Super Admin',
} as const;

/** Chegirmali narx: bazadagi sale_price() bilan bir xil */
export const salePrice = (p: number, pct: number): number => (!pct ? p : p >= 1000 ? Math.max(100, Math.floor((p * (100 - pct)) / 100 / 100) * 100) : Math.max(1, Math.floor((p * (100 - pct)) / 100)));
export function fmt(n: number | null | undefined): string {
  return tf('{0} so‘m', String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ' '));
}

export function isFinalStatus(s: OrderStatus) {
  return s === 'YETKAZILDI' || s === 'BEKOR' || s === 'RAD_ETILDI';
}

/** +998 90 123 45 67 → +998901234567; noto'g'ri bo'lsa null */
export function normalizePhone(v: string): string | null {
  let d = (v || '').replace(/[^\d+]/g, '');
  if (/^\d{9}$/.test(d)) d = '+998' + d;
  if (/^998\d{9}$/.test(d)) d = '+' + d;
  return /^\+998\d{9}$/.test(d) ? d : null;
}

export function prettyPhone(v: string): string {
  const d = normalizePhone(v);
  if (!d) return v;
  return `${d.slice(0, 4)} ${d.slice(4, 6)} ${d.slice(6, 9)} ${d.slice(9, 11)} ${d.slice(11, 13)}`;
}

export function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Toshkent vaqti bo'yicha "HH:MM" */
export function tashkentHHMM(d = nowDate()): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tashkent', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}

export function tashkentDate(d = nowDate()): string {
  // YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tashkent', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}

export const WEEKDAYS = ['Dushanba', 'Seshanba', 'Chorshanba', 'Payshanba', 'Juma', 'Shanba', 'Yakshanba'];
export const WEEKDAYS_SHORT = ['Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh', 'Ya'];

/** Toshkent bo'yicha hafta kuni: 0 = Dushanba ... 6 = Yakshanba */
export function tashkentWeekday(d = nowDate()): number {
  const w = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Tashkent', weekday: 'short' }).format(d);
  return ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(w);
}

export function defaultSchedule(open = '09:00', close = '22:00'): DaySchedule[] {
  return Array.from({ length: 7 }, () => ({ open, close, off: false, break_from: null, break_to: null }));
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Bazadagi valid_schedule() bilan bir xil tekshiruv; xato matnini qaytaradi */
export function scheduleError(s: DaySchedule[]): string {
  if (!Array.isArray(s) || s.length !== 7) return 'Har 7 kun uchun ish vaqti kerak';
  if (s.every((d) => d.off)) return 'Kamida bitta ish kuni bo‘lsin';
  for (let i = 0; i < 7; i++) {
    const d = s[i];
    if (!HHMM.test(d.open) || !HHMM.test(d.close)) return tf('{0}: vaqtni HH:MM ko‘rinishida kiriting', WEEKDAYS[i]);
    const bf = d.break_from || '', bt = d.break_to || '';
    if (bf || bt) {
      if (!HHMM.test(bf) || !HHMM.test(bt) || bf >= bt) return tf('{0}: tanaffus boshlanishi tugashidan oldin bo‘lsin', WEEKDAYS[i]);
    }
  }
  return '';
}

/** Bazadagi tekshiruv bilan bir xil: narx 0–200 000, bepul summa ≥ 1 000, narx bo'lsa kamida bitta tuman */
export function deliveryError(fee: number | null, freeFrom: number | null, areas: DeliveryArea[]): string {
  if (fee !== null && !(Number.isInteger(fee) && fee >= 0 && fee <= 200000)) return 'Yetkazish narxi 0 dan 200 000 so‘mgacha bo‘lsin';
  if (freeFrom !== null && !(Number.isInteger(freeFrom) && freeFrom >= 1000 && freeFrom <= 10000000)) return 'Bepul yetkazish summasi kamida 1 000 so‘m bo‘lsin';
  if (fee !== null && areas.length === 0) return 'Yetkazadigan kamida bitta tumanni tanlang';
  const seen = new Set<number>();
  for (const a of areas) {
    if (seen.has(a.district_id)) return 'Tuman ikki marta tanlangan';
    seen.add(a.district_id);
    if (a.fee !== null && !(Number.isInteger(a.fee) && a.fee >= 0 && a.fee <= 200000)) return 'Tuman narxi 0 dan 200 000 so‘mgacha bo‘lsin';
    const keys = new Set<string>();
    for (const m of a.mfys || []) {
      const k = mfyKey(m.name);
      if (m.name.trim().length < 2 || !k) return 'Mahalla nomini to‘liq yozing';
      if (keys.has(k)) return tf('{0} ikki marta tanlangan', m.name);
      keys.add(k);
      if (m.fee !== null && !(Number.isInteger(m.fee) && m.fee >= 0 && m.fee <= 200000)) return 'Mahalla narxi 0 dan 200 000 so‘mgacha bo‘lsin';
    }
    if ((a.mfys || []).length > 500) return 'Bir tumanda ko‘pi bilan 500 ta mahalla';
  }
  return '';
}

/** Narx turi: hammasiga bir xil yoki har tumanga alohida */
export type DeliveryMode = 'same' | 'each';
export const deliveryMode = (fee: number | null, areas: DeliveryArea[]): DeliveryMode => (areas.some((a) => a.fee !== null && a.fee !== fee) ? 'each' : 'same');

/** Bazaga yoziladigan ko'rinish: "bir xil"da tuman narxlari bo'sh, "alohida"da asosiy narx — eng arzoni */
export function cleanDelivery(v: { fee: number | null; areas: DeliveryArea[]; mode: DeliveryMode }): { fee: number | null; areas: DeliveryArea[] } {
  if (v.mode === 'same') return { fee: v.fee, areas: v.areas.map((a) => ({ ...a, fee: null })) };
  const f = v.areas.map((a) => a.fee).filter((x): x is number => x !== null);
  return { fee: f.length ? Math.min(...f) : null, areas: v.areas };
}

/** Yetkazish bo'limidagi birinchi xato (bo'sh — hammasi joyida). required — narx yozilishi shart (arizada) */
export function deliveryProblem(v: { fee: number | null; freeFrom: number | null; areas: DeliveryArea[]; mode: DeliveryMode }, districts: District[], required = false): string {
  if ((required || v.mode === 'each') && !v.areas.length) return 'Yetkazadigan kamida bitta tumanni tanlang';
  if (v.mode === 'each') {
    const miss = v.areas.filter((a) => a.fee === null).map((a) => districts.find((d) => d.id === a.district_id)?.name || 'Tuman');
    if (miss.length) return tf('{0} narxini yozing{1}. Bepul bo‘lsa — 0', miss[0], (miss.length > 1 ? tf(' (yana {0} ta tuman narxsiz)', (miss.length - 1)) : ''));
  } else if (required && v.fee === null) return 'Yetkazish narxini yozing. Bepul bo‘lsa — 0';
  const c = cleanDelivery(v);
  return deliveryError(c.fee, v.freeFrom, c.areas);
}

/** Bazadagi mfy_key() bilan bir xil: harf katta-kichikligi, o‘/o'/o` va "MFY" so'zi farq qilmaydi */
export function mfyKey(s: string): string {
  return (s || '').toLowerCase().replace(/[‘’ʻʼ`']/g, '').replace(/(^|[^\p{L}\p{N}])(mfy|qfy|ofy)(?=$|[^\p{L}\p{N}])/gu, '$1').replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Bazadagi store_open_at() bilan bir xil mantiq (tungi smena va tanaffus bilan) */
/** 074: kuryeri ulanmagan va olib ketish ham yo'q — zakaz olmaydi */
export const noCourier = (s: Pick<Store, 'courier_ready' | 'pickup_enabled'>) => s.courier_ready === false && !s.pickup_enabled;
export function storeOpenNow(s: Pick<Store, 'schedule' | 'is_open' | 'courier_ready' | 'pickup_enabled'>, at = nowDate()): boolean {
  return !noCourier(s) && onTime(s, at);
}
function onTime(s: Pick<Store, 'schedule' | 'is_open'>, at: Date): boolean {
  if (!s.is_open || !Array.isArray(s.schedule) || s.schedule.length !== 7) return false;
  const t = tashkentHHMM(at), i = tashkentWeekday(at);
  const d = s.schedule[i], y = s.schedule[(i + 6) % 7], x = s.schedule[(i + 1) % 7];
  if (!y.off && y.close < y.open && t < y.close) return true;
  if (d.off) return false;
  if (d.break_from && d.break_to && t >= d.break_from && t < d.break_to) return false;
  if (d.open === d.close) return true;
  if (d.open < d.close) {
    // 090: 00:00–23:59 — kunu tun: yarim tunda bir daqiqa yopilib qolmaydi
    if (t >= d.close) return d.close >= '23:55' && !x.off && x.open <= '00:05';
    if (t < d.open) return d.open <= '00:05' && !y.off && y.open <= y.close && (y.close >= '23:55' || y.open === y.close);
    return true;
  }
  return t >= d.open;
}

/** Bazadagi store_minutes_left() bilan bir xil: yopilishiga necha daqiqa; null — bugun yopilmaydi (074) */
export function minutesLeft(s: Pick<Store, 'schedule'>, at = nowDate()): number | null {
  if (!Array.isArray(s.schedule) || s.schedule.length !== 7) return null;
  const min = (v: string) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3, 5));
  const t = tashkentHHMM(at), i = tashkentWeekday(at), d = s.schedule[i], y = s.schedule[(i + 6) % 7], x = s.schedule[(i + 1) % 7];
  if (!y.off && y.close < y.open && t < y.close) return min(y.close) - min(t);
  if (d.off || d.open === d.close) return null;
  if (d.open < d.close) return d.close >= '23:55' && !x.off && x.open <= '00:05' ? null : min(d.close) - min(t);
  return 1440 - min(t) + min(d.close);
}
/** Tayyorlashga kerak vaqt; do'kon yozmagan bo'lsa kamida 10 daqiqa qolishi kerak */
export const closingSoon = (s: Pick<Store, 'schedule'>, prep: number | null): { left: number; need: number } | null => {
  const left = minutesLeft(s), need = Math.max(10, prep || 0);
  return left !== null && left < need ? { left, need } : null;
};

/** Bugungi ish vaqti: "09:00 – 22:00", "24 soat", "Bugun dam olish kuni" */
export function todayHours(s: Pick<Store, 'schedule'>): string {
  const d = s.schedule?.[tashkentWeekday()];
  if (!d) return '';
  if (d.off) return 'Bugun dam olish kuni';
  return dayLabel(d);
}
export function dayLabel(d: DaySchedule): string {
  if (d.off) return 'Dam olish';
  const base = d.open === d.close ? '24 soat' : `${d.open} – ${d.close}`;
  return d.break_from && d.break_to ? tf('{0} (tanaffus {1}–{2})', base, d.break_from, d.break_to) : base;
}
/** Hafta bo'yi bir xil bo'lsa qisqa: "Har kuni 09:00 – 22:00" */
export function hoursLabel(s: Pick<Store, 'schedule'>): string {
  const sc = s.schedule || [];
  if (sc.length === 7 && sc.every((d) => dayLabel(d) === dayLabel(sc[0]))) return sc[0].off ? 'Dam olish' : sc[0].open === sc[0].close && !sc[0].break_from ? '24/7' : tf('Har kuni {0}', dayLabel(sc[0]));
  return todayHours(s);
}

/** Yopiq bo'lsa qachon ochilishi: "14:00 da ochiladi", "Ertaga 09:00 da", "Dushanba 09:00 da" */
/** Yuqoridagining "Yopiq • "siz qismi: "14:00 da ochiladi", "Ertaga 09:00 da" */
export const nextOpenShort = (s: Pick<Store, 'schedule' | 'is_open' | 'courier_ready' | 'pickup_enabled'>): string => nextOpenLabel(s).replace(/^[^•]+• /, '');
export function nextOpenLabel(s: Pick<Store, 'schedule' | 'is_open' | 'courier_ready' | 'pickup_enabled'>, at = nowDate()): string {
  if (!s.is_open) return 'Vaqtincha yopiq';
  if (noCourier(s) && onTime(s, at)) return 'Hozir zakaz olmaydi';
  const sc = s.schedule; if (!sc || sc.length !== 7) return 'Yopiq';
  const t = tashkentHHMM(at), i = tashkentWeekday(at), d = sc[i];
  if (!d.off) {
    if (d.break_from && d.break_to && t >= d.break_from && t < d.break_to) return tf('Tanaffus • {0} da ochiladi', d.break_to);
    if (t < d.open) return tf('Yopiq • {0} da ochiladi', d.open);
  }
  for (let k = 1; k <= 7; k++) {
    const n = sc[(i + k) % 7];
    if (!n.off) return tf('Yopiq • {0}{1} da', (k === 1 ? 'Ertaga ' : WEEKDAYS[(i + k) % 7] + ' '), n.open);
  }
  return 'Yopiq';
}

export function ratingLabel(s: Pick<Store, 'rating_sum' | 'rating_count'>): string {
  if (!s.rating_count) return 'Yangi';
  return (s.rating_sum / s.rating_count).toFixed(1) + ' (' + s.rating_count + ')';
}

export function monogram(name: string): string {
  const parts = name.trim().split(/\s+/);
  return ((parts[0]?.[0] || '') + (parts[1]?.[0] || parts[0]?.[1] || '')).toUpperCase();
}

type DeliveryStore = Pick<Store, 'delivery_fee' | 'free_from' | 'delivery_areas' | 'courier_ready'>;

/** Mijoz manzili (viloyat + tuman nomi) → tuman id */
export function districtIdOf(districts: District[], regionId: string, name: string): number | null {
  return districts.find((d) => d.region_id === regionId && d.name === name)?.id ?? null;
}

/**
 * Bazadagi store_delivery_fee() bilan bir xil: narx faqat SHU do‘konning o'z sozlamasidan.
 * off — do‘kon yetkazishni yoqmagan; outside — bu tuman (yoki mahalla, mfyMiss) ro'yxatda yo'q; ok — fee (bepul bo'lsa 0).
 * partial — do‘kon bu tumanda faqat ba'zi mahallalarga yetkazadi, mijoz mahallasi hali noma'lum.
 */
export function deliveryQuote(s: DeliveryStore, districtId: number | null, subtotal = 0, mfy?: string | null) {
  const none = { fee: 0, free: false, areaFee: 0, partial: false, mfyMiss: false, mfys: [] as string[] };
  if (s.delivery_fee === null || s.delivery_fee === undefined || s.courier_ready === false) return { ...none, status: 'off' as const };
  const a = (s.delivery_areas || []).find((x) => x.district_id === districtId);
  if (!a) return { ...none, status: 'outside' as const };
  const list = a.mfys || [];
  const names = list.map((m) => m.name);
  let areaFee = a.fee ?? s.delivery_fee;
  let partial = false;
  if (list.length) {
    const key = mfyKey(mfy || '');
    if (!key) partial = true;
    else {
      const m = list.find((x) => mfyKey(x.name) === key);
      if (!m) return { ...none, status: 'outside' as const, mfyMiss: true, mfys: names };
      areaFee = m.fee ?? areaFee;
    }
  }
  const free = areaFee === 0 || (s.free_from !== null && subtotal >= s.free_from);
  return { status: 'ok' as const, fee: free ? 0 : areaFee, free, areaFee, partial, mfyMiss: false, mfys: names };
}

/** "Farg‘ona shahri — 5 000 so‘m • Marg‘ilon shahri (3 ta mahalla) — 8 000 so‘m" */
export function areasLabel(s: DeliveryStore, districts: District[]): string {
  if (s.delivery_fee === null || s.delivery_fee === undefined) return 'Yoqilmagan — buyurtma qabul qilinmaydi';
  const byId = new Map(districts.map((d) => [d.id, d.name]));
  return (s.delivery_areas || []).map((a) => {
    const f = a.fee ?? (s.delivery_fee as number);
    const n = a.mfys?.length || 0;
    return (byId.get(a.district_id) || tf('Tuman #{0}', a.district_id)) + (n ? tf(' ({0} ta mahalla)', n) : '') + ' — ' + (f ? fmt(f) : tr('bepul'));
  }).join(' • ');
}

/** "50 000 so‘mdan bepul" (bo'lmasa bo'sh) */
export function freeLabel(s: Pick<Store, 'free_from'>): string {
  return s.free_from ? tf('{0}dan bepul', fmt(s.free_from)) : '';
}

export function dateTimeLabel(iso: string): string {
  const d = new Date(iso);
  const day = tashkentDate(d), today = tashkentDate(), yest = tashkentDate(new Date(nowMs() - 864e5));
  const hm = tashkentHHMM(d);
  if (day === today) return tf('Bugun, {0}', hm);
  if (day === yest) return tf('Kecha, {0}', hm);
  return day.split('-').reverse().join('.') + ', ' + hm;
}

export function svgFallback(title: string, bg = '#EBF7F0'): string {
  const clean = String(title || 'YETKAZGO').replace(/[<>&"]/g, '').slice(0, 28);
  return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="420" viewBox="0 0 640 420">' +
    '<rect width="640" height="420" fill="' + bg + '"/>' +
    '<circle cx="320" cy="175" r="40" fill="#119B55" fill-opacity="0.14"/>' +
    '<text x="320" y="182" text-anchor="middle" font-family="Arial,sans-serif" font-size="20" font-weight="800" fill="#119B55">YK</text>' +
    '<text x="320" y="248" text-anchor="middle" font-family="Arial,sans-serif" font-size="22" font-weight="700" fill="#17211C">' + clean + '</text>' +
    '</svg>'
  );
}

export function siteUrl(): string {
  const env = process.env.NEXT_PUBLIC_SITE_URL;
  if (env) return env.replace(/\/$/, '');
  if (typeof window !== 'undefined') return window.location.origin;
  return 'https://yetkazgo.com';
}

export const PAYME_MERCHANT_ID = process.env.NEXT_PUBLIC_PAYME_MERCHANT_ID || '';
export const CLICK_SERVICE_ID = process.env.NEXT_PUBLIC_CLICK_SERVICE_ID || '';
export const CLICK_MERCHANT_ID = process.env.NEXT_PUBLIC_CLICK_MERCHANT_ID || '';

/** Onlayn to'lov faqat merchant ID to'ldirilganda yoqiladi (aks holda savatda ko'rinmaydi) */
export const PAYME_ON = !!PAYME_MERCHANT_ID;
export const CLICK_ON = !!(CLICK_SERVICE_ID && CLICK_MERCHANT_ID);

export function paymentUrl(method: 'CLICK' | 'PAYME', orderId: number, total: number, token: string): string {
  const ret = siteUrl() + '/track/?t=' + token + '&paid=1';
  if (method === 'PAYME') {
    const params = `m=${PAYME_MERCHANT_ID};ac.order_id=${orderId};a=${total * 100};c=${ret}`;
    return 'https://checkout.paycom.uz/' + btoa(params);
  }
  const q = new URLSearchParams({
    service_id: CLICK_SERVICE_ID, merchant_id: CLICK_MERCHANT_ID,
    amount: String(total), transaction_param: String(orderId), return_url: ret,
  });
  return 'https://my.click.uz/services/pay?' + q.toString();
}


/* ---------------- Tariflar ---------------- */
export const SUPPORT_TG = '@ozodbekvaliyevv';
export const SUPPORT_TG_URL = 'https://t.me/ozodbekvaliyevv';

/** Ariza raqami: chiroyli 4 xonali son (masalan 7676), bazada beriladi — 015. Admin panelda va Telegramda bir xil */
export const appCode = (s: { id: string; app_no?: number | null }) => '#' + (s.app_no ?? s.id.replace(/-/g, '').slice(0, 6).toUpperCase());
/**
 * Zakaz raqami: yetkaz2023, yetkaz1010 — har zakazniki boshqa va ketma-ket emas. Bazadagi tartib raqamidan hisoblanadi, joy egallamaydi.
 * Birinchi 9 000 zakaz 4 xonali, keyingi 90 000 tasi 5 xonali va hokazo; hech qachon takrorlanmaydi (ko'paytuvchi hajm bilan o'zaro tub).
 * Xuddi shu qoida supabase/functions/_shared/raqam.ts da ham bor: birini o'zgartirsangiz, ikkinchisini ham.
 */
const CODE_FROM = 100001, CODE_MUL = [3671, 37717, 377173, 3771731, 37717313], CODE_ADD = 1023;
export function orderCode(id: number): number | null {
  let k = id - CODE_FROM;
  if (!Number.isInteger(k) || k < 0) return null;
  for (let t = 0; t < CODE_MUL.length; t++) {
    const size = 9000 * 10 ** t;
    if (k < size) return size / 9 + ((k * CODE_MUL[t] + CODE_ADD) % size);
    k -= size;
  }
  return null;
}
/** yetkaz2023 → bazadagi id (qidiruv uchun) */
export function orderIdOf(code: number): number | null {
  const t = String(code).length - 4;
  if (!Number.isInteger(code) || t < 0 || t >= CODE_MUL.length) return null;
  const size = 9000 * 10 ** t;
  let [a, b, x, y] = [CODE_MUL[t], size, 1, 0]; // ko'paytuvchining teskarisi (Evklid)
  while (b) { const q = Math.floor(a / b); [a, b] = [b, a - q * b]; [x, y] = [y, x - q * y]; }
  const v = code - size / 9 - CODE_ADD;
  const k = Number((BigInt(((v % size) + size) % size) * BigInt(((x % size) + size) % size)) % BigInt(size));
  let before = 0; for (let i = 0; i < t; i++) before += 9000 * 10 ** i;
  return CODE_FROM + before + k;
}
export const orderNo = (id: number | string) => { const c = orderCode(Number(id)); return c === null ? '#' + id : 'yetkaz' + c; };
/** Jurnal matnidagi buyurtma raqamlari ham shu ko'rinishda */
export const orderNoText = (t: string) => t.replace(/#(\d{6,})/g, (_, n) => orderNo(n));

/** Telegramda @ozodbekvaliyevv bilan chatni tayyor xabar bilan ochadigan havola */
export const supportTgLink = (text: string) => tf('{0}?text=', SUPPORT_TG_URL) + encodeURIComponent(text);

/** Bepul sinov (birinchi do'konlar), to'lovli sinov (bepul joy tugagach) va oylik tarif */
export const freeTrial = (ps: Plan[]) => ps.find((p) => p.is_trial && !p.price);
export const paidTrial = (ps: Plan[]) => ps.find((p) => p.is_trial && p.price > 0);
export const monthlyPlan = (ps: Plan[]) => ps.find((p) => !p.is_trial && !p.is_custom && (p.months ?? 1) === 1);
/** 3 oylik: xohlagan payt tanlanadi, narxi o'zgarmaydi (079) */
export const longPlan = (ps: Plan[]) => ps.find((p) => !p.is_trial && !p.is_custom && (p.months ?? 1) > 1);
/** Sinov hali boshlanmagan: do'kon tayyor bo'lishi kutilyapti */
export const trialWaits = (s: Pick<Store, 'trial_wait_until'>) => !!s.trial_wait_until && new Date(s.trial_wait_until).getTime() > nowDate().getTime();
/** Hozir tanlab bo'lmaydi: bepulida joy tugagan, to'lovlisi esa bepul joy bor payt yopiq turadi. seats — qolgan bepul joylar (undefined — hali noma'lum) */
export const planShut = (p: Plan, seats: number | undefined, ps: Plan[]) => p.is_trial && (p.price ? !!seats && !!freeTrial(ps) : seats === 0);
/** Sinovga kelgan odamga hozir ochig'i: bepul → to'lovli sinov → oylik */
export const openTrial = (seats: number | undefined, ps: Plan[]) => [freeTrial(ps), paidTrial(ps), monthlyPlan(ps)].find((p) => p && !planShut(p, seats, ps));

/** Kirish tarifi (bepul yoki 15 kunlik) bu do'konga endi berilmaydi (080) */
export const entryUsed = (s?: Pick<Store, 'trial_used' | 'first_used'> | null) => !!s && (!!s.trial_used || !!s.first_used);

/** Shu do'kon oylik narxi: ochilish narxida kirgan bo'lsa o'shasi qoladi (065) */
export const monthPrice = (s: Pick<Store, 'launch_price'>, p: Plan) => (p.is_trial ? p.price : s.launch_price ?? p.price);

/** "Bepul / 7 kun", "199 000 so‘m / oy", individual — "Kelishiladi" */
export function planPrice(p: Plan, customPrice?: number | null, launchPrice?: number | null): { amount: string; per: string } {
  if (p.is_custom) return customPrice != null ? { amount: fmt(customPrice), per: tr('/ oy') } : { amount: tr('Kelishiladi'), per: '' };
  return { amount: p.is_trial && !p.price ? tr('Bepul') : fmt(p.is_trial ? p.price : launchPrice ?? p.price), per: p.period_days ? tf('/ {0} kun', p.period_days) : (p.months ?? 1) > 1 ? tf('/ {0} oy', p.months) : tr('/ oy') };
}

type DueStore = Pick<Store, 'plan_id' | 'next_plan' | 'status' | 'trial_used' | 'paid_months' | 'custom_price' | 'launch_price'>;
/** Oylikning boshlang'ich narxi yana necha oy amal qiladi (079). Do'konsiz — yangi do'kon uchun */
export const promoLeft = (p: Plan | undefined, s?: Pick<Store, 'paid_months'> | null) => (p && !p.is_trial && !p.is_custom && p.first_price != null ? Math.max(0, (p.first_months ?? 0) - (s?.paid_months ?? 0)) : 0);
/**
 * Shu do'kon hozir qancha to'laydi (bazadagi store_due() bilan bir xil). Bepul sinovga ariza — 0; oylik: birinchi 6 oy boshlang'ich narx (was — oddiysi, left — yana necha oy);
 * 3 oylik — doim bir narx; individual — kelishilgani
 */
export function planDue(s: DueStore, plans: Plan[]): { plan?: Plan; amount: number | null; was?: number; left?: number; name?: string } {
  let plan = plans.find((p) => p.id === (s.next_plan ?? s.plan_id));
  if (plan?.is_trial && (s.trial_used || s.status === 'APPROVED')) plan = monthlyPlan(plans) || plan;
  const amount = s.custom_price ?? (plan && !plan.is_custom ? monthPrice(s, plan) : null), name = plan && tr(plan.name), left = s.custom_price == null ? promoLeft(plan, s) : 0;
  return left && plan?.first_price != null && amount !== null ? { plan, amount: plan.first_price, was: amount, left, name } : { plan, amount, name };
}
/** Admin qaysi tarifda necha oy to'langanini tanlasa, jami summa */
export function payTotal(s: DueStore, plans: Plan[], plan: Plan | undefined, months: number): number {
  if (plan?.is_custom || s.custom_price != null || !plan) return (s.custom_price ?? 0) * months;
  if ((plan.months ?? 1) > 1) return (plan.price * months) / (plan.months ?? 1);
  const n = Math.min(months, promoLeft(plan, s));
  return n * (plan.first_price ?? 0) + (months - n) * monthPrice(s, plan);
}

/** Do‘kon uchun amaldagi limitlar (individual shartlar bo'lsa — o'shalar) */
export function planLimits(store: Pick<Store, 'custom_max_products' | 'custom_price' | 'launch_price'>, p?: Plan) {
  return {
    products: store.custom_max_products ?? p?.max_products ?? 0,
    price: store.custom_price ?? (p ? monthPrice(store, p) : 0),
  };
}

/** Toshkent vaqti: "bugun soat 20:21" / "ertaga soat 20:21" / "23-dekabr soat 20:21" */
export function expiryWhen(iso: string, now: Date = nowDate()): string {
  const d = new Date(iso);
  const tz = 'Asia/Tashkent';
  const day = (x: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(x);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  if (day(d) === day(now)) return tf('bugun soat {0}', time);
  if (day(d) === day(new Date(now.getTime() + 864e5))) return tf('ertaga soat {0}', time);
  const months = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
  const [, m, dd] = day(d).split('-').map(Number);
  return tf('{0}-{1} soat {2}', dd, months[m - 1], time);
}


/* ---------------- Sana-vaqt (Toshkent) ---------------- */
const OY = ['yanvar', 'fevral', 'mart', 'aprel', 'may', 'iyun', 'iyul', 'avgust', 'sentabr', 'oktabr', 'noyabr', 'dekabr'];
/** "22-dekabr 2026, 00:53" */
export function fullDateTime(iso: string): string {
  const d = new Date(iso);
  const [y, m, dd] = tashkentDate(d).split('-').map(Number);
  return tf('{0}-{1} {2}, {3}', dd, OY[m - 1], y, tashkentHHMM(d));
}
/** "hozirgina" / "5 daqiqa oldin" / "3 soat oldin" / "2 kun oldin" */
export function agoLabel(iso: string, now = nowMs()): string {
  const s = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (s < 60) return 'hozirgina';
  if (s < 3600) return tf('{0} daqiqa oldin', Math.floor(s / 60));
  if (s < 86400) return tf('{0} soat oldin', Math.floor(s / 3600));
  return tf('{0} kun oldin', Math.floor(s / 86400));
}

/* ---------------- Platforma to'lovi (tarif uchun) ---------------- */
/** Do‘kon ochish/tarif to'lovi qabul qilinadigan karta. O'zgartirish — shu yerda. */
export const PLATFORM_CARD = { number: '5614681817735032', holder: 'Ozodbek Valiyev' };
/** Karta raqamining nazorat raqami to'g'rimi (Luhn): bitta raqam adashsa bilinadi */
export const cardOk = (n: string) => [...n.replace(/\D/g, '')].reverse().reduce((s, c, i) => { const d = Number(c) * (i % 2 ? 2 : 1); return s + (d > 9 ? d - 9 : d); }, 0) % 10 === 0;
export const cardGroups = (n: string) => n.replace(/\D/g, '').replace(/(\d{4})(?=\d)/g, '$1 ');

/** 22.06.2027 */
export const dateLabel = (d: string | Date) => tashkentDate(new Date(d)).split('-').reverse().join('.');

/** Kirish raqami → Supabase ichki manzili. ".invalid" — hech qachon haqiqiy pochta bo'lmaydi (014 migratsiya bilan bir xil) */
export const phoneEmail = (phone: string) => (normalizePhone(phone) || '').replace('+', '') + '@tel.yetkaz.invalid';
/** Hisobning kirish raqami: +998708888888 */
export const loginPhone = (p: { email?: string | null }): string | null => { const m = /^(998\d{9})@tel\.yetkaz\.invalid$/.exec(p.email || ''); return m ? '+' + m[1] : null; };
