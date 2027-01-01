'use client';

import { tj } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { CHECK_TIME, PLATFORM_CARD, SUPPORT_TG, SUPPORT_TG_URL, appCode, cardGroups, dateTimeLabel, fmt, tashkentDate } from '@/lib/format';
import { copyText } from '@/lib/copy';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { removeDoc, uploadDoc } from '@/lib/upload';
import { MoneyInput } from './MoneyInput';
import { TIcon } from './Icons';

/** 081: egasi yuborgan chek. Karta raqami bazada to'liq saqlanmaydi: boshi, oxiri va solishtirish uchun izi */
export interface PlanPayment { id: number; store_id: string | null; store_name: string; plan_id: string | null; amount: number; paid_at: string; card_mask: string; check_path: string | null; state: 'YANGI' | 'TASDIQLANDI' | 'RAD_ETILDI' | 'ALMASHDI'; months: number | null; created_at: string; decided_at: string | null; decided_name: string | null; note: string | null }
export const PAYMENT_COLS = 'id,store_id,store_name,plan_id,amount,paid_at,card_mask,check_path,state,months,created_at,decided_at,decided_name,note';
const hhmm = (d: Date) => new Date(d.getTime() + 5 * 36e5).toISOString().slice(11, 16);

/**
 * Do‘kon ochish (tarif) to'lovi: karta raqami, summa va chek. Egasi chek rasmini, summani, vaqtini va qaysi kartadan to'laganini shu yerda yuboradi (081),
 * admin uchalasini chek bilan solishtirib tasdiqlaydi.
 */
