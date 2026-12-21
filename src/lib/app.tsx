'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import { sortDistricts } from './geo';
import type { CartItem, District, GuestInfo, Plan, Product, Profile, Region, SavedOrder, Settings, UserLocation } from './types';

const LOC_KEY = 'yetkaz_location_v1';
const CART_KEY = 'yetkaz_cart_v1';
const SOUND_KEY = 'yetkaz_sound_v1';
const SAVED_KEY = 'yetkaz_my_orders_v1';
const GUEST_KEY = 'yetkaz_guest_v1';

const DEFAULT_SETTINGS: Settings = {
  id: 1, service_fee_enabled: true, service_fee_amount: 2000,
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
  /** Manzil belgilanmagan bo'lsa (masalan QR orqali birinchi kirish), kafe tumanini vaqtincha olish */
  adoptArea: (a: { regionId: string; city: string; lat: number; lng: number }) => void;
  locOpen: boolean;
  setLocOpen: (v: boolean) => void;
  cart: CartItem[];
  cartStoreId: string | null;
  addToCart: (p: Product, storeName: string, force?: boolean) => 'ok' | 'conflict' | 'nostock';
  setQty: (productId: string, qty: number) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
  replaceCart: (items: CartItem[]) => void;
  cartStoreName: string;
  search: string;
  setSearch: (v: string) => void;
  toasts: Toast[];
  toast: (msg: string, type?: ToastType, withCart?: boolean) => void;
  dismissToast: (id: number) => void;
  sound: boolean;
  setSound: (v: boolean) => void;
  chime: () => void;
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
  const [locSaved, setLocSaved] = useState<boolean | null>(null);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [cartStoreName, setCartStoreName] = useState('');
  const [search, setSearch] = useState('');
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [sound, setSoundState] = useState(true);
  const [savedOrders, setSavedOrders] = useState<SavedOrder[]>([]);
  const [guest, setGuestState] = useState<GuestInfo>({ name: '', phone: '+998 ' });
  const toastId = useRef(0);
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
    if (!uid) { setProfile(null); return; }
    const { data } = await supabase.from('profiles').select('*').eq('id', uid).maybeSingle();
    setProfile((data as Profile) || null);
  }, []);

  // Boshlang'ich yuklash
  useEffect(() => {
    const hasLoc = readLS<UserLocation | null>(LOC_KEY, null);
    setLocationState(hasLoc || DEFAULT_LOCATION);
    setLocSaved(!!hasLoc);
    const saved = readLS<{ items: CartItem[]; storeName: string }>(CART_KEY, { items: [], storeName: '' });
    setCart(Array.isArray(saved.items) ? saved.items : []);
    setCartStoreName(saved.storeName || '');
    setSoundState(readLS(SOUND_KEY, true));
    const so = readLS<SavedOrder[]>(SAVED_KEY, []);
    setSavedOrders(Array.isArray(so) ? so : []);
    setGuestState(readLS<GuestInfo>(GUEST_KEY, { name: '', phone: '+998 ' }));

    let active = true;
    (async () => {
      const [{ data: s }, st, rg, ds, pl] = await Promise.all([
        supabase.auth.getSession(),
        supabase.from('settings').select('*').eq('id', 1).maybeSingle(),
        supabase.from('regions').select('*').order('sort'),
        supabase.from('districts').select('*').order('id'),
        supabase.from('plans').select('*').order('sort'),
      ]);
      if (!active) return;
      setSession(s.session);
      if (st.data) setSettings(st.data as Settings);
      setRegions((rg.data as Region[]) || []);
      setDistricts(sortDistricts((ds.data as District[]) || []));
      setPlans((pl.data as Plan[]) || []);
      await loadProfile(s.session?.user.id);
      if (active) setReady(true);
    })().catch(() => setReady(true));

    const { data: sub } = supabase.auth.onAuthStateChange((_e, sess) => {
      setSession(sess);
      loadProfile(sess?.user.id);
    });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, [loadProfile]);

  const refreshProfile = useCallback(async () => { await loadProfile(session?.user.id); }, [loadProfile, session]);

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    toast('Tizimdan chiqdingiz', 'info');
  }, [toast]);

  const setLocation = useCallback((l: UserLocation) => { setLocationState(l); writeLS(LOC_KEY, l); setLocSaved(true); }, []);
  // Saqlanmaydi: foydalanuvchi o'z manzilini belgilaguncha taxminiy tuman markazi sifatida ishlatiladi
  const adoptArea = useCallback((a: { regionId: string; city: string; lat: number; lng: number }) => {
    setLocationState((l) => ({ ...l, regionId: a.regionId, city: a.city, lat: a.lat, lng: a.lng, accuracy: null }));
  }, []);

  const persistCart = useCallback((items: CartItem[], storeName: string) => {
    setCart(items); setCartStoreName(storeName); writeLS(CART_KEY, { items, storeName });
  }, []);

  const cartStoreId = cart.length ? cart[0].store_id : null;

  const addToCart = useCallback((p: Product, storeName: string, force = false): 'ok' | 'conflict' | 'nostock' => {
    if (p.stock <= 0) return 'nostock';
    let items = cart;
    if (items.length && items[0].store_id !== p.store_id) {
      if (!force) return 'conflict';
      items = [];
    }
    const ex = items.find((i) => i.product_id === p.id);
    if (ex) {
      if (ex.qty >= p.stock) return 'nostock';
      items = items.map((i) => (i.product_id === p.id ? { ...i, qty: i.qty + 1, stock: p.stock, price: p.price } : i));
    } else {
      items = [...items, { product_id: p.id, store_id: p.store_id, name: p.name, price: p.price, image_url: p.image_url, qty: 1, stock: p.stock, category: p.category }];
    }
    persistCart(items, storeName);
    return 'ok';
  }, [cart, persistCart]);

  const setQty = useCallback((productId: string, qty: number) => {
    const items = qty <= 0
      ? cart.filter((i) => i.product_id !== productId)
      : cart.map((i) => (i.product_id === productId ? { ...i, qty: Math.min(qty, Math.max(1, i.stock)) } : i));
    persistCart(items, items.length ? cartStoreName : '');
  }, [cart, cartStoreName, persistCart]);

  const removeItem = useCallback((productId: string) => setQty(productId, 0), [setQty]);
  const clearCart = useCallback(() => persistCart([], ''), [persistCart]);
  const replaceCart = useCallback((items: CartItem[]) => persistCart(items, items.length ? cartStoreName : ''), [cartStoreName, persistCart]);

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

  const chime = useCallback(() => {
    if (!sound) return;
    try {
      const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
      const C = W.AudioContext || W.webkitAudioContext;
      if (!C) return;
      const ctx = new C(), osc = ctx.createOscillator(), g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.14);
      g.gain.setValueAtTime(0.12, ctx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
      osc.connect(g); g.connect(ctx.destination);
      osc.start(); osc.stop(ctx.currentTime + 0.3);
      setTimeout(() => ctx.close().catch(() => undefined), 500);
    } catch { /* ovoz o'chiq */ }
  }, [sound]);

  const value = useMemo<AppCtx>(() => ({
    ready, session, profile, refreshProfile, signOut, settings, regions, districts, plans,
    location, setLocation, locSaved, adoptArea, locOpen, setLocOpen, cart, cartStoreId, addToCart, setQty, removeItem,
    clearCart, replaceCart, cartStoreName, search, setSearch, toasts, toast, dismissToast, sound, setSound, chime,
    savedOrders, saveOrder, guest, setGuest, ask, confirmState, answerConfirm,
  }), [savedOrders, saveOrder, guest, setGuest, ask, confirmState, answerConfirm, ready, session, profile, refreshProfile, signOut, settings, regions, districts, plans, location, setLocation, locSaved, adoptArea,
    locOpen, cart, cartStoreId, addToCart, setQty, removeItem, clearCart, replaceCart, cartStoreName, search,
    toasts, toast, dismissToast, sound, setSound, chime]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
