'use client';

import { nowMs } from '@/lib/clock';
import { findOrders, fold } from '@/lib/search';
import { tf, tj, tm, tr } from '@/lib/i18n';
import { addressProblem } from '@/lib/address';
import { OrderItems } from '@/components/OrderItems';
import { clearDraft, takeDraft, writeDraft } from '@/lib/resume';
import { cardOk, orderNo, orderNoText, uz } from '@/lib/format';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { unsaved } from '@/lib/unsaved';
import { supabase, errText } from '@/lib/supabase';
import {
  MENU_SECTIONS, SHOP_SECTIONS, STORE_TYPES, PAY_LABEL, PAY_STATUS_LABEL, dueAt, isPaid, payChecking, payStatus, tashkentHHMM, STATUS_LABEL, statusOf, dateTimeLabel, fmt, normalizePhone, prettyPhone, scheduleError, cleanDelivery, deliveryMode, deliveryProblem,
  planLimits, siteUrl, dateLabel,
} from '@/lib/format';
import type { CourierApplication, Order, OrderStatus, Plan, Product, Profile, StockMode, Store } from '@/lib/types';
import { Empty, ErrorBox, Img, Loader, Modal, ModalHead, StatCard } from '../ui';
import { ProductCard, StoreLook } from '../Catalog';
import { removeImages, uploadToImages } from '@/lib/upload';
import { promoEnd, promoUntilLabel } from '@/lib/promo';
import { NoAddress } from '../NoAddress';
import { PointActs } from '../RouteLink';
import { DeliveryEditor, LocationPicker, ScheduleEditor, type DeliveryValue, type LocValue } from '../StoreForm';
import { MoneyInput } from '../MoneyInput';
import { ImagePicker } from '../ImagePicker';
import { PhotoSlots } from '../PhotoSlots';
import { PrepPick } from '../PrepPick';
import { StockPick } from '../StockPick';
import { spentParts, stuckMinutes } from '@/lib/stuck';
import { PREP_CHOICES, PREP_ERR, photosOf, prepLabel, prepOf, readPrep } from '@/lib/prep';
import { PairsEditor } from './PairsEditor';
import { OptionRows } from '../OptionRows';
import { BIG_PRICE, askPrice, priceText, readRows, toRows, type OptRow } from '@/lib/options';
import { guessSection, productArt, storeArt } from '@/lib/art';
import { ORDER_DONE } from '../OrderBell';
import { getPaper, printTicket, setPaper, type Paper } from '@/lib/ticket';
import { TIcon } from '../Icons';
import { QuickMenu } from './QuickMenu';
import { AddProduct, addKey } from './AddProduct';
import { SaleCard } from './SaleCard';
import { FakeModal } from './FakeModal';
import { CodeModal } from './CodeModal';
import { PaidMark } from './PaidMark';
import { ORDER_ALL } from '@/lib/order-cols';
import { phoneHits, withPhones } from '@/lib/order-phones';
import { docSignedUrl } from '@/lib/upload';
import { fetchAll } from '@/lib/all';
import { copyText } from '@/lib/copy';
import { alreadySaved, uuid } from '@/lib/sure';
import { WinBack } from './WinBack';
import { Blacklist } from './Blacklist';
import { CourierCard } from './CourierCard';
import { WindowList } from '../WindowList';
import { PhoneInput } from '../PhoneInput';
import { ResetPassword } from './ResetPassword';
import { INVITE_ROLE, prettyCode } from '../Invite';


/* ------------------------------------------------------------------ */
/* Buyurtmalar (sotuvchi / menejer)                                    */
/* ------------------------------------------------------------------ */
type OFilter = 'new' | 'work' | 'done' | 'refund' | 'owed';
const GROUPS: Record<OFilter, OrderStatus[]> = {
  new: ['YANGI'],
  work: ['TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA'],
  refund: ['BEKOR', 'RAD_ETILDI'],
  owed: ['YETKAZILDI'],
  done: ['YETKAZILDI', 'BEKOR', 'RAD_ETILDI'],
};
const ALL: OrderStatus[] = [...GROUPS.new, ...GROUPS.work, ...GROUPS.done];
const PAGE = 30;
type Counts = { new: number; work: number; done: number; today: number; refund?: number; stuck?: number; owed?: number };

