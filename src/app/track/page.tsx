'use client';

import { tf, tj } from '@/lib/i18n';
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { armSound } from '@/lib/sound';
import { useDeadEnd } from '@/lib/resume';
import { copyText } from '@/lib/copy';
import { orderNo, isFinalStatus, siteUrl, trackState } from '@/lib/format';
import type { Order } from '@/lib/types';
import { Empty, ErrorBox, Loader } from '@/components/ui';
import { LoyaltyNote, useLoyalty } from '@/components/Loyalty';
import { OrderAlerts } from '@/components/OrderAlerts';
import { notifyState, showNotify } from '@/lib/notify';
import { TelegramReminders } from '@/components/panel/TelegramReminders';
import { Thanks } from '@/components/Thanks';
import { RateCard, RateModal, TrackingCard, fromTrack, type CourierLoc } from '@/components/Tracking';

function TrackInner() {
  const params = useSearchParams();
  const token = params.get('t') || '';
  const { toast, saveOrder, savedOrders, ask, profile, chime } = useApp();
  const [order, setOrder] = useState<Order | null | undefined>(undefined);
  const [courier, setCourier] = useState<CourierLoc | null>(null);
  const [rate, setRate] = useState(0); // 0 — yopiq, 1–5 — bosilgan yulduz
  const savedOnce = useRef(false);

  const [loadErr, setLoadErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    if (!/^[0-9a-f-]{36}$/i.test(token)) { setOrder(null); return; }
    const { data, error } = await supabase.rpc('track_order', { p_token: token });
    // birinchi yuklashda xato — ekranda "Qayta urinish"; keyingi yangilashlarda jim (eski holat ko'rinib turadi)
    if (error) { setLoadErr(errText(error)); return; }
    setLoadErr(null);
    const r = fromTrack(data);
    setOrder(r ? r.order : null);
    setCourier(r ? r.courier : null);
    if (r && !savedOnce.current) {
      savedOnce.current = true;
      if (!savedOrders.some((s) => s.token === token)) saveOrder({ id: r.order.id, token });
    }
  }, [token, toast, saveOrder, savedOrders]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (params.get('paid')) toast('To‘lov natijasi tekshirilmoqda...', 'info'); }, [params, toast]);

  // Holat o'zgarsa — mijoz darhol biladi (sahifa ochiq turganda)
  const lastStatus = useRef<string | null>(null);
  useEffect(() => {
    if (!order) return;
    if (lastStatus.current && lastStatus.current !== order.status) { const s = trackState(order.status, order.courier_name, order.pickup, order.reject_reason); chime(order.status === 'YETKAZILDI' || (order.pickup && order.status === 'TAYYOR') ? 'ok' : 'soft'); toast(s.title + (s.sub ? ' — ' + s.sub : ''), 'info'); if (document.hidden) showNotify(s.title, s.sub || order.store_name, '/track/?t=' + token); }
    lastStatus.current = order.status;
  }, [order, toast, token, chime]);
  useEffect(() => { armSound(); }, []);

  // Holat qabul qilinguncha 6, keyin 12 soniyada (trafik kam), sahifaga qaytilganda esa darhol yangilanadi
  const final = order ? isFinalStatus(order.status) : true;
  const early = order?.status === 'YANGI' || order?.status === 'AWAITING_PAYMENT';
  useEffect(() => {
    if (final) return;
    const t = setInterval(() => { if (!document.hidden || notifyState() === 'granted') load(); }, early ? 6000 : 12000);
    const back = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', back);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', back); };
  }, [final, early, load]);

  // bonus sanog'i: shu do'konda bonus yoqilgan bo'lsa baza javob beradi, bo'lmasa null
  const loyalty = useLoyalty(order && order.status === 'YETKAZILDI' ? { id: order.store_id, loyalty_every: 1 } : null);
  useDeadEnd(order === null);
  if (order === undefined && loadErr) return <ErrorBox text={loadErr} onRetry={() => { setLoadErr(null); load(); }} />;
  if (order === undefined) return <Loader />;
  if (order === null) {
    return <Empty>{tj('Buyurtma topilmadi. Havolani tekshiring yoki {0}.', <Link href="/orders/" style={{ color: 'var(--green-text)', fontWeight: 700 }}>telefon raqami orqali qidiring</Link>)}</Empty>;
  }

  const link = siteUrl() + '/track/?t=' + token;

  return (
    <div className="col g-4">
      {params.get('yangi') && order.status === 'YANGI' && <Thanks no={orderNo(order.id)} store={order.store_name} />}
      <div className="between wrap">
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>{tj('Buyurtma {0}', orderNo(order.id))}</h1>
      </div>
      {order.status === 'YETKAZILDI' && !order.rating && <RateCard store={order.store_name} onPick={setRate} />}
      <TrackingCard
        o={order}
        courierLoc={courier}
        onCancel={async () => {
          if (!(await ask(tf('{0} buyurtmani bekor qilasizmi?', orderNo(order.id)), 'Bekor qilish'))) return;
          const { error } = await supabase.rpc('cancel_order_by_token', { p_token: token });
          if (error) toast(errText(error), 'error'); else { toast('Buyurtma bekor qilindi', 'info'); load(); }
        }}
        onChange={load}
      />
      {!isFinalStatus(order.status) && <OrderAlerts token={token} pickup={order.pickup} />}
      {order.status === 'YETKAZILDI' && <LoyaltyNote info={loyalty} />}
      {profile?.role === 'customer' && !isFinalStatus(order.status) && <TelegramReminders hideWhenLinked kind="customer" />}
      <div className="row g-2 wrap" style={{ justifyContent: 'center' }}>
        <button type="button" className="btn btn-soft btn-sm" onClick={async () => { const ok = await copyText(link); toast(ok ? 'Kuzatish havolasi nusxalandi' : 'Nusxalab bo‘lmadi', ok ? 'success' : 'error'); }}>Havolani nusxalash</button>
        <Link href="/orders/" className="btn btn-outline btn-sm">Barcha buyurtmalar</Link>
      </div>
      <p style={{ fontSize: 12.5, color: 'var(--muted)', textAlign: 'center' }}>{tj('Sahifa o‘zi yangilanadi. Keyin “Buyurtmalar”dan yoki telefon va {0} raqami bilan topasiz.', orderNo(order.id))}</p>
      <RateModal open={rate > 0} start={rate || 5} title={tf('{0} — baholash', orderNo(order.id))} onClose={() => setRate(0)} onSubmit={async (r, c) => {
        const { error } = await supabase.rpc('rate_order_by_token', { p_token: token, p_rating: r, p_comment: c });
        if (error) toast(errText(error), 'error'); else { toast('Rahmat! Bahongiz saqlandi'); setRate(0); load(); }
      }} />
    </div>
  );
}

export default function TrackPage() {
  return <Suspense fallback={<Loader />}><TrackInner /></Suspense>;
}
