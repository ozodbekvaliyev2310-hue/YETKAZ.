'use client';

import { tf } from '@/lib/i18n';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { playTune, welcome, type Tune } from './sound';
import type { Session } from '@supabase/supabase-js';
import { errText, supabase } from './supabase';
import { fastRpc } from './fast';
import { pushOff } from './notify';
import { setServerTime } from './clock';
import { watchErrors } from './report';
import { clearResume } from './resume';
import { sortDistricts } from './geo';
import { lineKey, pickOf, type Picked } from './options';
import { rememberPlace } from './old-places';
import type { CartItem, District, GuestInfo, Plan, Product, Profile, Region, SavedAddress, SavedOrder, Settings, UserLocation } from './types';

const LOC_KEY = 'yetkaz_location_v1';
const CART_KEY = 'yetkaz_cart_v1';
const SOUND_KEY = 'yetkaz_sound_v2'; // v1 da bilmasdan o'chirib qo'yilgan ovoz hammada qayta yonadi
const SAVED_KEY = 'yetkaz_my_orders_v1';
const GUEST_KEY = 'yetkaz_guest_v1';
const BOOT_KEY = 'yetkaz_asos_v1';
interface Boot { settings: Settings | null; regions: Region[]; districts: District[]; plans: Plan[] }
const FAV_KEY = 'yetkaz_favorites_v1';
const ADDR_KEY = 'yetkaz_addresses_v1';
export const MAX_ADDRESSES = 5;

const DEFAULT_SETTINGS: Settings = {
  id: 1, service_fee_enabled: false, service_fee_amount: 0,
};

const DEFAULT_LOCATION: UserLocation = {
  regionId: 'fergana', city: 'Farg‘ona shahri', lat: 40.3842, lng: 71.7843,
  address: '', landmark: '', accuracy: null, mfy: '',
};

export type ToastType = 'success' | 'error' | 'info';
export interface Toast { id: number; msg: string; type: ToastType; withCart?: boolean }

