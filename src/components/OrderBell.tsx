'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useApp } from '@/lib/app';
import { supabase } from '@/lib/supabase';
import { fmt, orderNo } from '@/lib/format';
import { armSound, onSound, playTune, soundReady } from '@/lib/sound';
import { showNotify } from '@/lib/notify';
import { writeDraft } from '@/lib/resume';
import type { OrderItem } from '@/lib/types';
import { TIcon } from './Icons';
import { OrderThumbs } from './OrderItems';

interface Row { id: number; customer_name: string; store_name: string; total: number; order_items: OrderItem[] }
const AGAIN = 15000;       // ochilmaguncha har 15 soniyada takrorlanadi
const STOP = 5 * 60000;    // lekin 5 daqiqadan oshmaydi
export const NEW_COUNT = 'yetkaz:yangi-soni';
export const OPEN_ORDERS = 'yetkaz:buyurtmalar';

/**
 * Buyurtma qo'ng'irog'i: xodim saytning qaysi sahifasida bo'lmasin, yangi buyurtma ovoz va rasm bilan chiqadi.
 * Saytga kirganda kutib turgan buyurtma bo'lsa ham chalinadi. Do'kon xodimi — yangi buyurtma, kuryer — tayyor buyurtma, sayt admini — yangi ariza.
 */
export function OrderBell() {
  const { profile, sound, toast } = useApp();
  const path = usePathname();
  const router = useRouter();
  const courier = profile?.role === 'courier';
  const store = profile?.role === 'manager' && profile.panel !== 'admin' ? profile.store_id : null; // faqat sotuvchi (033)
  const boss = profile?.role === 'super_admin';
  const me = courier || store || boss ? profile?.id : undefined;
  const [show, setShow] = useState<Row | null>(null);
  const [app, setApp] = useState<string | null>(null); // yangi ariza: do'kon nomi
  const known = useRef<Set<number>>(new Set());
  const apps = useRef<Set<string>>(new Set());
  const ringing = useRef(0); // oxirgi yangi buyurtma vaqti; 0 — jim
  const home = courier ? '/courier/' : '/seller/';
  const onBoard = path.replace(/\/?$/, '/') === home;
  const live = useRef({ sound, onBoard, courier }); live.current = { sound, onBoard, courier };

  const load = useCallback(async () => {
    if (!me) return;
    if (store || courier) {
      const base = supabase.from('orders').select('id,customer_name,store_name,total,order_items(*)');
      const { data, error } = await (courier ? base.eq('status', 'TAYYOR').is('courier_id', null) : base.eq('store_id', store as string).eq('status', 'YANGI')).order('created_at', { ascending: false }).limit(50);
      if (!error) {
        const rows = (data as unknown as Row[]) || [];
        window.dispatchEvent(new CustomEvent(NEW_COUNT, { detail: rows.length }));
        const fresh = rows.filter((r) => !known.current.has(r.id));
        known.current = new Set(rows.map((r) => r.id));
        if (!rows.length) ringing.current = 0;
        setShow((s) => (fresh[0] || (s && rows.find((r) => r.id === s.id)) || null));
        if (fresh.length) {
          ringing.current = Date.now();
          if (live.current.sound) playTune(courier ? 'ready' : 'order');
          const what = (fresh[0].order_items || []).map((i) => i.name + ' × ' + i.qty).join(', ');
          if (document.hidden) showNotify((courier ? '🛵 Tayyor buyurtma ' : '🔔 Yangi buyurtma ') + orderNo(fresh[0].id), what + ' • ' + fmt(fresh[0].total), home);
        }
      }
    }
    if (boss) {
      const { data, error } = await supabase.from('stores').select('id,name').eq('status', 'PENDING').limit(50);
      if (!error) {
        const rows = (data as { id: string; name: string }[]) || [];
        const fresh = rows.filter((r) => !apps.current.has(r.id));
        apps.current = new Set(rows.map((r) => r.id));
        if (fresh.length) { setApp(fresh[0].name); if (live.current.sound) playTune('ready'); } else if (!rows.length) setApp(null);
      }
    }
  }, [me, store, courier, boss, home]);

  useEffect(() => {
    known.current = new Set(); apps.current = new Set(); ringing.current = 0; setShow(null); setApp(null);
    if (!me) return;
    armSound(true);
    load();
    const ch = supabase.channel('qongiroq-' + me)
      .on('postgres_changes', store ? { event: '*', schema: 'public', table: 'orders', filter: 'store_id=eq.' + store } : { event: '*', schema: 'public', table: 'orders' }, () => load())
      .subscribe();
    const t = setInterval(load, 15000); // zaxira: jonli aloqa uzilsa ham kechikmaydi
    const again = setInterval(() => {
      if (!ringing.current || Date.now() - ringing.current > STOP) return;
      if (live.current.sound) playTune(live.current.courier ? 'ready' : 'order');
    }, AGAIN);
    const back = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', back);
    // Buyurtmalar ro'yxati ochiq turib ekranga tegilsa — ko'rdi, takror chalinmaydi
    const saw = () => { if (live.current.onBoard && soundReady()) ringing.current = 0; };
    window.addEventListener('pointerup', saw);
    return () => { supabase.removeChannel(ch); clearInterval(t); clearInterval(again); document.removeEventListener('visibilitychange', back); window.removeEventListener('pointerup', saw); };
  }, [me, store, load]);

  const go = () => {
    ringing.current = 0; setShow(null);
    if (!courier) writeDraft('bolim_seller', 'orders');
    if (onBoard) window.dispatchEvent(new Event(OPEN_ORDERS)); else router.push(home);
  };
  if (show && !onBoard) return (
    <div className="bell" role="alert">
      <OrderThumbs items={(show.order_items || []).slice(0, 1)} />
      <button type="button" className="bell-t" onClick={go}>
        <strong>{courier ? 'Tayyor buyurtma' : 'Yangi buyurtma'} {orderNo(show.id)}</strong>
        <span>{(show.order_items || []).map((i) => i.name + ' × ' + i.qty).join(', ')} • <b className="tabular">{fmt(show.total)}</b></span>
      </button>
      <button type="button" className="btn btn-primary btn-sm" onClick={go}>Ochish</button>
      <button type="button" className="bell-x" aria-label="Yopish" onClick={() => { ringing.current = 0; setShow(null); toast('Buyurtma panelda kutib turibdi', 'info'); }}><TIcon name="x" size={18} sw={2.2} /></button>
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

/** Paneldagi bitta ovoz tugmasi: yoqiq/o'chiq; bosganda namunasi eshitiladi */
export function SoundButton({ tune }: { tune: 'order' | 'ready' }) {
  const { sound, setSound } = useApp();
  const ready = useSyncExternalStore(onSound, soundReady, () => true);
  return (
    <button type="button" className={'btn btn-sm ' + (sound ? 'btn-soft' : 'btn-outline')} aria-pressed={sound}
      onClick={() => { const on = !sound; setSound(on); if (on) playTune(tune); }}>
      <TIcon name={sound ? 'volume' : 'volume-off'} size={17} sw={2} />{!sound ? 'Ovoz o‘chiq' : ready ? 'Ovoz yoniq' : 'Ovoz: ekranga bosing'}
    </button>
  );
}
