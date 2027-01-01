'use client';

import { TIcon } from '@/components/Icons';
import { tj } from '@/lib/i18n';
import Link from 'next/link';
import { OrderThumbs } from '@/components/OrderItems';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { PhoneInput } from '@/components/PhoneInput';
import { supabase, errText } from '@/lib/supabase';
import { orderNo, PAY_LABEL, trackState, dateTimeLabel, fmt, isFinalStatus, normalizePhone } from '@/lib/format';
import type { Order } from '@/lib/types';
import { ORDER_ALL } from '@/lib/order-cols';
import { withPhones } from '@/lib/order-phones';
import { Empty, ErrorBox, Loader } from '@/components/ui';
import { fromTrack } from '@/components/Tracking';
import { ReorderButton } from '@/components/Reorder';

type Filter = 'all' | 'active' | 'done' | 'cancel';

export default function OrdersPage() {
  const { ready, session, savedOrders, guest, toast } = useApp();
  const router = useRouter();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [phone, setPhone] = useState('');
  const [num, setNum] = useState('');
  const [finding, setFinding] = useState(false);

  useEffect(() => { setPhone((v) => v || guest.phone || '+998 '); }, [guest]);

  const [loadErr, setLoadErr] = useState<string | null>(null);
  const seen = useRef(new Map<string, Order>()); // kuzatish kaliti bo'yicha oxirgi kelgani: tugagan zakaz qayta so'ralmaydi, uzilganda ro'yxatdan yo'qolmaydi
  const load = useCallback(async () => {
    const map = new Map<number, Order>();
    let fail: unknown = null;
    // 1) Hisobdagi buyurtmalar (ro'yxatdan o'tgan bo'lsa)
    if (session) {
      const { data, error } = await supabase.from('orders').select(ORDER_ALL).eq('customer_id', session.user.id)
        .order('created_at', { ascending: false }).limit(50);
      if (error) fail = error;
      const list = await withPhones((data as unknown as Order[] | null) || []);
      if (list.length) { // kalitlar alohida beriladi: xodimga chiqmaydi (081)
        const t = await supabase.rpc('my_order_tokens', { p_ids: list.map((o) => o.id) });
        if (t.error) fail = t.error;
        const key = new Map(((t.data as { id: number; token: string }[] | null) || []).map((x) => [Number(x.id), x.token]));
        list.forEach((o) => { const k = key.get(o.id); if (k) map.set(o.id, { ...o, tracking_token: k }); });
      }
    }
    // 2) Shu qurilmadan berilgan buyurtmalar (havola orqali)
    if (fail) seen.current.forEach((o) => { if (o.customer_id === session?.user.id) map.set(o.id, o); });
    const rest = savedOrders.filter((s) => !map.has(s.id)).slice(0, 20).filter((s) => {
      const old = seen.current.get(s.token);
      if (!old || !isFinalStatus(old.status)) return true;
      map.set(old.id, old); return false;
    });
    const results = await Promise.all(rest.map((s) => supabase.rpc('track_order', { p_token: s.token })));
    results.forEach((r, i) => {
      const old = r.error ? seen.current.get(rest[i].token) : undefined;
      if (r.error) fail = r.error;
      const o = fromTrack(r.data)?.order || old;
      if (o) map.set(o.id, o);
    });
    // hech narsa kelmagan va xato bo'lsa — "buyurtma yo'q" deb aldamaymiz
    if (fail && map.size === 0) { setLoadErr(errText(fail)); return; }
    setLoadErr(null);
    map.forEach((o) => { if (o.tracking_token) seen.current.set(o.tracking_token, o); });
    setOrders(Array.from(map.values()).sort((a, b) => b.created_at.localeCompare(a.created_at)));
  }, [session, savedOrders]);

  useEffect(() => { if (ready) load(); }, [ready, load]);
  // Holat o'zi yangilanadi: faol buyurtma bo'lsa har 20 soniyada, sahifaga qaytganda — darhol
  const going = !!orders?.some((o) => !isFinalStatus(o.status));
  useEffect(() => {
    if (!ready) return;
    const again = () => { if (!document.hidden) load(); };
    document.addEventListener('visibilitychange', again);
    const t = going ? setInterval(again, 20000) : undefined;
    return () => { document.removeEventListener('visibilitychange', again); clearInterval(t); };
  }, [ready, load, going]);

  const find = async (e: React.FormEvent) => {
    e.preventDefault();
    const ph = normalizePhone(phone);
    const id = Number(num.replace(/[^\d]/g, ''));
    if (!ph) { toast('Raqamni to‘liq yozing: +998 70 888 88 88', 'error'); return; }
    if (!id) { toast('Buyurtma raqamini kiriting', 'error'); return; }
    setFinding(true);
    const { data, error } = await supabase.rpc('find_order', { p_phone: ph, p_order_id: id });
    setFinding(false);
    if (error) { toast(errText(error), 'error'); return; }
    if (!data) { toast('Bunday raqam va telefon bilan buyurtma topilmadi', 'error'); return; }
    router.push('/track/?t=' + data);
  };

  const list = (orders || []).filter((o) => {
    if (filter === 'active') return !isFinalStatus(o.status);
    if (filter === 'done') return o.status === 'YETKAZILDI';
    if (filter === 'cancel') return o.status === 'BEKOR' || o.status === 'RAD_ETILDI';
    return true;
  });

  return (
    <div className="col g-5 slim">
      <h1 style={{ fontSize: 24, fontWeight: 800 }}>Buyurtmalarim</h1>

      {orders === null ? (loadErr ? <ErrorBox text={loadErr} onRetry={() => { setLoadErr(null); load(); }} /> : <Loader kind="list" />) : (
        <>
          {orders.length > 0 && (
            <div className="row g-2 wrap">
              {([['all', 'Barchasi'], ['active', 'Faol'], ['done', 'Yetkazildi'], ['cancel', 'Bekor qilingan']] as [Filter, string][]).map(([k, l]) => (
                <button key={k} type="button" className={'chip' + (filter === k ? ' active' : '')} onClick={() => setFilter(k)}>{l}</button>
              ))}
            </div>
          )}
          {!list.length && (orders.length ? <Empty>Bu bo‘limda buyurtma yo‘q.</Empty> : (
            <div className="card nada">
              <span className="empty-hero-ic"><TIcon name="receipt" size={32} sw={1.7} /></span>
              <h2>Hali buyurtma yo‘q</h2>
              <p>Buyurtma bersangiz, holati va kuryer qayerdaligi shu yerda ko‘rinadi.</p>
              <Link href="/" className="btn btn-primary">Do‘konlarni ko‘rish</Link>
            </div>
          ))}
          <div className="col g-3">
            {list.map((o) => (
              <article key={o.id} className="card ord">
              <Link href={'/track/?t=' + o.tracking_token} className="col g-2">
                <div className="between wrap">
                  <div>
                    <strong style={{ fontSize: 16 }}>{orderNo(o.id)} — {o.store_name}</strong>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{dateTimeLabel(o.created_at)} • {PAY_LABEL[o.payment_method]}</div>
                  </div>
                  <span className={'badge ' + (o.status === 'BEKOR' || o.status === 'RAD_ETILDI' ? 'badge-red' : 'badge-green')}>{trackState(o.status, o.courier_name, o.pickup, o.reject_reason, !!o.ready_at, o.need_call).title}</span>
                </div>
                <div className="ord-what"><OrderThumbs items={o.order_items} /><span>{(o.order_items || []).map((i) => i.name + ' × ' + i.qty).join(', ')}</span></div>
                <div className="between">
                  <strong className="tabular">{fmt(o.total)}</strong>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--green-hover)' }}>{isFinalStatus(o.status) ? 'Batafsil →' : 'Kuzatish →'}</span>
                </div>
              </Link>
              {isFinalStatus(o.status) && <ReorderButton o={o} className="btn btn-soft ord-again" />}
              </article>
            ))}
          </div>
        </>
      )}

      <details className="card ord-find">
      <summary>Boshqa buyurtmani raqami bilan topish</summary>
      <form className="col g-3" onSubmit={find}>
        <div className="grid-3" style={{ gap: 10 }}>
          <PhoneInput id="fo-phone" label="Telefon raqami" value={phone} onChange={setPhone} />
          <input className="input" value={num} onChange={(e) => setNum(e.target.value)} placeholder="Buyurtma raqami, masalan 100001" inputMode="numeric" />
          <button type="submit" className="btn btn-primary" disabled={finding}>{finding ? 'Qidirilmoqda...' : 'Topish'}</button>
        </div>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Buyurtma bergan telefon raqamingiz va buyurtma raqamini kiriting.</span>
      </form>
      </details>
    </div>
  );
}