export function PlatformPay({ amount, was, planName, app, renew = false, compact = false }: {
  amount: number | null; was?: number; planName?: string; storeName?: string; app?: { id: string; app_no?: number | null }; phone?: string; renew?: boolean; compact?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const { toast, profile } = useApp();
  const [last, setLast] = useState<PlanPayment | null>(null);
  const [again, setAgain] = useState(false);
  const [sum, setSum] = useState<number | null>(amount);
  const [day, setDay] = useState(tashkentDate());
  const [time, setTime] = useState(hhmm(new Date()));
  const [card, setCard] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [pic, setPic] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setSum(amount); }, [amount]);
  useEffect(() => { if (!file) { setPic(''); return; } const u = URL.createObjectURL(file); setPic(u); return () => URL.revokeObjectURL(u); }, [file]);
  const id = app?.id;
  const load = useCallback(async () => {
    if (!id || document.hidden) return;
    const { data, error } = await supabase.from('plan_payments').select(PAYMENT_COLS).eq('store_id', id).order('id', { ascending: false }).limit(1).maybeSingle();
    if (!error) setLast((data as unknown as PlanPayment) || null);
  }, [id]);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load]);
  const copy = async () => {
    if (await copyText(PLATFORM_CARD.number)) { setCopied(true); setTimeout(() => setCopied(false), 1800); } else toast('Nusxalab bo‘lmadi', 'error');
  };
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    if (!file) { setErr('Chek rasmini yuklang'); return; }
    if (!sum || sum < 1000) { setErr('O‘tkazgan summangizni yozing'); return; }
    const at = new Date(`${day}T${time || '00:00'}:00+05:00`);
    if (!day || !time || Number.isNaN(at.getTime())) { setErr('To‘lov vaqtini chekdagidek yozing'); return; }
    if (card.replace(/\D/g, '').length !== 16) { setErr('Karta raqami 16 ta raqam bo‘lsin'); return; }
    if (!profile) return;
    setBusy(true);
    try {
      const path = await uploadDoc(profile.id, file, 'chek-');
      const { error } = await supabase.rpc('plan_pay_send', { p_amount: sum, p_at: at.toISOString(), p_card: card, p_check: path });
      if (error) { removeDoc(path); setErr(errText(error)); } else { toast('Chek yuborildi. Admin tekshirib tasdiqlaydi'); setAgain(false); setFile(null); setCard(''); load(); }
    } catch (x) { setErr(errText(x)); }
    setBusy(false);
  };
  const waiting = last?.state === 'YANGI' && !again;
  return (
    <div className={'pp-card' + (compact ? ' compact' : '')}>
      <div className="between g-2 wrap">
        <span className="pp-title"><TIcon name="credit-card" size={18} sw={2} />{renew ? 'Tarifni uzaytirish' : 'Tarif to‘lovi'}</span>
        <strong className="pp-amount tabular">{was ? <s className="was">{fmt(was)}</s> : null}{amount !== null ? fmt(amount) : 'Kelishilgan summa'}</strong>
      </div>
      {(planName || app) && <div className="pp-plan between g-2 wrap"><span>{planName}</span>{app && <span className="pp-app">{tj('Ariza raqami {0}', <b className="app-code">{appCode(app)}</b>)}</span>}</div>}
      <div className="pp-num-row">
        <div className="col" style={{ minWidth: 0 }}>
          <strong className="pp-num tabular">{cardGroups(PLATFORM_CARD.number)}</strong>
          <span className="pp-holder">{PLATFORM_CARD.holder}</span>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={copy}>{copied ? 'Nusxalandi ✓' : 'Nusxalash'}</button>
      </div>
      <ol className="pp-steps">
        <li>{tj('Shu kartaga {0} o‘tkazing (Click, Payme yoki bank ilovasi orqali).', amount !== null ? <strong className="tabular">{fmt(amount)}</strong> : 'kelishilgan summani')}</li>
        <li>Chek rasmini, summani, vaqtini va qaysi kartadan to‘laganingizni pastda yuboring.</li>
        <li>{renew ? 'To‘lov tasdiqlangan zahoti tarif muddati uzayadi.' : 'Tasdiqlangach panel o‘zi ochiladi. Mahsulot joylaysiz, buyurtmani kuryer qabul qiladi.'}</li>
      </ol>
      {last?.state === 'RAD_ETILDI' && !again && <div className="notice red" role="alert">{tj('Oxirgi chek tasdiqlanmadi. Sabab: {0}. Qayta yuboring.', <strong>{last.note}</strong>)}</div>}
      {waiting && last ? (
        <div className="notice green col g-2" role="status">
          <strong>Chek yuborildi, admin tekshiryapti</strong>
          <span>{CHECK_TIME}</span>
          <span>{tj('{0} • {1} • {2}', <b className="tabular">{fmt(last.amount)}</b>, dateTimeLabel(last.paid_at), <span className="tabular">{last.card_mask}</span>)}</span>
          <button type="button" className="auth-link" onClick={() => setAgain(true)}>Xato yozdim, qayta yuborish</button>
        </div>
      ) : app && profile ? (
        <form className="col g-3" onSubmit={send} noValidate>
          <div><span className="field-label">Chek rasmi</span>
            {pic && <img src={pic} alt="Chek" className="pp-check" />}
            <label className="btn btn-outline" style={{ width: '100%' }}><TIcon name="receipt" size={18} sw={2} />{file ? 'Boshqa rasm tanlash' : 'Chek rasmini tanlash'}<input id="pp-file" type="file" accept="image/*" hidden onChange={(e) => { const x = e.target.files?.[0]; e.target.value = ''; if (x) { setFile(x); setErr(''); } }} /></label></div>
          <div><label className="field-label" htmlFor="pp-sum">O‘tkazgan summangiz</label><MoneyInput id="pp-sum" label="O‘tkazgan summangiz" value={sum} onChange={(v) => { setSum(v); setErr(''); }} /></div>
          <div className="grid-2 pf-2">
            <div><label className="field-label" htmlFor="pp-day">To‘lov kuni</label><input id="pp-day" type="date" className="input" value={day} max={tashkentDate()} onChange={(e) => setDay(e.target.value)} /></div>
            <div><label className="field-label" htmlFor="pp-time">Vaqti (chekdagidek)</label><input id="pp-time" type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} /></div>
          </div>
          <div><label className="field-label" htmlFor="pp-card">Qaysi kartadan to‘ladingiz</label><input id="pp-card" className="input tabular" inputMode="numeric" autoComplete="off" maxLength={19} placeholder="0000 0000 0000 0000" value={card} onChange={(e) => { setCard(cardGroups(e.target.value.replace(/\D/g, '').slice(0, 16))); setErr(''); }} />
            <p className="hint">Solishtirish uchun. Saytda faqat boshi va oxirgi 4 raqami saqlanadi.</p></div>
          {err && <div className="notice red" role="alert">{err}</div>}
          <button type="submit" className="btn btn-primary btn-lg" disabled={busy}>{busy ? 'Yuborilmoqda...' : 'Chekni yuborish'}</button>
        </form>
      ) : null}
      <span className="hint">{tj('Savol bo‘lsa: {0}', <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="warn-link">{SUPPORT_TG}</a>)}</span>
    </div>
  );
}
