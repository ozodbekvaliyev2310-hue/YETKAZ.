'use client';

import { useCallback, useEffect, useState } from 'react';
import { tf, tj, tr } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { dateTimeLabel, dueAt, orderNo, prettyPhone, statusOf, tashkentHHMM } from '@/lib/format';
import type { Order, OrderStatus, Store } from '@/lib/types';
import { Empty, ErrorBox, Loader } from '../ui';
import { NoAddress } from '../NoAddress';
import { OrderItems } from '../OrderItems';
import { ORDER_DONE } from '../OrderBell';
import { nowMs } from '@/lib/clock';
import { CodeModal } from './CodeModal';
import { PaidMark } from './PaidMark';
import { ORDER_ALL } from '@/lib/order-cols';
import { withPhones } from '@/lib/order-phones';

const LIVE: OrderStatus[] = ['YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA'];
const WAIT: Partial<Record<OrderStatus, string>> = { YANGI: 'Kuryer qabul qilishi kutilmoqda', TASDIQLANDI: 'Tayyorlang, kuryer olib ketadi', TAYYORLANMOQDA: 'Tayyorlang, kuryer olib ketadi' };

/**
 * Sotuvchining “Zakaz” bo'limi (067): nima tayyorlash kerakligini ko'radi, xolos. Qabul qilish va yetkazish kuryerda.
 * Yangi raqam: qo'ng'iroq qilib tasdiqlaydi, shungacha tayyorlanmaydi (081). Mijoz o'zi olib ketadigan zakazni sotuvchi topshiradi: kod bilan.
 */
