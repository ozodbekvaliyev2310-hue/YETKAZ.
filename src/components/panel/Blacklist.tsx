'use client';

import { fold } from '@/lib/search';
import { tf, tj } from '@/lib/i18n';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { dateTimeLabel, prettyPhone } from '@/lib/format';
import { Empty, ErrorBox, Loader } from '../ui';
import { TIcon } from '../Icons';

interface FlagRow { phone: string; name: string; marks: number; last_at: string; reason?: string | null; blocked: 'store' | 'all' | null; stores: string | null }

/** Qora ro'yxat. Do‘kon egasi — faqat o'z belgilari; all — hamma do‘konniki (Super Admin). Kim ko'rishini baza tekshiradi */
export function Blacklist({ all = false }: { all?: boolean }) {
  const { toast, ask } = useApp();
  const [list, setList] = useState<FlagRow[] | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [bad, setBad] = useState('');
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('blacklist', { p_all: all });
    if (error) { setBad(errText(error)); return; }
    setBad('');
    setList((data as FlagRow[]) || []);
  }, [all]);
  useEffect(() => { load(); }, [load]);

  const free = async (r: FlagRow) => {
    if (!(await ask(tf('{0} qora ro‘yxatdan chiqarilsinmi?{1}', prettyPhone(r.phone), (all ? ' Hamma do‘konning belgisi o‘chadi.' : ' Faqat sizning belgingiz o‘chadi.')), 'Chiqarish'))) return;
    setBusy(r.phone);
    const { error } = await supabase.rpc('unflag_phone', { p_phone: r.phone, p_all: all });
    setBusy('');
    if (error) { toast(errText(error), 'error'); return; }
    toast('Qora ro‘yxatdan chiqarildi');
    load();
  };

  if (!list) return bad ? <ErrorBox text={bad} onRetry={load} /> : <Loader kind="list" />;
  const t = q.trim().toLowerCase(), digits = t.replace(/\D/g, '');
  const rows = list.filter((r) => !t || fold(r.name).includes(fold(t)) || (digits.length > 2 && r.phone.includes(digits)));
  return (
    <div className="col g-3">
      {list.length > 5 && <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism yoki telefon" aria-label="Qora ro‘yxatdan qidirish" style={{ maxWidth: 240, height: 38 }} />}
      {!rows.length ? <Empty>{q ? 'Raqam topilmadi.' : 'Qora ro‘yxat bo‘sh.'}</Empty> : (
        <div className="card cu-list">
          {rows.map((r) => (
            <div key={r.phone} className="cu bl">
              <span className="cu-n tabular" title="Necha marta belgilangan">{r.marks}</span>
              <div className="cu-main">
                <strong className="truncate">{r.name || 'Ismsiz'}</strong>
                <small className="tabular nowrap">{prettyPhone(r.phone)}</small>
                <small>{tj('{0} marta • {1}', r.marks, dateTimeLabel(r.last_at))}</small>{r.reason && <small>{tj('Sabab: {0}', r.reason)}</small>}
                {r.stores && <small>{r.stores}</small>}
                <span className={'badge ' + (r.blocked ? 'badge-red' : 'badge-amber')} style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                  {r.blocked === 'all' ? 'Hamma do‘konda bloklangan' : r.blocked === 'store' ? (all ? 'Bitta do‘konda bloklangan' : 'Shu do‘konda bloklangan') : 'Bloklanmagan'}
                </span>
              </div>
              <button type="button" className="btn btn-soft btn-sm" disabled={busy === r.phone} onClick={() => free(r)}>Chiqarish</button>
              <a className="cu-call" href={'tel:' + r.phone} aria-label={tf('{0}ga qo‘ng‘iroq qilish', r.name)}><TIcon name="phone" size={19} sw={2} /></a>
            </div>
          ))}
        </div>
      )}
      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{tj('Bitta do‘kon 2 marta belgilasa, raqam shu do‘konda bloklanadi. 2 ta har xil do‘kon belgilasa — hamma do‘konda.{0}', all ? '' : ' Bu yerda faqat sizning belgilaringiz ko‘rinadi.')}</span>
    </div>
  );
}
