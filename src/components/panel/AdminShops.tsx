'use client';

import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { removeImages } from '@/lib/upload';
import { fetchAll } from '@/lib/all';
import { agoLabel, expiryWhen, loginPhone, prettyPhone, svgFallback } from '@/lib/format';
import type { Profile, Store } from '@/lib/types';
import { Empty, Img, Loader } from '../ui';
import { TIcon } from '../Icons';
import { ApproveModal } from './AdminPanel';

type Row = Store & { owner: Pick<Profile, 'email' | 'full_name' | 'phone'> | null };
type Tab = 'soon' | 'on' | 'off';
const DAY = 864e5;
const leftMs = (s: Store) => (s.plan_paid_until ? new Date(s.plan_paid_until).getTime() - Date.now() : -Infinity);
const isSoon = (s: Store) => s.status === 'APPROVED' && leftMs(s) <= 3 * DAY;

/** Super Admin uchun oddiy ro'yxat: qaysi do'kon tarifi qachon tugaydi, eslatma yuborish va uzaytirish. Muddati yaqini tepada */
export function AdminShops() {
  const { toast, plans, ask } = useApp();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState<Record<string, string>>({}); // do'kon → oxirgi eslatma vaqti
  const [tab, setTab] = useState<Tab | null>(null);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [act, setAct] = useState<Row | null>(null);
  const [limit, setLimit] = useState(30);

  const load = useCallback(async () => {
    const { data, error } = await fetchAll<Store>((a, z) => supabase.from('stores').select('*, owner:profiles!stores_owner_id_fkey(email,full_name,phone)').neq('status', 'PENDING').order('plan_paid_until', { ascending: true, nullsFirst: true }).order('id').range(a, z));
    if (error) { setFailed(true); toast(errText(error), 'error'); return; }
    setFailed(false); setRows((data as Row[]) || []);
    const { data: ns } = await supabase.from('store_notices').select('store_id,created_at').order('created_at', { ascending: false }).limit(1000);
    const m: Record<string, string> = {};
    for (const n of (ns as { store_id: string; created_at: string }[]) || []) m[n.store_id] ??= n.created_at;
    setSent(m);
  }, [toast]);
  useEffect(() => { load(); }, [load]);

  const remind = async (s: Row) => {
    setBusy(s.id);
    const { data, error } = await supabase.rpc('admin_remind_store', { p_store: s.id });
    setBusy('');
    if (error) { toast(errText(error), 'error'); return; }
    setSent((m) => ({ ...m, [s.id]: new Date().toISOString() }));
    toast(Number(data) > 0 ? s.name + ' — eslatma paneliga va telefoniga yuborildi' : s.name + ' — eslatma paneliga yuborildi');
  };
  const setStatus = async (s: Row, status: 'APPROVED' | 'BLOCKED') => {
    if (!(await ask(status === 'BLOCKED' ? s.name + ' yopilsinmi? Mijozlarga ko‘rinmay qoladi.' : s.name + ' qayta ochilsinmi?', status === 'BLOCKED' ? 'Yopish' : 'Ochish'))) return;
    const { error } = await supabase.rpc('admin_set_store_status', { p_store: s.id, p_status: status, p_months: 0 });
    if (error) { toast(errText(error), 'error'); return; }
    toast(status === 'BLOCKED' ? s.name + ' yopildi' : s.name + ' ochildi'); load();
  };

  const wipe = async (s: Row) => {
    if (!(await ask(s.name + ' butunlay o‘chirilsinmi? Mahsulotlari, panellari va egasining hisobi o‘chadi. Buni qaytarib bo‘lmaydi. Egasining raqami bo‘shaydi — yangi do‘kon ochsa bo‘ladi.', 'Butunlay o‘chirish'))) return;
    setBusy(s.id);
    const { data: ps } = await supabase.from('products').select('image_url,extra_images').eq('store_id', s.id).limit(1000);
    const { error } = await supabase.rpc('admin_delete_store', { p_store: s.id });
    setBusy('');
    if (error) { toast(errText(error), 'error'); return; }
    removeImages([s.logo_url, s.banner_url, s.storefront_url, ...((ps as { image_url: string | null; extra_images: string[] | null }[]) || []).flatMap((p) => [p.image_url, ...(p.extra_images || [])])]);
    toast(s.name + ' o‘chirildi'); load();
  };

  if (!rows) return failed ? <div className="card col g-3" style={{ padding: 20, textAlign: 'center' }}><strong>Do‘konlar yuklanmadi</strong><button type="button" className="btn btn-primary" onClick={load}>Qayta urinish</button></div> : <Loader kind="list" />;
  const groups: Record<Tab, Row[]> = { soon: rows.filter(isSoon), on: rows.filter((s) => s.status === 'APPROVED'), off: rows.filter((s) => s.status === 'BLOCKED') };
  const cur: Tab = tab || (groups.soon.length ? 'soon' : 'on');
  const t = q.trim().toLowerCase(); const digits = t.replace(/\D/g, '');
  const list = groups[cur].filter((s) => !t || s.name.toLowerCase().includes(t) || (digits.length > 3 && (s.phone + (s.owner?.email || '')).includes(digits)));
  return (
    <div className="col g-3">
      <div className="row g-2 wrap" role="tablist" aria-label="Do‘konlar">
        {([['soon', 'Tugayapti'], ['on', 'Hammasi'], ['off', 'Yopilgan']] as const).map(([k, l]) => (
          <button key={k} type="button" role="tab" aria-selected={cur === k} className={'chip' + (cur === k ? ' active' : '')} onClick={() => { setTab(k); setLimit(30); }}>{l} <span className="chip-count tabular">{groups[k].length}</span></button>
        ))}
      </div>
      {rows.length > 5 && <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Do‘kon nomi yoki telefon" aria-label="Do‘kon qidirish" />}
      <p className="hint">Tarif tugashiga 1 kun qolganda va tugaganda egasiga eslatma o‘zi boradi. Xohlasangiz, istalgan payt o‘zingiz ham yuborasiz.</p>
      {!list.length ? <Empty>{t ? 'Topilmadi.' : cur === 'soon' ? '3 kun ichida tugaydigan tarif yo‘q.' : cur === 'on' ? 'Hali ochiq do‘kon yo‘q.' : 'Yopilgan do‘kon yo‘q.'}</Empty> : list.slice(0, limit).map((s) => {
        const left = leftMs(s); const over = left <= 0; const days = Math.ceil(left / DAY);
        const phone = (s.owner && loginPhone(s.owner)) || s.phone;
        return (
          <div key={s.id} className="card shop-row">
            <div className="shop-top">
              <Img small src={s.logo_url || s.banner_url} alt="" fallback={svgFallback(s.name)} className="app-logo" />
              <div className="shop-info">
                <strong>{s.name}</strong>
                <span>{s.owner?.full_name || 'Egasi'} • {plans.find((p) => p.id === s.plan_id)?.name || s.plan_id}</span>
              </div>
              <span className={'badge ' + (s.status === 'BLOCKED' || over ? 'badge-red' : left <= 3 * DAY ? 'badge-amber' : 'badge-green')}>{s.status === 'BLOCKED' ? 'Yopilgan' : !s.plan_paid_until ? 'To‘lanmagan' : over ? 'Tugagan' : days + ' kun qoldi'}</span>
            </div>
            <div className="shop-when">
              {s.plan_paid_until ? <>Tarif {over ? 'tugagan' : 'tugaydi'}: <strong>{expiryWhen(s.plan_paid_until)}</strong></> : 'Tarif to‘lanmagan'}
              {sent[s.id] && <span>Oxirgi eslatma: {agoLabel(sent[s.id])}</span>}
            </div>
            <div className="shop-acts">
              {s.status === 'APPROVED' && <button type="button" className="btn btn-primary" disabled={busy === s.id} onClick={() => remind(s)}><TIcon name="bell" size={17} sw={2} />{busy === s.id ? 'Yuborilmoqda...' : 'Eslatma yuborish'}</button>}
              {s.status === 'APPROVED' && <button type="button" className="btn btn-outline" onClick={() => setAct(s)}>To‘lov qildi — uzaytirish</button>}
              {s.status === 'BLOCKED' && <button type="button" className="btn btn-primary" onClick={() => setStatus(s, 'APPROVED')}>Qayta ochish</button>}
              {s.status === 'BLOCKED' && <button type="button" className="btn btn-danger-soft" disabled={busy === s.id} onClick={() => wipe(s)}><TIcon name="trash" size={17} sw={2} />{busy === s.id ? 'O‘chirilmoqda...' : 'Butunlay o‘chirish'}</button>}
              <a className="btn btn-outline" href={'tel:' + phone} aria-label={'Qo‘ng‘iroq: ' + prettyPhone(phone)}><TIcon name="phone" size={17} sw={2} />Qo‘ng‘iroq</a>
              {s.status === 'APPROVED' && <button type="button" className="btn btn-danger-soft" onClick={() => setStatus(s, 'BLOCKED')}>Yopish</button>}
            </div>
          </div>
        );
      })}
      {list.length > limit && <button type="button" className="btn btn-outline" onClick={() => setLimit((n) => n + 30)}>Yana ko‘rsatish</button>}
      {act && <ApproveModal s={act} onClose={() => setAct(null)} onDone={() => { setAct(null); load(); }} />}
    </div>
  );
}
