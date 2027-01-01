'use client';

import { useCallback, useEffect, useState } from 'react';
import { tf, tj } from '@/lib/i18n';
import { useApp } from '@/lib/app';
import { cardGroups, dateTimeLabel, fmt, tashkentDate } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import { docSignedUrl } from '@/lib/upload';
import { MoneyInput } from '../MoneyInput';
import { PAYMENT_COLS, type PlanPayment } from '../PlatformPay';
import { Loader } from '../ui';

/** To'lov ma'lumoti: egasi yuborgan chek (id) yoki admin o'zi yozgan uch qiymat */
export type PayProof = { id: number } | { amount: number; at: string; card: string };

/**
 * Tarif to'lovini tekshirish (081): chek rasmi, summa, vaqt va karta raqami. Admin uchalasini chek va bankiga solishtirmaguncha tasdiqlash tugmasi yonmaydi.
 * Chek saytda bo'lmasa (Telegramda yubordi), uchalasini admin chekdan o'zi yozadi.
 */
export function PayCheck({ store, must, onProof, onReject }: { store: string; must: number | null; onProof: (p: PayProof | null) => void; onReject: () => void }) {
  const { toast } = useApp();
  const [row, setRow] = useState<PlanPayment | null | undefined>(undefined);
  const [past, setPast] = useState<PlanPayment[]>([]);
  const [url, setUrl] = useState('');
  const [ok, setOk] = useState<[boolean, boolean, boolean]>([false, false, false]);
  const [sum, setSum] = useState<number | null>(null);
  const [day, setDay] = useState(tashkentDate());
  const [time, setTime] = useState('');
  const [card, setCard] = useState('');
  const [no, setNo] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.from('plan_payments').select(PAYMENT_COLS).eq('store_id', store).order('id', { ascending: false }).limit(20);
    if (error) { toast(errText(error), 'error'); return; }
    const l = (data as unknown as PlanPayment[]) || [], now = l.find((x) => x.state === 'YANGI') || null;
    setRow(now); setPast(l.filter((x) => x.state === 'TASDIQLANDI' || x.state === 'RAD_ETILDI'));
    if (now?.check_path) docSignedUrl(now.check_path).then((u) => setUrl(u || ''));
  }, [store, toast]);
  useEffect(() => { load(); }, [load]);
  const all = ok.every(Boolean), low = (a: number | null | undefined) => must !== null && !!a && a < must; // 082: summa kam bo'lsa server ham ochmaydi
  const gap = (a: number) => tf(low(a) ? 'Tarif narxi {0}. Summa kam: tasdiqlanmaydi, chekni rad eting' : 'Tarif narxi {0}. Farq qilyapti', fmt(must ?? 0));
  useEffect(() => {
    if (row === undefined) return;
    if (row) { onProof(all && !low(row.amount) ? { id: row.id } : null); return; }
    const at = new Date(`${day}T${time}:00+05:00`), c = card.replace(/\D/g, '');
    onProof(sum && sum >= 1000 && !low(sum) && time && !Number.isNaN(at.getTime()) && c.length === 16 ? { amount: sum, at: at.toISOString(), card: c } : null);
  }, [row, all, sum, day, time, card, must]); // eslint-disable-line react-hooks/exhaustive-deps
  const reject = async () => {
    if (!row || (no || '').trim().length < 3) { toast('Sababini yozing', 'error'); return; }
    const { error } = await supabase.rpc('admin_reject_pay', { p_payment: row.id, p_reason: (no || '').trim() });
    if (error) { toast(errText(error), 'error'); return; }
    toast('Chek rad etildi, egasiga xabar ketdi', 'info'); onReject();
  };
  if (row === undefined) return <Loader kind="inline" />;
  const tick = (i: 0 | 1 | 2, label: string, value: React.ReactNode, warn?: string) => (
    <label className="check-row" style={{ alignItems: 'flex-start' }}><input type="checkbox" checked={ok[i]} onChange={(e) => setOk((x) => { const y: [boolean, boolean, boolean] = [...x]; y[i] = e.target.checked; return y; })} style={{ marginTop: 3 }} />
      <span>{label}: <strong className="tabular">{value}</strong>{warn && <small style={{ display: 'block', color: 'var(--red)' }}>{warn}</small>}</span></label>
  );
  return (
    <div className="col g-3 pay-check">
      {row ? <>
        <strong>Uchalasini chek bilan solishtiring va belgilang</strong>
        {url ? <a href={url} target="_blank" rel="noopener noreferrer"><img src={url} alt="Chek" className="pp-check" /></a> : row.check_path ? <Loader kind="inline" /> : null}
        {tick(0, 'Summa', fmt(row.amount), must !== null && row.amount !== must ? gap(row.amount) : undefined)}
        {tick(1, 'Vaqt', dateTimeLabel(row.paid_at))}
        {tick(2, 'Karta raqami', row.card_mask)}
        {no === null ? <button type="button" className="auth-link" onClick={() => setNo('')}>Chek to‘g‘ri kelmadi, rad etish</button>
          : <div className="col g-2"><input className="input" value={no} maxLength={200} autoFocus placeholder="Sabab (masalan: summa to‘g‘ri kelmadi)" aria-label="Sabab" onChange={(e) => setNo(e.target.value)} /><button type="button" className="btn btn-danger-soft" onClick={reject}>Chekni rad etish</button></div>}
      </> : <>
        <div className="notice">Egasi saytda chek yubormagan. Chekni Telegramda olgan bo‘lsangiz, undagi uch ma’lumotni o‘zingiz yozing.</div>
        <div><label className="field-label" htmlFor="pc-sum">Summa</label><MoneyInput id="pc-sum" label="Summa" value={sum} onChange={setSum} />{must !== null && sum !== null && sum !== must && <small style={{ color: 'var(--red)' }}>{gap(sum)}</small>}</div>
        <div className="grid-2 pf-2">
          <div><label className="field-label" htmlFor="pc-day">Kuni</label><input id="pc-day" type="date" className="input" value={day} max={tashkentDate()} onChange={(e) => setDay(e.target.value)} /></div>
          <div><label className="field-label" htmlFor="pc-time">Vaqti</label><input id="pc-time" type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></div>
        </div>
        <div><label className="field-label" htmlFor="pc-card">Qaysi kartadan to‘langan</label><input id="pc-card" className="input tabular" inputMode="numeric" autoComplete="off" maxLength={19} placeholder="0000 0000 0000 0000" value={card} onChange={(e) => setCard(cardGroups(e.target.value.replace(/\D/g, '').slice(0, 16)))} /></div>
      </>}
      {past.length > 0 && <details className="oc-det"><summary>Oldingi to‘lovlar</summary>
        {past.map((p) => <p key={p.id} className="hint">{tj('{0} • {1} • {2}: {3}', <b className="tabular">{fmt(p.amount)}</b>, p.card_mask, p.state === 'TASDIQLANDI' ? 'tasdiqladi' : 'rad etdi', <b>{p.decided_name || 'Admin'}</b>)}, {p.decided_at ? dateTimeLabel(p.decided_at) : ''}{p.note ? ' • ' + p.note : ''}</p>)}
      </details>}
    </div>
  );
}
