'use client';

import { tf, tj, tr } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { orderNo, PAY_LABEL, STATUS_LABEL, statusOf, dateTimeLabel, fmt, prettyPhone } from '@/lib/format';
import type { Order, OrderStatus, Store } from '@/lib/types';
import { Empty, ErrorBox, Loader } from '../ui';
import { TIcon } from '../Icons';
import { OrderItems } from '../OrderItems';
import { RouteLink } from '../RouteLink';

/**
 * Sotuvchi panelidagi "Yetkazish" (057): tayyor va yo'ldagi zakazlar, mijoz joyi, olinadigan pul.
 * Kuryer bo'lmasa sotuvchi o'zi yetkazadi; kuryer olgan bo'lsa kimda ekani va telefoni ko'rinadi. Holatlarni baza tekshiradi (set_order_status).
 */
export function DeliveryBoard({ store }: { store: Store }) {
  const { toast, ask } = useApp();
  const [list, setList] = useState<Order[] | null>(null);
  const [bad, setBad] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('orders').select('*, order_items(*)').eq('store_id', store.id).eq('pickup', false).in('status', ['TAYYOR', 'ON_THE_WAY']).order('created_at').limit(50);
    if (error) { setBad(errText(error)); return; }
    setBad(''); setList((data as Order[]) || []);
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
    load();
  };

  if (!list) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  if (!list.length) return <Empty>Yetkaziladigan zakaz yo‘q. Zakazni “Tayyor” qilsangiz, shu yerda chiqadi.</Empty>;
  return (
    <div className="col g-3 dl-board">
      {list.map((o) => {
        const cash = o.payment_method === 'CASH' && o.payment_status !== 'PAID', off = busy === o.id;
        return (
          <div key={o.id} className="card kr-card">
            <div className="between g-2"><strong className="kr-id">{orderNo(o.id)}</strong><span className="badge badge-green">{statusOf(o)}</span></div>
            <span className="kr-meta">{dateTimeLabel(o.created_at)}</span>
            <OrderItems items={o.order_items} compact prices={false} />
            <div className="kr-route"><div className="kr-stop">
              <span className="kr-dot to"><TIcon name="home" size={16} sw={2} /></span>
              <div className="kr-body">
                <strong>{o.customer_name}</strong>
                <span>{[o.district, o.mfy, o.address].filter(Boolean).join(', ')}</span>
                {o.landmark && <span className="kr-land">{tj('Mo‘ljal: {0}', o.landmark)}</span>}
                {o.comment && <span className="kr-land">{tj('Izoh: {0}', o.comment)}</span>}
                <div className="kr-acts">
                  <a className="btn btn-soft btn-xs" href={'tel:' + o.customer_phone}><TIcon name="phone" size={14} sw={2} />{prettyPhone(o.customer_phone)}</a>
                  <RouteLink lat={o.cust_lat} lng={o.cust_lng} region={o.region_id} district={o.district} mfy={o.mfy} address={o.address} />
                </div>
              </div>
            </div></div>
            <div className={'kr-money ' + (cash ? 'cash' : 'paid')}>
              <TIcon name={cash ? 'cash' : 'circle-check'} size={18} sw={2} />
              <span>{cash ? tj('Mijozdan naqd oling: {0}', <strong className="tabular">{fmt(o.total)}</strong>)
                : o.payment_method === 'TRANSFER' && o.payment_status !== 'PAID' ? tj('Kartaga o‘tkazma ({0}): chekini so‘rang, naqd olinmaydi', <span className="tabular">{fmt(o.total)}</span>)
                : tj('To‘langan ({0}) — pul olinmaydi', PAY_LABEL[o.payment_method])}</span>
            </div>
            {o.courier_id ? (
              <div className="notice oc-call"><span>{tj('Kuryer: {0}', <strong>{o.courier_name || 'Kuryer'}</strong>)}</span>{o.courier_phone && <a className="btn btn-outline btn-sm" href={'tel:' + o.courier_phone}>{prettyPhone(o.courier_phone)}</a>}</div>
            ) : o.status === 'TAYYOR' ? (
              <button type="button" className="btn btn-primary kr-main" disabled={off} onClick={() => set(o, 'ON_THE_WAY')}>O‘zim yetkazaman — yo‘lga chiqdim</button>
            ) : (
              <div className="grid-2">
                <button type="button" className="btn btn-danger-soft" disabled={off} onClick={() => set(o, 'RAD_ETILDI', [tf('{0}: mijoz olmadimi? Buyurtma yopiladi, zaxira qaytmaydi.', orderNo(o.id)), 'Ha, olmadi'])}>Mijoz olmadi</button>
                <button type="button" className="btn btn-primary" disabled={off} onClick={() => set(o, 'YETKAZILDI', [tf('{0} mijozga yetkazildimi?', orderNo(o.id)), 'Ha, yetkazildi'])}>Yetkazildi</button>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