export function KitchenBoard({ store }: { store: Store }) {
  const { toast, ask } = useApp();
  const [list, setList] = useState<Order[] | null>(null);
  const [call, setCall] = useState<number[]>([]);
  const [owed, setOwed] = useState<Order[]>([]); // olib ketilgan, puli belgilanmagan
  const [hand, setHand] = useState<Order | null>(null);
  const [bad, setBad] = useState('');
  const [busy, setBusy] = useState<number | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('orders').select(ORDER_ALL).eq('store_id', store.id).in('status', LIVE).order('created_at').limit(50);
    if (error) { setBad(errText(error)); return; }
    const l = await withPhones((data as unknown as Order[]) || []);
    const p = await supabase.from('orders').select(ORDER_ALL).eq('store_id', store.id).eq('pickup', true).eq('status', 'YETKAZILDI').eq('payment_status', 'TOLANMADI').gt('status_at', new Date(nowMs() - 7 * 864e5).toISOString()).order('created_at').limit(20);
    if (!p.error) setOwed(((p.data as unknown as Order[]) || []).filter((o) => !(o.payment_method === 'TRANSFER' && o.transfer_at && !o.transfer_no_at)));
    if (l.some((o) => o.status === 'YANGI')) { const r = await supabase.rpc('store_need_calls', { p_store: store.id }); if (r.data) setCall((r.data as (number | string)[]).map(Number)); }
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
    const { error } = s === 'TASDIQLANDI' && call.includes(o.id) ? await supabase.rpc('store_confirm', { p_order_id: o.id }) : await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: s, p_reason: s === 'RAD_ETILDI' && !o.ready_at ? 'Do‘kon qabul qila olmadi' : null });
    setBusy(null);
    if (error) toast(errText(error), 'error'); else { setList((l) => l && (['YETKAZILDI', 'RAD_ETILDI'].includes(s) ? l.filter((x) => x.id !== o.id) : l.map((x) => (x.id === o.id ? { ...x, status: s } : x)))); toast(orderNo(o.id) + ' → ' + tr(statusOf(o, s))); }
    load(); window.dispatchEvent(new Event(ORDER_DONE));
  };
  const ready = async (o: Order) => {
    setBusy(o.id);
    const { error } = await supabase.rpc('order_ready', { p_order_id: o.id });
    setBusy(null);
    if (error) toast(errText(error), 'error'); else toast(orderNo(o.id) + ' → ' + tr('Tayyor'));
    load();
  };
  const paid = owed.map((o) => <div key={'t' + o.id} className="card col g-2" style={{ padding: 14 }}><div className="between g-2"><strong className="kr-id">{orderNo(o.id)}</strong><span className="badge badge-green">{statusOf(o)}</span></div><PaidMark o={o} onDone={load} /></div>);
  if (!list) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  if (!list.length) return owed.length ? <div className="col g-3">{paid}</div> : <Empty>Hozir tayyorlanadigan zakaz yo‘q. Kelsa, shu yerda chiqadi va telefon jiringlaydi.</Empty>;
  return (
    <div className="col g-3">
      <p className="hint">Zakazni kuryer qabul qiladi va yetkazadi. Siz tayyorlab turasiz.</p>
      {paid}
      {list.map((o) => (
        <article key={o.id} className={'card oc kb' + (o.status === 'YANGI' ? ' new' : '')} style={busy === o.id ? { opacity: 0.6 } : undefined}>
          <header className="oc-head"><div><strong>{orderNo(o.id)}</strong><span>{tj('Buyurtma vaqti: {0}', dateTimeLabel(o.created_at))}</span></div><span className="badge badge-green">{call.includes(o.id) ? 'Tasdiq kutilmoqda' : statusOf(o)}</span></header>
          <OrderItems items={o.order_items} prices={false} />
          {['TASDIQLANDI', 'TAYYORLANMOQDA'].includes(o.status) && !o.ready_at && dueAt(o) && <p className="oc-tip">{tf('Tayyor bo‘lishi kerak: {0}', tashkentHHMM(dueAt(o) as Date))}</p>}
          {o.comment && <div className="notice">{tj('Izoh: {0}', <strong>{o.comment}</strong>)}</div>}
          <NoAddress o={o} onDone={load} />
          {!o.pickup && call.includes(o.id) ? <>
            <p className="oc-tip">{tj(o.no_address ? 'Mijozga qo‘ng‘iroq qiling: {0}, {1}' : 'Yangi raqam. Qo‘ng‘iroq qilib tasdiqlang, shundan keyin tayyorlang: {0}, {1}', o.customer_name, <a className="tabular" href={'tel:' + (o.customer_phone || '')}>{prettyPhone(o.customer_phone || '')}</a>)}</p>
            <div className="oc-main"><button type="button" className="btn btn-primary" disabled={busy === o.id} onClick={() => act(o, 'TASDIQLANDI')}>Gaplashdim, tasdiqlash</button></div>
          </> : !o.pickup ? <p className="oc-tip">{o.go_at && o.status !== 'KURYERDA' ? tf('Kuryer do‘konga yo‘lga chiqdi: {0}, {1}', o.courier_name || '', tashkentHHMM(new Date(o.go_at))) : o.courier_id ? 'Kuryer qabul qildi. Tayyorlang, u olib ketadi' : WAIT[o.status]}</p> : <>
            <p className="oc-tip">{tj('Mijoz o‘zi olib ketadi: {0}, {1}', o.customer_name, <a className="tabular" href={'tel:' + (o.customer_phone || '')}>{prettyPhone(o.customer_phone || '')}</a>)}</p>
            <div className="oc-main">
              {o.status === 'YANGI' && <button type="button" className="btn btn-primary" disabled={busy === o.id} onClick={() => act(o, 'TASDIQLANDI')}>{call.includes(o.id) ? 'Gaplashdim, tasdiqlash' : 'Qabul qilish'}</button>}
              {o.status === 'TASDIQLANDI' && <button type="button" className="btn btn-primary" disabled={busy === o.id} onClick={() => act(o, 'TAYYORLANMOQDA')}>Tayyorlashni boshlash</button>}
              {o.status === 'TAYYORLANMOQDA' && !o.ready_at && <button type="button" className="btn btn-primary" disabled={busy === o.id} onClick={() => ready(o)}>Tayyor — mijozga xabar</button>}
              {o.ready_at && <button type="button" className="btn btn-primary" disabled={busy === o.id} onClick={() => setHand(o)}>Mijoz olib ketdi</button>}
            </div>
            {o.ready_at && <PaidMark o={o} onDone={load} />}
            <div className="oc-more">{o.ready_at
              ? <button type="button" className="red" disabled={busy === o.id} onClick={() => act(o, 'RAD_ETILDI', [tf('{0}: mijoz kelmadimi? Buyurtma yopiladi, zaxira qaytmaydi, raqami “soxta” deb belgilanadi.', orderNo(o.id)), 'Ha, kelmadi'])}>Kelmadi</button>
              : <button type="button" className="red" disabled={busy === o.id} onClick={() => act(o, 'RAD_ETILDI', [tf('{0} rad etilsinmi?', orderNo(o.id)), 'Rad etish'])}>Rad etish</button>}</div>
          </>}
        </article>
      ))}
      <CodeModal o={hand} onClose={() => setHand(null)} onDone={(o) => { setList((l) => l && l.filter((x) => x.id !== o.id)); toast(orderNo(o.id) + ' → ' + tr('Olib ketildi')); load(); window.dispatchEvent(new Event(ORDER_DONE)); }} />
    </div>
  );
}