interface AppCtx {
  ready: boolean;
  session: Session | null;
  profile: Profile | null;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  settings: Settings;
  regions: Region[];
  districts: District[];
  plans: Plan[];
  location: UserLocation;
  setLocation: (l: UserLocation) => void;
  /** Foydalanuvchi manzilini o'zi belgilaganmi (null — hali o'qilmadi) */
  locSaved: boolean | null;
  /** Manzil belgilanmagan bo'lsa (masalan QR orqali birinchi kirish), do‘kon tumanini vaqtincha olish */
  adoptArea: (a: { regionId: string; city: string; lat: number; lng: number }) => void;
  courierOpen: boolean;
  setCourierOpen: (v: boolean) => void;
  locOpen: boolean;
  setLocOpen: (v: boolean) => void;
  cart: CartItem[];
  cartStoreId: string | null;
  addToCart: (p: Product, storeName: string, force?: boolean, pick?: Picked, qty?: number) => 'ok' | 'conflict' | 'nostock';
  setQty: (productId: string, qty: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
  replaceCart: (items: CartItem[]) => void;
  /** Savatni butunlay yangi tarkib bilan almashtirish ("Yana buyurtma") */
  loadCart: (items: CartItem[], storeName: string) => void;
  /** Sevimli do‘konlar (id). Kirgan mijozda — hisobida, mehmonda — shu qurilmada saqlanadi */
  favorites: string[];
  toggleFavorite: (storeId: string) => void;
  favOnly: boolean;
  setFavOnly: (v: boolean) => void;
  addresses: SavedAddress[];
  saveAddress: (a: SavedAddress) => Promise<boolean>;
  removeAddress: (label: string) => void;
  cartStoreName: string;
  search: string;
  setSearch: (v: string) => void;
  toasts: Toast[];
  toast: (msg: string, type?: ToastType, withCart?: boolean) => void;
  dismissToast: (id: number) => void;
  sound: boolean;
  setSound: (v: boolean) => void;
  chime: (tune?: Tune) => void;
  savedOrders: SavedOrder[];
  saveOrder: (o: { id: number; token: string }) => void;
  guest: GuestInfo;
  setGuest: (g: GuestInfo) => void;
  /** Sahifaning o'z tasdiqlash oynasi (window.confirm o'rniga) */
  ask: (message: string, okLabel?: string) => Promise<boolean>;
  confirmState: { message: string; okLabel: string } | null;
  answerConfirm: (v: boolean) => void;
}

const Ctx = createContext<AppCtx | null>(null);

export function useApp(): AppCtx {
  const c = useContext(Ctx);
  if (!c) throw new Error('useApp AppProvider ichida ishlatilishi kerak');
  return c;
}

function readLS<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch { return fallback; }
}
function writeLS(key: string, v: unknown) {
  try { window.localStorage.setItem(key, JSON.stringify(v)); } catch { /* xotira to'la yoki yopiq */ }
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [regions, setRegions] = useState<Region[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [location, setLocationState] = useState<UserLocation>(DEFAULT_LOCATION);
  const [locOpen, setLocOpen] = useState(false);
  const [courierOpen, setCourierOpen] = useState(false);
  const [locSaved, setLocSaved] = useState<boolean | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartStoreName, setCartStoreName] = useState('');
  const [search, setSearch] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [sound, setSoundState] = useState(true);
  const [savedOrders, setSavedOrders] = useState<SavedOrder[]>([]);
  const [guest, setGuestState] = useState<GuestInfo>({ name: '', phone: '+998 ' });
  const [favorites, setFavorites] = useState<string[]>([]);
  const [favOnly, setFavOnly] = useState(false);
  const [addresses, setAddresses] = useState<SavedAddress[]>([]);
  const toastId = useRef(0);
  const want = useRef<string | undefined>(undefined); // kimning profili kerak (chiqib ketsa eski so'rov to'xtaydi)
  const [confirmState, setConfirmState] = useState<{ message: string; okLabel: string } | null>(null);
  const confirmResolve = useRef<((v: boolean) => void) | null>(null);
  const ask = useCallback((message: string, okLabel = 'Ha, davom etish') => new Promise<boolean>((resolve) => {
    confirmResolve.current?.(false);
    confirmResolve.current = resolve;
    setConfirmState({ message, okLabel });
  }), []);
  const answerConfirm = useCallback((v: boolean) => {
    confirmResolve.current?.(v);
    confirmResolve.current = null;
    setConfirmState(null);
  }, []);

  const toast = useCallback((msg: string, type: ToastType = 'success', withCart = false) => {
    const id = ++toastId.current;
    setToasts((t) => [...t.slice(-3), { id, msg, type, withCart }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3800);
  }, []);
  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);

  const loadProfile = useCallback(async (uid: string | undefined) => {
    want.current = uid;
    if (!uid) { setProfile(null); return; }
    // Internet bir lahza uzilsa panel yopilib qolmasin: eski ma'lumot turadi, o'zi qayta so'raydi
    for (let i = 0; want.current === uid; i++) {
      const { data, error } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
      if (want.current !== uid) return;
      if (!error) { setProfile((p) => (p && data && JSON.stringify(p) === JSON.stringify(data) ? p : (data as Profile) || null)); return; }
      if (i === 0) setProfile((p) => (p && p.id !== uid ? null : p));
      await Promise.race([new Promise((r) => setTimeout(r, Math.min(3000 * 2 ** i, 30000))), new Promise((r) => window.addEventListener('yetkaz:online', r, { once: true }))]);
    }
  }, []);

  // Boshlang'ich yuklash
  useEffect(() => {
    const hasLoc = readLS<UserLocation | null>(LOC_KEY, null);
    setLocationState(hasLoc || DEFAULT_LOCATION);
    setLocSaved(!!hasLoc); if (hasLoc) rememberPlace(hasLoc);
    const saved = readLS<{ items: CartItem[]; storeName: string }>(CART_KEY, { items: [], storeName: '' });
    setCart(Array.isArray(saved.items) ? saved.items : []);
    setCartStoreName(saved.storeName || '');
    const loudOn = readLS(SOUND_KEY, true);
    setSoundState(loudOn); welcome(() => readLS(SOUND_KEY, true));
    const so = readLS<SavedOrder[]>(SAVED_KEY, []);
    setSavedOrders(Array.isArray(so) ? so : []);
    setGuestState(readLS<GuestInfo>(GUEST_KEY, { name: '', phone: '+998 ' }));

    // Sayt ikki oynada ochiq bo'lsa savat bir xil turadi
    const other = (e: StorageEvent) => {
      if (e.key !== CART_KEY) return;
      const c = readLS<{ items: CartItem[]; storeName: string }>(CART_KEY, { items: [], storeName: '' });
      setCart(Array.isArray(c.items) ? c.items : []); setCartStoreName(c.storeName || '');
    };
    window.addEventListener('storage', other);
    let active = true;
    watchErrors();
    // Viloyat, tuman, tarif va sozlamalar: telefondagi nusxasi darhol, yangisi orqa fonda bitta so'rov bilan
    const apply = (b: Boot) => {
      if (b.settings) setSettings(b.settings);
      setRegions(b.regions || []); setDistricts(sortDistricts(b.districts || [])); setPlans(b.plans || []);
    };
    const kept = readLS<Boot | null>(BOOT_KEY, null);
    if (kept?.regions?.length) apply(kept);
    const pull = async () => {
      const asked = Date.now();
      const { data } = await fastRpc<Boot & { now?: number }>('app_boot', {});
      if (!active || !data) return false;
      setServerTime(data.now, asked);
      apply(data); writeLS(BOOT_KEY, data);
      return true;
    };
    const again = () => { pull().catch(() => undefined); };
    const fresh = pull().catch(() => false).then((ok) => { if (!ok && active) window.addEventListener('yetkaz:online', again, { once: true }); });
    (async () => {
      const { data: s } = await supabase.auth.getSession();
      if (!active) return;
      setSession(s.session);
      await Promise.all([Promise.race([loadProfile(s.session?.user.id), new Promise((r) => setTimeout(r, 6000))]), kept?.regions?.length ? null : fresh]);
      if (active) setReady(true);
    })().catch(() => setReady(true));

    const { data: sub } = supabase.auth.onAuthStateChange((_e, sess) => {
      setSession(sess);
      loadProfile(sess?.user.id);
    });
    return () => { active = false; window.removeEventListener('storage', other); window.removeEventListener('yetkaz:online', again); sub.subscription.unsubscribe(); };
  }, [loadProfile]);

  // Sevimlilar va manzillar: mehmonniki qurilmada; hisobga kirganda hisobiga ko'chiriladi va qurilmadan o'chiriladi
  const uid = session?.user.id;
  useEffect(() => {
    if (!ready) return;
    const favs = readLS<string[]>(FAV_KEY, []), addrs = readLS<SavedAddress[]>(ADDR_KEY, []);
    const gFavs = Array.isArray(favs) ? favs : [], gAddrs = Array.isArray(addrs) ? addrs : [];
    if (!uid) { setFavorites(gFavs); setAddresses(gAddrs); return; }
    let on = true;
    setFavorites([]); setAddresses([]);
    (async () => {
      if (gFavs.length) {
        await Promise.all(gFavs.slice(0, 50).map((store_id) => supabase.from('favorites').upsert({ user_id: uid, store_id }, { onConflict: 'user_id,store_id', ignoreDuplicates: true })));
        writeLS(FAV_KEY, []);
      }
      if (gAddrs.length) {
        await Promise.all(gAddrs.map((a) => supabase.from('saved_addresses').upsert({ user_id: uid, ...a }, { onConflict: 'user_id,label', ignoreDuplicates: true })));
        writeLS(ADDR_KEY, []);
      }
      const [f, a] = await Promise.all([
        supabase.from('favorites').select('store_id').eq('user_id', uid),
        supabase.from('saved_addresses').select('label,region_id,district,mfy,address,landmark,lat,lng').eq('user_id', uid).order('created_at'),
      ]);
      if (!on) return;
      setFavorites(((f.data as { store_id: string }[]) || []).map((x) => x.store_id));
      setAddresses((a.data as SavedAddress[]) || []);
    })().catch(() => undefined);
    return () => { on = false; };
  }, [ready, uid]);

  const toggleFavorite = useCallback((storeId: string) => {
    const had = favorites.includes(storeId);
    const next = had ? favorites.filter((x) => x !== storeId) : [storeId, ...favorites];
    setFavorites(next);
    if (!uid) { writeLS(FAV_KEY, next); return; }
    (async () => {
      const { error } = had
        ? await supabase.from('favorites').delete().eq('user_id', uid).eq('store_id', storeId)
        : await supabase.from('favorites').upsert({ user_id: uid, store_id: storeId }, { onConflict: 'user_id,store_id', ignoreDuplicates: true });
      // saqlanmasa — faqat shu do‘konning belgisi avvalgi holatiga qaytadi
      if (error) { setFavorites((l) => (had ? [storeId, ...l.filter((x) => x !== storeId)] : l.filter((x) => x !== storeId))); toast(errText(error), 'error'); }
    })();
  }, [favorites, uid, toast]);

  const saveAddress = useCallback(async (a: SavedAddress) => {
    const exists = addresses.some((x) => x.label === a.label);
    if (!exists && addresses.length >= MAX_ADDRESSES) { toast(tf('Ko‘pi bilan {0} ta manzil saqlash mumkin', MAX_ADDRESSES), 'error'); return false; }
    const next = exists ? addresses.map((x) => (x.label === a.label ? a : x)) : [...addresses, a];
    if (uid) {
      const { error } = await supabase.from('saved_addresses').upsert({ user_id: uid, ...a }, { onConflict: 'user_id,label' });
      if (error) { toast(errText(error), 'error'); return false; }
    } else writeLS(ADDR_KEY, next);
    setAddresses(next);
    toast(tf('“{0}” manzili saqlandi', a.label));
    return true;
  }, [addresses, uid, toast]);

  const removeAddress = useCallback(async (label: string) => {
    const next = addresses.filter((x) => x.label !== label);
    if (uid) {
      const { error } = await supabase.from('saved_addresses').delete().eq('user_id', uid).eq('label', label);
      if (error) { toast(errText(error), 'error'); return; }
    } else writeLS(ADDR_KEY, next);
    setAddresses(next);
  }, [addresses, uid, toast]);

  const refreshProfile = useCallback(async () => {
    // sessiyani o'zidan so'raymiz: ro'yxatdan o'tgan zahoti chaqirilsa ham to'g'ri hisob olinadi
    const { data } = await supabase.auth.getSession();
    await loadProfile(data.session?.user.id);
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    await Promise.race([pushOff(), new Promise((r) => setTimeout(r, 2000))]); // tarmoq sekin bo'lsa chiqish kutib qolmasin
    clearResume();
    await supabase.auth.signOut({ scope: 'local' }); // faqat shu telefon: panel boshqa telefonlarda ochiq qoladi
    setProfile(null); clearResume();
    toast('Tizimdan chiqdingiz', 'info');
  }, [toast]);

  const setLocation = useCallback((l: UserLocation) => { setLocationState(l); writeLS(LOC_KEY, l); setLocSaved(true); rememberPlace(l); }, []);
  // Saqlanmaydi: foydalanuvchi o'z manzilini belgilaguncha taxminiy tuman markazi sifatida ishlatiladi
  const adoptArea = useCallback((a: { regionId: string; city: string; lat: number; lng: number }) => {
    setLocationState((l) => ({ ...l, regionId: a.regionId, city: a.city, lat: a.lat, lng: a.lng, accuracy: null }));
  }, []);

  const persistCart = useCallback((items: CartItem[], storeName: string) => {
    setCart(items); setCartStoreName(storeName); writeLS(CART_KEY, { items, storeName });
  }, []);

  const cartStoreId = cart.length ? cart[0].store_id : null;

  const addToCart = useCallback((p: Product, storeName: string, force = false, pick: Picked = { variant: null, extras: [] }, qty = 1): 'ok' | 'conflict' | 'nostock' => {
    if (p.stock <= 0 || p.sold_out) return 'nostock';
    let items = cart;
    if (items.length && items[0].store_id !== p.store_id) {
      if (!force) return 'conflict';
      items = [];
    }
    const is = pickOf(p, pick);
    if (!is) return 'nostock';
    const key = lineKey({ product_id: p.id, ...pick });
    // zaxira taomning hamma tanloviga umumiy
    if (items.reduce((s, i) => s + (i.product_id === p.id ? i.qty : 0), 0) + qty > p.stock) return 'nostock';
    if (items.some((i) => lineKey(i) === key)) {
      items = items.map((i) => (lineKey(i) === key ? { ...i, qty: i.qty + qty, stock: p.stock, price: is.price, name: is.name } : i));
    } else {
      items = [...items, { product_id: p.id, store_id: p.store_id, name: is.name, price: is.price, image_url: p.image_url, qty, stock: p.stock, category: p.category, prep_minutes: p.prep_minutes ?? null,
        ...(is.note ? { variant: pick.variant, extras: is.extras, base: p.name, note: is.note } : {}) }];
    }
    persistCart(items, storeName);
    return 'ok';
  }, [cart, persistCart]);

  const setQty = useCallback((key: string, qty: number) => {
    const others = (me: CartItem) => cart.reduce((s, i) => s + (i.product_id === me.product_id && lineKey(i) !== key ? i.qty : 0), 0);
    const items = qty <= 0
      ? cart.filter((i) => lineKey(i) !== key)
      : cart.map((i) => (lineKey(i) === key ? { ...i, qty: Math.min(qty, Math.max(1, i.stock - others(i))) } : i));
    persistCart(items, items.length ? cartStoreName : '');
  }, [cart, cartStoreName, persistCart]);

  const removeItem = useCallback((productId: string) => setQty(productId, 0), [setQty]);
  const clearCart = useCallback(() => persistCart([], ''), [persistCart]);
  const replaceCart = useCallback((items: CartItem[]) => persistCart(items, items.length ? cartStoreName : ''), [cartStoreName, persistCart]);

  const loadCart = useCallback((items: CartItem[], storeName: string) => persistCart(items, storeName), [persistCart]);

  const setSound = useCallback((v: boolean) => { setSoundState(v); writeLS(SOUND_KEY, v); }, []);

  // Shu qurilmadan berilgan buyurtmalar (ro'yxatdan o'tmagan mijoz ham kuzata oladi)
  const saveOrder = useCallback((o: { id: number; token: string }) => {
    setSavedOrders((prev) => {
      const next = [{ id: o.id, token: o.token, at: new Date().toISOString() }, ...prev.filter((x) => x.token !== o.token)].slice(0, 30);
      writeLS(SAVED_KEY, next);
      return next;
    });
  }, []);
  const setGuest = useCallback((g: GuestInfo) => { setGuestState(g); writeLS(GUEST_KEY, g); }, []);

  const chime = useCallback((tune: Tune = 'order') => { if (sound) playTune(tune); }, [sound]);

  const value = useMemo<AppCtx>(() => ({
    ready, session, profile, refreshProfile, signOut, settings, regions, districts, plans,
    location, setLocation, locSaved, adoptArea, locOpen, setLocOpen, courierOpen, setCourierOpen, cart, cartStoreId, addToCart, setQty, removeItem,
    clearCart, replaceCart, loadCart, favorites, toggleFavorite, favOnly, setFavOnly, addresses, saveAddress, removeAddress, cartStoreName, search, setSearch, toasts, toast, dismissToast, sound, setSound, chime,
    savedOrders, saveOrder, guest, setGuest, ask, confirmState, answerConfirm,
  }), [courierOpen, loadCart, favorites, toggleFavorite, favOnly, addresses, saveAddress, removeAddress, savedOrders, saveOrder, guest, setGuest, ask, confirmState, answerConfirm, ready, session, profile, refreshProfile, signOut, settings, regions, districts, plans, location, setLocation, locSaved, adoptArea,
    locOpen, cart, cartStoreId, addToCart, setQty, removeItem, clearCart, replaceCart, cartStoreName, search,
    toasts, toast, dismissToast, sound, setSound, chime]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
