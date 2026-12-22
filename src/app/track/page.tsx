'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { isFinalStatus, siteUrl } from '@/lib/format';
import type { Order } from '@/lib/types';
import { Empty, ErrorBox, Loader } from '@/components/ui';
import { TelegramReminders } from '@/components/panel/TelegramReminders';
import { RateModal, TrackingCard, fromTrack, type CourierLoc } from '@/components/Tracking';

function TrackInner() {
  const params = useSearchParams();
  const token = params.get('t') || '';
  const { toast, saveOrder, savedOrders, ask, profile } = useApp();
  const [order, setOrder] = useState<Order | null | undefined>(undefined);
  const [courier, setCourier] = useState<CourierLoc | null>(null);
  const [rate, setRate] = useState(false);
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

  // Holat va kuryer joylashuvi har 10 soniyada yangilanadi
  const final = order ? isFinalStatus(order.status) : true;
  useEffect(() => {
    if (final) return;
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [final, load]);

  if (order === undefined && loadErr) return <ErrorBox text={loadErr} onRetry={() => { setLoadErr(null); load(); }} />;
  if (order === undefined) return <Loader />;
  if (order === null) {
    return <Empty>Buyurtma topilmadi. Havolani tekshiring yoki <Link href="/orders/" style={{ color: 'var(--green)', fontWeight: 700 }}>telefon raqami orqali qidiring</Link>.</Empty>;
  }

  const link = siteUrl() + '/track/?t=' + token;

  return (
    <div className="col g-4">
      <div className="between wrap">
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>Buyurtma #{order.id}</h1>
        <div className="row g-2">
          <button type="button" className="btn btn-soft btn-sm" onClick={() => navigator.clipboard?.writeText(link).then(() => toast('Kuzatish havolasi nusxalandi')).catch(() => toast('Nusxalab bo‘lmadi', 'error'))}>Havolani nusxalash</button>
          <Link href="/orders/" className="btn btn-outline btn-sm">Barcha buyurtmalar</Link>
        </div>
      </div>
      <div className="notice green">Bu sahifa havolasini saqlab qo‘ying — u orqali buyurtmani istalgan vaqtda kuzatasiz. Shuningdek, telefon raqamingiz va buyurtma raqami (#{order.id}) orqali ham topasiz.</div>
      {profile?.role === 'customer' && !isFinalStatus(order.status) && <TelegramReminders hideWhenLinked kind="customer" />}
      <TrackingCard
        o={order}
        courierLoc={courier}
        onCancel={async () => {
          if (!(await ask('#' + order.id + ' buyurtmani bekor qilasizmi?', 'Bekor qilish'))) return;
          const { error } = await supabase.rpc('cancel_order_by_token', { p_token: token });
          if (error) toast(errText(error), 'error'); else { toast('Buyurtma bekor qilindi', 'info'); load(); }
        }}
        onRate={() => setRate(true)}
      />
      <RateModal open={rate} title={'#' + order.id + ' — baholash'} onClose={() => setRate(false)} onSubmit={async (r, c) => {
        const { error } = await supabase.rpc('rate_order_by_token', { p_token: token, p_rating: r, p_comment: c });
        if (error) toast(errText(error), 'error'); else { toast('Rahmat! Bahoyingiz saqlandi'); setRate(false); load(); }
      }} />
    </div>
  );
}

export default function TrackPage() {
  return <Suspense fallback={<Loader />}><TrackInner /></Suspense>;
}
