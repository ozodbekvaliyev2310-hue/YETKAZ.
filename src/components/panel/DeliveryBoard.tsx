'use client';

import { tf, tj, tr } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { orderNo, PAY_STATUS_LABEL, isPaid, STATUS_LABEL, statusOf, dateTimeLabel, fmt, prettyPhone } from '@/lib/format';
import type { Order, OrderStatus, Store } from '@/lib/types';
import { Empty, ErrorBox, Loader } from '../ui';
import { TIcon } from '../Icons';
import { OrderItems } from '../OrderItems';
import { NoAddress } from '../NoAddress';
import { PointActs, RouteLink } from '../RouteLink';
import { ORDER_DONE } from '../OrderBell';
import { nowMs } from '@/lib/clock';
import { CodeModal } from './CodeModal';
import { FakeModal } from './FakeModal';
import { PaidMark } from './PaidMark';
import { ORDER_ALL } from '@/lib/order-cols';
import { withPhones } from '@/lib/order-phones';

const STEPS: OrderStatus[] = ['YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'KURYERDA'];
/** Yo'lga chiqquncha: bitta bosish — bitta qadam */
const NEXT: Partial<Record<OrderStatus, [OrderStatus, string]>> = {
  YANGI: ['TASDIQLANDI', 'Qabul qilaman'],
  TASDIQLANDI: ['TAYYORLANMOQDA', 'Tayyorlashni boshlash'],
  TAYYORLANMOQDA: ['KURYERDA', 'O‘zim yetkazaman — yo‘lga chiqdim'],
};

/**
 * Sotuvchi panelidagi "Yetkazish" (057): qabul qilishdan yetkazishgacha bitta joyda — mijoz joyi, olinadigan pul, har zakazda bitta keyingi tugma.
 * Kuryer bo'lmasa sotuvchi o'zi yetkazadi; kuryer olgan bo'lsa kimda ekani va telefoni ko'rinadi. Holatlarni baza tekshiradi (set_order_status).
 */
/** 081: egasi o'zi yetkazsa, zakaz uning telefoniga jiringlaydi va do'kon kuryersiz ham zakaz oladi */
export function OwnerRides({ store, onDone }: { store: Store; onDone: () => void }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const on = !!store.owner_rides;
  const set = async (v: boolean) => {
    setBusy(true);
    const { error } = await supabase.rpc('set_owner_rides', { p_on: v });
    setBusy(false);
    if (error) toast(errText(error), 'error'); else toast(v ? 'Endi zakaz sizning telefoningizga keladi' : 'O‘chirildi');
    onDone();
  };
  return (
    <section className="card col g-2" style={{ padding: 15 }}>
      <label className="check-row"><input id="own-rides" type="checkbox" checked={on} disabled={busy} onChange={(e) => set(e.target.checked)} /><span><strong>Zakazlarni o‘zim yetkazaman</strong></span></label>
      <p className="hint">{on && store.courier_ready === false ? 'Telefoningiz hali ulanmagan: “Do‘kon” → “Ovoz va Telegram”da Telegramni ulang, shundan keyin do‘kon zakaz oladi.' : 'Yoqsangiz, kuryer bo‘lmasa ham do‘kon zakaz oladi: zakaz sizning telefoningizga jiringlaydi.'}</p>
    </section>
  );
}

export function DeliveryBoard({ store }: { store: Store }) {
  const { toast, ask } = useApp();
  const [list, setList] = useState<Order[] | null>(null);
  const [owed, setOwed] = useState<Order[]>([]); // yetkazilgan, puli belgilanmagan
  const [hand, setHand] = useState<Order | null>(null);
  const [fk, setFk] = useState<Order | null>(null);
  const [bad, setBad] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const [needCall, setNeedCall] = useState<number[]>([]); // yangi raqam: avval gaplashish kerak (baza hisoblaydi)
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('orders').select(ORDER_ALL).eq('store_id', store.id).eq('pickup', false).in('status', STEPS).order('created_at').limit(50);
    if (error) { setBad(errText(error)); return; }
    const mine = await supabase.from('orders').select(ORDER_ALL).eq('store_id', store.id).eq('pickup', false).is('courier_id', null).eq('status', 'YETKAZILDI').eq('payment_status', 'TOLANMADI').gt('status_at', new Date(nowMs() - 7 * 864e5).toISOString()).order('created_at').limit(20);
    if (!mine.error) setOwed(((mine.data as unknown as Order[]) || []).filter((o) => !(o.payment_method === 'TRANSFER' && o.transfer_at && !o.transfer_no_at)));
    if ((data as unknown as Order[] | null)?.some((o) => o.status === 'YANGI')) {
      const r = await supabase.rpc('store_need_calls', { p_store: store.id });
      if (r.data) setNeedCall((r.data as (number | string)[]).map(Number));
    }
    const list = await withPhones((data as unknown as Order[]) || []);
    setBad(''); setList(list);
  }, [store.id]);
  useEffect(() => {
    let on = false, n = 0;
    load();
    const ch = supabase.channel('store-yetkazish-' + store.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `store_id=eq.${store.id}` }, () => load())
      .subscribe((s) => { on = s === 'SUBSCRIBED'; });
    const t = setInterval(() => { if (document.hidden) return; if (!on || ++n % 3 === 0) load(); }, 20000);
    const back = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', back);
    return () => { supabase.removeChannel(ch); clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [store.id, load]);

  const set = async (o: Order, s: OrderStatus, q?: [string, string]) => {
    if (q && !(await ask(q[0], q[1]))) return;
    setBusy(o.id);
    const { error } = await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: s, p_reason: null });
    setBusy(null);
    if (error) toast(errText(error), 'error'); else toast(orderNo(o.id) + ' → ' + tr(s === 'RAD_ETILDI' ? 'Mijoz olmadi' : STATUS_LABEL[s]));
    load(); window.dispatchEvent(new Event(ORDER_DONE));
  };

  const confirmCall = async (o: Order) => {
    setBusy(o.id);
    const { error } = await supabase.rpc('confirm_call', { p_order_id: o.id });
    setBusy(null);
    if (error) toast(errText(error), 'error'); else toast(orderNo(o.id) + ' → ' + tr(STATUS_LABEL.TASDIQLANDI));
    load(); window.dispatchEvent(new Event(ORDER_DONE));
  };

  if (!list) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  const paid = owed.map((o) => <div key={'t' + o.id} className="card col g-2" style={{ padding: 14 }}><div className="between g-2"><strong className="kr-id">{orderNo(o.id)}</strong><span className="badge badge-green">{STATUS_LABEL.YETKAZILDI}</span></div><PaidMark o={o} onDone={load} /></div>);
  if (!list.length) return owed.length ? <div className="col g-3">{paid}</div> : <Empty>Yetkaziladigan zakaz yo‘q. Yangi zakaz tushsa, shu yerda chiqadi.</Empty>;
  return (
    <div className="col g-3 dl-board">
      <p className="hint">Rad etish, chek va boshqa amallar “Buyurtmalar” bo‘limida.</p>
      {paid}
      {list.map((o) => {
        const cash = o.payment_method === 'CASH' && !isPaid(o), off = busy === o.id, call = o.status === 'YANGI' && needCall.includes(o.id), next = NEXT[o.status];
        return (
          <div key={o.id} className="card kr-card">
            <div className="between g-2"><strong className="kr-id">{orderNo(o.id)}</strong><span className="badge badge-green">{statusOf(o)}</span></div>
            <span className="kr-meta">{tj('Buyurtma vaqti: {0}', dateTimeLabel(o.created_at))}</span>
            <OrderItems items={o.order_items} compact prices={false} />
            <div className="kr-route"><div className="kr-stop">
              <span className="kr-dot to"><TIcon name="home" size={16} sw={2} /></span>
              <div className="kr-body">
                <strong>{o.customer_name}</strong>
                <span>{[o.district, o.mfy, o.address].filter(Boolean).join(', ')}</span>
                {o.landmark && <span className="kr-land">{tj('Mo‘ljal: {0}', o.landmark)}</span>}
                {o.comment && <span className="kr-land">{tj('Izoh: {0}', o.comment)}</span>}
                <div className="kr-acts">
                  {o.customer_phone && <a className="btn btn-soft btn-xs" href={'tel:' + o.customer_phone}><TIcon name="phone" size={14} sw={2} />{prettyPhone(o.customer_phone)}</a>}
                  {o.point ? <PointActs o={o} /> : <RouteLink lat={o.cust_lat} lng={o.cust_lng} region={o.region_id} district={o.district} mfy={o.mfy} address={o.address} />}
                </div>
              </div>
            </div></div>
            <NoAddress o={o} onDone={load} />
            <div className={'kr-money ' + (cash ? 'cash' : 'paid')}>
              <TIcon name={cash ? 'cash' : 'circle-check'} size={18} sw={2} />
              <span>{cash ? tj('Mijozdan naqd oling: {0}', <strong className="tabular">{fmt(o.total)}</strong>)
                : o.payment_method === 'TRANSFER' && !isPaid(o) ? tj('Kartaga o‘tkazma ({0}): chekini so‘rang, naqd olinmaydi', <span className="tabular">{fmt(o.total)}</span>)
                : tj('To‘langan ({0}) — pul olinmaydi', PAY_STATUS_LABEL[o.payment_status])}</span>
            </div>
            {o.courier_id ? (
              <div className="notice oc-call"><span>{tj('Kuryer: {0}', <strong>{o.courier_name || 'Kuryer'}</strong>)}</span>{o.courier_phone && <a className="btn btn-outline btn-sm" href={'tel:' + o.courier_phone}>{prettyPhone(o.courier_phone)}</a>}</div>
            ) : call ? (
              <><p className="oc-tip">Yangi mijoz: avval qo‘ng‘iroq qilib, buyurtmani so‘rang.</p>
                <button type="button" className="btn btn-primary kr-main" disabled={off} onClick={() => confirmCall(o)}>Gaplashdim, tasdiqlash</button></>
            ) : next ? (
              <button type="button" className="btn btn-primary kr-main" disabled={off} onClick={() => set(o, next[0])}>{tr(next[1])}</button>
            ) : (
              <><PaidMark o={o} onDone={load} /><div className="grid-2">
                <button type="button" className="btn btn-danger-soft" disabled={off} onClick={() => set(o, 'RAD_ETILDI', [tf('{0}: mijoz olmadimi? Buyurtma yopiladi, zaxira qaytmaydi, raqami “soxta” deb belgilanadi.', orderNo(o.id)), 'Ha, olmadi'])}>Mijoz olmadi</button>
                <button type="button" className="btn btn-primary" disabled={off} onClick={() => setHand(o)}>Yetkazildi</button>
              </div>{!isPaid(o) && <div className="oc-more"><button type="button" className="red" onClick={() => setFk(o)}>Soxta buyurtma</button></div>}</>
            )}
          </div>
        );
      })}
      <CodeModal o={hand} onClose={() => setHand(null)} onDone={(o) => { toast(orderNo(o.id) + ' → ' + tr(STATUS_LABEL.YETKAZILDI)); load(); window.dispatchEvent(new Event(ORDER_DONE)); }} />
      <FakeModal o={fk} onClose={() => setFk(null)} onDone={load} />
    </div>
  );
}
