'use client';

import { useCallback, useEffect, useState } from 'react';
import { tf, tj, tr } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { dateTimeLabel, orderNo, prettyPhone, statusOf } from '@/lib/format';
import type { Order, OrderStatus, Store } from '@/lib/types';
import { Empty, ErrorBox, Loader } from '../ui';
import { OrderItems } from '../OrderItems';
import { ORDER_DONE } from '../OrderBell';

const LIVE: OrderStatus[] = ['YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR'];
const WAIT: Partial<Record<OrderStatus, string>> = { YANGI: 'Kuryer qabul qilishi kutilmoqda', TASDIQLANDI: 'Tayyorlang, kuryer olib ketadi', TAYYORLANMOQDA: 'Tayyorlang, kuryer olib ketadi', TAYYOR: 'Kuryer olib ketadi' };

/**
 * Sotuvchining “Zakaz” bo'limi (067): nima tayyorlash kerakligini ko'radi, xolos. Qabul qilish va yetkazish kuryerda.
 * Faqat mijoz o'zi olib ketadigan zakazda tugma bor: unga kuryer kelmaydi.
 */
export function KitchenBoard({ store }: { store: Store }) {
  const { toast, ask } = useApp();
  const [list, setList] = useState<Order[] | null>(null);
  const [call, setCall] = useState<number[]>([]);
  const [bad, setBad] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('orders').select('*, order_items(*)').eq('store_id', store.id).in('status', LIVE).order('created_at').limit(50);
    if (error) { setBad(errText(error)); return; }
    const l = (data as Order[]) || [];
    if (l.some((o) => o.pickup && o.status === 'YANGI')) { const r = await supabase.rpc('store_need_calls', { p_store: store.id }); if (r.data) setCall((r.data as (number | string)[]).map(Number)); }
    setBad(''); setList(l);
  }, [store.id]);
  useEffect(() => {
    let on = false, n = 0;
    load();
    const ch = supabase.channel('oshxona-' + store.id).on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `store_id=eq.${store.id}` }, () => load()).subscribe((s) => { on = s === 'SUBSCRIBED'; });
    const t = setInterval(() => { if (document.hidden) return; if (!on || ++n % 3 === 0) load(); }, 20000);
    const back = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', back);
    return () => { supabase.removeChannel(ch); clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [store.id, load]);
  const act = async (o: Order, s: OrderStatus, q?: [string, string]) => {
    if (q && !(await ask(q[0], q[1]))) return;
    setBusy(o.id);
    const { error } = s === 'TASDIQLANDI' && call.includes(o.id) ? await supabase.rpc('confirm_call', { p_order_id: o.id }) : await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: s, p_reason: s === 'RAD_ETILDI' && o.status !== 'TAYYOR' ? 'Do‘kon qabul qila olmadi' : null });
    setBusy(null);
    if (error) toast(errText(error), 'error'); else { setList((l) => l && (['YETKAZILDI', 'RAD_ETILDI'].includes(s) ? l.filter((x) => x.id !== o.id) : l.map((x) => (x.id === o.id ? { ...x, status: s } : x)))); toast(orderNo(o.id) + ' → ' + tr(statusOf(o, s))); }
    load(); window.dispatchEvent(new Event(ORDER_DONE));
  };
  if (!list) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  if (!list.length) return <Empty>Hozir tayyorlanadigan zakaz yo‘q. Kelsa, shu yerda chiqadi va telefon jiringlaydi.</Empty>;
  return (
    <div className="col g-3">
      <p className="hint">Zakazni kuryer qabul qiladi va yetkazadi. Siz tayyorlab turasiz.</p>
      {list.map((o) => (
        <article key={o.id} className={'card oc kb' + (o.status === 'YANGI' ? ' new' : '')} style={busy === o.id ? { opacity: 0.6 } : undefined}>
          <header className="oc-head"><div><strong>{orderNo(o.id)}</strong><span>{tj('Buyurtma vaqti: {0}', dateTimeLabel(o.created_at))}</span></div><span className="badge badge-green">{statusOf(o)}</span></header>
          <OrderItems items={o.order_items} prices={false} />
          {o.comment && <div className="notice">{tj('Izoh: {0}', <strong>{o.comment}</strong>)}</div>}
          {!o.pickup ? <p className="oc-tip">{o.courier_id ? 'Kuryer qabul qildi. Tayyorlang, u olib ketadi' : WAIT[o.status]}</p> : <>
            <p className="oc-tip">{tj('Mijoz o‘zi olib ketadi: {0}, {1}', o.customer_name, <a className="tabular" href={'tel:' + o.customer_phone}>{prettyPhone(o.customer_phone)}</a>)}</p>
            <div className="oc-main">
              {o.status === 'YANGI' && <button type="button" className="btn btn-primary" disabled={busy === o.id} onClick={() => act(o, 'TASDIQLANDI')}>{call.includes(o.id) ? 'Gaplashdim, tasdiqlash' : 'Qabul qilish'}</button>}
              {o.status === 'TASDIQLANDI' && <button type="button" className="btn btn-primary" disabled={busy === o.id} onClick={() => act(o, 'TAYYORLANMOQDA')}>Tayyorlashni boshlash</button>}
              {o.status === 'TAYYORLANMOQDA' && <button type="button" className="btn btn-primary" disabled={busy === o.id} onClick={() => act(o, 'TAYYOR')}>Tayyor — mijozga xabar</button>}
              {o.status === 'TAYYOR' && <button type="button" className="btn btn-primary" disabled={busy === o.id} onClick={() => act(o, 'YETKAZILDI')}>Mijoz olib ketdi</button>}
            </div>
            <div className="oc-more">{o.status === 'TAYYOR'
              ? <button type="button" className="red" disabled={busy === o.id} onClick={() => act(o, 'RAD_ETILDI', [tf('{0}: mijoz kelmadimi? Buyurtma yopiladi, zaxira qaytmaydi.', orderNo(o.id)), 'Ha, kelmadi'])}>Kelmadi</button>
              : <button type="button" className="red" disabled={busy === o.id} onClick={() => act(o, 'RAD_ETILDI', [tf('{0} rad etilsinmi?', orderNo(o.id)), 'Rad etish'])}>Rad etish</button>}</div>
          </>}
        </article>
      ))}
    </div>
  );
}
