'use client';

import { tf, tj } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { errText, supabase } from '@/lib/supabase';
import { agoLabel, fmt, prettyPhone } from '@/lib/format';
import type { Store } from '@/lib/types';
import { storeLink } from '../Catalog';
import { TIcon } from '../Icons';
import { Empty, ErrorBox, Loader } from '../ui';

interface Lost { phone: string; name: string; orders: number; total: number; last_at: string; sent_at: string | null }
interface Promo { code: string; pct: number }

/** Mijozni qaytarish (064): ko'pdan beri olmaganlar. Xabar egasining o'z telefonidan SMS bo'lib ketadi, o'zi ko'rib yuboradi */
export function WinBack({ store }: { store: Store }) {
  const [days, setDays] = useState(14);
  const [list, setList] = useState<Lost[] | null>(null);
  const [err, setErr] = useState('');
  const [promos, setPromos] = useState<Promo[]>([]);
  const [code, setCode] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('store_lapsed', { p_days: days });
    if (error) setErr(errText(error)); else { setErr(''); setList((data as Lost[]) || []); }
  }, [days]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    supabase.from('promos').select('code,pct,expires_at,max_uses,used_count').eq('store_id', store.id).eq('active', true).order('created_at', { ascending: false }).limit(30).then(({ data }) => {
      setPromos(((data as (Promo & { expires_at: string | null; max_uses: number | null; used_count: number })[]) || []).filter((p) => (!p.expires_at || new Date(p.expires_at).getTime() > Date.now()) && (!p.max_uses || p.used_count < p.max_uses)));
    });
  }, [store.id]);
  const promo = promos.find((p) => p.code === code);
  // Xabar mijozga ketadi: panel tilidan qat'i nazar o'zbekcha
  const text = (c: Lost) => `Assalomu alaykum, ${c.name}! «${store.name}» sizni kutib qoldi.` + (promo ? ` ${promo.pct}% chegirma kodi: ${promo.code}.` : '') + ` Buyurtma: ${storeLink(store.slug)}`;
  const sent = (c: Lost) => { supabase.rpc('winback_sent', { p_phone: c.phone }).then(() => load()); };
  if (!list) return err ? <ErrorBox text={err} onRetry={load} /> : <Loader kind="list" />;
  return (
    <div className="col g-3">
      <div className="row g-2 wrap">{[14, 30, 60].map((n) => <button key={n} type="button" className={'chip' + (days === n ? ' active' : '')} aria-pressed={days === n} onClick={() => setDays(n)}>{tf('{0} kundan beri', n)}</button>)}</div>
      {list.length > 0 && (promos.length ? (
        <div><label className="field-label" htmlFor="wb-promo">Xabarga chegirma qo‘shish</label>
          <select id="wb-promo" className="input" value={code} onChange={(e) => setCode(e.target.value)}><option value="">Chegirmasiz</option>{promos.map((p) => <option key={p.code} value={p.code}>{p.code} — {p.pct}%</option>)}</select></div>
      ) : <p className="hint">Chegirma bilan yozmoqchi bo‘lsangiz, avval “Promokodlar”da kod yarating.</p>)}
      {!list.length ? <Empty>{tf('{0} kundan beri kelmagan mijoz yo‘q.', days)}</Empty> : (
        <div className="card cu-list">{list.map((c) => (
          <div key={c.phone} className="wb">
            <div className="cu-main"><strong className="truncate">{c.name}</strong><small className="tabular">{prettyPhone(c.phone)}</small><small>{tj('{0} ta zakaz • {1} • oxirgisi {2}', c.orders, fmt(Number(c.total)), agoLabel(c.last_at))}</small></div>
            {c.sent_at ? <span className="badge badge-green">Yozilgan</span> : <a className="btn btn-primary btn-sm" href={'sms:' + c.phone + '?&body=' + encodeURIComponent(text(c))} onClick={() => sent(c)}>SMS yozish</a>}
            <a className="cu-call" href={'tel:' + c.phone} aria-label={tf('{0}ga qo‘ng‘iroq qilish', c.name)}><TIcon name="phone" size={19} sw={2} /></a>
          </div>))}</div>
      )}
      <p className="hint">Bosganda telefoningizning SMS oynasi tayyor matn bilan ochiladi, o‘zingiz yuborasiz. SMS narxi sizning tarifingiz bo‘yicha. Bir odamga 30 kunda 1 marta yozing.</p>
    </div>
  );
}
