'use client';

import { tf, tj, tr } from '@/lib/i18n';
import { OrderItems } from '@/components/OrderItems';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { orderNo, PAY_LABEL, STATUS_LABEL, statusOf, dateTimeLabel, fmt, prettyPhone } from '@/lib/format';
import type { Order, OrderStatus, Profile, Store } from '@/lib/types';
import { Empty, ErrorBox, Loader } from '../ui';
import { TIcon } from '../Icons';
import { RouteLink } from '../RouteLink';
import { AlertSetup } from './AlertSetup';
import { PanelTour } from './PanelTour';
import { NotifyToggle } from './NotifyToggle';
import Link from 'next/link';
import { SoundButton } from '../OrderBell';

export type CourierTab = 'free' | 'mine' | 'history';
type StoreInfo = Pick<Store, 'id' | 'name' | 'region_id' | 'district' | 'mfy' | 'address' | 'phone' | 'landmark' | 'storefront_url' | 'lat' | 'lng'>;

export function CourierPanel({ me, tab, setTab, onCounts }: { me: Profile; tab: CourierTab; setTab: (t: CourierTab) => void; onCounts: (free: number, mine: number) => void }) {
  const { toast, regions, ask } = useApp();
  const [free, setFree] = useState<Order[] | null>(null);
  const [bad, setBad] = useState('');
  const [mine, setMine] = useState<Order[]>([]);
  const [history, setHistory] = useState<Order[]>([]);
  const [cash, setCash] = useState<{ orders: number; amount: number } | null>(null); // 064: topshirilmagan naqd
  const [stores, setStores] = useState<Record<string, StoreInfo>>({});

  const load = useCallback(async (quiet = false) => {
    const [a, b, c] = await Promise.all([
      supabase.from('orders').select('*, order_items(*)').eq('status', 'TAYYOR').is('courier_id', null).order('created_at').limit(50),
      supabase.from('orders').select('*, order_items(*)').eq('courier_id', me.id).in('status', ['TAYYOR', 'ON_THE_WAY']).order('created_at'),
      supabase.from('orders').select('*').eq('courier_id', me.id).in('status', ['YETKAZILDI', 'BEKOR', 'RAD_ETILDI']).order('updated_at', { ascending: false }).limit(30),
    ]);
    if (a.error || b.error) { setBad(errText(a.error || b.error)); if (!quiet) toast(errText(a.error || b.error), 'error'); return; } // uzilganda ochiq ro'yxat o'chib ketmaydi
    setBad('');
    supabase.rpc('my_cash').then(({ data, error }) => { if (!error) setCash(data as { orders: number; amount: number }); });
    const f = (a.data as Order[]) || [], m = (b.data as Order[]) || [];
    setFree(f); setMine(m); if (!c.error) setHistory((c.data as Order[]) || []);
    const ids = Array.from(new Set([...f, ...m].map((o) => o.store_id)));
    if (ids.length) {
      const { data, error } = await supabase.from('stores').select('id,name,region_id,district,mfy,address,phone,landmark,storefront_url,lat,lng').in('id', ids);
      if (error) return; // internet uzildi: ekrandagi do‘kon manzili va telefoni o'chib ketmaydi
      const map: Record<string, StoreInfo> = {};
      (data as StoreInfo[] | null)?.forEach((s) => { map[s.id] = s; });
      setStores(map);
    }
  }, [me.id, toast]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    let on = false; // jonli aloqa ishlasa zaxira so'rov daqiqada 1 marta
    const ch = supabase.channel('courier-orders-' + me.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => load(true))
      .subscribe((s) => { on = s === 'SUBSCRIBED'; });
    let n = 0; const t = setInterval(() => { if (document.hidden) return; if (!on || ++n % 3 === 0) load(true); }, 20000);
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [me.id, load]);

  useEffect(() => { onCounts(free?.length || 0, mine.length); }, [free, mine, onCounts]);
  const [busyId, setBusyId] = useState<number | null>(null); // bir bosish — bir amal
  const claim = async (o: Order) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('claim_order', { p_order_id: o.id });
    if (error) toast(errText(error), 'error'); else { toast(tf('{0} sizga biriktirildi', orderNo(o.id))); setTab('mine'); }
    await load(true); setBusyId(null);
  };
  const setStatus = async (o: Order, s: OrderStatus) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: s });
    if (error) toast(errText(error), 'error'); else toast(orderNo(o.id) + ' → ' + tr(STATUS_LABEL[s]));
    await load(true); setBusyId(null);
  };

  const giveUp = async (o: Order) => {
    if (!(await ask(tf('{0} dan voz kechasizmi? Buyurtma boshqa kuryerlarga o‘tadi. Taom sizda bo‘lsa, do‘konga qaytaring.', orderNo(o.id)), 'Voz kechish'))) return;
    const { error } = await supabase.rpc('release_order', { p_order_id: o.id });
    if (error) toast(errText(error), 'error'); else toast(tf('{0}: boshqa kuryerga o‘tdi', orderNo(o.id)), 'info');
    load();
  };
  const refused = async (o: Order) => {
    if (!(await ask(tf('{0}: mijoz olmadimi? Avval unga qo‘ng‘iroq qiling. Taomni do‘konga qaytarasiz.', orderNo(o.id)), 'Ha, olmadi'))) return;
    const { error } = await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: 'RAD_ETILDI' });
    if (error) toast(errText(error), 'error'); else toast(orderNo(o.id) + ' → ' + tr('Mijoz olmadi'), 'info');
    load();
  };

  if (!me.region_id) {
    return <div className="notice">Sizga hali hudud biriktirilmagan. Super admin “Foydalanuvchilar” bo‘limida hududingizni belgilashi kerak.</div>;
  }
  if (!free) return bad ? <ErrorBox text={bad} onRetry={() => load()} /> : <Loader kind="list" />;

  const card = (o: Order, action: React.ReactNode) => {
    const st = stores[o.store_id];
    const collect = o.payment_method === 'CASH' && o.payment_status !== 'PAID';
    const items = (o.order_items || []).reduce((n, i) => n + i.qty, 0);
    const where = (district?: string | null, mfy?: string | null, address?: string | null) => [district, mfy, address].filter(Boolean).join(', ');
    return (
      <div key={o.id} className="card kr-card">
        <div className="between g-2">
          <strong className="kr-id">{orderNo(o.id)}</strong>
          <span className="badge badge-green">{STATUS_LABEL[o.status]}</span>
        </div>
        <span className="kr-meta">{tj('Buyurtma vaqti: {0}', dateTimeLabel(o.created_at))}{items ? tf(' • {0} dona', items) : ''}</span>
        <OrderItems items={o.order_items} compact prices={false} />

        <div className="kr-route">
          <div className="kr-stop">
            <span className="kr-dot"><TIcon name="building-store" size={16} sw={2} /></span>
            <div className="kr-body">
              <span className="kr-label">Olish — do‘kon</span>
              <strong>{st?.name || o.store_name}</strong>
              <span>{st ? where(st.district, st.mfy, st.address) : '—'}</span>
              {st?.landmark && <span className="kr-land">{tj('Mo‘ljal: {0}', st.landmark)}</span>}
              {st?.storefront_url && (
                <a className="kr-front" href={st.storefront_url} target="_blank" rel="noreferrer" title="Do‘kon kirishi — kattalashtirish">
                  <img src={st.storefront_url} alt={tf('{0} kirishi', (st.name || o.store_name))} loading="lazy" />
                  <span>Do‘kon kirishi</span>
                </a>
              )}
              <div className="kr-acts">
                {st?.phone && <a className="btn btn-soft btn-xs" href={'tel:' + st.phone}><TIcon name="phone" size={14} sw={2} />{prettyPhone(st.phone)}</a>}
                <RouteLink lat={st?.lat} lng={st?.lng} region={st?.region_id || o.region_id} district={st?.district} mfy={st?.mfy} address={st?.address} />
              </div>
            </div>
          </div>
          <div className="kr-stop">
            <span className="kr-dot to"><TIcon name="home" size={16} sw={2} /></span>
            <div className="kr-body">
              <span className="kr-label">Yetkazish — mijoz</span>
              <strong>{o.customer_name}</strong>
              <span>{where(o.district, o.mfy, o.address)}</span>
              {o.landmark && <span className="kr-land">{tj('Mo‘ljal: {0}', o.landmark)}</span>}
              {o.comment && <span className="kr-land">{tj('Izoh: {0}', o.comment)}</span>}
              <div className="kr-acts">
                <a className="btn btn-soft btn-xs" href={'tel:' + o.customer_phone}><TIcon name="phone" size={14} sw={2} />{prettyPhone(o.customer_phone)}</a>
                <RouteLink lat={o.cust_lat} lng={o.cust_lng} region={o.region_id} district={o.district} mfy={o.mfy} address={o.address} />
              </div>
            </div>
          </div>
        </div>

        <div className={'kr-money ' + (collect ? 'cash' : 'paid')}>
          <TIcon name={collect ? 'cash' : 'circle-check'} size={18} sw={2} />
          <span>{collect ? <>{tj('Mijozdan naqd oling: {0}', <strong className="tabular">{fmt(o.total)}</strong>)}</>
            : o.payment_method === 'TRANSFER' && o.payment_status !== 'PAID' ? <>{tj('Kartaga o‘tkazma ({0}): chekini so‘rang, naqd olinmaydi', <span className="tabular">{fmt(o.total)}</span>)}</>
            : <>{tj('To‘langan ({0}) — pul olinmaydi', PAY_LABEL[o.payment_method])}</>}</span>
        </div>
        {action}
      </div>
    );
  };

  const myRegion = regions.find((r) => r.id === me.region_id)?.name;

  return (
    <div className="col g-3">
      {tab === 'free' && <PanelTour who="kuryer" />}
      {tab !== 'free' && cash && cash.amount > 0 && <div className="card cb-mine"><span>Do‘konga topshirasiz (naqd)</span><strong className="tabular">{fmt(cash.amount)}</strong><small>{tj('{0} ta zakaz. Pulni bergach, do‘kon “Oldim”ni bosadi va bu summa nolga tushadi.', cash.orders)}</small></div>}
      {tab === 'free' && !free.length && <AlertSetup place="top" courier />}

      {tab === 'free' && (free.length ? free.map((o) => card(o, <button type="button" className="btn btn-primary kr-main" disabled={busyId === o.id} onClick={() => claim(o)}>Qabul qilish</button>)) : <Empty>{tj('Hozir {0} tayyor buyurtma yo‘q. Yangisi chiqsa signal beriladi.', me.store_id ? 'do‘koningizda' : 'hududingizda')}</Empty>)}
      {tab === 'mine' && (mine.length ? mine.map((o) => card(o, <>{o.status === 'TAYYOR'
        ? <button type="button" className="btn btn-primary kr-main" disabled={busyId === o.id} onClick={() => setStatus(o, 'ON_THE_WAY')}>Oldim — yo‘ldaman</button>
        : <button type="button" className="btn btn-primary kr-main" disabled={busyId === o.id} onClick={async () => { if (await ask(tf('{0} mijozga yetkazildimi?', orderNo(o.id)), 'Ha, yetkazildi')) setStatus(o, 'YETKAZILDI'); }}>Yetkazildi</button>}
        <div className="oc-more"><button type="button" onClick={() => giveUp(o)}>Voz kechish</button>{o.status === 'ON_THE_WAY' && <button type="button" className="red" onClick={() => refused(o)}>Mijoz olmadi</button>}</div></>)) : <Empty>Faol yetkazishingiz yo‘q.</Empty>)}
      {tab === 'history' && (history.length ? (
        <div className="card kr-hist">
          {history.map((o) => (
            <div key={o.id} className="kr-hrow">
              <div className="col" style={{ minWidth: 0 }}>
                <strong className="truncate">{orderNo(o.id)} — {o.store_name}</strong>
                <span>{dateTimeLabel(o.updated_at)} • {[o.district, o.mfy].filter(Boolean).join(', ')}</span>
              </div>
              <div className="col" style={{ alignItems: 'flex-end', flex: 'none' }}>
                <strong className="tabular">{fmt(o.total)}</strong>
                <span className={o.status === 'YETKAZILDI' ? 'kr-ok' : 'kr-bad'}>{statusOf(o)}</span>
              </div>
            </div>
          ))}
        </div>
      ) : <Empty>Tarix bo‘sh.</Empty>)}
      {/* Zakaz bor bo'lsa avval zakaz ko'rinadi, ulash oynasi pastda */}
      {((tab === 'free' && free.length > 0) || tab === 'mine') && <AlertSetup place="top" courier />}
      <div className="kr-top">
        <span className="badge badge-green"><TIcon name="map-pin" size={13} sw={2.2} />{(myRegion || '').replace(/ viloyati$/, '')}</span>
        <SoundButton tune="ready" />
        <Link className="btn btn-sm btn-soft" href="/yordam/"><TIcon name="message-circle" size={17} sw={2} />YETKAZ’ga yozish</Link>
        <NotifyToggle testTitle="🛵 YETKAZ kuryer" testUrl="/courier/" />
      </div>
    </div>
  );
}
