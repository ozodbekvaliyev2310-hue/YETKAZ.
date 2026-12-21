'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { PAY_LABEL, STATUS_LABEL, dateTimeLabel, fmt, prettyPhone } from '@/lib/format';
import type { Order, OrderStatus, Profile, Store } from '@/lib/types';
import { Empty, Loader } from '../ui';
import { TIcon } from '../Icons';
import { TelegramReminders } from './TelegramReminders';

type Tab = 'free' | 'mine' | 'history';
type StoreInfo = Pick<Store, 'id' | 'name' | 'district' | 'mfy' | 'address' | 'phone' | 'landmark'>;

const navLink = (lat: number, lng: number) => `https://yandex.uz/maps/?rtext=~${lat},${lng}&rtt=auto`;

export function CourierPanel({ me }: { me: Profile }) {
  const { toast, chime, sound, setSound, regions, ask } = useApp();
  const [tab, setTab] = useState<Tab>('free');
  const [free, setFree] = useState<Order[] | null>(null);
  const [mine, setMine] = useState<Order[]>([]);
  const [history, setHistory] = useState<Order[]>([]);
  const [stores, setStores] = useState<Record<string, StoreInfo>>({});
  const [sharing, setSharing] = useState(false);
  const [lastSent, setLastSent] = useState<string>('');
  const watchId = useRef<number | null>(null);
  const lastPush = useRef(0);
  const known = useRef<Set<number> | null>(null);

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('orders').select('*, order_items(*)').eq('status', 'TAYYOR').is('courier_id', null).order('created_at').limit(50),
      supabase.from('orders').select('*, order_items(*)').eq('courier_id', me.id).in('status', ['TAYYOR', 'ON_THE_WAY']).order('created_at'),
      supabase.from('orders').select('*').eq('courier_id', me.id).in('status', ['YETKAZILDI', 'BEKOR', 'RAD_ETILDI']).order('updated_at', { ascending: false }).limit(30),
    ]);
    if (a.error) { toast(errText(a.error), 'error'); return; }
    const f = (a.data as Order[]) || [], m = (b.data as Order[]) || [];
    if (known.current) {
      const fresh = f.filter((o) => !known.current!.has(o.id));
      if (fresh.length) { chime(); toast('Yangi tayyor buyurtma: #' + fresh.map((o) => o.id).join(', #')); }
    }
    known.current = new Set([...(known.current || []), ...f.map((o) => o.id)]);
    setFree(f); setMine(m); setHistory((c.data as Order[]) || []);
    const ids = Array.from(new Set([...f, ...m].map((o) => o.store_id)));
    if (ids.length) {
      const { data } = await supabase.from('stores').select('id,name,district,mfy,address,phone,landmark').in('id', ids);
      const map: Record<string, StoreInfo> = {};
      (data as StoreInfo[] | null)?.forEach((s) => { map[s.id] = s; });
      setStores(map);
    }
  }, [me.id, toast, chime]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const ch = supabase.channel('courier-orders-' + me.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => load())
      .subscribe();
    const t = setInterval(load, 45000);
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [me.id, load]);

  // GPS ulashish: mijoz kuryerni xaritada jonli ko'radi
  const stopShare = useCallback(() => {
    if (watchId.current !== null) navigator.geolocation.clearWatch(watchId.current);
    watchId.current = null;
    setSharing(false);
  }, []);

  const startShare = useCallback(() => {
    if (!navigator.geolocation) { toast('Brauzer GPS ni qo‘llab-quvvatlamaydi', 'error'); return; }
    watchId.current = navigator.geolocation.watchPosition(async (p) => {
      if (Date.now() - lastPush.current < 8000) return;
      lastPush.current = Date.now();
      const { error } = await supabase.from('courier_locations').upsert({
        courier_id: me.id, lat: p.coords.latitude, lng: p.coords.longitude,
        accuracy: Math.round(p.coords.accuracy || 0), updated_at: new Date().toISOString(),
      });
      if (!error) setLastSent(new Date().toLocaleTimeString('uz-UZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }, (err) => { toast(err.code === 1 ? 'GPS ruxsati berilmadi' : 'GPS xatosi', 'error'); stopShare(); },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    setSharing(true);
  }, [me.id, toast, stopShare]);

  useEffect(() => () => stopShare(), [stopShare]);
  // Faol buyurtma bo'lsa GPS avtomatik yoqiladi
  useEffect(() => { if (mine.length && !sharing && watchId.current === null) startShare(); }, [mine.length, sharing, startShare]);

  const claim = async (o: Order) => {
    const { error } = await supabase.rpc('claim_order', { p_order_id: o.id });
    if (error) toast(errText(error), 'error'); else { toast('#' + o.id + ' sizga biriktirildi'); setTab('mine'); load(); }
  };
  const setStatus = async (o: Order, s: OrderStatus) => {
    const { error } = await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: s });
    if (error) toast(errText(error), 'error'); else { toast('#' + o.id + ' → ' + STATUS_LABEL[s]); load(); }
  };

  if (!me.region_id) {
    return <div className="notice">Sizga hali hudud biriktirilmagan. Super admin “Foydalanuvchilar” bo‘limida hududingizni belgilashi kerak.</div>;
  }
  if (!free) return <Loader kind="list" />;

  const card = (o: Order, action: React.ReactNode) => {
    const st = stores[o.store_id];
    const collect = o.payment_method === 'CASH' && o.payment_status !== 'PAID';
    const items = (o.order_items || []).reduce((n, i) => n + i.qty, 0);
    const where = (district?: string | null, mfy?: string | null, address?: string | null) => [district, mfy, address].filter(Boolean).join(', ');
    return (
      <div key={o.id} className="card kr-card">
        <div className="between g-2">
          <strong className="kr-id">#{o.id}</strong>
          <span className="badge badge-green">{STATUS_LABEL[o.status]}</span>
        </div>
        <span className="kr-meta">{dateTimeLabel(o.created_at)}{items ? ' • ' + items + ' dona' : ''}{o.distance_km ? ' • ~' + o.distance_km + ' km' : ''}</span>

        <div className="kr-route">
          <div className="kr-stop">
            <span className="kr-dot"><TIcon name="building-store" size={16} sw={2} /></span>
            <div className="kr-body">
              <span className="kr-label">Olish — kafe</span>
              <strong>{st?.name || o.store_name}</strong>
              <span>{st ? where(st.district, st.mfy, st.address) : '—'}</span>
              {st?.landmark && <span className="kr-land">Mo‘ljal: {st.landmark}</span>}
              <div className="kr-acts">
                {st?.phone && <a className="btn btn-soft btn-xs" href={'tel:' + st.phone}><TIcon name="phone" size={14} sw={2} />{prettyPhone(st.phone)}</a>}
                <a className="btn btn-outline btn-xs" href={navLink(o.store_lat, o.store_lng)} target="_blank" rel="noreferrer"><TIcon name="map-pin" size={14} sw={2} />Yo‘l</a>
              </div>
            </div>
          </div>
          <div className="kr-stop">
            <span className="kr-dot to"><TIcon name="home" size={16} sw={2} /></span>
            <div className="kr-body">
              <span className="kr-label">Yetkazish — mijoz</span>
              <strong>{o.customer_name}</strong>
              <span>{where(o.district, o.mfy, o.address)}</span>
              {o.landmark && <span className="kr-land">Mo‘ljal: {o.landmark}</span>}
              {o.comment && <span className="kr-land">Izoh: {o.comment}</span>}
              <div className="kr-acts">
                <a className="btn btn-soft btn-xs" href={'tel:' + o.customer_phone}><TIcon name="phone" size={14} sw={2} />{prettyPhone(o.customer_phone)}</a>
                <a className="btn btn-outline btn-xs" href={navLink(o.cust_lat, o.cust_lng)} target="_blank" rel="noreferrer"><TIcon name="map-pin" size={14} sw={2} />Yo‘l</a>
              </div>
            </div>
          </div>
        </div>

        <div className={'kr-money ' + (collect ? 'cash' : 'paid')}>
          <TIcon name={collect ? 'cash' : 'circle-check'} size={18} sw={2} />
          <span>{collect ? <>Mijozdan naqd oling: <strong className="tabular">{fmt(o.total)}</strong></>
            : o.payment_method === 'TRANSFER' && o.payment_status !== 'PAID' ? <>Mijoz kafe kartasiga o‘tkazadi (<span className="tabular">{fmt(o.total)}</span>) — naqd olinmaydi</>
            : <>To‘langan ({PAY_LABEL[o.payment_method]}) — pul olinmaydi</>}</span>
        </div>
        {action}
      </div>
    );
  };

  const regionName = regions.find((r) => r.id === me.region_id)?.name;
  const tabs: [Tab, string, number][] = [['free', 'Bo‘sh', free.length], ['mine', 'Mening', mine.length], ['history', 'Tarix', history.length]];

  return (
    <div className="col g-3">
      <div className="kr-top">
        <span className="badge badge-green"><TIcon name="map-pin" size={13} sw={2.2} />{(regionName || '').replace(/ viloyati$/, '')}</span>
        <button type="button" className={'kr-pill' + (sharing ? ' on' : '')} onClick={sharing ? stopShare : startShare} aria-pressed={sharing}>
          <span className="kr-led" />{sharing ? 'GPS yoniq' : 'GPS o‘chiq'}
        </button>
        <button type="button" className={'kr-pill' + (sound ? ' on' : '')} aria-pressed={sound} onClick={() => setSound(!sound)} title="Yangi buyurtmada ovozli signal">
          <TIcon name="bell" size={14} sw={2} />Signal
        </button>
      </div>
      <span className="kr-hint">{sharing ? 'Joylashuv ulashilmoqda' + (lastSent ? ' • oxirgi: ' + lastSent : '') + '. Mijoz sizni xaritada ko‘radi.' : 'GPS buyurtma olsangiz o‘zi yoqiladi. Ovozli signal — yangi buyurtmada.'}</span>
      <TelegramReminders hideWhenLinked kind="courier" />

      <div className="kr-tabs" role="tablist" aria-label="Yetkazishlar">
        {tabs.map(([k, l, n]) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>
            {l}<span className="kr-count tabular">{n}</span>
          </button>
        ))}
      </div>

      {tab === 'free' && (free.length ? free.map((o) => card(o, <button type="button" className="btn btn-primary kr-main" onClick={() => claim(o)}>Qabul qilish</button>)) : <Empty>Hozir hududingizda tayyor buyurtma yo‘q. Yangisi chiqsa signal beriladi.</Empty>)}
      {tab === 'mine' && (mine.length ? mine.map((o) => card(o, o.status === 'TAYYOR'
        ? <button type="button" className="btn btn-primary kr-main" onClick={() => setStatus(o, 'ON_THE_WAY')}>Oldim — yo‘ldaman</button>
        : <button type="button" className="btn btn-primary kr-main" onClick={async () => { if (await ask('#' + o.id + ' mijozga yetkazildimi?', 'Ha, yetkazildi')) setStatus(o, 'YETKAZILDI'); }}>Yetkazildi</button>)) : <Empty>Faol yetkazishingiz yo‘q.</Empty>)}
      {tab === 'history' && (history.length ? (
        <div className="card kr-hist">
          {history.map((o) => (
            <div key={o.id} className="kr-hrow">
              <div className="col" style={{ minWidth: 0 }}>
                <strong className="truncate">#{o.id} — {o.store_name}</strong>
                <span>{dateTimeLabel(o.updated_at)} • {[o.district, o.mfy].filter(Boolean).join(', ')}</span>
              </div>
              <div className="col" style={{ alignItems: 'flex-end', flex: 'none' }}>
                <strong className="tabular">{fmt(o.total)}</strong>
                <span className={o.status === 'YETKAZILDI' ? 'kr-ok' : 'kr-bad'}>{STATUS_LABEL[o.status]}</span>
              </div>
            </div>
          ))}
        </div>
      ) : <Empty>Tarix bo‘sh.</Empty>)}
    </div>
  );
}