/** Yangi zakaz birinchi turadi. Qidiruv faqat ro'yxat ko'payganda chiqadi, ovoz va chek sozlamasi “Ovoz va Telegram”da (062) */
export function OrdersBoard({ store, onNewCount, onSelf }: { store: Store; onNewCount?: (n: number) => void; /** 067: kuryersiz o'zi bajarish bo'limi */ onSelf: () => void }) {
  const { toast, ask, profile } = useApp();
  const boss = profile?.role === 'seller' || profile?.role === 'super_admin';
  const [needCall, setNeedCall] = useState<number[]>([]); // yangi raqam: avval gaplashish kerak (baza hisoblaydi)
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [counts, setCounts] = useState<Counts>({ new: 0, work: 0, done: 0, today: 0 });
  const [filter, setFilter] = useState<OFilter>('new');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [rejectFor, setRejectFor] = useState<Order | null>(null);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [bad, setBad] = useState('');
  const [focus, setFocus] = useState<number | null>(null); // navbatdan tanlangan zakaz
  const [rest, setRest] = useState(false); // ikki marta tez bosilsa keyingi bosqich bexosdan bosilmasin
  const picked = useRef(false); // bo'limni odam o'zi tanladi

  const gen = useRef(0); // sekin internetda eski bo'lim javobi yangisining ustiga tushmasin
  // Sonlar serverda hisoblanadi — buyurtma ko'p bo'lsa ham hammasi yuklanmaydi
  const loadCounts = useCallback(async () => {
    const { data } = await supabase.rpc('order_counts', { p_store: store.id });
    if (!data) return;
    const c = data as Counts;
    setCounts(c);
    onNewCount?.(c.new);
    // Yangisi yo'q, lekin ishdagisi bor: panel ochilganda darrov o'sha ko'rinadi
    if (!picked.current) { picked.current = true; if (!c.new && c.work) { gen.current++; setOrders(null); setFilter('work'); } }
  }, [store.id, onNewCount]);

  const load = useCallback(async (quiet = false) => {
    const my = ++gen.current;
    const t = q.trim();
    // Raqam, telefon yoki ism yozilsa hamma bo'limdan qidiriladi: zakaz qaysi bo'limda turgani bilinmaydi
    const everywhere = !!t && filter !== 'refund' && filter !== 'owed';
    let query = supabase.from('orders').select(ORDER_ALL).eq('store_id', store.id).in('status', everywhere ? ALL : GROUPS[filter]);
    if (filter === 'refund') query = query.eq('payment_status', 'REFUND_NEEDED');
    if (filter === 'owed') query = query.eq('payment_status', 'TOLANMADI').gt('status_at', new Date(nowMs() - 7 * 864e5).toISOString());
    const hits = await phoneHits(t, store.id);
    if (my !== gen.current) return;
    query = findOrders(query, t, 'customer_name', hits);
    const [{ data, error }, calls] = await Promise.all([
      query.order('created_at', { ascending: filter !== 'done' && !everywhere }).limit(limit),
      (filter === 'new' || everywhere) ? supabase.rpc('store_need_calls', { p_store: store.id }) : null,
    ]);
    if (my !== gen.current) return;
    if (error) { setBad(errText(error)); if (!quiet) toast(errText(error), 'error'); return; }
    const list = await withPhones((data as unknown as Order[]) || []);
    if (my !== gen.current) return;
    setBad('');
    if (calls?.data) setNeedCall((calls.data as (number | string)[]).map(Number));
    setOrders(list);
  }, [store.id, filter, q, limit, toast]);

  const refresh = useCallback(() => { loadCounts(); load(true); }, [loadCounts, load]);

  useEffect(() => { const t = setTimeout(() => load(), q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => { setLimit(PAGE); }, [filter, q]);
  useEffect(() => {
    let on = false;
    const ch = supabase.channel('store-orders-' + store.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: tf('store_id=eq.{0}', store.id) }, () => refresh())
      .subscribe((s) => { on = s === 'SUBSCRIBED'; });
    let n = 0; const t = setInterval(() => { if (document.hidden) return; if (!on || ++n % 3 === 0) refresh(); }, 20000); // zaxira: realtime uzilsa 20 soniyada, ishlasa daqiqada 1 marta
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [store.id, refresh]);

  /** Qabul qilingan zakaz ko'zdan yo'qolmaydi: boshqa yangisi bo'lmasa, keyingi tugmasi shu joyda chiqadi */
  const follow = (o: Order, s: OrderStatus) => {
    setRest(true); setTimeout(() => setRest(false), 900);
    if (o.status !== 'YANGI') return;
    if (s === 'TASDIQLANDI' && filter === 'new' && !q && (orders || []).every((x) => x.id === o.id)) { setFocus(o.id); goto('work'); } else setFocus(null);
  };
  const setStatus = async (o: Order, s: OrderStatus, r?: string) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: s, p_reason: r ?? null });
    setBusyId(null);
    if (error) { toast(errText(error), 'error'); refresh(); return false; }
    follow(o, s);
    toast(orderNo(o.id) + ' → ' + tr(s === 'RAD_ETILDI' && o.ready_at ? 'Kelmadi' : s === 'RAD_ETILDI' && o.status === 'KURYERDA' ? 'Mijoz olmadi' : statusOf(o, s)));
    refresh(); window.dispatchEvent(new Event(ORDER_DONE));
    return true;
  };

  const confirmCall = async (o: Order) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('store_confirm', { p_order_id: o.id });
    setBusyId(null);
    if (error) toast(errText(error), 'error'); else { follow(o, 'TASDIQLANDI'); toast(orderNo(o.id) + ' → ' + STATUS_LABEL.TASDIQLANDI); }
    refresh(); window.dispatchEvent(new Event(ORDER_DONE));
  };
  /** Olib ketish tayyor: holat emas, belgi. Mijozga xabar ketadi (081) */
  const ready = async (o: Order) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('order_ready', { p_order_id: o.id });
    setBusyId(null);
    if (error) toast(errText(error), 'error'); else toast(orderNo(o.id) + ' → ' + tr('Tayyor'));
    refresh();
  };
  const [hand, setHand] = useState<Order | null>(null); // topshirish: mijozdagi kod
  const release = async (o: Order) => {
    if (!(await ask(o.courier_id ? tf('{0}: {1} buyurtmadan olinsinmi? Boshqa kuryerlarga yana jiringlaydi.', orderNo(o.id), o.courier_name || 'Kuryer') : tf('{0} kuryerlarga berilsinmi?', orderNo(o.id)), o.courier_id ? 'Kuryerni almashtirish' : 'Kuryerga berish'))) return;
    setBusyId(o.id);
    const { error } = await supabase.rpc('release_order', { p_order_id: o.id });
    setBusyId(null);
    if (error) toast(errText(error), 'error'); else toast(tf('{0}: kuryerlarga xabar ketdi', orderNo(o.id)));
    refresh();
  };
  /** 038: kartaga o'tkazma — tushdi / tushmagan / qaytardim */
  const transfer = async (o: Order, act: 'keldi' | 'kelmadi' | 'qaytardi') => {
    const q = act === 'keldi' ? tf('{0}: kartangizga {1} tushdimi?', orderNo(o.id), fmt(o.total)) : act === 'kelmadi' ? tf('{0}: kartangizga {1} tushmaganini tekshirdingizmi?', orderNo(o.id), fmt(o.total)) : tf('{0}: {1} mijozga qaytarildimi?', orderNo(o.id), fmt(o.total));
    if (!(await ask(q, act === 'keldi' ? 'Ha, tushdi' : act === 'kelmadi' ? 'Ha, tushmagan' : 'Ha, qaytardim'))) return;
    setBusyId(o.id);
    const { error } = await supabase.rpc('store_transfer', { p_order_id: o.id, p_act: act });
    setBusyId(null);
    if (error) toast(errText(error), 'error'); else toast('Saqlandi');
    refresh();
  };
  /** 084: mijoz yuborgan chek. Faqat do'kon egasi ocha oladi (ombor qoidasi) */
  const seeCheck = async (o: Order) => {
    const url = o.check_path ? await docSignedUrl(o.check_path) : null;
    if (!url) { toast('Chek ochilmadi. Internetni tekshirib, yana bosing', 'error'); return; }
    setCheck({ o, url });
  };
  const [check, setCheck] = useState<{ o: Order; url: string } | null>(null);
  /** 075: doimiy mijoz telefonini almashtirgan: eski zakazlari bonusga sanalmayapti */
  const [lost, setLost] = useState<Record<string, number>>({});
  const ids = store.loyalty_every ? (orders || []).map((o) => o.id).join() : '';
  useEffect(() => {
    if (!ids) { setLost({}); return; }
    let on = true;
    supabase.rpc('bonus_lost', { p_ids: ids.split(',').map(Number) }).then(({ data, error }) => { if (on && !error) setLost((data as Record<string, number>) || {}); });
    return () => { on = false; };
  }, [ids]);
  const restore = async (o: Order) => {
    if (!(await ask(tf('{0}: mijoz bilan gaplashib, eski zakazlar ham uniki ekaniga ishondingizmi?', orderNo(o.id)), 'Ha, tiklash'))) return;
    setBusyId(o.id);
    const { data, error } = await supabase.rpc('restore_bonus', { p_order_id: o.id });
    setBusyId(null);
    if (error) { toast(errText(error), 'error'); return; }
    setLost((x) => { const y = { ...x }; delete y[o.id]; return y; });
    toast(tf('Bonus tiklandi: {0} ta zakazi hisobda', Number(data)));
  };
  const goto = (k: OFilter) => { if (k !== filter) { gen.current++; setOrders(null); setFilter(k); loadCounts(); } };
  const [fk, setFk] = useState<Order | null>(null);
  // Bitta katta zakaz (egasi tanlagan A ko'rinish): yangi va ishdagi zakazlar bittadan, qolgani navbatda
  const one = (filter === 'new' || filter === 'work') && !q.trim();
  const now = one ? orders?.find((o) => o.id === focus) || orders?.[0] : undefined;
  const queue = one ? (orders || []).filter((o) => o.id !== now?.id) : [];
  const isNew = (o: Order) => o.status === 'YANGI' && needCall.includes(o.id);

  /** Kimga, qayerga va hisob: katta kartada “Batafsil” ichida, ro'yxatda ochiq */
  const info = (o: Order) => <>
          <div className="oc-who">
            <div><TIcon name="users" size={18} sw={2} /><span><strong>{o.customer_name}</strong>{o.customer_phone ? <a className="tabular" href={'tel:' + o.customer_phone}>{prettyPhone(o.customer_phone)}</a> : GROUPS.done.includes(o.status) ? <small>Zakaz tugadi: raqam yashirildi</small> : null}</span></div>
            {!o.pickup && <div><TIcon name="map-pin" size={18} sw={2} /><span><strong>{[o.district, o.mfy, o.address].filter(Boolean).join(', ')}</strong>{o.landmark ? <small>{tj('Mo‘ljal: {0}', o.landmark)}</small> : null}<span className="kr-acts"><PointActs o={o} /></span></span></div>}
            {o.courier_name ? <div><TIcon name="motorbike" size={18} sw={2} /><span><strong>{o.courier_name}</strong><small>Kuryer</small></span></div> : null}
            {o.call_checked_at && <div><TIcon name="phone" size={18} sw={2} /><span><strong>{o.call_checked_name || 'Xodim'}</strong><small>{tj('Mijoz bilan gaplashdi • {0}', dateTimeLabel(o.call_checked_at))}</small></span></div>}
            {o.accepted_at && <div><TIcon name="circle-check" size={18} sw={2} /><span><strong>{o.accepted_name || 'Xodim'}</strong><small>{tj('Qabul qildi • {0}', dateTimeLabel(o.accepted_at))}</small></span></div>}
            {o.delivered_at && <div><TIcon name="home" size={18} sw={2} /><span><strong>{o.delivered_name || 'Xodim'}</strong><small>{tj('Yetkazdi • {0}', dateTimeLabel(o.delivered_at))}</small></span></div>}
            {o.paid_at && isPaid(o) && <div><TIcon name="cash" size={18} sw={2} /><span><strong>{o.paid_name || 'Xodim'}</strong><small>{tj('{0} • {1}', PAY_STATUS_LABEL[o.payment_status], dateTimeLabel(o.paid_at))}</small></span></div>}
          </div>

          <div className="oc-sum">
            {o.discount > 0 && <span>{o.bonus_pct ? tf('Bonus {0}%', o.bonus_pct) : 'Chegirma'}<b className="tabular">-{fmt(o.discount)}</b></span>}
            {!o.pickup && <span>{tj('Yetkazish{0}', <b className="tabular">{o.delivery_fee ? fmt(o.delivery_fee) : 'Bepul'}</b>)}</span>}
            {o.service_fee > 0 && <span>{tj('Xizmat haqi{0}', <b className="tabular">{fmt(o.service_fee)}</b>)}</span>}
            <span className="oc-total">{tj('Jami{0}', <b className="tabular">{fmt(o.total)}</b>)}</span>
            <em className={isPaid(o) ? 'ok' : ''}>{PAY_LABEL[o.payment_method]} • {payStatus(o)}</em>
          </div>
  </>;

  const tabs: [OFilter, string, number][] = [['new', 'Yangilar', counts.new], ['work', 'Jarayonda', counts.work], ['done', 'Tugagan', counts.done]];

  return (
    <div className="col g-3">
      <div className="kpi-row">
        {tabs.map(([k, l, n]) => (
          <button key={k} type="button" className={'kpi' + (filter === k ? ' active' : '')} onClick={() => { picked.current = true; setFocus(null); goto(k); }} aria-pressed={filter === k}>
            <span>{l}</span><strong className="tabular" style={{ color: k === 'new' && n ? 'var(--green)' : undefined }}>{n}</strong>
          </button>
        ))}
      </div>
      {(q || filter === 'done' || counts.new + counts.work > 5) && <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Qidirish: yetkaz2023, telefon yoki ism" aria-label="Buyurtma qidirish" />}
      {filter !== 'new' && counts.new > 0 && <button type="button" className="oc-ring" onClick={() => { setFocus(null); goto('new'); }}><TIcon name="bell" size={22} sw={2.2} /><span>{tj('{0} ta yangi zakaz kutyapti', counts.new)}</span><b>Ko‘rish</b></button>}
      {!!counts.refund && filter !== 'refund' && (
        <div className="notice red oc-call"><span>{tj('{0} ta yopilgan zakazda pulni mijozga qaytarish kerak.', counts.refund)}</span><button type="button" className="btn btn-outline btn-sm" onClick={() => goto('refund')}>Ko‘rish</button></div>
      )}
      {!!counts.stuck && filter !== 'work' && (
        <div className="notice oc-call"><span>{tj('{0} ta zakaz joyida turib qoldi. Holatini belgilang.', counts.stuck)}</span><button type="button" className="btn btn-outline btn-sm" onClick={() => goto('work')}>Ko‘rish</button></div>
      )}
      {!!counts.owed && filter !== 'owed' && (
        <div className="notice oc-call"><span>{tj('{0} ta yetkazilgan zakazda to‘lov belgilanmagan yoki tasdiqlanmagan.', counts.owed)}</span><button type="button" className="btn btn-outline btn-sm" onClick={() => goto('owed')}>Ko‘rish</button></div>
      )}
      {filter === 'refund' && <h3 className="oc-h">Pulni qaytarish kerak</h3>}
      {filter === 'owed' && <h3 className="oc-h">To‘lovi belgilanmagan zakazlar</h3>}
      {orders === null ? (bad ? <ErrorBox text={bad} onRetry={() => load()} /> : <Loader kind="list" />) : !orders.length ? <Empty>{q ? 'Qidiruv bo‘yicha buyurtma topilmadi.' : filter === 'new' ? 'Yangi buyurtma yo‘q. Kelsa, shu yerda chiqadi va telefon jiringlaydi.' : 'Bu bo‘limda buyurtma yo‘q.'}</Empty> : (now ? [now] : orders).map((o) => (
        <article key={o.id} className={'card oc' + (now ? ' one' : '') + (o.status === 'YANGI' ? ' new' : '')} style={busyId === o.id ? { opacity: 0.6 } : undefined}>
          <header className="oc-head">
            <div><strong>{orderNo(o.id)}</strong><span>{tj('Buyurtma vaqti: {0}', dateTimeLabel(o.created_at))}</span></div>
            <span className={'badge ' + (o.status === 'BEKOR' || o.status === 'RAD_ETILDI' ? 'badge-red' : 'badge-green')}>{isNew(o) ? 'Tasdiq kutilmoqda' : statusOf(o)}</span>
          </header>
          {o.pickup && <span className="badge badge-ink" style={{ alignSelf: 'flex-start' }}>{tj('{0}Olib ketish — mijoz o‘zi keladi', <TIcon name="building-store" size={14} sw={2.2} />)}</span>}

          <OrderItems items={o.order_items} />
          {o.comment && <div className="notice">{tj('Izoh: {0}', <strong>{o.comment}</strong>)}</div>}

          {now ? <div className="oc-one"><strong className="tabular">{fmt(o.total)}</strong><span>{[tr(PAY_LABEL[o.payment_method]) + (isPaid(o) || payChecking(o) ? ' • ' + tr(payStatus(o)) : ''), o.pickup ? '' : [o.mfy || o.district, o.address].filter(Boolean).join(', ')].filter(Boolean).join(' • ')}</span></div> : info(o)}
          <NoAddress o={o} onDone={refresh} />
          <NoAddress o={o} onDone={refresh} />
          {stuckMinutes(o) > 0 && (() => { const [n, u] = spentParts(stuckMinutes(o)); return <p className="oc-tip oc-late"><TIcon name="clock" size={16} sw={2.2} /> {u === 'soat' ? tf('{0} soatdan beri “{1}” holatida. Unutilmadimi?', n, statusOf(o)) : tf('{0} daqiqadan beri “{1}” holatida. Unutilmadimi?', n, statusOf(o))}</p>; })()}
          {o.payment_method === 'TRANSFER' && o.payment_status === 'TOLANMADI' && (GROUPS.work.includes(o.status) || o.status === 'YETKAZILDI') && (
            <div className={'notice oc-pay' + (o.transfer_at && !o.transfer_no_at ? ' green' : '')}>
              <span>{o.transfer_no_at ? 'Pul tushmagan deb belgilangan. Tushsa, belgilang.' : o.transfer_at ? tj('To‘lov tekshirilmoqda: mijoz {0} o‘tkazdim dedi • {1}. Zakaz kutmaydi, kartangizni tekshiring.', <strong className="tabular">{fmt(o.total)}</strong>, dateTimeLabel(o.transfer_at)) : 'Mijoz hali pul o‘tkazmadi.'}</span>
              {<div className="row g-2 wrap">
                {o.check_path && boss && <button type="button" className="btn btn-soft btn-sm" onClick={() => seeCheck(o)}>Chekni ko‘rish</button>}
                <button type="button" className="btn btn-outline btn-sm" disabled={busyId === o.id} onClick={() => transfer(o, 'keldi')}>Pul tushdi</button>
                {o.transfer_at && !o.transfer_no_at && <button type="button" className="btn btn-danger-soft btn-sm" disabled={busyId === o.id} onClick={() => transfer(o, 'kelmadi')}>Tushmagan</button>}
              </div>}
            </div>
          )}
          {o.payment_status === 'TOLANMADI' && (o.status === 'YETKAZILDI' || o.status === 'KURYERDA' || !!o.ready_at) && (o.pickup || !o.courier_id)
            ? <PaidMark o={o} onDone={refresh} /> : o.status === 'YETKAZILDI' && o.payment_status === 'TOLANMADI' && o.payment_method === 'CASH' ? <div className="notice">{tj('Kuryer pulni olganini hali belgilamadi: {0}', <strong>{o.courier_name || 'Kuryer'}</strong>)}</div> : null}
          {o.payment_method === 'TRANSFER' && o.payment_status === 'REFUND_NEEDED' && (
            <div className="notice red oc-pay">
              <span>{o.transfer_ok_at ? tj('Mijoz {0} o‘tkazgan. Buyurtma yopildi — pulni qaytaring.', <strong className="tabular">{fmt(o.total)}</strong>) : tj('Mijoz {0} o‘tkazdim degan. Kartangizni tekshiring, tushgan bo‘lsa qaytaring.', <strong className="tabular">{fmt(o.total)}</strong>)}</span>
              {<div className="row g-2 wrap">
                <button type="button" className="btn btn-outline btn-sm" disabled={busyId === o.id} onClick={() => transfer(o, 'qaytardi')}>Pulni qaytardim</button>
                {!o.transfer_ok_at && <button type="button" className="btn btn-danger-soft btn-sm" disabled={busyId === o.id} onClick={() => transfer(o, 'kelmadi')}>Tushmagan</button>}
              </div>}
            </div>
          )}
          {o.auto_closed && o.status === 'RAD_ETILDI' && o.payment_status !== 'REFUNDED' && (
            <div className="notice oc-pay"><span>12 soat ichida natijasi belgilanmagani uchun o‘zi yopildi.</span>
            </div>
          )}
          {o.reject_reason && <div className="notice red">{tj('Sabab: {0}', o.reject_reason)}</div>}
          {!!lost[o.id] && <div className="notice oc-call"><span>{tj('Doimiy mijoz yangi telefondan yozgan: {0} ta eski zakazi bonusga sanalmayapti.', lost[o.id])}</span><button type="button" className="btn btn-outline btn-sm" disabled={busyId === o.id} onClick={() => restore(o)}>Bonusni tiklash</button></div>}
          {o.pickup && isNew(o) && <p className="oc-tip">Yangi mijoz: avval qo‘ng‘iroq qilib, buyurtmani so‘rang.</p>}

          {!o.pickup && !GROUPS.done.includes(o.status) && <p className="oc-tip">{o.status === 'YANGI' ? (isNew(o) ? 'TASDIQ KUTILMOQDA: yangi raqam. Mijozga qo‘ng‘iroq qilib tasdiqlang, shundan keyin tayyorlanadi.' : 'Kuryer qabul qilishi kutilmoqda.') : o.courier_name ? o.status !== 'KURYERDA' ? (o.go_at ? tf('Kuryer do‘konga yo‘lga chiqdi: {0}, {1}', o.courier_name, tashkentHHMM(new Date(o.go_at))) : tf('Kuryer qabul qildi: {0}. Hali yo‘lga chiqmadi', o.courier_name)) : o.courier_name === 'Kuryer' ? 'Zakaz kuryerda' : tf('Zakaz kuryerda: {0}', o.courier_name) : 'Kuryer kutilmoqda.'}{!o.courier_id && <button type="button" className="warn-link" onClick={onSelf}>Kuryer bo‘lmasa, o‘zim bajaraman</button>}</p>}
          {['TASDIQLANDI', 'TAYYORLANMOQDA'].includes(o.status) && !o.ready_at && dueAt(o) && <p className="oc-tip"><TIcon name="clock" size={16} sw={2.2} /> {tf('Tayyor bo‘lishi kerak: {0}', tashkentHHMM(dueAt(o) as Date))}</p>}
          <div className="oc-main">
            {o.customer_phone && <a className="btn btn-soft" href={'tel:' + o.customer_phone}>{tj('{0}Qo‘ng‘iroq', <TIcon name="phone" size={18} sw={2} />)}</a>}
            {isNew(o) && <button type="button" className="btn btn-primary" disabled={busyId === o.id || rest} onClick={() => confirmCall(o)}>Gaplashdim, tasdiqlash</button>}
            {o.pickup && o.status === 'YANGI' && !isNew(o) && <button type="button" className="btn btn-primary" disabled={busyId === o.id || rest} onClick={() => setStatus(o, 'TASDIQLANDI')}>Qabul qilish</button>}
            {o.pickup && o.status === 'TASDIQLANDI' && <button type="button" className="btn btn-primary" disabled={busyId === o.id || rest} onClick={() => setStatus(o, 'TAYYORLANMOQDA')}>Tayyorlashni boshlash</button>}
            {o.pickup && o.status === 'TAYYORLANMOQDA' && !o.ready_at && <button type="button" className="btn btn-primary" disabled={busyId === o.id || rest} onClick={() => ready(o)}>Tayyor — mijozga xabar</button>}
            {o.ready_at && o.status === 'TAYYORLANMOQDA' && <button type="button" className="btn btn-primary" disabled={busyId === o.id} onClick={() => setHand(o)}>Mijoz olib ketdi</button>}
            {o.ready_at && o.status === 'TAYYORLANMOQDA' && <button type="button" className="btn btn-danger-soft" disabled={busyId === o.id} onClick={async () => { if (await ask(tf('{0}: mijoz kelmadimi? Buyurtma yopiladi, zaxira qaytmaydi, raqami “soxta” deb belgilanadi.', orderNo(o.id)), 'Ha, kelmadi')) setStatus(o, 'RAD_ETILDI'); }}>Kelmadi</button>}
          </div>
          <div className="oc-more">
            {!now && <button type="button" onClick={() => printTicket(o, getPaper())}>Chek</button>}
            {!o.pickup && (o.status === 'KURYERDA' || (GROUPS.work.includes(o.status) && o.courier_id)) && <button type="button" disabled={busyId === o.id} onClick={() => release(o)}>{o.courier_id ? 'Kuryerni almashtirish' : 'Kuryerga berish'}</button>}
            {!o.pickup && o.status === 'KURYERDA' && <button type="button" className="red" disabled={busyId === o.id} onClick={async () => { if (await ask(tf('{0}: mijoz olmadimi? Buyurtma yopiladi, zaxira qaytmaydi, raqami “soxta” deb belgilanadi.', orderNo(o.id)), 'Ha, olmadi')) setStatus(o, 'RAD_ETILDI'); }}>Mijoz olmadi</button>}
            {['YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA'].includes(o.status) && <button type="button" className="red" onClick={() => { setReason(''); setRejectFor(o); }}>Rad etish</button>}
            {now || GROUPS.done.includes(o.status) || o.payment_status !== 'TOLANMADI' ? null : <button type="button" className="red" disabled={busyId === o.id} onClick={() => setFk(o)}>{o.status === 'KURYERDA' ? 'Soxta buyurtma' : 'Mijoz bilan muammo'}</button>}
          </div>
          {now && <details className="oc-det" open={o.status === 'KURYERDA' || undefined}><summary>Batafsil: mijoz, manzil, chek</summary>
            {info(o)}
            <div className="oc-more"><button type="button" onClick={() => printTicket(o, getPaper())}>Chek</button>
            {o.payment_status !== 'TOLANMADI' ? null : <button type="button" className="red" disabled={busyId === o.id} onClick={() => setFk(o)}>{o.status === 'KURYERDA' ? 'Soxta buyurtma' : 'Mijoz bilan muammo'}</button>}
            </div>
          </details>}
        </article>
      ))}
      {queue.length > 0 && <div className="oc-queue"><h3>{tj('Navbatda yana {0} ta', queue.length)}</h3>
        {queue.map((o) => (
          <button key={o.id} type="button" className="card oc-q" onClick={() => { setFocus(o.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
            <span><strong>{(o.order_items || []).map((i) => i.name + ' × ' + i.qty).join(', ')}</strong><small>{orderNo(o.id)} • {statusOf(o)} • {dateTimeLabel(o.created_at)}</small></span><b className="tabular">{fmt(o.total)}</b>
          </button>
        ))}</div>}
      {orders && orders.length >= limit && (
        <div className="load-more"><button type="button" className="btn btn-outline" onClick={() => setLimit((l) => l + PAGE)}>{tj('Yana {0} ta ko‘rsatish', PAGE)}</button></div>
      )}

      <CodeModal o={hand} onClose={() => setHand(null)} onDone={(o) => { toast(orderNo(o.id) + ' → ' + tr(statusOf(o, 'YETKAZILDI'))); refresh(); window.dispatchEvent(new Event(ORDER_DONE)); }} />
      <FakeModal o={fk} onClose={() => setFk(null)} onDone={refresh} />
      <Modal open={!!check} onClose={() => setCheck(null)}>{check && <div className="col g-3"><ModalHead title={tf('{0}: mijoz cheki', orderNo(check.o.id))} sub={fmt(check.o.total)} onClose={() => setCheck(null)} /><img src={check.url} alt="Chek" className="pp-check" /></div>}</Modal>
      <Modal open={!!rejectFor} onClose={() => setRejectFor(null)}>
        <div className="col g-3">
          <ModalHead title={tf('{0} ni rad etish', orderNo(rejectFor?.id || ''))} onClose={() => setRejectFor(null)} />
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Sabab (masalan: mahsulot tugagan)" autoFocus />
          <div className="grid-2">
            <button type="button" className="btn btn-outline" onClick={() => setRejectFor(null)}>Bekor</button>
            <button type="button" className="btn btn-danger" disabled={busyId !== null} onClick={async () => { if (rejectFor && (await setStatus(rejectFor, 'RAD_ETILDI', reason))) setRejectFor(null); }}>Rad etish</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/** Chek qog'ozi eni: shu telefonda saqlanadi */
export function PaperPick() {
  const [paper, set] = useState<Paper>(80);
  useEffect(() => { set(getPaper()); }, []);
  return (
    <section className="card between g-3" style={{ padding: 14 }}>
      <label className="paper-sel" style={{ width: '100%', justifyContent: 'space-between' }}>{tj('Chek qog‘ozi{0}', <select className="select" value={paper} onChange={(e) => { const v: Paper = e.target.value === '58' ? 58 : 80; setPaper(v); set(v); }}>
        <option value="80">80 mm</option><option value="58">58 mm</option>
      </select>)}</label>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Rasm yuklash                                                        */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Mahsulotlar                                                         */
/* ------------------------------------------------------------------ */
interface PForm { id?: string; name: string; category: string; unit: string; description: string; price: string; old_price: string; cost: string; stock: string; mode: StockMode; was?: { mode: StockMode; stock: string }; popular: boolean; is_active: boolean; photos: string[]; prep: string; prepOther: boolean; variants?: OptRow[]; extras?: OptRow[];
  /** yangi taomning raqami telefonda beriladi: internet uzilib qayta bosilsa ikki marta qo'shilmaydi */ newId?: string; /** bo'limni o'zi tanlagan: nomidan topilgani ustiga yozilmaydi */ catSet?: boolean; costWas?: string }


export function ProductsAdmin({ store, plan, onStore }: { store: Store; plan?: Plan; onStore: () => void }) {
  const { toast, ask } = useApp();
  const [items, setItems] = useState<Product[] | null>(null);
  const [costs, setCosts] = useState<Record<string, number>>({});
  const dk = 'taom3_' + store.id;
  const [back] = useState(() => takeDraft<{ form: PForm; uploads: string[]; orig: string[] }>(dk)); // yozib turib chiqib ketgan taom
  const [form, setForm] = useState<PForm | null>(back?.form || null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [quick, setQuick] = useState(false);
  const [adding, setAdding] = useState(() => !!takeDraft(addKey(store.id)));
  const [moreOpen, setMoreOpen] = useState(true); // tahrirda hamma katak ochiq turadi (069: egasi tanladi), xohlasa yig'adi
  const [pending, setPending] = useState<string | null>(null);
  const [bad, setBad] = useState('');
  // Oynada yuklangan, lekin saqlanmagan rasmlar — bekor qilinsa ombordan o'chiriladi (ortiqcha fayl qolmaydi)
  const uploads = useRef<string[]>(back?.uploads || []);
  const origImages = useRef<string[]>(back?.orig || []);
  const turn = useRef(0); // oyna raqami: yopilgandan keyin yuklanib bo'lgan rasm ham o'chiriladi
  const saving = useRef(false); // saqlash ketayotganda oyna yopilsa, endigina yuklangan rasm o'chirib yuborilmaydi
  const [photoBusy, setPhotoBusy] = useState(false);
  const shop = store.category === 'Do‘kon';
  const layout = store.layout || null;
  useEffect(() => { if (form) writeDraft(dk, { form, uploads: uploads.current, orig: origImages.current }); else clearDraft(dk); }, [form, dk]);
  // Panelning boshqa bo'limiga o'tilsa ham saqlanmagan rasmlar omborda qolmaydi
  useEffect(() => () => { turn.current++; if (!saving.current) removeImages(uploads.current); uploads.current = []; clearDraft(dk); }, [dk]);
  const openForm = (f: PForm) => { setMoreOpen(true); turn.current++; uploads.current = []; origImages.current = f.photos; setPhotoBusy(false); setForm({ ...f, costWas: f.cost, ...(f.id ? {} : { newId: uuid() }) }); };
  const closeForm = () => { if (saving.current) return; turn.current++; removeImages(uploads.current); uploads.current = []; setForm(null); };

  const load = useCallback(async () => {
    const { data, error } = await fetchAll<Product>((a, z) => supabase.from('products').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).order('id').range(a, z));
    if (error) { setBad(errText(error)); return; }
    setBad('');
    const list = (data as Product[]) || [];
    setItems(list);
    if (list.length) {
      const { data: c, error: ce } = await supabase.from('product_costs').select('product_id,cost_price').in('product_id', list.map((p) => p.id));
      if (ce) return; // tannarx kelmadi: borlari turaveradi
      const m: Record<string, number> = {};
      (c || []).forEach((r: { product_id: string; cost_price: number }) => { m[r.product_id] = r.cost_price; });
      setCosts(m);
    }
  }, [store.id]);
  useEffect(() => { load(); }, [load]);
  // Ro'yxat ochiq turganda sotilgani ko'rinib borsin: 30 soniyada va panelga qaytganda
  const editing = !!form || quick || adding;
  useEffect(() => {
    if (editing) return;
    const f = () => { if (!document.hidden) load(); };
    const t = setInterval(f, 30000); document.addEventListener('visibilitychange', f);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, [load, editing]);

  const base = shop ? SHOP_SECTIONS : MENU_SECTIONS;
  const upload = async (f: File) => {
    const my = turn.current;
    const u = await uploadToImages(store.id, f, 'product');
    if (my !== turn.current) { removeImages([u]); return null; }
    uploads.current.push(u);
    return u;
  };

  const save = async () => { try { await saveNow(); } finally { saving.current = false; } };
  const saveNow = async () => {
    if (!form || photoBusy || saving.current) return;
    const vs = readRows(form.variants || [], 'Porsiya'), es = readRows(form.extras || [], 'Qo‘shimcha');
    if (vs.err || es.err) { setMoreOpen(true); toast(vs.err || es.err, 'error'); return; }
    const price = vs.list.length ? Math.min(...vs.list.map((x) => x.price)) : Math.round(Number(form.price)), stock = Math.round(Number(form.stock)), cost = Math.round(Number(form.cost || 0));
    const old = form.old_price && !vs.list.length ? Math.round(Number(form.old_price)) : null;
    if (form.name.trim().length < 2) { toast('Nomini kiriting', 'error'); return; }
    if (!(price > 0)) { toast('Narx 0 dan katta bo‘lsin', 'error'); return; }
    if (form.mode === 'KUNLIK' && !(stock >= 1)) { setMoreOpen(true); toast('Har kuni nechta bo‘lishini yozing', 'error'); return; }
    if (form.mode === 'QOLDIQ' && (form.stock === '' || !(stock >= 0))) { setMoreOpen(true); toast('Zaxira 0 yoki ko‘p', 'error'); return; }
    if (old !== null && !(old > price)) { setMoreOpen(true); toast('Eski narx joriy narxdan katta bo‘lsin (yoki bo‘sh qoldiring)', 'error'); return; }
    if (!(cost >= 0)) { setMoreOpen(true); toast('Tannarx 0 yoki ko‘p bo‘lsin', 'error'); return; }
    const top = Math.max(price, ...vs.list.map((x) => x.price));
    if (top > BIG_PRICE && String(form.price) !== String(items?.find((p) => p.id === form.id)?.price) && !(await ask(tf('Narxi {0}. To‘g‘rimi?', fmt(top)), 'Ha, to‘g‘ri'))) return;
    const was = items?.find((p) => p.id === form.id);
    const odd = askPrice([{ name: form.name.trim(), price }, ...vs.list, ...es.list], was && !vs.list.length ? was.full_price ?? was.price : null, [...(was?.full_variants || was?.variants || []), ...(was?.extras || [])]);
    if (odd && !(await ask(odd, 'Ha, to‘g‘ri'))) return;
    const prep = readPrep(form.prep, form.prepOther);
    if (!prep.ok) { toast(PREP_ERR, 'error'); return; }
    setBusy(true); saving.current = true;
    const mine = [...uploads.current]; // sahifadan chiqilsa ro'yxat bo'shatiladi, tozalash esa shu nusxa bo'yicha
    const row = {
      store_id: store.id, name: form.name.trim(), category: !form.id && !form.catSet ? guessSection(form.name, base) : form.category, unit: form.unit.trim() || '1 dona',
      description: form.description.trim(), price, old_price: old, popular: form.popular, is_active: form.is_active,
      image_url: form.photos[0] || null, extra_images: form.photos.slice(1), prep_minutes: prep.value, variants: vs.list, extras: es.list,
      ...(store.sale_pct ? { full_price: price, full_old: old, full_variants: vs.list } : {}), // chegirma yoniq: yozilgani asl narx
    };
    // Son o'zgarmagan bo'lsa yuborilmaydi: oyna ochiq turganda sotilgani "qaytib" qolmasin
    const same = !!form.was && form.was.mode === form.mode && form.was.stock === form.stock;
    const count = same ? {} : form.mode === 'KUNLIK' ? { stock_mode: form.mode, daily_stock: stock } : form.mode === 'CHEKSIZ' ? { stock_mode: form.mode } : { stock_mode: form.mode, stock };
    let id = form.id;
    if (id) {
      const { error } = await supabase.from('products').update({ ...row, ...count }).eq('id', id);
      if (error) { setBusy(false); toast(errText(error), 'error'); return; }
    } else {
      id = form.newId || uuid();
      const { error } = await supabase.from('products').insert({ ...row, ...count, id });
      if (error && !(await alreadySaved([id], error))) { setBusy(false); toast(errText(error), 'error'); return; }
    }
    // Tannarx faqat o'zgargan bo'lsa yoziladi: yuklanmay qolgan tannarx nolga aylanib qolmasin
    if (form.cost !== (form.costWas ?? '')) {
      const { error } = await supabase.from('product_costs').upsert({ product_id: id, cost_price: Math.max(0, cost) });
      if (error) toast(tf('Mahsulot saqlandi, tannarxi saqlanmadi: {0}', errText(error)), 'error');
    }
    // saqlangan rasmdan boshqa barcha vaqtinchalik va eski rasmlarni o'chiramiz
    turn.current++;
    removeImages([...mine, ...origImages.current].filter((u) => !form.photos.includes(u)));
    uploads.current = [];
    setBusy(false);
    setForm(null);
    toast(form.id ? 'Mahsulot yangilandi' : 'Mahsulot qo‘shildi');
    load();
  };

  const patch = async (p: Product, v: Partial<Product>, done?: string) => {
    setPending(p.id);
    const { error } = await supabase.from('products').update(v).eq('id', p.id);
    setPending(null);
    if (error) { toast(errText(error), 'error'); return; }
    if (done) toast(done, 'info');
    load();
  };

  /** Songa qo'shish yoki ayirish bazada bajariladi: shu orada sotilgani hisobdan chiqib ketmaydi */
  const addStock = async (p: Product, n: number, done?: string) => {
    setPending(p.id);
    const { data, error } = await supabase.rpc('stock_add', { p_product: p.id, p_delta: n });
    setPending(null);
    if (error) { toast(errText(error), 'error'); return; }
    setItems((l) => (l || []).map((x) => (x.id === p.id ? { ...x, stock: Number(data) } : x)));
    if (done) toast(done, 'info');
    load();
  };

  const del = async (p: Product) => {
    if (!(await ask(tf('"{0}" butunlay o‘chirilsinmi? Buni qaytarib bo‘lmaydi.', p.name), 'O‘chirish'))) return;
    const { error } = await supabase.from('products').delete().eq('id', p.id);
    if (error) toast(error.message.includes('foreign key') ? 'Buyurtmalarda bor — o‘chirish o‘rniga “Mijozga ko‘rinsin” belgisini oling' : errText(error), 'error');
    else { removeImages([p.image_url, ...(p.extra_images || [])]); toast('Mahsulot o‘chirildi', 'info'); setForm(null); load(); }
  };

  if (!items) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  const list = items.filter((p) => fold(p.name).includes(fold(q)));
  const gone = items.filter((p) => p.sold_out || p.stock <= 0).length, bare = items.filter((p) => !p.image_url).length;
  const low = items.filter((p) => p.stock <= 5 && p.stock > 0 && !p.sold_out).length;
  const timeOf = (p: Product) => prepLabel(prepOf(p.prep_minutes, null));

  return (
    <div className="col g-4">
      <div className="mn-top">
        <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>+ Mahsulot joylash</button>
        <p className="hint tabular">{[tf('{0}{1} ta mahsulot', items.length, plan ? ' / ' + planLimits(store, plan).products : ''), low ? tf('kam qolgan {0} ta', low) : '', gone ? tf('tugagan {0} ta', gone) : '', bare ? tf('rasmsiz {0} ta', bare) : ''].filter(Boolean).join(' • ')}</p>
      </div>
      <SaleCard store={store} onSaved={() => { onStore(); load(); }} />
      {(items.length > 8 || q) && <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mahsulot qidirish..." />}
      {!list.length ? items.length ? <Empty>Bunday mahsulot topilmadi.</Empty> : (
        <div className="card qm-empty"><strong>Do‘konni 2 daqiqada to‘ldiring</strong><p>Tayyor ro‘yxatdan o‘zingizda bor mahsulotlarga narx yozasiz — hammasi birdan qo‘shiladi. Keyin rasm qo‘yasiz.</p>
          <button type="button" className="btn btn-primary" onClick={() => setQuick(true)}>Tez qo‘shish</button></div>
      ) : (
        <WindowList items={list} chunk={12} className="pr-list" render={(p) => {
            const none = p.stock <= 0;
            const off = none || !!p.sold_out;
            return (
              <article key={p.id} className={'card pr' + (p.is_active ? '' : ' hid')}>
                <Img small src={p.image_url} alt="" fallback={productArt(p.name, p.category)} className="pr-img" />
                <div className="pr-main">
                  <strong>{p.name}</strong>
                  {!p.is_active && <small className="pr-off">Mijozga ko‘rinmaydi</small>}
                  <small>{layout === 'A' ? '' : p.category + ' • '}{p.unit}{timeOf(p) ? ' • ' + timeOf(p) : ''}{p.extra_images?.length ? tf(' • {0} ta rasm', (p.extra_images.length + 1)) : ''}{p.variants?.length ? tf(' • {0} porsiya', p.variants.length) : ''}{p.extras?.length ? tf(' • {0} qo‘shimcha', p.extras.length) : ''}</small>
                  <span className="tabular"><b>{priceText(p)}</b>{p.old_price ? <s>{fmt(p.old_price)}</s> : null}</span>
                  {costs[p.id] ? <small className="tabular">{tj('Tannarx {0}', fmt(costs[p.id]))}</small> : null}
                </div>
                <button type="button" className={'so-btn' + (off ? ' off' : '')} aria-pressed={off} disabled={pending === p.id}
                  onClick={() => (none ? addStock(p, 10, tf('{0}: yana 10 ta qo‘shildi', p.name)) : patch(p, { sold_out: !p.sold_out }, p.sold_out ? tf('{0} yana sotuvda', p.name) : p.stock_mode === 'QOLDIQ' ? tf('{0} — “Tugadi” qilindi', p.name) : tf('{0} — “Tugadi” qilindi. Ertalab 05:00 da o‘zi ochiladi', p.name)))}>
                  <span>{off ? 'Tugab qolgan' : 'Sotuvda'}</span><small>{none ? '+10 ta qo‘shish' : off ? 'Sotuvga qaytarish' : 'Tugadimi? Bosing'}</small>
                </button>
                <div className="pr-foot">
                  <div className="row g-2">
                    <span className="pr-k">{p.stock_mode === 'CHEKSIZ' ? 'Soni: cheksiz' : p.stock_mode === 'KUNLIK' ? 'Bugun qoldi' : 'Zaxira'}</span>
                    {p.stock_mode !== 'CHEKSIZ' && <><button type="button" className="btn btn-outline btn-xs" aria-label={tf('{0} zaxirasini 1 ta kamaytirish', p.name)} disabled={pending === p.id || p.stock <= 0} onClick={() => addStock(p, -1)}>-1</button>
                    <strong className="tabular" style={{ color: p.stock <= 5 ? 'var(--amber)' : undefined }}>{p.stock}</strong>
                    <button type="button" className="btn btn-outline btn-xs" disabled={pending === p.id} onClick={() => addStock(p, 10)}>+10</button></>}
                    {p.stock_mode === 'KUNLIK' && p.daily_stock ? <small className="pr-day tabular">{tj('har kuni {0} ta', p.daily_stock)}</small> : null}
                  </div>
                  <div className="row g-2 pr-acts">
                    <button type="button" className="btn btn-outline btn-xs" onClick={() => openForm({
                      id: p.id, name: p.name, category: p.category, unit: p.unit, description: p.description, price: String(p.full_price ?? p.price),
                      old_price: (p.full_price ? p.full_old : p.old_price) ? String(p.full_price ? p.full_old : p.old_price) : '', cost: String(costs[p.id] || ''), ...((m, n) => ({ mode: m, stock: n, was: { mode: m, stock: n } }))(p.stock_mode || 'QOLDIQ', p.stock_mode === 'CHEKSIZ' ? '' : String(p.stock_mode === 'KUNLIK' ? p.daily_stock ?? p.stock : p.stock)),
                      popular: p.popular, is_active: p.is_active, photos: photosOf(p),
                      prep: p.prep_minutes === null || p.prep_minutes === undefined ? '' : String(p.prep_minutes),
                      prepOther: p.prep_minutes !== null && p.prep_minutes !== undefined && !PREP_CHOICES.includes(p.prep_minutes),
                      variants: toRows(p.full_variants?.length ? p.full_variants : p.variants), extras: toRows(p.extras),
                    })}>Tahrir</button>
                  </div>
                </div>
              </article>
            );
          }} />
      )}

      {adding && <AddProduct store={store} base={base} shop={shop} onClose={() => setAdding(false)} onSaved={load} />}
      {quick && <QuickMenu storeId={store.id} storePrep={store.prep_minutes} have={items.map((p) => p.name)} onClose={() => setQuick(false)} onDone={() => { setQuick(false); load(); }} />}
      <Modal open={!!form} onClose={closeForm}>
        {form && (
          <form className="col g-3" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
            <ModalHead title={form.id ? 'Mahsulotni tahrirlash' : 'Yangi mahsulot'} onClose={closeForm} />
            <PhotoSlots wide={layout === 'A'} value={form.photos} upload={upload} onBusy={setPhotoBusy} onChange={(fn) => setForm((x) => (x ? { ...x, photos: fn(x.photos) } : x))} />
            <div><label className="field-label" htmlFor="pf-name">Nomi</label><input id="pf-name" className="input" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            {form.variants?.length ? <p className="hint">Narxi porsiyalar bo‘yicha: pastda, “Yana” ichida.</p> : <div><label className="field-label" htmlFor="pf-price">Narxi, so‘m</label><MoneyInput id="pf-price" label="Narxi, so‘m" value={form.price === '' ? null : Number(form.price)} onChange={(v) => setForm({ ...form, price: v === null ? '' : String(v) })} /></div>}
            <div><label className="field-label" htmlFor="pf-desc">Ma’lumot: nechta, nima bilan keladi (mijozga ko‘rinadi)</label><textarea id="pf-desc" className="textarea" rows={2} maxLength={600} placeholder="Masalan: mol go‘shti, 400 g. Yoki: 30 donalik, daftari bilan" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
            <div>
              <span className="field-label">Qanchada tayyor bo‘ladi?</span>
              <PrepPick id="pf-prep" value={form.prep} other={form.prepOther} onChange={(prep, prepOther) => setForm({ ...form, prep, prepOther })}
                hint={form.prep || form.prepOther ? undefined : 'Tanlamasangiz vaqt ko‘rsatilmaydi'} />
            </div>
            <details className="pf-more" open={moreOpen} onToggle={(e) => setMoreOpen((e.target as HTMLDetailsElement).open)}>
              <summary>Yana: eski narx, porsiya, soni, bo‘lim</summary>
              <div className="col g-3">
            {!form.variants?.length && <div><label className="field-label" htmlFor="pf-old">Eski narx (ixtiyoriy)</label><MoneyInput id="pf-old" label="Eski narx (ixtiyoriy)" value={form.old_price === '' ? null : Number(form.old_price)} onChange={(v) => setForm({ ...form, old_price: v === null ? '' : String(v) })} /></div>}
            <OptionRows id="pf-variants" title="Porsiyalar (ixtiyoriy)" add="Porsiya qo‘shish" sample="Masalan: Kichik" sample2="Masalan: Katta" max={6} rows={form.variants || []} onChange={(variants) => setForm({ ...form, variants })}
              hint={form.variants?.length ? 'Mijoz bittasini tanlaydi. Kartada eng arzoni ko‘rinadi. Zaxira hammasiga umumiy' : 'Kichik, katta kabi har xil narx bo‘lsa yozing: 2–6 ta'} />
            <OptionRows id="pf-extras" plus title="Qo‘shimchalar (ixtiyoriy)" add="Qo‘shimcha qo‘shish" sample="Masalan: Pishloq" max={15} rows={form.extras || []} onChange={(extras) => setForm({ ...form, extras })}
              hint="Pishloq, sous kabi. Narxi mahsulot narxiga qo‘shiladi, 0 — bepul. 15 tagacha" />
            <StockPick id="pf-stock" mode={form.mode || 'KUNLIK'} value={form.stock} shop={shop} onChange={(mode, stock) => setForm({ ...form, mode, stock })} />
            {
              <div><label className="field-label" htmlFor="pf-cat">Bo‘lim</label>
                <select id="pf-cat" className="select" value={!form.id && !form.catSet ? guessSection(form.name, base) : form.category} onChange={(e) => setForm({ ...form, category: e.target.value, catSet: true })}>
                  {Array.from(new Set([...base, ...items.map((p) => p.category), form.category])).map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
            }
                <div className="grid-2 pf-2">
                  <div><label className="field-label" htmlFor="pf-cost">Tannarx (mijozga ko‘rinmaydi)</label><MoneyInput id="pf-cost" label="Tannarx (mijozga ko‘rinmaydi)" value={form.cost === '' ? null : Number(form.cost)} onChange={(v) => setForm({ ...form, cost: v === null ? '' : String(v) })} /></div>
                  <div><label className="field-label" htmlFor="pf-unit">O‘lchov</label><input id="pf-unit" className="input" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="1 porsiya / 0.5 L / 1 dona" /></div>
                </div>
                <div className="row g-4 wrap">
                  <label className="check-row">{tj('{0} Mijozga ko‘rinsin', <input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />)}</label>
                  <label className="check-row">{tj('{0} Ommabop', <input type="checkbox" checked={form.popular} onChange={(e) => setForm({ ...form, popular: e.target.checked })} />)}</label>
                </div>
            <div className="pf-view">
              <span className="field-label">Mijozga shunday ko‘rinadi</span>
              <div className={layout === 'A' ? 'pf-view-a' : 'pf-view-b'}>
                <ProductCard demo storeName={store.name} layout={layout} p={{
                  id: 'namuna', store_id: store.id, category: form.category, name: form.name.trim() || 'Mahsulot nomi', unit: form.unit.trim() || '1 dona', description: '',
                  variants: form.variants?.length ? readRows(form.variants, 'Porsiya').list.filter((x) => x.price > 0) : [], extras: readRows(form.extras || [], 'Qo‘shimcha').list.filter((x) => x.price >= 0),
                  price: form.variants?.length ? Math.min(...[...readRows(form.variants, 'Porsiya').list.map((x) => x.price).filter((x) => x > 0), 1e9]) % 1e9 : Math.max(0, Math.round(Number(form.price) || 0)), old_price: !form.variants?.length && Number(form.old_price) > Number(form.price) ? Math.round(Number(form.old_price)) : null,
                  stock: form.mode === 'CHEKSIZ' ? 9999 : Math.max(0, Math.round(Number(form.stock) || 0)), popular: false, is_active: true, image_url: form.photos[0] || null, extra_images: form.photos.slice(1),
                  prep_minutes: readPrep(form.prep, form.prepOther).value, created_at: '',
                }} />
              </div>
            </div>
              </div>
            </details>
            <div className="grid-2 pf-2 pf-save">
              <button type="button" className="btn btn-outline" onClick={closeForm}>Bekor</button>
              <button type="submit" className="btn btn-primary" disabled={busy || photoBusy}>{busy ? 'Saqlanmoqda...' : photoBusy ? 'Rasm yuklanmoqda...' : 'Saqlash'}</button>
            </div>
            {form.id && <button type="button" className="btn btn-danger-soft" onClick={() => { const p = items.find((y) => y.id === form.id); if (p) del(p); }}>Mahsulotni o‘chirish</button>}
          </form>
        )}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Xodimlar                                                            */
/* ------------------------------------------------------------------ */
interface Invite { id: number; role: 'manager' | 'courier'; name: string; code: string; expires_at: string }
const TEAM = {
  manager: { title: 'Sotuvchi', hint: 'Mahsulot joylaydi, zakaz tayyorlaydi', icon: 'list-check' },
  courier: { title: 'Kuryer', hint: 'Faqat do‘koningiz buyurtmalari', icon: 'motorbike' },
} as const;

/** Jamoa (081): egasi ism, telefon va ishini yozadi, sayt shu raqamga hisob ochib, vaqtinchalik parol beradi. Raqamda hisob bor bo'lsa, taklif kodi beriladi */
export function StaffAdmin({ store, onChange }: { store: Store; onChange?: () => void }) {
  const { toast, ask } = useApp();
  const [staff, setStaff] = useState<Profile[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [apps, setApps] = useState<CourierApplication[]>([]);
  const [deciding, setDeciding] = useState(0);
  const [bad, setBad] = useState('');
  const [role, setRole] = useState<'manager' | 'courier'>('courier');
  const [phone, setPhone] = useState('+998 ');
  const [made, setMade] = useState<{ name: string; role: 'manager' | 'courier'; phone: string; pass: string } | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('profiles').select('*').eq('store_id', store.id).is('panel', null).in('role', ['manager', 'courier']).order('created_at'),
      supabase.from('store_invites').select('id,role,name,code,expires_at').eq('store_id', store.id).is('used_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }),
      supabase.from('courier_applications').select('*').eq('store_id', store.id).in('status', ['NEW', 'APPROVED']).is('claimed_at', null).order('created_at', { ascending: false }).limit(100),
    ]);
    if (a.error || b.error) { setBad(errText(a.error || b.error)); return; }
    setBad('');
    setStaff((a.data as Profile[]) || []); setInvites((b.data as Invite[]) || []); if (!c.error) setApps((c.data as CourierApplication[]) || []);
  }, [store.id, toast]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 20000); return () => clearInterval(t); }, [load]);

  const decide = async (a: CourierApplication, ok: boolean) => {
    if (!(await ask(ok ? tf('{0} kuryer qilib olinsinmi?', a.full_name) : tf('{0} arizasi rad etilsinmi?', a.full_name), ok ? 'Qabul qilish' : 'Rad etish'))) return;
    setDeciding(a.id);
    const { error } = await supabase.rpc('store_decide_courier', { p_id: a.id, p_ok: ok });
    setDeciding(0);
    if (error) toast(errText(error), 'error'); else { toast(ok ? tf('{0} qabul qilindi — qo‘ng‘iroq qilib xabar bering', a.full_name) : 'Ariza rad etildi', ok ? 'success' : 'info'); onChange?.(); }
    load();
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) { setErr('Ismini yozing'); return; }
    const ph = normalizePhone(phone);
    if (!ph) { setErr('Raqamni to‘liq yozing: +998 70 888 88 88'); return; }
    setBusy(true); setErr('');
    const { data, error } = await supabase.rpc('staff_add', { p_name: name.trim(), p_phone: ph, p_role: role });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    const r = data as { have?: boolean; code?: string; pass?: string };
    if (r.have) toast('Bu raqamda hisob bor. Taklif kodini unga yuboring: o‘zi qabul qiladi', 'info');
    else setMade({ name: name.trim(), role, phone: ph, pass: r.pass || '' });
    setName(''); setPhone('+998 '); load(); onChange?.();
  };
  const loginText = made ? `${made.name}, sizga «${store.name}» do‘konida ${INVITE_ROLE[made.role]} hisobi ochildi.\nKirish: ${siteUrl()}/login/\nRaqam: ${prettyPhone(made.phone)}\nParol: ${made.pass}\nKirgach o‘zingiz yangi parol qo‘yasiz.` : '';
  const sendLogin = async () => {
    if (navigator.share) { try { await navigator.share({ text: loginText }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    if (await copyText(loginText)) toast('Nusxalandi — o‘ziga yuboring'); else toast('Nusxalab bo‘lmadi. Skrinshot oling', 'error');
  };
  const send = async (i: Invite) => {
    const text = `${i.name}, sizni «${store.name}» do‘koniga ${INVITE_ROLE[i.role]} qilib taklif qilamiz.\nTaklif kodi: ${prettyCode(i.code)}\nOching, ro‘yxatdan o‘ting va o‘zingiz parol qo‘ying: ${siteUrl()}/login/?taklif=${i.code}`;
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    if (await copyText(text)) toast('Taklif matni nusxalandi — Telegramda yuboring');
    else toast(tf('Nusxalab bo‘lmadi. Kodni o‘zingiz yuboring: {0}', prettyCode(i.code)), 'info');
  };
  const cancel = async (i: Invite) => {
    if (!(await ask(tf('{0} uchun taklif bekor qilinsinmi?', i.name), 'Bekor qilish'))) return;
    const { error } = await supabase.rpc('cancel_invite', { p_id: i.id });
    if (error) toast(errText(error), 'error'); else load();
  };
  const remove = async (p: Profile) => {
    if (!(await ask(tf('{0} o‘chirilsinmi? U shu zahoti panelga kira olmaydi. Qo‘lidagi zakaz boshqa kuryerga o‘tadi.', p.full_name), 'O‘chirish'))) return;
    const { error } = await supabase.rpc('remove_staff', { p_user: p.id });
    if (error) toast(errText(error), 'error'); else { toast('O‘chirildi', 'info'); load(); onChange?.(); }
  };

  return (
    <div className="col g-4">
      <div className="col g-1">
        <p style={{ fontSize: 13, color: 'var(--muted)' }}>Har bir sotuvchi va kuryerga alohida hisob oching. Ishdan ketsa, o‘chirasiz: shu zahoti kira olmaydi.</p>
      </div>
      {apps.length > 0 && (
        <section className="col g-2">
          <h3 className="tm-h">Kuryer bo‘lmoqchi bo‘lganlar</h3>
          {apps.map((a) => <CourierCard key={a.id} a={a} busy={deciding === a.id} onDecide={(ok) => decide(a, ok)} />)}
        </section>
      )}

      <form className="card col g-3" style={{ padding: 14 }} onSubmit={create} noValidate>
        <strong>Yangi odam qo‘shish</strong>
        <div className="grid-2" role="radiogroup" aria-label="Ishi">
          {(['courier', 'manager'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={role === k} className={'plan-opt' + (role === k ? ' active' : '')} onClick={() => { setRole(k); setErr(''); }}><strong>{TEAM[k].title}</strong><span>{TEAM[k].hint}</span></button>)}
        </div>
        <div><label className="field-label" htmlFor="tm-name">Ismi</label><input id="tm-name" className="input" value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setErr(''); }} placeholder="Masalan: Botir Aliyev" /></div>
        <div><label className="field-label" htmlFor="tm-phone">Telefon raqami</label><PhoneInput id="tm-phone" value={phone} onChange={(v) => { setPhone(v); setErr(''); }} /></div>
        {err && <div className="notice red" role="alert">{err}</div>}
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Ochilmoqda...' : 'Hisob ochish'}</button>
      </form>
      <Modal open={!!made} onClose={() => setMade(null)}>
        {made && <div className="col g-3">
          <ModalHead title="Hisob ochildi" sub={made.name + ' • ' + tr(TEAM[made.role].title)} onClose={() => setMade(null)} />
          <div className="op-login"><span>Kirish raqami</span><strong className="tabular">{prettyPhone(made.phone)}</strong></div>
          <b className="tm-code rp-code" id="tm-pass" data-raw="">{made.pass}</b>
          <p className="hint">Bu vaqtinchalik parol, qayta ko‘rinmaydi. Faqat shu odamning o‘ziga yuboring: kirgach o‘zi yangi parol qo‘yadi.</p>
          <button type="button" className="btn btn-primary" onClick={sendLogin}>Unga yuborish</button>
          <button type="button" className="btn btn-outline" onClick={() => setMade(null)}>Yuborib bo‘ldim</button>
        </div>}
      </Modal>

      {invites.length > 0 && (
        <section className="col g-2">
          <h3 className="tm-h">Kutilayotgan takliflar</h3>
          {invites.map((i) => (
            <div key={i.id} className="card tm-row">
              <div className="tm-main"><strong>{i.name}</strong><span>{tj('{0} • {1} gacha', TEAM[i.role].title, dateTimeLabel(i.expires_at))}</span></div>
              <b className="tm-code tabular">{prettyCode(i.code)}</b>
              <div className="tm-acts"><button type="button" className="btn btn-soft btn-sm" onClick={() => send(i)}>Yuborish</button><button type="button" className="btn btn-outline btn-sm" onClick={() => cancel(i)}>Bekor qilish</button></div>
            </div>
          ))}
        </section>
      )}

      <section className="col g-2">
        <h3 className="tm-h">Ishlayotganlar</h3>
        {!staff ? (bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />) : !staff.length ? <Empty>Hali hech kim yo‘q. Do‘kon zakaz olishi uchun kuryer qo‘shing yoki “O‘zim yetkazaman”ni yoqing.</Empty> : staff.map((p) => (
          <div key={p.id} className="card tm-row">
            <div className="tm-main"><strong>{p.full_name || prettyPhone(p.phone)}</strong><span>{TEAM[p.role as 'manager' | 'courier'].title}{p.phone ? ' • ' + prettyPhone(p.phone) : ''}</span></div>
            <div className="tm-acts">{p.phone && <a href={'tel:' + p.phone} className="btn btn-soft btn-sm">Qo‘ng‘iroq</a>}<ResetPassword p={p} /><button type="button" className="btn btn-danger-soft btn-sm" onClick={() => remove(p)}>O‘chirish</button></div>
          </div>
        ))}
        {!!staff?.some((p) => p.role === 'courier') && <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>{store.needs_courier ? '“Kuryer kerak” yoqilgan: buyurtmalarni platforma kuryerlari ham ko‘radi.' : 'Buyurtmalarni faqat o‘z kuryerlaringiz ko‘radi. Yetishmasa, “Do‘kon” → “Yetkazish”da “Kuryer kerak”ni yoqing.'}</p>}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Do'kon sozlamalari                                                  */
/* ------------------------------------------------------------------ */
type PromoDays = 'keep' | 'none' | '0' | '2' | '6';
/** Kalitlar tartibi farq qilsa ham bir xil qiymat bir xil matn beradi (baza tartibni o'zi almashtiradi) */
const stable = (v: unknown): string => JSON.stringify(v, (_, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : 1))) : x));

/** Sozlamalar 7 bo'lak (062): bir vaqtda bittasi ochiladi, faqat o'sha tekshiriladi va o'sha saqlanadi */
export type SetPart = 'vaqt' | 'yetkaz' | 'nom' | 'rasm' | 'manzil' | 'bonus' | 'xabar';
const PART_COLS: Record<SetPart, string[]> = {
  vaqt: ['schedule', 'prep_minutes'],
  yetkaz: ['delivery_fee', 'free_from', 'delivery_areas', 'min_order', 'pickup_enabled', 'needs_courier'],
  nom: ['name', 'category', 'description', 'phone', 'delivery_phone'],
  rasm: ['banner_url', 'logo_url', 'storefront_url'],
  manzil: ['region_id', 'district', 'mfy', 'address', 'landmark', 'lat', 'lng'],
  bonus: ['loyalty_every', 'loyalty_pct', 'promo_text', 'promo_until'],
  xabar: ['daily_report'],
};
export function StoreSettings({ store, part, onSaved }: { store: Store; part: SetPart; onSaved: () => void }) {
  const { toast, districts } = useApp();
  const dk = 'sozlama_' + part + '_' + store.id;
  const fresh = () => ({
    name: store.name, category: store.category, description: store.description, phone: store.phone, dphone: store.delivery_phone || '',
    loc: { regionId: store.region_id, district: store.district, mfy: store.mfy || '', address: store.address, landmark: store.landmark, lat: store.lat, lng: store.lng } as LocValue,
    schedule: store.schedule, dl: { fee: store.delivery_fee, freeFrom: store.free_from, areas: store.delivery_areas || [], mode: deliveryMode(store.delivery_fee, store.delivery_areas || []) } as DeliveryValue, minOrder: String(store.min_order || 0),
    is_open: store.is_open, banner_url: store.banner_url, logo_url: store.logo_url, storefront_url: store.storefront_url,
    prep: store.prep_minutes ? String(store.prep_minutes) : '',
    report: store.daily_report ?? true, needCourier: store.needs_courier ?? false,
    pickup: store.pickup_enabled ?? false,
    loyalty: !!store.loyalty_every, every: String(store.loyalty_every || 5), lpct: String(store.loyalty_pct || 10),
    promo: store.promo_text || '',
    promoDays: (store.promo_until ? 'keep' : 'none') as PromoDays,
  });
  type Form = ReturnType<typeof fresh>;
  // Saqlamay chiqib ketgan bo'lsa — yozganlari joyida
  const [back] = useState(() => takeDraft<{ f: Form; uploads: string[]; base?: Form }>(dk));
  const [f, setF] = useState<Form>(() => back?.f || fresh());
  // Boshqa telefonda saqlangan o'zgarish: bu yerda tegilmagan kataklar yangilanadi, yozib turilgani joyida qoladi
  const base = useRef<Form>(back?.base || fresh());
  const eq = (a: unknown, b: unknown) => stable(a) === stable(b);
  useEffect(() => {
    const now = fresh(), was = base.current; base.current = now;
    if (eq(now, was)) return;
    setF((x) => {
      const n = { ...x } as Record<string, unknown>, o = was as Record<string, unknown>; let diff = false;
      for (const [k, v] of Object.entries(now)) if (k !== 'is_open' && eq(n[k], o[k]) && !eq(n[k], v)) { n[k] = v; diff = true; }
      return diff ? (n as Form) : x;
    });
  }, [store]); // eslint-disable-line react-hooks/exhaustive-deps
  // "Qabul" tepadagi tugma yoki boshqa telefondan ham almashadi: shu yerda bosilmagan bo'lsa, eski holat bilan bosib yozilmaydi
  const touched = useRef(false);
  useEffect(() => { touched.current = false; setF((x) => (x.is_open === store.is_open ? x : { ...x, is_open: store.is_open })); }, [store.is_open]);
  const uploads = useRef<string[]>(back?.uploads || []);
  useEffect(() => { if (back) toast('Saqlanmagan o‘zgarishlaringiz tiklandi', 'info'); return () => { if (!saving.current) removeImages(uploads.current); uploads.current = []; clearDraft(dk); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const saving = useRef(false);
  const until = useRef(store.promo_until); // aksiya tugashi: “7 kun” bir marta sanaladi, keyingi saqlashlarda uzayib ketmaydi
  useEffect(() => { until.current = store.promo_until; }, [store.promo_until]);
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; return; } const changed = uploads.current.length > 0 || !eq(f, base.current); unsaved.on = changed; if (changed) writeDraft(dk, { f, uploads: uploads.current, base: base.current }); else clearDraft(dk); }, [f, dk]);
  useEffect(() => { if (back) unsaved.on = true; return () => { unsaved.on = false; }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(0); // rasm hali yuklanayotganda davom etilsa, rasm qolib ketardi
  const track = async (p: Promise<string>) => { setLoading((n) => n + 1); try { const u = await p; uploads.current.push(u); return u; } finally { setLoading((n) => n - 1); } };

  const save = async () => {
    const on = (p: SetPart) => p === part;
    if (on('nom') && f.name.trim().length < 2) { toast('Nomini kiriting', 'error'); return; }
    const tel = normalizePhone(f.phone); if (on('nom') && !tel) { toast('Do‘kon telefonini to‘liq yozing: +998 70 888 88 88', 'error'); return; }
    const dtel = f.dphone.replace(/\D/g, '').length > 3 ? normalizePhone(f.dphone) : ''; if (on('nom') && dtel === null) { toast('Yetkazish raqamini to‘liq yozing yoki bo‘sh qoldiring', 'error'); return; }
    const prep = f.prep.trim() ? Math.round(Number(f.prep)) : null;
    if (on('vaqt') && prep !== null && !(prep >= 5 && prep <= 180)) { toast('Tayyorlash vaqti 5–180 daqiqa bo‘lsin', 'error'); return; }
    const se = scheduleError(f.schedule); if (on('vaqt') && se) { toast(se, 'error'); return; }
    const de = deliveryProblem(f.dl, districts); if (on('yetkaz') && de) { toast(de, 'error'); return; }
    const dl = cleanDelivery(f.dl);
    const minOrder = Math.round(Number(f.minOrder) || 0);
    if (on('yetkaz') && !(minOrder >= 0 && minOrder <= 1000000)) { toast('Eng kam buyurtma 0 – 1 000 000 so‘m', 'error'); return; }
    if (on('manzil') && !districts.some((d) => d.region_id === f.loc.regionId && d.name === f.loc.district)) { toast('Tuman yoki shaharni tanlang', 'error'); return; }
    if (on('manzil') && f.loc.mfy.trim().length < 2) { toast('Mahallani (MFY) tanlang', 'error'); return; }
    const ap = addressProblem(f.loc.address, f.loc.landmark); if (on('manzil') && ap) { toast(ap, 'error'); return; }
    const every = Math.round(Number(f.every)), lpct = Math.round(Number(f.lpct));
    if (on('bonus') && f.loyalty && !(every >= 2 && every <= 50)) { toast('Bonus: har nechanchi buyurtma — 2 dan 50 gacha', 'error'); return; }
    if (on('bonus') && f.loyalty && !(lpct >= 1 && lpct <= 50)) { toast('Bonus: chegirma 1% dan 50% gacha', 'error'); return; }
    const promoText = f.promo.trim().replace(/\s+/g, ' ');
    if (on('bonus') && promoText && promoText.length < 3) { toast('Aksiya matni kamida 3 ta belgi bo‘lsin', 'error'); return; }
    const promoPatch = () => promoText
      ? { promo_text: promoText, promo_until: f.promoDays === 'keep' ? until.current : promoEnd(f.promoDays === 'none' ? null : Number(f.promoDays)) }
      : { promo_text: null, promo_until: null };
    setBusy(true); saving.current = true;
    const promo = promoPatch(), mine = [...uploads.current];
    const was = { ...store, min_order: store.min_order || 0, mfy: store.mfy || '' } as unknown as Record<string, unknown>;
    const row: Record<string, unknown> = {
      name: f.name.trim(), category: f.category, description: f.description.trim(), phone: tel,
      region_id: f.loc.regionId, district: f.loc.district, mfy: f.loc.mfy.trim(), address: f.loc.address.trim(), landmark: f.loc.landmark.trim(), lat: f.loc.lat, lng: f.loc.lng,
      schedule: f.schedule, delivery_fee: dl.fee, free_from: f.dl.freeFrom, delivery_areas: dl.areas, min_order: minOrder, ...(f.is_open !== store.is_open && touched.current ? { is_open: f.is_open } : {}),
      banner_url: f.banner_url, logo_url: f.logo_url, storefront_url: f.storefront_url, prep_minutes: prep,
      ...(store.delivery_phone !== undefined ? { delivery_phone: dtel || null } : {}),
      ...(store.pickup_enabled !== undefined ? { pickup_enabled: f.pickup, loyalty_every: f.loyalty ? every : null, loyalty_pct: f.loyalty ? lpct : null } : {}),
      ...(store.needs_courier !== undefined && f.needCourier !== store.needs_courier ? { needs_courier: f.needCourier } : {}),
      // faqat 008 ishga tushgan bo'lsa va o'zgargan bo'lsa (aks holda saqlash buzilmasin)
      ...(store.daily_report !== undefined && f.report !== store.daily_report ? { daily_report: f.report } : {}),
      ...(store.promo_text !== undefined ? promo : {}),
    };
    // Faqat o'zgargani yuboriladi: ikki telefonda ochiq sozlama bir-birining ustiga eski qiymatni yozmaydi
    const patch = Object.fromEntries(Object.entries(row).filter(([k, v]) => PART_COLS[part].includes(k) && !eq(v ?? null, was[k] ?? null)));
    const { error } = Object.keys(patch).length ? await supabase.from('stores').update(patch).eq('id', store.id) : { error: null };
    setBusy(false); saving.current = false;
    if (error) { toast(errText(error), 'error'); return; }
    const keep = [f.banner_url, f.logo_url, f.storefront_url];
    removeImages([...mine, ...(['banner_url', 'logo_url', 'storefront_url'] as const).filter((k) => k in patch).map((k) => store[k])].filter((u) => u && !keep.includes(u)));
    uploads.current = []; clearDraft(dk); unsaved.on = false;
    until.current = promo.promo_until;
    started.current = false; setF((x) => ({ ...x, promoDays: promo.promo_until ? 'keep' : 'none' })); // qoralama qayta yozilmaydi
    toast('Saqlandi'); onSaved();
  };



  return (
    <div className="col g-4">
      {part === 'nom' && <section className="card col g-3 set-sec">
        <div className="grid-2">
          <div><label className="field-label">Nomi</label><input aria-label="Nomi" className="input" value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><label className="field-label">Turi</label>
            <select aria-label="Turi" className="select" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{STORE_TYPES.map((c) => <option key={c}>{c}</option>)}</select>
          </div>
        </div>
        <div><label className="field-label">Tavsif</label><textarea aria-label="Tavsif" className="textarea" rows={2} maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        <div className="grid-2">
          <div><label className="field-label" htmlFor="st-phone">Do‘kon telefoni</label><PhoneInput id="st-phone" value={f.phone} onChange={(phone) => setF((x) => ({ ...x, phone }))} /><p className="hint">Mijozlar shu raqamga qo‘ng‘iroq qiladi</p></div>
          <div><label className="field-label" htmlFor="st-dphone">Yetkazishga mas’ul raqam (ixtiyoriy)</label><PhoneInput id="st-dphone" value={f.dphone} onChange={(dphone) => setF((x) => ({ ...x, dphone }))} /><p className="hint">Zakaz 5 daqiqada qabul qilinmasa, mijozga shu raqam chiqadi. Bo‘sh bo‘lsa — do‘kon telefoni</p></div>
        </div>
      </section>}

      {part === 'rasm' && <section className="card col g-3 set-sec">
        <ImagePicker label="Do‘kon rasmi" hint="Eng chiroyli mahsulotingiz, zal yoki peshtaxta" ratio="2 / 1" value={f.banner_url} fallback={storeArt(f.name, f.category)} tip="Suring va kattalashtiring. Ramkadagi rasm saytda aynan shunday chiqadi."
          upload={(file) => track(uploadToImages(store.id, file, 'banner'))} onChange={(url) => setF((x) => ({ ...x, banner_url: url }))} />
        <div className="logo-row"><div className="logo-pick"><ImagePicker label="Logo" hint="" ratio="1 / 1" value={f.logo_url} fallback={storeArt(f.name, f.category)}
          upload={(file) => track(uploadToImages(store.id, file, 'logo'))} onChange={(url) => setF((x) => ({ ...x, logo_url: url }))} /></div><p className="hint">Logongiz bo‘lmasa, qo‘ymang: sayt do‘kon nomidan chiroyli belgi yasab beradi.</p></div>
        <div className="col g-2"><span className="field-label" style={{ marginBottom: 0 }}>Mijozga shunday ko‘rinadi</span>
          <div className="card sb look"><StoreLook s={f} tag="Ochiq" line="Yetkazish narxi" rating="Yangi" /></div></div>
      </section>}

      {part === 'manzil' && <section className="card col g-3 set-sec">
        <LocationPicker value={f.loc} onChange={(loc) => setF((x) => ({ ...x, loc }))} />
      </section>}

      {part === 'vaqt' && <section className="card col g-3 set-sec">
        <ScheduleEditor value={f.schedule} onChange={(schedule) => setF((x) => ({ ...x, schedule }))} />
          <p className="hint">{store.real_minutes ? tf('Mijozga ko‘rinadigan vaqt: ~{0} daqiqa. Yetkazilgan zakazlaringizdan o‘zi hisoblanadi.', store.real_minutes) : 'Yetkazish vaqti 3 ta zakaz yetkazilgach o‘zi hisoblanib chiqadi. Taxminiy vaqt yozilmaydi.'}</p>
      </section>}

      {part === 'yetkaz' && <section className="card col g-3 set-sec">
        <p className="hint">Narxni faqat siz belgilaysiz — u faqat sizning do‘koningiz buyurtmalariga qo‘shiladi.</p>
        <DeliveryEditor value={f.dl} onChange={(dl) => setF((x) => ({ ...x, dl }))} homeRegion={f.loc.regionId} homeDistrict={f.loc.district} />
        <div className="grid-2">
          <div><label className="field-label">Eng kam buyurtma, so‘m</label><MoneyInput value={f.minOrder === '' ? null : Number(f.minOrder)} onChange={(v) => setF((x) => ({ ...x, minOrder: v === null ? '' : String(v) }))} placeholder="0 — cheklovsiz" label="Eng kam buyurtma" /></div>
          <div />
        </div>
      </section>}

      {part === 'yetkaz' && store.pickup_enabled !== undefined && (
        <section className="card col g-2 set-sec">
          <h3>Olib ketish</h3>
          <label className="check-row">{tj('{0} Mijoz o‘zi kelib olib ketishi mumkin', <input id="set-pickup" type="checkbox" checked={f.pickup} onChange={(e) => setF((x) => ({ ...x, pickup: e.target.checked }))} />)}</label>
          <p className="hint">Savatda “O‘zim olib ketaman” chiqadi. Yetkazish puli va eng kam buyurtma qo‘llanmaydi, kuryer chaqirilmaydi. Buyurtma tayyor bo‘lsa mijozga xabar boradi.</p>
        </section>
      )}

      {part === 'bonus' && store.pickup_enabled !== undefined && (
        <section className="card col g-3 set-sec">
          <h3>Doimiy mijozga bonus</h3>
          <label className="check-row">{tj('{0} Bonus yoqilsin', <input id="set-loyalty" type="checkbox" checked={f.loyalty} onChange={(e) => setF((x) => ({ ...x, loyalty: e.target.checked }))} />)}</label>
          {f.loyalty && (
            <div className="grid-2 pf-2">
              <div><label className="field-label" htmlFor="set-every">Har nechanchi buyurtmaga</label><input id="set-every" className="input tabular" type="number" inputMode="numeric" min={2} max={50} value={f.every} onChange={(e) => setF((x) => ({ ...x, every: e.target.value }))} /></div>
              <div><label className="field-label" htmlFor="set-lpct">Chegirma, %</label><input id="set-lpct" className="input tabular" type="number" inputMode="numeric" min={1} max={50} value={f.lpct} onChange={(e) => setF((x) => ({ ...x, lpct: e.target.value }))} /></div>
            </div>
          )}
          <p className="hint">Telefon raqami bo‘yicha o‘zi hisoblanadi: yetkazilgan va olib ketilgan buyurtmalar, avvalgilari ham sanaladi. Chegirma mahsulot narxidan va sizning hisobingizdan. Promokod bilan qo‘shilmaydi, kattarog‘i olinadi.</p>
        </section>
      )}

      {part === 'bonus' && store.promo_text !== undefined && (
        <section className="card col g-3 set-sec">
          <h3>Aksiya banneri</h3>
          <div className="grid-2">
            <div>
              <label className="field-label" htmlFor="set-promo">E’lon matni</label>
              <input id="set-promo" className="input" value={f.promo} maxLength={80} placeholder="Masalan: Bugun hammasi -20%"
                onChange={(e) => setF({ ...f, promo: e.target.value })} />
            </div>
            <div>
              <label className="field-label" htmlFor="set-promo-days">Muddati</label>
              <select id="set-promo-days" className="select" value={f.promoDays} onChange={(e) => setF({ ...f, promoDays: e.target.value as PromoDays })}>
                {f.promoDays === 'keep' && <option value="keep">{tj('Joriy: {0}', promoUntilLabel(store.promo_until))}</option>}
                <option value="0">Bugun oxirigacha</option>
                <option value="2">3 kun</option>
                <option value="6">7 kun</option>
                <option value="none">Muddatsiz (o‘zim o‘chiraman)</option>
              </select>
            </div>
          </div>
          {f.promo.trim().length >= 3 && (
            <div className="promo-banner" aria-label="Ko‘rinishi">
              <span className="promo-banner-ic"><TIcon name="flame" size={22} sw={2} /></span>
              <div className="col" style={{ minWidth: 0 }}>
                <span className="promo-banner-kicker">Aksiya • mijozlar shunday ko‘radi</span>
                <strong>{f.promo.trim()}</strong>
              </div>
            </div>
          )}
          <div className="between wrap g-2">
            <p className="hint">Faqat do‘koningiz sahifasida banner bo‘lib chiqadi. Muddat tugasa o‘zi yo‘qoladi. Narxni arzonlashtirish uchun “Chegirma”ni yoqing.</p>
            {f.promo && <button type="button" className="btn btn-danger-soft btn-sm" onClick={() => setF({ ...f, promo: '', promoDays: 'none' })}>Aksiyani o‘chirish</button>}
          </div>
        </section>
      )}

      {part === 'yetkaz' && store.needs_courier !== undefined && (
        <section className="card col g-2 set-sec">
          <h3>Kuryer</h3>
          <label className="check-row">{tj('{0} Kuryer kerak — kuryer qidirilsin', <input type="checkbox" checked={f.needCourier} onChange={(e) => setF({ ...f, needCourier: e.target.checked })} />)}</label>
          <p className="hint">Kuryerlikka ariza berayotganlar hududda kuryer kerakligini ko‘radi, admin esa sizga kuryer tanlaydi. Topilgach belgini olib tashlang.</p>
        </section>
      )}

      {part === 'xabar' && store.daily_report !== undefined && (
        <section className="card col g-2 set-sec">
          <h3>Kunlik hisobot</h3>
          <label className="check-row">{tj('{0} Har kech 23:50 da Telegramga hisobot yuborilsin', <input type="checkbox" checked={f.report} onChange={(e) => setF({ ...f, report: e.target.checked })} />)}</label>
          <p className="hint">Bugun nechta buyurtma yetkazildi, savdo, o‘rtacha chek, kechagiga nisbatan va eng ko‘p sotilgan mahsulot. Faqat do‘kon egasiga (Telegramni ulagan bo‘lsa) boradi; buyurtma bo‘lmagan kuni xabar kelmaydi.</p>
        </section>
      )}


      <div className="save-bar">
        <button type="button" className="btn btn-primary" disabled={busy || loading > 0} onClick={save}>{loading ? 'Rasm yuklanmoqda...' : busy ? 'Saqlanmoqda...' : 'Saqlash'}</button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Do‘kon kartasi — mijoz "Do‘kon kartasiga o'tkazma" tanlasa, buyurtmadan keyin shu karta ko'rsatiladi */
/* ------------------------------------------------------------------ */
/** Ombor jurnali yozuvining odamga tushunarli nomi */
const LOG: Record<string, string> = { BAND: 'Zakaz', QAYTIM: 'Qaytdi', KIRIM: 'Kirim', TAHRIR: 'O‘zgardi' };
/** “Tushum” bo'limida: kartani do'kon egasigina ko'radi va o'zgartiradi */
export function PayoutSettings({ storeId }: { storeId: string }) {
  const { toast, ask } = useApp();
  const [card, setCard] = useState('');
  const [holder, setHolder] = useState('');
  const [has, setHas] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState('');
  const [tryNo, setTryNo] = useState(0);
  useEffect(() => {
    let on = true;
    setBad('');
    supabase.from('store_payout').select('card_number, card_holder').eq('store_id', storeId).maybeSingle().then(({ data, error }) => {
      if (!on) return;
      if (error) { setBad(errText(error)); return; } // “O‘tkazma yopiq” deb aldamaydi
      setHas(!!data);
      if (data) { setCard(data.card_number); setHolder(data.card_holder); }
    });
    return () => { on = false; };
  }, [storeId, tryNo]);
  const digits = card.replace(/\D/g, '').slice(0, 16);
  const show = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
  const save = async () => {
    if (digits.length !== 16) { toast('Karta raqami 16 ta raqam bo‘lsin', 'error'); return; }
    if (!cardOk(digits) && !(await ask(tf('{0}: bu raqamda xato bo‘lishi mumkin. Kartangizga qarab solishtiring. Noto‘g‘ri bo‘lsa, mijoz pulni boshqa kartaga o‘tkazadi.', show), 'Raqam to‘g‘ri, saqlansin'))) return;
    if (holder.trim().length < 2) { toast('Karta egasining ism-familiyasini yozing', 'error'); return; }
    setBusy(true);
    const { error } = await supabase.from('store_payout').upsert({ store_id: storeId, card_number: digits, card_holder: holder.trim(), updated_at: new Date().toISOString() });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    setHas(true); toast('Karta saqlandi — mijozlar endi o‘tkazma bilan to‘lay oladi');
  };
  const remove = async () => {
    setBusy(true);
    const { error } = await supabase.from('store_payout').delete().eq('store_id', storeId);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    setHas(false); setCard(''); setHolder(''); toast('Karta o‘chirildi — o‘tkazma usuli yopildi');
  };
  return (
    <section className="card col g-3 set-sec">
      <h3>Kartaga o‘tkazma</h3>
      <p className="hint">Mijoz “Do‘kon kartasiga o‘tkazma”ni tanlasa, buyurtmani qabul qilganingizdan keyin faqat o‘sha mijozga shu karta ko‘rsatiladi. Karta kiritilmasa — bu usul yopiq.</p>
      {has === null ? (bad ? <ErrorBox text={bad} onRetry={() => setTryNo((n) => n + 1)} /> : <Loader kind="inline" />) : (
        <>
          <div className="grid-2">
            <div><label className="field-label" htmlFor="po-card">Karta raqami</label>
              <input id="po-card" className="input tabular" inputMode="numeric" autoComplete="off" value={show} onChange={(e) => setCard(e.target.value)} placeholder="8600 0000 0000 0000" /></div>
            <div><label className="field-label" htmlFor="po-holder">Karta egasi</label>
              <input id="po-holder" className="input" value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Ism Familiya" /></div>
          </div>
          <div className="row g-2 wrap">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}>{has ? 'Kartani yangilash' : 'Kartani saqlash'}</button>
            {has && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={remove}>O‘tkazmani o‘chirish</button>}
            <span className={'badge ' + (has ? 'badge-green' : 'badge-amber')}>{has ? 'O‘tkazma yoqilgan' : 'O‘tkazma yopiq'}</span>
          </div>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Promokodlar — do'kon egasi o'zi yaratadi, faqat o'z do'koniga amal qiladi */
/* ------------------------------------------------------------------ */
interface Promo { id: string; code: string; pct: number; min_amount: number; max_uses: number | null; used_count: number; expires_at: string | null; active: boolean }
const emptyPromo = { code: '', pct: '10', min: '0', max: '', until: '' };

export function PromosAdmin({ store }: { store: Store }) {
  const { toast, ask } = useApp();
  const [items, setItems] = useState<Promo[] | null>(null);
  const [np, setNp] = useState(emptyPromo);
  const [bad, setBad] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('promos').select('*').eq('store_id', store.id).order('created_at', { ascending: false });
    if (error) { setBad(errText(error)); return; }
    setBad(''); setItems((data as Promo[]) || []);
  }, [store.id, toast]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    const code = np.code.trim().toUpperCase();
    const pct = Math.round(Number(np.pct));
    if (!/^[A-Z0-9]{3,20}$/.test(code)) { toast('Kod 3–20 ta lotin harf yoki raqam bo‘lsin (masalan NAVBAHOR10)', 'error'); return; }
    if (!(pct >= 1 && pct <= 90)) { toast('Chegirma 1% dan 90% gacha', 'error'); return; }
    if (items?.some((x) => x.code === code)) { toast('Bu kod allaqachon bor', 'error'); return; }
    const until = np.until ? new Date(np.until + 'T23:59:59+05:00').toISOString() : null;
    if (until && new Date(until).getTime() < nowMs()) { toast('Tugash sanasi o‘tib ketgan', 'error'); return; }
    setBusy(true);
    const { error } = await supabase.from('promos').insert({
      store_id: store.id, code, pct, min_amount: Math.max(0, Math.round(Number(np.min) || 0)),
      max_uses: np.max ? Math.max(1, Math.round(Number(np.max))) : null, expires_at: until, active: true,
    });
    setBusy(false);
    if (error) toast(errText(error), 'error'); else { toast(tf('{0} qo‘shildi', code)); setNp(emptyPromo); load(); }
  };
  const toggle = async (p: Promo) => {
    const { error } = await supabase.from('promos').update({ active: !p.active }).eq('id', p.id);
    if (error) toast(errText(error), 'error'); else load();
  };
  const remove = async (p: Promo) => {
    if (!(await ask(tf('“{0}” promokodi o‘chirilsinmi?', p.code), 'O‘chirish'))) return;
    const { error } = await supabase.from('promos').delete().eq('id', p.id);
    if (error) toast(errText(error), 'error'); else { toast(tf('{0} o‘chirildi', p.code), 'info'); load(); }
  };
  const state = (p: Promo) => {
    if (!p.active) return { t: 'O‘chiq', c: 'badge-amber' };
    if (p.expires_at && new Date(p.expires_at).getTime() < nowMs()) return { t: 'Muddati tugagan', c: 'badge-red' };
    if (p.max_uses && p.used_count >= p.max_uses) return { t: 'Limit tugagan', c: 'badge-red' };
    return { t: 'Faol', c: 'badge-green' };
  };

  return (
    <div className="col g-4">
      <div className="between wrap g-2">
        <span className="hint">Mijoz savatda kodni yozadi</span>
        <span className="badge badge-white tabular">{items?.length ?? '…'} / 30</span>
      </div>
      <div className="notice">{tj('Promokod faqat {0} buyurtmalariga amal qiladi. Chegirma sizning daromadingizdan chiqadi.', <strong>{store.name}</strong>)}</div>
      <div className="card col g-3" style={{ padding: 15 }}>
        <div className="promo-form">
          <div><label className="field-label">Kod</label><input aria-label="Kod" className="input" value={np.code} maxLength={20} onChange={(e) => setNp({ ...np, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="NAVBAHOR10" /></div>
          <div><label className="field-label">Chegirma, %</label><input aria-label="Chegirma, %" className="input tabular" type="number" min={1} max={90} value={np.pct} onChange={(e) => setNp({ ...np, pct: e.target.value })} /></div>
          <div><label className="field-label">Eng kam buyurtma, so‘m</label><MoneyInput label="Eng kam buyurtma, so‘m" value={np.min === '' ? null : Number(np.min)} onChange={(v) => setNp({ ...np, min: v === null ? '' : String(v) })} /></div>
          <div><label className="field-label">Necha marta (ixtiyoriy)</label><input aria-label="Necha marta (ixtiyoriy)" className="input tabular" type="number" min={1} value={np.max} onChange={(e) => setNp({ ...np, max: e.target.value })} placeholder="Cheksiz" /></div>
          <div><label className="field-label">Tugash sanasi (ixtiyoriy)</label><input aria-label="Tugash sanasi (ixtiyoriy)" className="input" type="date" value={np.until} onChange={(e) => setNp({ ...np, until: e.target.value })} /></div>
        </div>
        <button type="button" className="btn btn-primary" style={{ width: 'fit-content' }} disabled={busy} onClick={add}>Promokod qo‘shish</button>
      </div>
      {items === null ? (bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />) : items.length === 0 ? <Empty>Hali promokod yo‘q. Masalan, yangi mijozlar uchun 10% chegirma yarating.</Empty> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="t-cards">
            <thead><tr><th>Kod</th><th>Chegirma</th><th>Min. summa</th><th>Ishlatildi</th><th>Muddat</th><th>Holat</th><th /></tr></thead>
            <tbody>{items.map((p) => {
              const st = state(p);
              return (
                <tr key={p.id}>
                  <td className="td-main"><strong>{p.code}</strong></td><td data-l="Chegirma" className="tabular">{p.pct}%</td><td data-l="Min. summa" className="tabular">{fmt(p.min_amount)}</td>
                  <td data-l="Ishlatildi" className="tabular">{p.used_count}{p.max_uses ? ' / ' + p.max_uses : ''}</td>
                  <td data-l="Muddat">{p.expires_at ? dateLabel(p.expires_at) : '—'}</td>
                  <td data-l="Holat"><span className={'badge ' + st.c}>{st.t}</span></td>
                  <td className="td-act"><div className="row g-2">
                    <button type="button" className="btn btn-outline btn-xs" onClick={() => toggle(p)}>{p.active ? 'O‘chirish' : 'Yoqish'}</button>
                    {p.used_count === 0 && <button type="button" className="btn btn-danger-soft btn-xs" onClick={() => remove(p)}>Yo‘q qilish</button>}
                  </div></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ombor jurnali                                                       */
/* ------------------------------------------------------------------ */
export function InventoryLog({ store }: { store: Store }) {
  const [rows, setRows] = useState<{ id: number; type: string; text: string; created_at: string }[] | null>(null);
  const [bad, setBad] = useState('');
  const load = useCallback(() => {
    supabase.from('inventory_logs').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(150)
      .then(({ data, error }) => { if (error) setBad(errText(error)); else { setBad(''); setRows(data || []); } });
  }, [store.id]);
  useEffect(() => { load(); }, [load]);
  if (!rows) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  return (
    <div className="col g-4">
      {!rows.length ? <Empty>Jurnal bo‘sh.</Empty> : (
        <div className="card" style={{ padding: 14 }}>
          {rows.map((l) => (
            <div key={l.id} className="row g-2 wrap" style={{ fontSize: 12, padding: '7px 0', borderTop: '1px solid var(--line)' }}>
              <strong style={{ fontFamily: 'monospace' }}>{dateTimeLabel(l.created_at)}</strong>
              <span className={'badge ' + (l.type === 'BAND' ? 'badge-amber' : l.type === 'QAYTIM' ? 'badge-ink' : 'badge-green')}>{LOG[l.type] || l.type}</span>
              <span>{tm(uz(orderNoText(l.text)))}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Mijozlar (faqat egasi)                                        */
/* ------------------------------------------------------------------ */
interface CustomerRow { phone: string; name: string; orders: number; total: number; last_at: string }

export function CustomersList({ store }: { store: Store }) {
  const [list, setList] = useState<CustomerRow[] | null>(null);
  const [all, setAll] = useState(false);
  const [black, setBlack] = useState(false);
  const [lost, setLost] = useState(false); // 064: kelmay qolganlar
  const [q, setQ] = useState('');
  const [bad, setBad] = useState('');
  const load = useCallback(() => {
    supabase.rpc('store_customers').then(({ data, error }) => {
      if (error) { setBad(errText(error)); return; }
      setBad(''); setList((data as CustomerRow[]) || []);
    });
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!list) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  const loyal = list.filter((c) => c.orders >= 2).length;
  const t = q.trim().toLowerCase(), digits = t.replace(/\D/g, '');
  const rows = list.filter((c) => (all || c.orders >= 2) && (!t || fold(c.name).includes(fold(t)) || (digits.length > 2 && c.phone.includes(digits))));
  return (
    <div className="col g-3">
      <div className="row g-2 wrap">
        <button type="button" className={'chip' + (!all && !black && !lost ? ' active' : '')} aria-pressed={!all && !black && !lost} onClick={() => { setAll(false); setBlack(false); setLost(false); }}>{tj('Doimiy {0}', <span className="chip-count tabular">{loyal}</span>)}</button>
        <button type="button" className={'chip' + (all && !black && !lost ? ' active' : '')} aria-pressed={all && !black && !lost} onClick={() => { setAll(true); setBlack(false); setLost(false); }}>{tj('Hammasi {0}', <span className="chip-count tabular">{list.length}{list.length >= 200 ? '+' : ''}</span>)}</button>
        <button type="button" className={'chip' + (lost ? ' active' : '')} aria-pressed={lost} onClick={() => { setLost(true); setBlack(false); }}>Kelmay qolgan</button>
        <button type="button" className={'chip' + (black ? ' active' : '')} aria-pressed={black} onClick={() => { setBlack(true); setLost(false); }}>Qora ro‘yxat</button>
        {!black && !lost && <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism yoki telefon" aria-label="Mijoz qidirish" style={{ maxWidth: 240, height: 38 }} />}
      </div>
      {lost ? <WinBack store={store} /> : black ? <Blacklist /> : <>
      {!rows.length ? <Empty>{q ? 'Mijoz topilmadi.' : all ? 'Hali yetkazilgan buyurtma yo‘q.' : 'Kamida 2 marta buyurtma olgan mijoz hali yo‘q.'}</Empty> : (
        <div className="card cu-list">
          {rows.map((c) => (
            <div key={c.phone} className="cu">
              <span className="cu-n tabular" title="Yetkazilgan buyurtmalar">{c.orders}</span>
              <div className="cu-main">
                <strong className="truncate">{c.name}</strong>
                <small className="tabular nowrap">{prettyPhone(c.phone)}</small>
                <small>{dateTimeLabel(c.last_at)}</small>
              </div>
              <strong className="tabular cu-sum">{fmt(Number(c.total))}</strong>
              <a className="cu-call" href={'tel:' + c.phone} aria-label={tf('{0}ga qo‘ng‘iroq qilish', c.name)}><TIcon name="phone" size={19} sw={2} /></a>
            </div>
          ))}
        </div>
      )}
      <span style={{ fontSize: 12, color: 'var(--muted)' }}>Faqat yetkazilgan buyurtmalar sanaladi (yetkazish puli kirmaydi). Bu ro‘yxatni sotuvchi ko‘rmaydi.</span>
      </>}
    </div>
  );
}
