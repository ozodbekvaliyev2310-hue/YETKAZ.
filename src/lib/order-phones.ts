import { supabase } from './supabase';
import type { Order, Pin } from './types';

/** Mijoz raqami (084): bazadan alohida so'raladi. Zakaz faol bo'lsa unda ishlayotganlarga, tugagach faqat do'kon egasiga beriladi */
const seen = new Map<string, string>(), points = new Map<string, Pin | null>(); // shu holatda ko'rilgani: har 20 soniyada qayta so'ralmaydi
const FINAL = ['YETKAZILDI', 'BEKOR', 'RAD_ETILDI'];
const keyOf = (o: Order) => o.id + (FINAL.includes(o.status) ? ':tugagan' : ':faol') + ':' + (o.courier_id || '');
export async function withPhones(rows: Order[]): Promise<Order[]> {
  const need = rows.filter((o) => !seen.has(keyOf(o)));
  for (let i = 0; i < need.length; i += 500) {
    const part = need.slice(i, i + 500);
    const ids = part.map((o) => o.id);
    const [{ data, error }, pt] = await Promise.all([supabase.rpc('order_phones', { p_ids: ids }), supabase.rpc('order_map', { p_ids: ids })]); // 087, 088: nuqta ham faqat faol zakazda
    if (error || pt.error) break; // internet uzildi: zakaz baribir ko'rinadi, raqami keyingi yangilanishda keladi
    const got = new Map(((data as { id: number; phone: string }[]) || []).map((x) => [Number(x.id), x.phone]));
    const at = new Map(((pt.data as { id: number; lat: number; lng: number; name: string | null; src: Pin['src']; sure: boolean }[]) || []).map((x) => [Number(x.id), { lat: x.lat, lng: x.lng, name: x.name, src: x.src, ok: x.sure } as Pin]));
    part.forEach((o) => points.set(keyOf(o), at.get(Number(o.id)) || null));
    part.forEach((o) => seen.set(keyOf(o), got.get(Number(o.id)) || ''));
  }
  return rows.map((o) => ({ ...o, customer_phone: seen.get(keyOf(o)) || null, point: points.get(keyOf(o)) || null }));
}
/** Nuqta o'zgardi: keyingi yuklashda qayta so'raladi */
export const forgetPoint = (id: number) => { for (const k of [...seen.keys()]) if (k.startsWith(id + ':')) { seen.delete(k); points.delete(k); } };
/** Hisobdan chiqilganda yoki boshqasiga kirilganda ko'rilgan raqamlar qolmasin */
supabase.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT' || e === 'SIGNED_IN') { seen.clear(); points.clear(); } });

/** Qidiruvga telefon yozilgan bo'lsa, mos zakazlar raqamlari */
export async function phoneHits(text: string, store?: string): Promise<number[] | null> {
  const t = text.trim(), d = t.replace(/\D/g, '');
  if (!/^[+\d\s().-]+$/.test(t) || d.length < 4) return null;
  const { data } = await supabase.rpc('order_find_phone', { p_digits: d, p_store: store || null });
  return ((data as (number | string)[]) || []).map(Number);
}
