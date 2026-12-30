'use client';

import { tf } from '@/lib/i18n';
import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useApp } from '@/lib/app';
import { supabase } from '@/lib/supabase';
import { dateTimeLabel, fmt, orderNo } from '@/lib/format';
import { armSound, onSound, playTune, soundProof, soundReady, stopTune } from '@/lib/sound';
import { showNotify } from '@/lib/notify';
import { writeDraft } from '@/lib/resume';
import type { OrderItem } from '@/lib/types';
import { TIcon } from './Icons';
import { OrderThumbs } from './OrderItems';

interface Row { id: number; customer_name: string; store_name: string; total: number; created_at?: string; order_items: OrderItem[] }
const AGAIN = 3 * 60000;    // 057: 10 soniya jiringlaydi, qabul qilinmasa har 3 daqiqada yana 10 soniya (egasi tanlagan)
const STOP = 30 * 60000;    // 30 daqiqada javobsiz buyurtma o'zi yopiladi (035)
const STOP_COURIER = 10 * 60000;
export const NEW_COUNT = 'yetkaz:yangi-soni';
export const OPEN_ORDERS = 'yetkaz:buyurtmalar';
/** Zakaz shu telefonda qabul qilindi: ovoz va qizil belgi darrov to'xtaydi */
export const ORDER_DONE = 'yetkaz:zakaz-olindi';

/**
 * Buyurtma qo'ng'irog'i: xodim saytning qaysi sahifasida bo'lmasin, yangi buyurtma ovoz va rasm bilan chiqadi.
 * Saytga kirganda kutib turgan buyurtma bo'lsa ham chalinadi. Do'kon xodimi — yangi buyurtma, kuryer — tayyor buyurtma, sayt admini — yangi ariza.
 */
