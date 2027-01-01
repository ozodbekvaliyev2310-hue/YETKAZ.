'use client';

import { getLang, tf, tj } from '@/lib/i18n';
import { addressProblem } from '@/lib/address';
import { MapPick } from '@/components/MapScreen';
import { HouseFields } from '@/components/HouseFields';
import { armSound } from '@/lib/sound';
import { mfyLine, orderNo } from '@/lib/format';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { useBack } from '@/lib/back';
import { supabase, errText } from '@/lib/supabase';
import {
  closingSoon, deliveryQuote, districtIdOf, fmt, nextOpenShort, normalizePhone, paymentUrl, prettyPhone, storeOpenNow, todayHours, PAYME_ON, CLICK_ON,
} from '@/lib/format';
import type { CartItem, PaymentMethod, Product, Store, UserLocation } from '@/lib/types';
import { ErrorBox, Img, Loader, Stepper } from '@/components/ui';
import { AddressFields } from '@/components/AddressFields';
import { SaveAs, SavedPick } from '@/components/AddressBook';
import { recallPlace } from '@/lib/old-places';
import { AddOns, useOffers, type Offer } from '@/components/AddOns';
import { DeliveryPick } from '@/components/DeliveryPick';
import { findPending, placeOrderOnce, type Placed } from '@/lib/place';
import { clearDraft, takeDraft, writeDraft } from '@/lib/resume';
import { PhoneInput } from '@/components/PhoneInput';
import { IconCart, TIcon } from '@/components/Icons';
import { productArt } from '@/lib/art';
import { cartPrep } from '@/lib/prep';
import { STORE_COLS } from '@/lib/store-cols';
import { lineKey, pickOf } from '@/lib/options';
import { LoyaltyNote, useLoyalty } from '@/components/Loyalty';


const terms = (s: Store) => JSON.stringify([s.delivery_fee, s.free_from, s.delivery_areas, s.min_order]);
const LAST_ORDER_KEY = 'yetkaz_last_order_v1';

