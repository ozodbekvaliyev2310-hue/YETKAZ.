'use client';

import { tf, tj, tr } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { supabase, errText } from '@/lib/supabase';
import { dateLabel, fmt, orderNo } from '@/lib/format';
import { ErrorBox, Loader } from '../ui';
import { TIcon } from '../Icons';

interface Pro { days: { day: string; revenue: number; orders: number }[]; total: number; orders: number; wait?: number }
const WD = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];

/** PRO: oxirgi 7 kun tushumi, har kun alohida va jami. Faqat do'kon egasi; 7 kundan eskisini baza ham bermaydi */
export function ProBoard() {
  const [d, setD] = useState<Pro | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('store_pro', { p_days: 7 });
    if (error) setErr(errText(error)); else { setErr(''); setD(data as Pro); }
  }, []);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 60000); return () => clearInterval(t); }, [load]);
  if (!d) return err ? <ErrorBox text={err} onRetry={load} /> : <Loader kind="list" />;
  const max = Math.max(1, ...d.days.map((x) => x.revenue));
  return (
    <section className="card pro-box">
      <div className="pro-head"><h2>Tushum: oxirgi 7 kun</h2></div>
      <ul className="pro-days">
        {d.days.map((x, i) => (
          <li key={x.day}>
            <span>{i === d.days.length - 1 ? 'Bugun' : tr(WD[new Date(x.day + 'T12:00:00Z').getUTCDay()]) + ', ' + Number(x.day.slice(8))}</span>
            <i aria-hidden="true"><b style={{ width: (x.revenue / max) * 100 + '%' }} /></i>
            <strong className="tabular">{x.revenue ? fmt(x.revenue) : '—'}</strong>
          </li>
        ))}
      </ul>
      <div className="pro-sum"><span>Jami 7 kun</span><strong className="tabular">{fmt(Number(d.total))}</strong></div>
      {!!Number(d.wait) && <div className="notice">{tj('Shundan {0} karta o‘tkazmasi: hali tushgani tasdiqlanmagan. Zakazlarda “Pul tushdi”ni bosing.', <strong className="tabular">{fmt(Number(d.wait))}</strong>)}</div>}
      <span className="hint">{tj('{0} ta tugagan buyurtma. Mahsulotlar puli, yetkazish puli qo‘shilmagan.', d.orders)}</span>
    </section>
  );
}

/** Egasi panelining tepasida bugungi savdo (069). Bosilsa Tushum ochiladi */
export function TodayBox({ onOpen }: { onOpen: () => void }) {
  const [d, setD] = useState<Pro | null>(null);
  useEffect(() => {
    const f = () => { if (!document.hidden) supabase.rpc('store_pro', { p_days: 7 }).then(({ data, error }) => { if (!error) setD(data as Pro); }); };
    f(); const t = setInterval(f, 60000); document.addEventListener('visibilitychange', f);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, []);
  const now = d?.days[d.days.length - 1], was = d?.days[d.days.length - 2];
  if (!now) return null;
  return (
    <button type="button" className="card day-box" onClick={onOpen}>
      <span className="wide"><span>Bugungi savdo</span><strong className="tabular">{fmt(now.revenue)}</strong><span className="tabular">{tf('{0} ta zakaz', now.orders)}{was ? ' • ' + tf('kecha {0}', fmt(was.revenue)) : ''}</span></span>
      <TIcon name="chevron-right" size={20} sw={2.2} />
    </button>
  );
}

/** "YETKAZGO sizga nima berdi" (055): shu oydagi haqiqiy raqamlar, taxmin yo'q */
export function ProMonth() {
  const [d, setD] = useState<{ orders: number; revenue: number; customers: number } | null>(null);
  useEffect(() => {
    const f = () => { if (!document.hidden) supabase.rpc('store_month').then(({ data, error }) => { if (!error) setD(data as { orders: number; revenue: number; customers: number }); }); };
    f(); const t = setInterval(f, 60000); return () => clearInterval(t);
  }, []);
  if (!d) return null; // pastdagi 7 kunlik karta xatoni o'zi aytadi
  return (
    <section className="card pro-box">
      <div className="pro-head"><h2>YETKAZGO shu oy sizga nima berdi</h2></div>
      <div className="pm-row">
        <div><strong className="tabular">{d.orders}</strong><span>zakaz</span></div>
        <div className="wide"><strong className="tabular">{fmt(Number(d.revenue))}</strong><span>tushum</span></div>
        <div><strong className="tabular">{d.customers}</strong><span>yangi mijoz</span></div>
      </div>
      <span className="hint">{d.orders ? 'Faqat tugagan zakazlar. Tushumga yetkazish puli qo‘shilmagan.' : 'Birinchi zakaz tugagach, raqamlar shu yerda chiqadi.'}</span>
    </section>
  );
}

interface Review { id: number; rating: number; comment: string | null; name: string; at: string }
/** Admin → Mijozlar: oxirgi 30 ta baho va izoh */
export function Reviews() {
  const [list, setList] = useState<Review[] | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('store_reviews');
    if (error) setErr(errText(error)); else { setErr(''); setList((data as Review[]) || []); }
  }, []);
  useEffect(() => { load(); }, [load]);
  if (!list) return err ? <ErrorBox text={err} onRetry={load} /> : null;
  return (
    <section className="card pro-box">
      <div className="pro-head"><h2>Mijoz izohlari</h2></div>
      {!list.length ? <p className="hint">Hali baho yo‘q. Mijoz buyurtma yetkazilgach baho va izoh qoldiradi.</p> : (
        <ul className="pro-rev">{list.map((r) => (
          <li key={r.id}><div><span className="pro-stars" aria-label={tf('{0} baho', r.rating)}><TIcon name="star" size={15} sw={2.2} />{r.rating}</span><strong>{r.name}</strong><small>{orderNo(r.id)} • {dateLabel(r.at)}</small></div>{r.comment && <p>{r.comment}</p>}</li>
        ))}</ul>
      )}
    </section>
  );
}