export function OrderBell() {
  const { profile, sound, toast } = useApp();
  const path = usePathname();
  const router = useRouter();
  const courier = profile?.role === 'courier';
  // Panellar aralashmaydi: "7" da faqat yangi ariza, do'kon panelida faqat shu do'kon zakazi jiringlaydi
  const sup = profile?.role === 'super_admin';
  const store = profile && (['manager', 'seller'].includes(profile.role) || (sup && !path.startsWith('/admin'))) ? profile.store_id || null : null; // Sotuvchi va egasi (062)
  const boss = sup && !path.startsWith('/seller');
  const me = courier || store || boss ? profile?.id : undefined;
  const [show, setShow] = useState<Row | null>(null);
  const [app, setApp] = useState<string | null>(null); // yangi ariza: do'kon nomi
  const known = useRef<Set<number>>(new Set());
  const apps = useRef<Set<string>>(new Set());
  const ringing = useRef(0); // oxirgi yangi buyurtma vaqti; 0 — jim
  const quiet = useRef(0);   // shu vaqtgacha jim
  const home = courier ? '/courier/' : '/seller/';
  const onBoard = path.replace(/\/?$/, '/') === home;
  const live = useRef({ sound, onBoard, courier }); live.current = { sound, onBoard, courier };

  const load = useCallback(async () => {
    if (!me) return;
    if (store || courier) {
      const base = supabase.from('orders').select('id,customer_name,store_name,total,created_at,order_items(*)');
      const { data, error } = await (courier ? base.eq('status', 'TAYYOR').is('courier_id', null) : base.eq('store_id', store as string).eq('status', 'YANGI')).order('created_at', { ascending: false }).limit(50);
      if (!error) {
        const rows = (data as unknown as Row[]) || [];
        window.dispatchEvent(new CustomEvent(NEW_COUNT, { detail: rows.length }));
        const fresh = rows.filter((r) => !known.current.has(r.id));
        known.current = new Set(rows.map((r) => r.id));
        if (!rows.length && ringing.current) { ringing.current = 0; stopTune(); }
        setShow((s) => (fresh[0] || (s && rows.find((r) => r.id === s.id)) || null));
        if (fresh.length) {
          ringing.current = Date.now(); quiet.current = Date.now() + AGAIN;
          if (live.current.sound) playTune(courier ? 'ready' : 'order');
          const what = (fresh[0].order_items || []).map((i) => i.name + ' × ' + i.qty).join(', ');
          if (document.hidden) showNotify(courier ? tf('🛵 Tayyor buyurtma {0}', orderNo(fresh[0].id)) : tf('🔔 Yangi buyurtma {0}', orderNo(fresh[0].id)), what + ' • ' + fmt(fresh[0].total), home);
        }
      }
    }
    if (boss) {
      const { data, error } = await supabase.from('stores').select('id,name').eq('status', 'PENDING').limit(50);
      if (!error) {
        const rows = (data as { id: string; name: string }[]) || [];
        const fresh = rows.filter((r) => !apps.current.has(r.id));
        apps.current = new Set(rows.map((r) => r.id));
        if (fresh.length) { setApp(fresh[0].name); if (live.current.sound) playTune('ready', true); } else if (!rows.length) setApp(null);
      }
    }
  }, [me, store, courier, boss, home]);

  useEffect(() => {
    known.current = new Set(); apps.current = new Set(); ringing.current = 0; quiet.current = 0; setShow(null); setApp(null);
    if (!me) return;
    armSound(true);
    let last = 0, on = false; // jonli aloqa bor bo'lsa 30 soniyada, uzilgan bo'lsa 10 soniyada bir so'raladi: trafik kam, zakaz kechikmaydi
    const pull = () => { last = Date.now(); load(); };
    pull();
    const ch = supabase.channel('qongiroq-' + me)
      .on('postgres_changes', store ? { event: '*', schema: 'public', table: 'orders', filter: tf('store_id=eq.{0}', store) } : { event: '*', schema: 'public', table: 'orders' }, () => pull())
      .subscribe((s) => { on = s === 'SUBSCRIBED'; });
    const t = setInterval(() => { if (Date.now() - last > (on ? 29000 : 9000)) pull(); }, 10000);
    const again = setInterval(() => {
      if (!ringing.current || Date.now() < quiet.current || Date.now() - ringing.current > (live.current.courier ? STOP_COURIER : STOP)) return;
      quiet.current = Date.now() + AGAIN;
      if (live.current.sound) playTune(live.current.courier ? 'ready' : 'order');
    }, 5000);
    const back = () => { if (!document.hidden) pull(); };
    document.addEventListener('visibilitychange', back);
    // Buyurtmalar ro'yxati ochiq turib ekranga tegilsa — ko'rdi: ovoz to'xtaydi, qabul qilinmasa 3 daqiqadan keyin yana chalinadi
    const saw = () => { if (live.current.onBoard && soundReady() && ringing.current) { stopTune(); } };
    window.addEventListener('pointerup', saw); window.addEventListener(ORDER_DONE, pull);
    return () => { supabase.removeChannel(ch); clearInterval(t); clearInterval(again); document.removeEventListener('visibilitychange', back); window.removeEventListener('pointerup', saw); window.removeEventListener(ORDER_DONE, pull); stopTune(); };
  }, [me, store, load]);

  // Sotuvchi va Adminning buyurtmalar sahifasi ochiq tursa ekran o'chib qolmaydi: o'chsa brauzer ovozni ham to'xtatadi
  useEffect(() => {
    if (!store || !onBoard || !sound) return;
    type Lock = { release: () => Promise<void> };
    const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<Lock> } }).wakeLock;
    if (!wl) return;
    let lock: Lock | null = null, off = false;
    const take = () => { if (!document.hidden) wl.request('screen').then((l) => { if (off) l.release().catch(() => undefined); else lock = l; }).catch(() => undefined); };
    take(); document.addEventListener('visibilitychange', take);
    return () => { off = true; document.removeEventListener('visibilitychange', take); lock?.release().catch(() => undefined); };
  }, [store, onBoard, sound]);

  const go = () => {
    stopTune(); setShow(null);
    if (!courier) writeDraft('bolim_seller', 'orders');
    if (onBoard) window.dispatchEvent(new Event(OPEN_ORDERS)); else router.push(home);
  };
  if (show && !onBoard) return (
    <div className="bell" role="alert">
      <OrderThumbs items={(show.order_items || []).slice(0, 1)} />
      <button type="button" className="bell-t" onClick={go}>
        <strong>{courier ? 'Tayyor buyurtma' : 'Yangi buyurtma'} {orderNo(show.id)}</strong>
        <span>{show.created_at ? dateTimeLabel(show.created_at) + ' • ' : ''}{(show.order_items || []).map((i) => i.name + ' × ' + i.qty).join(', ')} • <b className="tabular">{fmt(show.total)}</b></span>
      </button>
      <button type="button" className="btn btn-primary btn-sm" onClick={go}>Ochish</button>
      <button type="button" className="bell-x" aria-label="Yopish" onClick={() => { stopTune(); setShow(null); toast('Buyurtma panelda kutib turibdi', 'info'); }}><TIcon name="x" size={18} sw={2.2} /></button>
    </div>
  );
  if (app && !path.startsWith('/admin')) return (
    <div className="bell" role="alert">
      <span className="bell-ic"><TIcon name="building-store" size={22} sw={2} /></span>
      <button type="button" className="bell-t" onClick={() => { setApp(null); router.push('/admin/?b=apps'); }}><strong>Yangi do‘kon arizasi</strong><span>{app}</span></button>
      <button type="button" className="btn btn-primary btn-sm" onClick={() => { setApp(null); router.push('/admin/?b=apps'); }}>Ochish</button>
      <button type="button" className="bell-x" aria-label="Yopish" onClick={() => setApp(null)}><TIcon name="x" size={18} sw={2.2} /></button>
    </div>
  );
  return null;
}

/** Paneldagi ovoz tugmasi: bosilganda namunasi chalinadi va chiqqan-chiqmagani aytiladi. Ovoz bu yerdan o'chmaydi: bilmasdan o'chirib, zakaz o'tib ketardi */
export function SoundButton({ tune }: { tune: 'order' | 'ready' }) {
  const { sound, setSound, toast } = useApp();
  const ready = useSyncExternalStore(onSound, soundReady, () => true);
  const test = () => {
    if (!sound) setSound(true);
    playTune(tune, true);
    setTimeout(() => { const r = soundProof(); if (r.ok) toast('Ovoz chalinyapti. Eshitilmasa, telefon ovozini balandlating', 'info'); else toast(tf('Ovoz chiqmadi: {0}. Shu ekranni rasmga oling', r.why), 'error'); }, 1100);
  };
  return (
    <button type="button" className="btn btn-sm btn-soft" onClick={test}>
      <TIcon name="volume" size={17} sw={2} />{ready ? 'Ovozni eshitish' : 'Ovozni yoqish'}
    </button>
  );
}
