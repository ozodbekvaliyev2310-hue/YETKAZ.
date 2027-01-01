'use client';

import { tf, tj, tr } from '@/lib/i18n';
import { OrderItems } from '@/components/OrderItems';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { keepIn, recall } from '@/lib/recall';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { orderNo, PAY_STATUS_LABEL, dueAt, isPaid, payChecking, tashkentHHMM, STATUS_LABEL, statusOf, dateTimeLabel, fmt, prettyPhone, tashkentDate } from '@/lib/format';
import type { Order, OrderStatus, Profile, Store } from '@/lib/types';
import { Empty, ErrorBox, Loader, Modal, ModalHead } from '../ui';
import { TIcon } from '../Icons';
import { NoAddress } from '../NoAddress';
import { PointActs, RouteLink } from '../RouteLink';
import { AlertSetup } from './AlertSetup';
import { PanelTour } from './PanelTour';
import { NotifyToggle } from './NotifyToggle';
import { Duty } from './Duty';
import { setSkipped, skipped } from '@/lib/duty';
import { FakeModal } from './FakeModal';
import { CodeModal } from './CodeModal';
import { PaidMark } from './PaidMark';
import { ORDER_ALL, ORDER_COLS } from '@/lib/order-cols';
import { withPhones } from '@/lib/order-phones';
import { nowMs } from '@/lib/clock';
import Link from 'next/link';
import { ORDER_DONE, SoundButton } from '../OrderBell';

/** 084: bitta kuryerda ko'pi bilan shuncha faol zakaz (bazada courier_load() tekshiradi) */
const MAX_OPEN = 3;
export type CourierTab = 'free' | 'mine' | 'history';
type StoreInfo = Pick<Store, 'id' | 'name' | 'region_id' | 'district' | 'mfy' | 'address' | 'phone' | 'landmark' | 'storefront_url' | 'lat' | 'lng' | 'geo_enabled'>;