export default function CartPage() {
  const app = useApp();
  const { cart, cartStoreId, setQty, clearCart, replaceCart, settings, location, setLocation, locSaved, districts, profile, toast, guest, setGuest, saveOrder } = app;
  const router = useRouter();
  const [store, setStore] = useState<Store | null | undefined>(undefined);
  const [back] = useState(() => takeDraft<{ step: 1 | 2 | 3; name: string; phone: string; pay: PaymentMethod; pickup?: boolean; callMe?: boolean }>('savat')); // qayta ochilganda o'sha bosqich
  const [name, setName] = useState(back?.name || '');
  const [phone, setPhone] = useState(back?.phone || '');
  // 1 — Savat, 2 — Manzil, 3 — Tasdiqlash
  const [step, setStep] = useState<1 | 2 | 3>(back?.step || 1);
  const [callMe, setCallMe] = useState(!!back?.callMe); // "do'kon qo'ng'iroq qilsin": zakaz manzilsiz ketadi
  const [pay, setPay] = useState<PaymentMethod>(back?.pay || 'CASH');
  const [wantPickup, setWantPickup] = useState(!!back?.pickup);
  const [acceptsTransfer, setAcceptsTransfer] = useState<boolean | null>(null); // null — hali noma'lum
  const [storeErr, setStoreErr] = useState('');
  const [tryNo, setTryNo] = useState(0);
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState<{ code: string; pct: number } | null>(null);
  const [promoErr, setPromoErr] = useState('');
  const [placeErr, setPlaceErr] = useState('');
  useEffect(() => { setPlaceErr(''); }, [location.city, location.mfy]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [blockedPhone, setBlockedPhone] = useState(''); // qora ro'yxatdagi raqam: do‘konga qo'ng'iroq tugmasi chiqadi
  // Xavfsizlik: ketma-ket buyurtma yo'q. Haqiqiy tekshiruv serverda, bu — aniq hisoblagich
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const gap = (settings.order_gap_seconds ?? 120) * 1000;
  useEffect(() => { try { const at = Number(localStorage.getItem(LAST_ORDER_KEY)) || 0; setUntil(at && at <= Date.now() ? at + gap : 0); } catch { /* */ } }, [gap]);
  const left = Math.max(0, Math.ceil((until - now) / 1000));
  useEffect(() => { if (left <= 0) return; const t = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(t); }, [left > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (cart.length) writeDraft('savat', { step, name, phone, pay, pickup: wantPickup, callMe }); }, [cart.length, step, name, phone, pay, wantPickup, callMe]);
  const waitText = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');

  // Telefonda xulosa kartasi ko'rinmasligi mumkin — xatoni bildirishnoma qilib ham ko'rsatamiz
  useEffect(() => { if (err) toast(err, 'error'); }, [err, toast]);

  useEffect(() => {
    if (profile) {
      const own = !profile.panel; // panel hisobining nomi ("Sotuvchi") mijoz ismi emas
      setName((v) => v || guest.name || (own ? profile.full_name : ''));
      setPhone((v) => (v && v !== '+998 ' ? v : guest.phone && guest.phone !== '+998 ' ? guest.phone : profile.phone));
      if (!location.mfy && profile.home_mfy && profile.home_region === location.regionId && profile.home_district === location.city) {
        setLocation({ ...location, mfy: profile.home_mfy });
      }
    } else {
      setName((v) => v || guest.name);
      setPhone((v) => (v && v !== '+998 ' ? v : guest.phone || '+998 '));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, guest]);

  // Do'kon va mahsulotlarning hozirgi narx/zaxirasini serverdan yangilash. true — mijoz ko'rgan narx yoki shart o'zgargan
  const sync = async (alive: () => boolean): Promise<boolean> => {
    const ids = Array.from(new Set(cart.map((i) => i.product_id)));
    const [{ data: s, error: se }, { data: ps }] = await Promise.all([
      supabase.from('stores').select(STORE_COLS).eq('id', cartStoreId as string).maybeSingle(),
      supabase.from('products').select('*').in('id', ids),
    ]);
    if (!alive()) return false;
    if (se) { setStoreErr(errText(se)); return false; } // internet uzildi: “faol emas” emas, qayta urinish
    setStoreErr('');
    const key = (x: Store | null | undefined) => x ? JSON.stringify([x.delivery_fee, x.free_from, x.delivery_areas, x.min_order, x.is_open, x.schedule, x.pickup_enabled, x.loyalty_every, x.loyalty_pct]) : '';
    const terms = !!store && key(store) !== key(s as Store | null);
    setStore((s as Store) || null);
    if (!ps) return terms;
    const map = new Map((ps as Product[]).map((p) => [p.id, p]));
    let changed = false;
    let quiet = false; // vaqt yoki rasm yangilansa — xabar chiqarmasdan
    let gone = ''; // porsiyasi yoki qo'shimchasi menyudan o'zgargan taom
    const used = new Map<string, number>(); // zaxira taomning hamma tanloviga umumiy
    const next: CartItem[] = [];
    for (const i of cart) {
      const p = map.get(i.product_id);
      if (!p || !p.is_active || p.stock <= 0 || p.sold_out) { changed = true; continue; }
      const is = pickOf(p, { variant: i.variant || null, extras: i.extras || [] });
      if (!is) { gone = p.name; continue; }
      const qty = Math.min(i.qty, p.stock - (used.get(p.id) || 0));
      if (qty <= 0) { changed = true; continue; }
      used.set(p.id, (used.get(p.id) || 0) + qty);
      if (qty !== i.qty || is.price !== i.price || is.name !== i.name) changed = true;
      if (p.stock !== i.stock || (p.prep_minutes ?? null) !== (i.prep_minutes ?? null) || p.image_url !== i.image_url || p.category !== i.category) quiet = true;
      next.push({ ...i, category: p.category, qty, price: is.price, stock: p.stock, name: is.name, ...(is.note ? { base: p.name, note: is.note } : {}), image_url: p.image_url, prep_minutes: p.prep_minutes ?? null });
    }
    if (gone) { replaceCart(next); toast(tf('“{0}” tanlovi o‘zgargan. Do‘kondan qayta tanlang', gone), 'info'); }
    else if (changed) { replaceCart(next); toast('Savat yangilandi: narx yoki zaxira o‘zgargan', 'info'); } else if (quiet) replaceCart(next);
    return terms || changed || !!gone;
  };
  useEffect(() => {
    setStore((s) => (s && s.id === cartStoreId ? s : undefined)); setStoreErr('');
    if (!cartStoreId) return;
    let on = true;
    sync(() => on);
    (async () => {
      for (let i = 0; on; i++) {
        const { data: ok, error } = await supabase.rpc('store_accepts_transfer', { p_store: cartStoreId });
        if (!on) return;
        if (!error) { setAcceptsTransfer(ok === true); if (ok !== true) setPay((v) => (v === 'TRANSFER' ? 'CASH' : v)); return; }
        await new Promise((r) => setTimeout(r, Math.min(2000 * 2 ** i, 20000)));
      }
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartStoreId, tryNo]);

  const live = useRef(store); live.current = store;
  // 075: savat ochiq turganda do'kon yopilsa yoki kuryer dam olsa, mijoz buni qaysi bosqichda bo'lsa ham darrov ko'radi
  useEffect(() => {
    if (!cartStoreId || busy) return;
    const f = () => { if (!document.hidden) supabase.from('stores').select(STORE_COLS).eq('id', cartStoreId).maybeSingle().then(({ data, error }) => {
      if (error) return;
      const x = (data as Store | null) || null, was = live.current;
      if (was === undefined) return;
      if (was && x && terms(was) !== terms(x)) toast('Yetkazish sharti o‘zgardi. Yangi summani ko‘ring', 'info');
      setStore(x);
    }); };
    const t = setInterval(f, 20000); document.addEventListener('visibilitychange', f);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, [cartStoreId, busy]);

  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  // Bonus va promokod qo'shilmaydi: kattarog'i olinadi. Yakuniy hisob — bazada
  const loyalty = useLoyalty(store, step > 1 ? phone : undefined);
  const promoOff = promo ? Math.round((subtotal * promo.pct) / 100) : 0;
  const bonusOff = loyalty?.left === 0 ? Math.round((subtotal * loyalty.pct) / 100) : 0;
  const byBonus = bonusOff > promoOff;
  const discount = Math.max(promoOff, bonusOff);
  const afterDisc = Math.max(0, subtotal - discount);

  // Yetkazish narxi faqat shu do‘konning o'z sozlamasidan (boshqa do‘kon narxi aralashmaydi); server ham aynan shunday hisoblaydi
  const place = store ? deliveryQuote(store, districtIdOf(districts, location.regionId, location.city), subtotal, location.mfy) : { status: 'ok' as const, fee: 0, free: false, areaFee: 0, partial: false, mfyMiss: false, mfys: [] as string[] };
  // Olib ketish: do'kon yoqqan bo'lsa. Yetkazish umuman o'chiq bo'lsa — faqat shu usul qoladi
  const canPickup = !!store?.pickup_enabled;
  const pickup = canPickup && (wantPickup || place.status === 'off');
  const quote = pickup ? { ...place, status: 'ok' as const, fee: 0, free: false, areaFee: 0, partial: false, mfyMiss: false } : place;
  const toFree = store && !pickup && quote.status === 'ok' && !quote.free && store.free_from ? store.free_from - subtotal : 0;
  const service = cart.length && settings.service_fee_enabled ? settings.service_fee_amount : 0;
  const needMfy = !pickup && quote.status === 'ok' && quote.partial; // mahalla tanlanmaguncha yetkazish narxi aniq emas: taxminiy summa ko'rsatilmaydi
  const total = afterDisc + (needMfy ? 0 : quote.fee) + service;
  const sumLabel = needMfy || (!pickup && quote.status === 'outside') ? 'Yetkazishsiz' : 'Jami to‘lov';
  const open = store ? storeOpenNow(store) : false;
  // 074: yopilguncha tayyorlab ulgurmaydigan zakaz olinmaydi (baza ham tekshiradi)
  const soon = store && open ? closingSoon(store, cartPrep(cart, store.prep_minutes)) : null;
  // Do‘kon belgilagan eng kam buyurtma (chegirmagacha bo'lgan summa bo'yicha, server ham shunday tekshiradi)
  const minOrder = pickup ? 0 : store?.min_order || 0;
  const short = Math.max(0, minOrder - subtotal);
  const pct = minOrder ? Math.min(100, Math.round((subtotal / minOrder) * 100)) : 100;
  const blockReason = !store ? '' : quote.status === 'off' ? 'Bu do‘kon hozir yetkazib bermayapti'
    : quote.status === 'outside' ? (locSaved === false ? 'Avval manzilingizni aniqlang' : tf('Bu do‘kon {0}ga yetkazmaydi', location.city)) : !open ? 'Do‘kon hozir yopiq' : soon ? 'Yopilishiga oz qoldi' : short > 0 ? tf('Yana {0} qo‘shing', fmt(short)) : '';

  const applyPromo = async () => {
    setPromoErr('');
    const code = promoInput.trim().toUpperCase();
    if (!code) { setPromo(null); return; }
    const { data, error } = await supabase.rpc('check_promo', { p_store: cartStoreId, p_code: code, p_subtotal: subtotal });
    if (error) { setPromo(null); setPromoErr(errText(error)); return; }
    setPromo({ code, pct: Number(data) });
    toast(tf('{0} qo‘llandi: -{1}%', code, data));
  };

  // Taom olib tashlansa promokodning eng kam summasi buzilishi mumkin: noto'g'ri “Jami” ko'rinib turmasin
  useEffect(() => {
    if (!promo || !cartStoreId || !subtotal) return;
    let on = true;
    const t = setTimeout(async () => {
      const { data, error } = await supabase.rpc('check_promo', { p_store: cartStoreId, p_code: promo.code, p_subtotal: subtotal });
      if (!on) return;
      if (!error) { if (Number(data) !== promo.pct) setPromo({ code: promo.code, pct: Number(data) }); return; }
      if (error.code !== 'P0001') return; // internet uzildi: promokod turadi, server baribir tekshiradi
      setPromo(null); setPromoOpen(true); setPromoErr(errText(error)); toast(errText(error), 'info');
    }, 400);
    return () => { on = false; clearTimeout(t); };
  }, [subtotal]); // eslint-disable-line react-hooks/exhaustive-deps

  // Savat bosqichida faqat do‘konga bog'liq to'siqlar (manzil keyingi bosqichda tanlanadi)
  const cartBlock = !store ? '' : quote.status === 'off' ? 'Bu do‘kon hozir yetkazib bermayapti' : !open ? 'Do‘kon hozir yopiq' : soon ? 'Yopilishiga oz qoldi' : short > 0 ? tf('Yana {0} qo‘shing', fmt(short)) : '';
  const stopNote = !cartBlock ? null : (
    <div className="notice red" role="alert"><strong>{cartBlock}.</strong> {quote.status === 'off' ? 'Savatingiz saqlanadi: do‘kon ochilsa, shu yerdan davom etasiz.'
      : !open && store ? tf('Bugungi ish vaqti: {0}. Savatingiz saqlanadi.', todayHours(store)) : soon ? tf('Do‘kon {0} daqiqadan keyin yopiladi, tayyorlashga {1} daqiqa kerak.', soon.left, soon.need) : tf('Eng kam buyurtma {0}.', fmt(minOrder))}</div>
  );
  // 087, 088: xarita faqat admin lokatsiyani yoqqan do'konda. Tuman va mahalla tanlanadi, ko'cha o'rniga nuqta va mo'ljal
  const geo = !pickup && !!store?.geo_enabled;
  const pin = location.pin || null;
  const ownPin = useRef(false); // nuqtani shu safar qo'ydi
  const [mapOpen, setMapOpen] = useState<'' | 'joy' | 'keyin'>(''); // keyin: belgilagach tasdiqlashga o'tadi
  const home = districts.find((d) => d.region_id === location.regionId && d.name === location.city);
  const needMap = geo && !pin && !callMe;
  const openMap = (then: 'joy' | 'keyin') => { const e = addressError(true); if (e) { setErr(e); return; } setErr(''); setMapOpen(then); };
  const closeMap = () => { const next = mapOpen; setMapOpen(''); if (next === 'keyin') toConfirm(true); };
  // Oldingi zakazda kuryer aniq joyni tasdiqlagan bo'lsa (shu telefondan berilgan zakaz), o'sha nuqta chiqadi
  const tokens = app.savedOrders.slice(0, 60).map((s) => s.token).join(',');
  const here = useRef(location); here.current = location;
  useEffect(() => {
    if (!geo || !tokens) return;
    let on = true;
    supabase.rpc('my_sure_points', { p_tokens: tokens.split(',') }).then(({ data }) => {
      const l = here.current, x = ((data as { region_id: string; district: string; mfy: string; lat: number; lng: number; name: string | null }[]) || []).find((v) => v.region_id === l.regionId && v.district === l.city && v.mfy === (l.mfy || '').trim());
      if (!on || !x || ownPin.current || (l.pin && (l.pin.src === 'oldin' ? l.pin.lat === x.lat && l.pin.lng === x.lng : Math.hypot((l.pin.lat - x.lat) * 111, (l.pin.lng - x.lng) * 85) > 0.5))) return;
      setLocation({ ...l, pin: { lat: x.lat, lng: x.lng, name: x.name, src: 'oldin' } });
    });
    return () => { on = false; };
  }, [geo, tokens, location.regionId, location.city, location.mfy]); // eslint-disable-line react-hooks/exhaustive-deps
  const addressError = (placeOnly = false): string => {
    if (!placeOnly) { if (name.trim().length < 2) return 'Ismingizni kiriting';
    if (!normalizePhone(phone)) return 'Telefon raqamini to‘liq kiriting: +998 70 888 88 88'; }
    if (pickup) return '';
    if (!location.city) return 'Tuman / shaharni tanlang';
    if ((location.mfy || '').trim().length < 2) return 'Mahalla (MFY) nomini tanlang yoki yozing';
    const ap = geo ? '' : addressProblem(location.address, location.landmark); if (ap) return ap;
    if (quote.status === 'outside') return quote.mfyMiss
      ? tf('Bu do‘kon {0}ga yetkazib bermaydi. Yetkazadigan mahallalari: {1}', (location.mfy || 'mahallangiz'), mfyLine(quote.mfys))
      : tf('Bu do‘kon {0}ga yetkazib bermaydi — boshqa tumanni tanlang', location.city);
    return '';
  };
  // 061: "Yoniga nima olasiz?" — bosilgan paytdagi ro'yxat saqlanadi, qo'shilgan narsa ko'zdan yo'qolmaydi
  const offers = useOffers(store, cart);
  const [side, setSide] = useState<Offer[] | null>(null);
  const [sideFrom, setSideFrom] = useState(0);
  const go = (n: 1 | 2 | 3) => { setErr(''); setStep(n); window.scrollTo({ top: 0 }); };
  useBack((step > 1 || !!side) && cart.length > 0 && !busy, () => { if (step === 1) { setSide(null); go(1); } else go(step === 3 ? 2 : 1); }); // telefonning “Orqaga”si oldingi bosqichga qaytaradi
  const toAddress = () => {
    if (cartBlock) { setErr(cartBlock); return; }
    const m = quote.status === 'outside' && !quote.mfyMiss ? 'Yetkazish joyini tanlang' : quote.mfyMiss || quote.partial ? 'Mahallangizni tanlang' : '';
    setPlaceErr(m);
    if (m) { document.getElementById('joy')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
    if (!side && offers.length) { setSide(offers); setSideFrom(cart.reduce((n, i) => n + i.qty, 0)); go(1); return; }
    // 084: oldin yozgan ismi, raqami va manzili to'liq bo'lsa, qayta so'ralmaydi: faqat tasdiqlaydi
    if (guest.name && normalizePhone(guest.phone || '') && !addressError() && !needMap) { go(3); return; }
    go(2);
  };
  const toConfirm = (marked?: unknown) => {
    if (cartBlock) { setErr(cartBlock); return; }
    const e = addressError(); if (e) { setErr(e); return; }
    if (needMap && marked !== true) { setErr(''); setMapOpen('keyin'); return; }
    setGuest({ name: name.trim(), phone: normalizePhone(phone) || phone }); // keyingi safar qayta yozilmaydi
    go(3);
  };

  // Oldingi urinish javobsiz qolgan, lekin buyurtma aslida ketgan ekan
  const arrived = (o: Placed) => {
    saveOrder(o); clearCart(); clearDraft('savat');
    toast(tf('Buyurtma {0} do‘konga yetib borgan ekan', orderNo(o.id)));
    router.push('/track/?t=' + o.token);
  };
  useEffect(() => {
    let on = true;
    const check = () => findPending().then((o) => { if (on && o) arrived(o); }).catch(() => undefined);
    check(); window.addEventListener('online', check);
    return () => { on = false; window.removeEventListener('online', check); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { armSound(); }, []);
  const placeOrder = async () => {
    setErr(''); setBlockedPhone('');
    if (!store) return;
    const ph = normalizePhone(phone);
    const ae = addressError();
    if (ae || !ph) { setErr(ae || 'Telefon raqamini to‘liq kiriting'); go(2); return; }
    if (pay === 'TRANSFER' && acceptsTransfer === false) { setErr('Bu do‘kon karta orqali o‘tkazmani yoqmagan — naqd pulni tanlang'); return; }
    if (blockReason) { setErr(blockReason === 'Do‘kon hozir yopiq' ? 'Do‘kon hozir yopiq' : short > 0 ? tf('Bu do‘konda eng kam buyurtma {0}. Yana {1}lik mahsulot qo‘shing.', fmt(minOrder), fmt(short)) : blockReason); return; }

    // 087: nuqta faqat lokatsiya yoqilgan do'konga yuboriladi, qolganida tuman markazi
    if (needMap) { go(2); return; }
    const at = (geo && !callMe && pin) || home || location;
    setBusy(true);
    // Savat ochiq turganda do'kon narxni o'zgartirgan bo'lsa: mijoz yangi summani ko'rib, o'zi qayta bosadi
    const sent = await findPending().catch(() => null); // oldingi bosishdagi buyurtma yetib borgan bo'lsa, o'shanga o'tadi
    if (sent) { arrived(sent); return; }
    if (await sync(() => true).catch(() => false)) { setBusy(false); setErr('Narx yoki yetkazish sharti o‘zgardi. Yangi summani ko‘rib, tugmani yana bosing.'); return; }
    const { data, error, lost, earlier } = await placeOrderOnce({
      p_store_id: store.id,
      p_items: cart.map((i) => ({ product_id: i.product_id, qty: i.qty, ...(i.variant ? { variant: i.variant } : {}), ...(i.extras?.length ? { extras: i.extras } : {}) })),
      ...(pickup
        ? { p_lat: store.lat, p_lng: store.lng, p_region: store.region_id, p_district: store.district, p_mfy: store.mfy || '', p_address: store.address, p_landmark: '', p_pickup: true }
        : { p_lat: at.lat, p_lng: at.lng, p_region: location.regionId, p_district: location.city, p_mfy: (location.mfy || '').trim(), p_address: geo ? (callMe ? 'Manzil aytilmagan' : pin?.name || 'Xaritada belgilangan') : location.address.trim(), p_landmark: location.landmark.trim() }),
      p_comment: '',
      p_name: name.trim(), p_phone: ph, p_payment: pay, p_promo: promo?.code || null,
    }, app.savedOrders.slice(0, 60).map((s) => s.token), geo ? { src: callMe ? 'yoq' : pin?.src || 'qol', name: callMe ? null : pin?.name || null } : undefined);
    if (error) {
      setBusy(false);
      const m = /(\d+):(\d\d) dan keyin/.exec(error.message || '');
      if (m) { setNow(Date.now()); setUntil(Date.now() + (Number(m[1]) * 60 + Number(m[2])) * 1000); } else { setErr(lost ? 'Internet uzildi, javob kelmadi. Tugmani yana bosing — buyurtma ikki marta ketmaydi.' : errText(error)); setBlockedPhone(/raqamdan buyurtma berib/.test(error.message || '') ? ph : ''); }
      return;
    }
    try { localStorage.setItem(LAST_ORDER_KEY, String(Date.now())); } catch { /* */ }
    const res = data as Placed;
    if (earlier) { arrived(res); return; }
    saveOrder(res);
    setGuest({ name: name.trim(), phone: ph });
    clearCart(); clearDraft('savat');
    if (pay === 'CASH' || pay === 'TRANSFER') {
      app.chime('ok'); toast(tf('Buyurtma {0} do‘konga yuborildi', orderNo(res.id)));
      router.push('/track/?t=' + res.token + '&yangi=1');
      return;
    }
    const { data: tr } = await supabase.rpc('track_order', { p_token: res.token });
    const realTotal = Number((tr as { order?: { total?: number } } | null)?.order?.total || total);
    window.location.href = paymentUrl(pay, res.id, realTotal, res.token);
  };

  if (!cart.length) {
    return (
      <div className="col g-5 slim">
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>Savat</h1>
        <div className="card nada">
          <span className="empty-hero-ic"><IconCart size={32} sw={1.8} /></span>
          <h2>Savatingiz bo‘sh</h2>
          <p>Do‘konni tanlang va yoqqan mahsulotni savatga qo‘shing.</p>
          <Link href="/" className="btn btn-primary">Do‘konlarni ko‘rish</Link>
        </div>
      </div>
    );
  }
  if (store === undefined) return storeErr ? <ErrorBox text={storeErr} onRetry={() => setTryNo((n) => n + 1)} /> : <Loader kind="list" />;
  if (store === null) {
    return (
      <div className="card col g-3 empty-box" style={{ alignItems: 'center' }}>
        <p>Bu do‘kon hozir faol emas.</p>
        <button type="button" className="btn btn-danger-soft" onClick={clearCart}>Savatni tozalash</button>
      </div>
    );
  }

  const prep = cartPrep(cart, null);
  const ready = prep === null ? null : (
    <div className="co-ready"><TIcon name="clock" size={18} sw={2} />
      <span><strong>{prep ? <>{tj('Tayyor bo‘ladi: ~{0} daqiqa', prep)}</> : 'Tayyor turibdi'}</strong>{pickup ? <small>Tayyor bo‘lsa, holatida ko‘rinadi</small> : <small>Yetkazish vaqti bunga kirmaydi</small>}</span></div>
  );
  const shopPlace = (
    <div className="rs-addr"><strong>{[store.mfy, store.address].filter(Boolean).join(', ') || store.district}</strong><span>{store.district}{store.landmark ? tf(' • Mo‘ljal: {0}', store.landmark) : ''}</span></div>
  );
  const steps = ['Savat', pickup ? 'Ma’lumot' : 'Manzil', getLang() === 'ru' ? 'Проверка' : 'Tasdiqlash']; // ruscha to‘liq so‘z telefonda sig‘maydi
  const StepBar = () => (
    <ol className="co-steps" aria-label="Bosqichlar">
      {steps.map((t, i) => {
        const n = i + 1;
        const st = n < step ? 'done' : n === step ? 'now' : 'next';
        return (
          <li key={t} className={'co-step ' + st}>
            <span className="co-dot">{st === 'done' ? <TIcon name="check" size={14} sw={3} /> : n}</span>
            <span className="co-label">{t}</span>
          </li>
        );
      })}
    </ol>
  );
  const Head = ({ title, onBack, right }: { title: string; onBack: () => void; right?: React.ReactNode }) => (
    <div className={'co-head' + (right ? '' : ' center')}>
      <button type="button" className="co-back" onClick={onBack} aria-label="Orqaga"><TIcon name="chevron-left" size={22} sw={2.2} /></button>
      <h1>{title}</h1>
      {right || <span className="co-back-space" />}
    </div>
  );
  const spinner = <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)', borderTopColor: '#fff' }} />;

  return (
    <div className="checkout col g-4">
      {step === 1 && side && (
        <>
          <Head title="Yoniga nima olasiz?" onBack={() => { setSide(null); go(1); }} />
          <p className="ao-sub">{tj('Savatda: {0}', cart.map((i) => i.name + ' × ' + i.qty).join(', '))}</p>
          <AddOns offers={side} store={store} />
          <div className="co-bar">
            <div className="co-sum"><span>{sumLabel}</span><strong className="tabular">{fmt(total)}</strong></div>
            <button type="button" className="btn btn-primary co-bar-btn" disabled={!!cartBlock} onClick={toAddress}>{cartBlock || (cart.reduce((n, i) => n + i.qty, 0) > sideFrom ? 'Davom etish' : 'Kerak emas')}</button>
          </div>
        </>
      )}

      {step === 1 && !side && (
        <>
          <Head title="Savat" onBack={() => router.back()} right={<button type="button" className="co-clear" onClick={clearCart}>Tozalash</button>} />

          <div className="card co-card col g-3">
            <div className="between">
              <div className="col co-shop">
                <Link href={'/store/?slug=' + encodeURIComponent(store.slug)} className="co-store">{store.name}</Link>
                {store.phone && <a className="rs-tel tabular" href={'tel:' + store.phone} aria-label={tf('Do‘konga qo‘ng‘iroq: {0}', prettyPhone(store.phone))}><TIcon name="phone" size={15} sw={2.2} />{prettyPhone(store.phone)}</a>}
              </div>
              <span className="badge badge-green tabular">{tj('{0} tur', cart.length)}</span>
            </div>
            {!open && quote.status !== 'off' && <div className="notice red">{tj('Do‘kon hozir yopiq — {0}. Bugungi ish vaqti: {1}', nextOpenShort(store), todayHours(store))}</div>}
            {soon && <div className="notice red">{tf('Do‘kon {0} daqiqadan keyin yopiladi, tayyorlashga {1} daqiqa kerak. Savatingiz saqlanadi: do‘kon ochilganda buyurtma berasiz.', soon.left, soon.need)}</div>}
            {minOrder > 0 && short > 0 && (
              <div className="col g-1">
                <div className="between" style={{ fontSize: 12, fontWeight: 650, color: 'var(--muted)' }}>
                  <span>{tj('Eng kam buyurtma {0} — yana {1}', fmt(minOrder), fmt(short))}</span>
                  <span className="tabular" style={{ color: 'var(--amber)' }}>{pct}%</span>
                </div>
                <div className="bar-track"><div className="bar-fill warn" style={{ width: pct + '%' }} /></div>
              </div>
            )}
            {cart.map((i) => (
              <div key={lineKey(i)} className="co-item">
                <Img small src={i.image_url} alt={i.name} fallback={productArt(i.name, i.category || '')} className="co-thumb" />
                <div className="co-item-text">
                  <strong>{i.base || i.name}</strong>
                  {i.note && <span className="co-note">{i.note}</span>}
                  <span className="tabular">{fmt(i.price)}</span>
                </div>
                <Stepper qty={i.qty} onMinus={() => setQty(lineKey(i), i.qty - 1)}
                  onPlus={() => { if (cart.reduce((n, x) => n + (x.product_id === i.product_id ? x.qty : 0), 0) >= i.stock) toast(tf('Zaxirada jami {0} ta mavjud', i.stock), 'error'); else setQty(lineKey(i), i.qty + 1); }} />
              </div>
            ))}
          </div>

          <div className="card co-card col g-3">
            {canPickup && (
              <div className="dl-mode" role="radiogroup" aria-label="Qanday olasiz">
                <button type="button" role="radio" aria-checked={!pickup} disabled={place.status === 'off'} className={pickup ? '' : 'on'} onClick={() => setWantPickup(false)}><strong>Yetkazib berish</strong><span>{place.status === 'off' ? 'Hozir yo‘q' : 'Manzilingizga'}</span></button>
                <button type="button" role="radio" aria-checked={pickup} className={pickup ? 'on' : ''} onClick={() => { setWantPickup(true); setPlaceErr(''); }}><strong>O‘zim olib ketaman</strong><span>Yetkazish puli yo‘q</span></button>
              </div>
            )}
            <strong className="co-title">{pickup ? 'Qayerdan olib ketasiz' : 'Qayerga yetkazamiz?'}</strong>
            {pickup ? shopPlace : quote.status === 'off' ? <div className="notice red">Bu do‘kon hozir yetkazib bermayapti. Buyurtma berib bo‘lmaydi — boshqa do‘konni tanlang.</div>
              : <DeliveryPick store={store} subtotal={subtotal} miss={placeErr} />}
            {toFree > 0 && <div className="notice">{tj('Yana {0}lik mahsulot qo‘shsangiz, yetkazish bepul ({1}dan).', <strong className="tabular">{fmt(toFree)}</strong>, fmt(store.free_from || 0))}</div>}
            {!pickup && quote.status === 'ok' && quote.free && quote.areaFee > 0 && <div className="notice green">{tj('Buyurtma {0}dan oshdi — yetkazish bepul.', fmt(store.free_from || 0))}</div>}
          </div>

          <div className="card co-card col g-3" aria-live="polite">
            <div className="co-rows">
              <div className="between"><span>Mahsulotlar</span><strong className="tabular">{fmt(subtotal)}</strong></div>
              {discount > 0 && <div className="between co-green"><span>{byBonus ? tf('Bonus ({0}%)', loyalty?.pct) : 'Chegirma'}</span><strong className="tabular">-{fmt(discount)}</strong></div>}
              {pickup ? <div className="between"><span>Olib ketish</span><strong className="co-green">0 so‘m</strong></div> : <div className="between"><span>{tj('Yetkazish{0}', quote.status === 'ok' ? ' — ' + location.city : '')}</span><strong className={'tabular' + (quote.status === 'ok' && !quote.fee ? ' co-green' : '')}>{quote.status !== 'ok' ? quote.status === 'off' ? '—' : 'joyni tanlang' : needMfy ? 'mahallani tanlang' : quote.fee ? fmt(quote.fee) : 'Bepul'}</strong></div>}
              {service > 0 && <div className="between"><span>Xizmat haqi</span><strong className="tabular">{fmt(service)}</strong></div>}
            </div>
            <div className="co-total between"><strong>{sumLabel}</strong><strong className="tabular">{fmt(total)}</strong></div>
            {ready}
            <LoyaltyNote info={loyalty} />
          </div>

          <div className="co-bar">
            <div className="co-sum"><span>{sumLabel}</span><strong className="tabular">{fmt(total)}</strong></div>
            <button type="button" className="btn btn-primary co-bar-btn" disabled={!!cartBlock} onClick={toAddress}>{cartBlock || 'Davom etish'}</button>
          </div>
        </>
      )}

      {step === 2 && (
        <>
          <Head title="Ma’lumotlaringiz" onBack={() => go(1)} />
          <StepBar />
          {stopNote}
          <div className="card co-card col g-3">
            <strong className="co-title">Qabul qiluvchi</strong>
            <div><label className="field-label" htmlFor="co-name">Ism</label><input id="co-name" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ismingiz" autoComplete="name" /></div>
            <div><label className="field-label" htmlFor="co-phone">Telefon</label><PhoneInput id="co-phone" value={phone} onChange={setPhone} /></div>
          </div>
          {pickup ? <div className="card co-card col g-3"><strong className="co-title">Qayerdan olib ketasiz</strong>{shopPlace}</div> : <div className="card co-card col g-3">
            <strong className="co-title">Manzil</strong>
            <SavedPick value={location} onPick={setLocation} />
            <AddressFields deliver={{ store, subtotal }} regionId={location.regionId} district={location.city} mfy={location.mfy || ''}
              onChange={(v) => {
                const moved = v.lat !== undefined && v.lng !== undefined;
                const area = v.district !== location.city || v.regionId !== location.regionId;
                const old = area || v.mfy !== location.mfy ? recallPlace(v.regionId, v.district, v.mfy, store || undefined, districts) : null;
                // 087: hozir qo'yilgan nuqta tuman tanlanganda yo'qolmaydi, oldingi zakazdan qolgani yangi joyga o'tmaydi
                const keep = geo && ownPin.current && location.pin ? { ...location.pin } : null;
                if (old) { setLocation(keep ? { ...old, pin: keep } : old); return; } // shu joyda oldin yozgan manzili
                setLocation({ ...location, regionId: v.regionId, city: v.district, mfy: v.mfy,
                  pin: keep, ...(moved ? { lat: v.lat as number, lng: v.lng as number, accuracy: null } : {}),
                  // boshqa tuman tanlansa, eski ko‘cha va uy raqami qolib ketmasin
                  ...(area ? { address: '', landmark: '' } : {}) });
              }} />
            {geo ? <div className="pin-box">
              {pin && !callMe ? <span className="geo-at"><TIcon name="circle-check" size={18} sw={2.2} /><span><strong>{pin.src === 'oldin' ? 'Oldingi zakazdagi aniq joyingiz' : 'Uyingiz xaritada belgilangan'}</strong>{pin.name && <small>{pin.name}</small>}{location.landmark.trim() && <small>{tj('Mo‘ljal: {0}', location.landmark)}</small>}</span></span>
                : callMe ? <div className="notice">Do‘kon sizga qo‘ng‘iroq qilib, manzilni so‘raydi.</div> : null}
              <button type="button" className={'btn ' + (pin || callMe ? 'btn-outline' : 'btn-primary')} onClick={() => openMap('joy')}><TIcon name="map-pin" size={18} sw={2.1} />{pin && !callMe ? 'Joyni o‘zgartirish' : 'Uyimni xaritada belgilash'}</button>
            </div> : <HouseFields id="co" address={location.address} landmark={location.landmark} onChange={(v) => setLocation({ ...location, ...v })} />}
            {!geo && <SaveAs value={location} />}
            {quote.status === 'outside' && <div className="notice red">{quote.mfyMiss
              ? <>{tj('Bu do‘kon {0}ga yetkazib bermaydi. Yetkazadigan mahallalari: {1}.', location.mfy, mfyLine(quote.mfys))}</>
              : <>{tj('Bu do‘kon {0}ga yetkazib bermaydi. Boshqa tumanni tanlang.', location.city)}</>}</div>}
          </div>}
          {mapOpen && <MapPick title="Uyingizni belgilang" start={pin} around={{ lat: home?.lat ?? location.lat, lng: home?.lng ?? location.lng, name: location.city }} ask={!pin} ok="Joyim shu yerda" say="Joyingiz aniqlanmoqda. Xohlasangiz, xaritani o‘zingiz suring."
            onOk={(p) => { ownPin.current = true; setCallMe(false); setLocation({ ...here.current, pin: p }); closeMap(); }} onClose={() => setMapOpen('')}
            foot={<button type="button" className="auth-link soft mapx-call" onClick={() => { setCallMe(true); closeMap(); }}>Tushunmadim, do‘kon qo‘ng‘iroq qilsin</button>}>
            <input className="input" aria-label="Mo‘ljal" maxLength={120} value={location.landmark} onChange={(e) => setLocation({ ...here.current, landmark: e.target.value })} placeholder="Mo‘ljal: uy, qavat, eshik, darvoza rangi" />
          </MapPick>}
          <LoyaltyNote info={loyalty} />
          {err && <div className="notice red">{err}</div>}
          <div className="co-bar">
            <div className="co-sum"><span>{sumLabel}</span><strong className="tabular">{fmt(total)}</strong></div>
            <button type="button" className="btn btn-primary co-bar-btn" disabled={!!cartBlock} onClick={toConfirm}>{cartBlock || tj('Davom etish {0}', <TIcon name="arrow-right" size={18} sw={2.2} />)}</button>
          </div>
        </>
      )}

      {step === 3 && (
        <>
          <Head title="Buyurtmani tasdiqlash" onBack={() => go(2)} />
          <StepBar />
          {stopNote}
          <div className="notice co-rule"><strong>Qoida.</strong> Do‘kon tayyorlashni boshlagach, buyurtma bekor bo‘lmaydi. Tayyor buyurtmani olmasangiz, raqamingiz “soxta” deb belgilanadi.</div>
          <div className="card co-card col g-2">
            <div className="between"><strong className="co-title">{pickup ? 'Olib ketasiz' : 'Yetkazish manzili'}</strong><button type="button" className="co-link" onClick={() => go(2)}>O‘zgartirish</button></div>
            {pickup ? shopPlace : <div className="co-addr">{geo && callMe ? <><strong>Do‘kon sizga qo‘ng‘iroq qilib, manzilni so‘raydi.</strong><span>{location.mfy}, {location.city}</span></> : <><strong>{geo ? pin?.name || 'Xaritada belgilangan' : location.address}</strong><span>{location.mfy}, {location.city}</span>{location.landmark.trim() && <span>{tj('Mo‘ljal: {0}', location.landmark)}</span>}{geo && <span className="geo-ok"><TIcon name="map-pin" size={15} sw={2.2} /> Uyingiz xaritada belgilangan</span>}</>}</div>}
            <div className="co-addr"><strong className="tabular">{prettyPhone(normalizePhone(phone) || phone)}</strong><span>{tj('{0}. {1} shu raqamga qo‘ng‘iroq qiladi', name, pickup ? 'Do‘kon' : 'Kuryer')}</span></div>
          </div>
          <div className="card co-card col g-3">
            <strong className="co-title">To‘lov usuli</strong>
            <div className="col g-2" role="radiogroup" aria-label="To‘lov usuli">
              <PayOption icon="cash" title="Naqd pul" sub={pickup ? 'Olib ketayotganda to‘laysiz' : 'Kuryerga to‘laysiz'} on={pay === 'CASH'} onClick={() => setPay('CASH')} />
              {acceptsTransfer !== false && <PayOption icon="arrows-exchange" title="Do‘kon kartasiga o‘tkazma"
                sub={acceptsTransfer ? 'Karta raqami do‘kon qabul qilgach chiqadi' : 'Tekshirilmoqda...'}
                on={pay === 'TRANSFER'} disabled={!acceptsTransfer} onClick={() => setPay('TRANSFER')} />}
              {PAYME_ON && <PayOption icon="credit-card" title="Payme" sub="Uzcard / Humo — hozir onlayn to‘laysiz" on={pay === 'PAYME'} onClick={() => setPay('PAYME')} />}
              {CLICK_ON && <PayOption icon="credit-card" title="Click" sub="Uzcard / Humo — hozir onlayn to‘laysiz" on={pay === 'CLICK'} onClick={() => setPay('CLICK')} />}
            </div>
          </div>
          <div className="card co-card col g-3">
            <div className="between">
              <strong className="co-title">Buyurtma xulosasi</strong>
              {!promo && <button type="button" className="co-link" onClick={() => setPromoOpen((v) => !v)}>Promokod bormi?</button>}
            </div>
            {promoOpen && !promo && (
              <div className="col g-1">
                <div className="row g-2">
                  <input className="input" value={promoInput} onChange={(e) => setPromoInput(e.target.value)} placeholder="Promokod" autoCapitalize="characters" />
                  <button type="button" className="btn btn-soft" onClick={applyPromo}>Qo‘llash</button>
                </div>
                {promoErr && <div className="err-text">{promoErr}</div>}
              </div>
            )}
            <div className="co-rows">
              <div className="between"><span>Mahsulotlar</span><strong className="tabular">{fmt(subtotal)}</strong></div>
              {discount > 0 && (
                <div className="between co-green"><span>{byBonus ? tf('Bonus ({0}%)', loyalty?.pct) : tf('Chegirma ({0})', promo?.code)} {promo && <button type="button" className="co-x" onClick={() => { setPromo(null); setPromoInput(''); }} aria-label="Promokodni olib tashlash">×</button>}</span><strong className="tabular">-{fmt(discount)}</strong></div>
              )}
              {promo && byBonus && <p className="hint">Promokod bilan bonus qo‘shilmaydi: kattarog‘i — bonus olindi.</p>}
              {pickup ? <div className="between"><span>Olib ketish</span><strong className="co-green">0 so‘m</strong></div> : <div className="between"><span>Yetkazib berish</span><strong className={'tabular' + (quote.free ? ' co-green' : '')}>{quote.status !== 'ok' ? '—' : quote.free ? 'Bepul' : fmt(quote.fee)}</strong></div>}
              {service > 0 && <div className="between"><span>Xizmat haqi</span><strong className="tabular">{fmt(service)}</strong></div>}
            </div>
            <div className="co-total between"><strong>Jami to‘lov</strong><strong className="tabular">{fmt(total)}</strong></div>
            {ready}
          </div>
          <p className="co-terms">{tj('Buyurtma berish bilan {0} va {1}ga rozilik bildirasiz', <Link href="/shartlar/">shartlar</Link>, <Link href="/maxfiylik/">maxfiylik qoidalari</Link>)}</p>
          {err && <div className="notice red">{err}</div>}
          {blockedPhone && blockedPhone === normalizePhone(phone) && store?.phone && <a className="btn btn-primary call-store" href={'tel:' + store.phone}>{tj('{0}Do‘konga qo‘ng‘iroq {1}', <TIcon name="phone" size={18} sw={2} />, <span className="tabular nowrap">{prettyPhone(store.phone)}</span>)}</a>}
          {left > 0 && <div className="notice" role="status">{tj('Xavfsizlik uchun buyurtmalar orasi {0} daqiqa. Keyingisini {1} dan keyin berasiz — savatingiz saqlanadi.', Math.round(gap / 60000), <strong className="tabular">{waitText}</strong>)}</div>}
          <p className="hint">Tekshirib oling. Do‘kon 10 daqiqada javob bermasa, bekor qila olasiz.</p>
          <div className="co-bar">
            <button type="button" className="btn btn-primary co-bar-btn full" disabled={busy || !!blockReason || left > 0} onClick={placeOrder}>
              {busy ? spinner : null}{busy ? 'Yuborilmoqda...' : blockReason || (left > 0 ? tf('Kuting — {0}', waitText) : '') || tf('Buyurtma berish — {0}', fmt(total))}
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function PayOption({ icon, title, sub, on, disabled, onClick }: { icon: string; title: string; sub: string; on: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="radio" aria-checked={on} disabled={disabled} className={'pay-opt' + (on ? ' on' : '')} onClick={onClick}>
      <span className="pay-ic"><TIcon name={icon} size={24} sw={1.8} /></span>
      <span className="pay-txt"><strong>{title}</strong><span>{sub}</span></span>
      {!disabled && <span className="pay-radio">{on ? <TIcon name="check" size={15} sw={3} /> : null}</span>}
    </button>
  );
}
