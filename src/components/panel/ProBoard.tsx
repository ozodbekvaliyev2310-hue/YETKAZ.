'use client';

import { useCallback, useEffect, useState } from 'react';
import { supabase, errText } from '@/lib/supabase';
import { dateLabel, fmt, orderNo } from '@/lib/format';
import { ErrorBox, Loader } from '../ui';
import { TIcon } from '../Icons';

interface Pro {
  days: { day: string; revenue: number; orders: number }[];
  top: { name: string; qty: number; sum: number }[];
  reviews: { id: number; rating: number; comment: string | null; name: string; at: string }[];
}
const WD = ['Ya', 'Du', 'Se', 'Ch', 'Pa', 'Ju', 'Sh'];

/** PRO: 7 kunlik tushum, 1–7 kunlik top mahsulotlar, mijoz izohlari. Faqat do'kon egasi (server tekshiradi) */
export function ProBoard() {
  const [n, setN] = useState(7);
  const [d, setD] = useState<Pro | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('store_pro', { p_days: n });
    if (error) setErr(errText(error)); else { setErr(''); setD(data as Pro); }
  }, [n]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 60000); return () => clearInterval(t); }, [load]);
  if (!d) return err ? <ErrorBox text={err} onRetry={load} /> : <Loader kind="list" />;
  const max = Math.max(1, ...d.days.map((x) => x.revenue));
  const sum = d.days.reduce((a, x) => a + x.revenue, 0), cnt = d.days.reduce((a, x) => a + x.orders, 0);
  return (
    <div className="col g-3">
      <section className="card pro-box">
        <div className="pro-head"><h2>7 kunlik tushum</h2><strong className="tabular">{fmt(sum)}</strong></div>
        <span className="hint">{cnt} ta yetkazilgan buyurtma</span>
        <ul className="pro-days">
          {d.days.map((x, i) => (
            <li key={x.day}>
              <span>{i === d.days.length - 1 ? 'Bugun' : WD[new Date(x.day + 'T12:00:00Z').getUTCDay()] + ', ' + Number(x.day.slice(8))}</span>
              <i aria-hidden="true"><b style={{ width: (x.revenue / max) * 100 + '%' }} /></i>
              <strong className="tabular">{x.revenue ? fmt(x.revenue) : '—'}</strong>
            </li>
          ))}
        </ul>
      </section>
      <section className="card pro-box">
        <div className="pro-head"><h2>Ko‘p sotilganlar</h2>
          <select className="select" value={n} onChange={(e) => setN(Number(e.target.value))} aria-label="Necha kunlik">{[1, 2, 3, 4, 5, 6, 7].map((k) => <option key={k} value={k}>{k === 1 ? 'Bugun' : k + ' kun'}</option>)}</select>
        </div>
        {!d.top.length ? <p className="hint">Bu kunlarda yetkazilgan buyurtma yo‘q.</p> : (
          <ol className="pro-top">{d.top.map((t, i) => <li key={t.name}><em>{i + 1}</em><span>{t.name}</span><b className="tabular">{t.qty} ta</b><small className="tabular">{fmt(t.sum)}</small></li>)}</ol>
        )}
      </section>
      <section className="card pro-box">
        <div className="pro-head"><h2>Mijoz izohlari</h2></div>
        {!d.reviews.length ? <p className="hint">Hali baho yo‘q. Mijoz buyurtma yetkazilgach baho va izoh qoldiradi.</p> : (
          <ul className="pro-rev">{d.reviews.map((r) => (
            <li key={r.id}><div><span className="pro-stars" aria-label={r.rating + ' baho'}><TIcon name="star" size={15} sw={2.2} />{r.rating}</span><strong>{r.name}</strong><small>{orderNo(r.id)} • {dateLabel(r.at)}</small></div>{r.comment && <p>{r.comment}</p>}</li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