export function CourierPanel({ me, tab, setTab, onCounts }: { me: Profile; tab: CourierTab; setTab: (t: CourierTab) => void; onCounts: (free: number, mine: number) => void }) {
  const { toast, regions, ask } = useApp();
  const [all, setFree] = useState<Order[] | null>(null);
  const [skip, setSkip] = useState<number[]>([]); // “Men ololmayman” degani: boshqa kuryerlarda turadi (075)
  useEffect(() => { setSkip(skipped()); }, []);
  useLayoutEffect(() => { const d = recall<{ n: number; fee: number; k: string }>('kun_' + me.id), c = recall<{ orders: number; amount: number }>('naqd_' + me.id); if (d?.k === tashkentDate()) setDay(d); if (c) setCash(c); }, [me.id]); // sahifa sakramasin
  const free = useMemo(() => all && all.filter((o) => !skip.includes(o.id)), [all, skip]);
  const hidden = (all?.length || 0) - (free?.length || 0);
  const [bad, setBad] = useState('');
  const [mine, setMine] = useState<Order[]>([]);
  const [history, setHistory] = useState<Order[]>([]);
  const [cash, setCash] = useState<{ orders: number; amount: number } | null>(null); // 064: topshirilmagan naqd
  const [day, setDay] = useState<{ n: number; fee: number } | null>(null); // bugun yetkazgani
  const [calls, setCalls] = useState<number[]>([]); // yangi raqam: avval gaplashadi
  const [stores, setStores] = useState<Record<string, StoreInfo>>({});

  const load = useCallback(async (quiet = false) => {
    const [a, b, c] = await Promise.all([
      supabase.from('orders').select(ORDER_ALL).in('status', ['YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA']).eq('pickup', false).is('courier_id', null).order('created_at').limit(50),
      supabase.from('orders').select(ORDER_ALL).eq('courier_id', me.id).in('status', ['TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA']).order('created_at'),
      supabase.from('orders').select(ORDER_COLS).eq('courier_id', me.id).in('status', ['YETKAZILDI', 'BEKOR', 'RAD_ETILDI']).order('updated_at', { ascending: false }).limit(30),
    ]);
    if (a.error || b.error) { setBad(errText(a.error || b.error)); if (!quiet) toast(errText(a.error || b.error), 'error'); return; } // uzilganda ochiq ro'yxat o'chib ketmaydi
    setBad('');
    supabase.rpc('courier_need_calls').then(({ data, error }) => { if (!error) setCalls(((data as (number | string)[]) || []).map(Number)); });
    supabase.rpc('my_cash').then(({ data, error }) => { if (!error) { setCash(data as { orders: number; amount: number }); keepIn('naqd_' + me.id, data); } });
    supabase.from('orders').select('delivery_fee').eq('courier_id', me.id).eq('status', 'YETKAZILDI').gte('status_at', tashkentDate() + 'T00:00:00+05:00').limit(500)
      .then(({ data, error }) => { if (!error) { const d = { n: data.length, fee: (data as { delivery_fee: number }[]).reduce((s, x) => s + x.delivery_fee, 0) }; setDay(d); keepIn('kun_' + me.id, { ...d, k: tashkentDate() }); } });
    const both = await withPhones([...((a.data as unknown as Order[]) || []), ...((b.data as unknown as Order[]) || [])]);
    const f = both.filter((o) => !o.courier_id), m = both.filter((o) => o.courier_id);
    setFree(f); setMine(m); if (!c.error) setHistory((c.data as unknown as Order[]) || []);
    const ids = Array.from(new Set([...f, ...m].map((o) => o.store_id)));
    if (ids.length) {
      const { data, error } = await supabase.from('stores').select('id,name,region_id,district,mfy,address,phone,landmark,storefront_url,lat,lng,geo_enabled').in('id', ids);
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
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', ...(me.store_id ? { filter: `store_id=eq.${me.store_id}` } : {}) }, () => load(true)) // boshqa do'kon zakazi bu telefonni bezovta qilmaydi
      .subscribe((s) => { on = s === 'SUBSCRIBED'; });
    let n = 0; const t = setInterval(() => { if (document.hidden) return; if (!on || ++n % 3 === 0) load(true); }, 20000);
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [me.id, me.store_id, load]);

  useEffect(() => { onCounts(free?.length || 0, mine.length); }, [free, mine, onCounts]);
  const [busyId, setBusyId] = useState<number | null>(null); // bir bosish — bir amal
  const claim = async (o: Order) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('courier_accept', { p_order_id: o.id, p_called: calls.includes(o.id) });
    window.dispatchEvent(new Event(ORDER_DONE));
    if (error) toast(errText(error), 'error'); else { // 078: natija darrov ko'rinadi, ro'yxat orqada yangilanadi
      setFree((l) => l && l.filter((x) => x.id !== o.id)); setMine((l) => [...l.filter((x) => x.id !== o.id), { ...o, courier_id: me.id, seek_at: null, status: o.status === 'KURYERDA' ? 'KURYERDA' : 'TAYYORLANMOQDA' }]);
      toast(tf('{0} sizniki. Do‘kondan olib, yetkazing', orderNo(o.id))); setTab('mine'); }
    setBusyId(null); load(true);
  };
  const setStatus = async (o: Order, s: OrderStatus) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: s });
    if (error) toast(errText(error), 'error'); else { setMine((l) => l.map((x) => (x.id === o.id ? { ...x, status: s } : x))); toast(orderNo(o.id) + ' → ' + tr(STATUS_LABEL[s])); }
    setBusyId(null); load(true);
  };

  /** 084: mahsulot tayyor bo'lishiga 5 daqiqa qolganda do'konga yo'lga chiqadi, do'kon buni panelida ko'radi */
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 15000); return () => clearInterval(t); }, []);
  const goAt = (o: Order) => { const d = dueAt(o); return d ? new Date(d.getTime() - 5 * 60000) : null; };
  const leave = async (o: Order) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('courier_go', { p_order_id: o.id });
    if (error) toast(errText(error), 'error'); else { setMine((l) => l.map((x) => (x.id === o.id ? { ...x, go_at: new Date().toISOString() } : x))); toast(tf('{0}: yo‘lga chiqdingiz, do‘kon ko‘radi', orderNo(o.id))); }
    setBusyId(null); load(true);
  };
  const giveUp = async (o: Order) => {
    if (!(await ask(tf('{0}: yetkaza olmaysizmi? Zakaz boshqa kuryerlarga o‘tadi. Mahsulot sizda bo‘lsa, do‘konga qaytaring.', orderNo(o.id)), 'Ha, yetkaza olmayman'))) return;
    const { error } = await supabase.rpc('release_order', { p_order_id: o.id });
    if (error) toast(errText(error), 'error'); else toast(tf('{0}: boshqa kuryerga o‘tdi', orderNo(o.id)), 'info');
    load();
  };
  const reject = async (o: Order, r: string) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: 'RAD_ETILDI', p_reason: r });
    setBusyId(null); setNo(null);
    if (error) toast(errText(error), 'error'); else toast(orderNo(o.id) + ' → ' + tr(STATUS_LABEL.RAD_ETILDI), 'info');
    window.dispatchEvent(new Event(ORDER_DONE)); load(true);
  };
  /** 075: zakaz yopilmaydi, faqat shu kuryerga jiringlamaydi */
  const cannot = async (o: Order) => {
    setBusyId(o.id);
    const endpoint = await navigator.serviceWorker?.getRegistration().then((r) => r?.pushManager?.getSubscription()).then((s) => s?.endpoint || null).catch(() => null) ?? null;
    const { data, error } = await supabase.rpc('courier_decline', { p_order_id: o.id, p_endpoint: endpoint });
    setBusyId(null); setNo(null);
    if (error) { toast(errText(error), 'error'); load(true); return; }
    const ids = [...skipped().filter((x) => x !== o.id), o.id]; setSkipped(ids); setSkip(ids);
    toast((data as { left?: number }).left ? tf('{0}: boshqa kuryerlarda qoldi', orderNo(o.id)) : tf('{0}: do‘konga aytdik, u boshqa kuryer topadi', orderNo(o.id)), 'info');
    window.dispatchEvent(new Event(ORDER_DONE));
  };
  const [no, setNo] = useState<Order | null>(null);
  const [hand, setHand] = useState<Order | null>(null); // topshirish: mijozdagi kod (081)
  const handed = (o: Order) => {
    setMine((l) => l.filter((x) => x.id !== o.id)); setHistory((l) => [{ ...o, status: 'YETKAZILDI' }, ...l.filter((x) => x.id !== o.id)]);
    toast(orderNo(o.id) + ' → ' + tr(STATUS_LABEL.YETKAZILDI)); window.dispatchEvent(new Event(ORDER_DONE)); load(true);
  };
  /** Yetkazildi to'landi degani emas: pulini belgilamaganlari shu yerda turadi */
  const owed = history.filter((o) => o.status === 'YETKAZILDI' && o.payment_status === 'TOLANMADI' && !(o.payment_method === 'TRANSFER' && o.transfer_at && !o.transfer_no_at));
  const [fk, setFk] = useState<Order | null>(null);
  const refused = async (o: Order) => {
    if (!(await ask(tf('{0}: mijoz olmadimi? Avval unga qo‘ng‘iroq qiling. Raqami “soxta” deb belgilanadi, mahsulotni do‘konga qaytarasiz.', orderNo(o.id)), 'Ha, olmadi'))) return;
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
    const collect = o.payment_method === 'CASH' && !isPaid(o);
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
              {st?.storefront_url && o.courier_id && (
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
                {o.customer_phone && <a className="btn btn-soft btn-xs" href={'tel:' + o.customer_phone}><TIcon name="phone" size={14} sw={2} />{prettyPhone(o.customer_phone)}</a>}
                {o.point || st?.geo_enabled ? <PointActs o={o} rider={o.courier_id === me.id} geo={!!st?.geo_enabled} onDone={() => load(true)} /> : <RouteLink lat={o.cust_lat} lng={o.cust_lng} region={o.region_id} district={o.district} mfy={o.mfy} address={o.address} />}
              </div>
            </div>
          </div>
        </div>

        <NoAddress o={o} onDone={() => load(true)} />
        <div className={'kr-money ' + (collect ? 'cash' : 'paid')}>
          <TIcon name={collect ? 'cash' : 'circle-check'} size={18} sw={2} />
          <span>{collect ? <>{tj('Mijozdan naqd oling: {0}', <strong className="tabular">{fmt(o.total)}</strong>)}</>
            : o.payment_method === 'TRANSFER' && !isPaid(o) ? <>{payChecking(o) ? tj('Kartaga o‘tkazma ({0}): to‘lov tekshirilmoqda. Mijozdan pul yoki chek so‘ramang', <span className="tabular">{fmt(o.total)}</span>) : tj('Kartaga o‘tkazma ({0}): do‘kon egasi tekshiradi. Mijozdan chek so‘ramang', <span className="tabular">{fmt(o.total)}</span>)}</>
            : <>{tj('To‘langan ({0}) — pul olinmaydi', PAY_STATUS_LABEL[o.payment_status])}</>}</span>
        </div>
        {action}
      </div>
    );
  };

  return (
    <div className="col g-3">
      <Duty open={mine.length} />
      {tab === 'free' && <PanelTour who="kuryer" />}
      {day && (day.n > 0 || tab === 'history') && <section className="card day-box" aria-label="Bugun"><div><strong className="tabular">{day.n}</strong><span>bugun yetkazdingiz</span></div><div className="wide"><strong className="tabular">{fmt(day.fee)}</strong><span>yetkazish puli</span></div></section>}
      {tab !== 'free' && cash && cash.amount > 0 && <div className="card cb-mine"><span>Do‘konga topshirasiz (naqd)</span><strong className="tabular">{fmt(cash.amount)}</strong><small>{tj('{0} ta zakaz. Pulni bergach, do‘kon “Oldim”ni bosadi va bu summa nolga tushadi.', cash.orders)}</small></div>}
      {tab === 'free' && mine.length >= MAX_OPEN && <div className="notice">{tj('Qo‘lingizda {0} ta zakaz bor. Yangisini olish uchun avval bittasini yetkazing.', mine.length)}</div>}
      {tab === 'free' && !free.length && <AlertSetup place="top" courier />}

      {tab === 'free' && (free.length ? free.map((o) => card(o, <>{calls.includes(o.id) && !o.no_address && <p className="oc-tip">Yangi mijoz: avval qo‘ng‘iroq qilib, buyurtmani so‘rang.</p>}<button type="button" className="btn btn-primary kr-main" disabled={busyId === o.id || mine.length >= MAX_OPEN} onClick={() => claim(o)}>{calls.includes(o.id) ? 'Gaplashdim, qabul qilish' : 'Qabul qilish'}</button>
        <div className="oc-more"><button type="button" disabled={busyId === o.id} onClick={() => cannot(o)}>Men ololmayman</button>{me.store_id === o.store_id && o.status === 'YANGI' && <button type="button" className="red" onClick={() => setNo(o)}>Zakazni bekor qilish</button>}</div></>)) : <Empty>{tj('Hozir {0} yangi zakaz yo‘q. Kelsa telefon jiringlaydi.', me.store_id ? 'do‘koningizda' : 'hududingizda')}</Empty>)}
      {tab === 'free' && hidden > 0 && <button type="button" className="auth-link" onClick={() => { setSkipped([]); setSkip([]); }}>{tf('“Ololmayman” deganingiz: {0} ta. Ko‘rsatish', hidden)}</button>}
      {tab === 'mine' && owed.map((o) => <div key={'t' + o.id} className="card col g-2" style={{ padding: 14 }}><div className="between g-2"><strong className="kr-id">{orderNo(o.id)}</strong><span className="badge badge-green">{STATUS_LABEL.YETKAZILDI}</span></div><PaidMark o={o} onDone={() => load(true)} /></div>)}
      {tab === 'mine' && (mine.length ? mine.map((o) => card(o, <>{o.status !== 'KURYERDA'
        ? <>{dueAt(o) && <p className="oc-tip"><TIcon name="clock" size={16} sw={2.2} /> {o.go_at ? tf('Yo‘lga chiqdingiz: {0}. Mahsulot tayyor bo‘ladi: {1}', tashkentHHMM(new Date(o.go_at)), tashkentHHMM(dueAt(o) as Date)) : tf('Mahsulot tayyor bo‘ladi: {0}. Do‘konga {1} da chiqing', tashkentHHMM(dueAt(o) as Date), tashkentHHMM(goAt(o) as Date))}</p>}
          {!o.go_at && dueAt(o) ? <><button type="button" className="btn btn-primary kr-main" disabled={busyId === o.id || (goAt(o) as Date).getTime() > nowMs()} onClick={() => leave(o)}>Yo‘lga chiqdim</button><button type="button" className="btn btn-outline kr-main" disabled={busyId === o.id} onClick={() => setStatus(o, 'KURYERDA')}>Oldim — yo‘ldaman</button></>
            : <button type="button" className="btn btn-primary kr-main" disabled={busyId === o.id} onClick={() => setStatus(o, 'KURYERDA')}>Oldim — yo‘ldaman</button>}</>
        : <><PaidMark o={o} onDone={() => load(true)} /><button type="button" className="btn btn-primary kr-main" disabled={busyId === o.id} onClick={() => setHand(o)}>Yetkazildi</button></>}
        <div className="oc-more"><button type="button" onClick={() => giveUp(o)}>Yetkaza olmayman</button>{['TASDIQLANDI', 'TAYYORLANMOQDA'].includes(o.status) && <button type="button" className="red" onClick={() => setNo(o)}>Zakazni bekor qilish</button>}{o.status === 'KURYERDA' && <><button type="button" className="red" onClick={() => refused(o)}>Mijoz olmadi</button>{!isPaid(o) && <button type="button" className="red" onClick={() => setFk(o)}>Soxta buyurtma</button>}</>}</div></>)) : owed.length ? null : <Empty>Hozir qo‘lingizda zakaz yo‘q.</Empty>)}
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
      <Modal open={!!no} onClose={() => setNo(null)}>
        {no && <div className="col g-3"><ModalHead title={tf('{0} bekor qilinsinmi?', orderNo(no.id))} sub="Zakaz hamma uchun bekor bo‘ladi, mijozga xabar boradi. Sababini tanlang" onClose={() => setNo(null)} />
          {!no.courier_id && <button type="button" className="btn btn-primary" disabled={busyId === no.id} onClick={() => cannot(no)}>Bekor qilinmasin, men ololmayman</button>}
          {['Mahsulot tugagan', 'Mijoz fikridan qaytdi', 'Mijoz telefonni olmadi'].map((r) => <button key={r} type="button" className="btn btn-outline" disabled={busyId === no.id} onClick={() => reject(no, r)}>{r}</button>)}
          </div>}
      </Modal>
      <CodeModal o={hand} onClose={() => setHand(null)} onDone={handed} />
      <FakeModal o={fk} onClose={() => setFk(null)} onDone={() => { window.dispatchEvent(new Event(ORDER_DONE)); load(true); }} />
      <div className="kr-top">
        <SoundButton tune="order" />
        <Link className="btn btn-sm btn-soft" href="/yordam/"><TIcon name="message-circle" size={17} sw={2} />YETKAZGO’ga yozish</Link>
        <NotifyToggle testTitle="🛵 YETKAZGO kuryer" testUrl="/courier/" />
      </div>
    </div>
  );
}
