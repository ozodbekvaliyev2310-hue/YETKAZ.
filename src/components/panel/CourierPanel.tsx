'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { PAY_LABEL, STATUS_LABEL, dateTimeLabel, fmt, prettyPhone } from '@/lib/format';
import type { Order, OrderStatus, Profile, Store } from '@/lib/types';
import { Empty, Loader, StatCard } from '../ui';

type Tab = 'free' | 'mine' | 'history';
type StoreInfo = Pick<Store, 'id' | 'address' | 'phone' | 'landmark'>;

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
      const { data } = await supabase.from('stores').select('id,address,phone,landmark').in('id', ids);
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

  const card = (o: Order, actions: React.ReactNode) => {
    const st = stores[o.store_id];
    const collect = o.payment_method === 'CASH' && o.payment_status !== 'PAID';
    return (
      <div key={o.id} className="card col g-2" style={{ padding: 16 }}>
        <div className="between wrap">
          <div>
            <strong>#{o.id} — {o.store_name}</strong>
            <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{dateTimeLabel(o.created_at)} • {o.distance_km} km • {(o.order_items || []).reduce((s, i) => s + i.qty, 0) || ''} dona</div>
          </div>
          <span className="badge badge-green">{STATUS_LABEL[o.status]}</span>
        </div>
        {st && <div style={{ fontSize: 12.5 }}>Olish: <strong>{st.address}</strong>{st.landmark ? ' • ' + st.landmark : ''} • {prettyPhone(st.phone)}</div>}
        <div style={{ fontSize: 12.5 }}>Yetkazish: <strong>{[o.district, o.mfy, o.address].filter(Boolean).join(', ')}</strong>{o.landmark ? ' • Mo‘ljal: ' + o.landmark : ''}</div>
        <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>Mijoz: {o.customer_name} • {prettyPhone(o.customer_phone)}{o.comment ? ' • Izoh: ' + o.comment : ''}</div>
        <div className={'notice ' + (collect ? '' : 'green')}>{collect ? `Mijozdan naqd olinadi: ${fmt(o.total)}`
          : o.payment_method === 'TRANSFER' && o.payment_status !== 'PAID' ? `Mijoz kafe kartasiga o‘tkazadi (${fmt(o.total)}) — naqd olinmaydi`
          : `To‘langan (${PAY_LABEL[o.payment_method]}) — pul olinmaydi`}</div>
        <div className="row g-2 wrap">
          {actions}
          <a className="btn btn-outline btn-sm" href={navLink(o.store_lat, o.store_lng)} target="_blank" rel="noreferrer">Do‘konga yo‘l</a>
          <a className="btn btn-outline btn-sm" href={navLink(o.cust_lat, o.cust_lng)} target="_blank" rel="noreferrer">Mijozga yo‘l</a>
          <a className="btn btn-soft btn-sm" href={'tel:' + o.customer_phone}>Mijozga qo‘ng‘iroq</a>
        </div>
      </div>
    );
  };

  const delivered = history.filter((o) => o.status === 'YETKAZILDI');

  return (
    <div className="col g-4">
      <div className="between wrap">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>Kuryer — {me.full_name}</h2>
        <div className="row g-2 wrap">
          <span className="badge badge-green">{regions.find((r) => r.id === me.region_id)?.name}</span>
          <label className="check-row"><input type="checkbox" checked={sound} onChange={(e) => setSound(e.target.checked)} /> Signal</label>
        </div>
      </div>
      <div className={'notice ' + (sharing ? 'green' : '')}>
        <div className="between wrap">
          <span>{sharing ? `GPS ulashilmoqda${lastSent ? ' • oxirgi: ' + lastSent : ''}. Mijoz sizni xaritada ko‘radi.` : 'GPS o‘chiq. Buyurtma olsangiz avtomatik yoqiladi.'}</span>
          <button type="button" className="btn btn-sm btn-outline" onClick={sharing ? stopShare : startShare}>{sharing ? 'To‘xtatish' : 'GPS yoqish'}</button>
        </div>
      </div>
      <div className="grid-3">
        <StatCard label="BO‘SH BUYURTMALAR" value={free.length + ' ta'} />
        <StatCard label="MENING FAOL" value={mine.length + ' ta'} color="var(--green)" />
        <StatCard label="OXIRGI YETKAZILGAN" value={delivered.length + ' ta'} />
      </div>
      <div className="row g-2 wrap">
        {([['free', 'Bo‘sh buyurtmalar'], ['mine', 'Mening yetkazishlarim'], ['history', 'Tarix']] as [Tab, string][]).map(([k, l]) => (
          <button key={k} type="button" className={'chip' + (tab === k ? ' active' : '')} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {tab === 'free' && (free.length ? free.map((o) => card(o, <button type="button" className="btn btn-primary btn-sm" onClick={() => claim(o)}>Qabul qilish</button>)) : <Empty>Hozir hududingizda tayyor buyurtma yo‘q.</Empty>)}
      {tab === 'mine' && (mine.length ? mine.map((o) => card(o, o.status === 'TAYYOR'
        ? <button type="button" className="btn btn-primary btn-sm" onClick={() => setStatus(o, 'ON_THE_WAY')}>Oldim — yo‘ldaman</button>
        : <button type="button" className="btn btn-primary btn-sm" onClick={async () => { if (await ask('#' + o.id + ' mijozga yetkazildimi?', 'Ha, yetkazildi')) setStatus(o, 'YETKAZILDI'); }}>Yetkazildi</button>)) : <Empty>Faol yetkazishingiz yo‘q.</Empty>)}
      {tab === 'history' && (history.length ? (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table>
            <thead><tr><th>#</th><th>Do‘kon</th><th>Holat</th><th>Summa</th><th>Vaqt</th></tr></thead>
            <tbody>{history.map((o) => <tr key={o.id}><td>#{o.id}</td><td>{o.store_name}</td><td>{STATUS_LABEL[o.status]}</td><td className="tabular">{fmt(o.total)}</td><td>{dateTimeLabel(o.updated_at)}</td></tr>)}</tbody>
          </table>
        </div>
      ) : <Empty>Tarix bo‘sh.</Empty>)}
    </div>
  );
}
