'use client';

import { nowMs } from '@/lib/clock';
import { fold } from '@/lib/search';
import { tf, tj, tr } from '@/lib/i18n';
import { Fragment, useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { wipeStore } from '@/lib/wipe';
import { fetchAll } from '@/lib/all';
import { agoLabel, expiryWhen, fmt, planDue, trialWaits, loginPhone, prettyPhone, svgFallback } from '@/lib/format';
import type { Profile, Store } from '@/lib/types';
import { Empty, Img, Loader } from '../ui';
import { TIcon } from '../Icons';
import { ApproveModal, newChecks } from './AdminPanel';
import { GeoModal } from './GeoModal';
import { ShopSetup } from './ShopSetup';

type Row = Store & { owner: Pick<Profile, 'email' | 'full_name' | 'phone'> | null };
const DAY = 864e5;
const leftMs = (s: Store) => (s.plan_paid_until ? new Date(s.plan_paid_until).getTime() - nowMs() : -Infinity);
/** 054: to'xtatilgan yoki tarifi tugagan do'kon muzlagan — mijozga ko'rinmaydi, panellari ochilmaydi */
const isFrozen = (s: Store) => s.status === 'BLOCKED' || leftMs(s) <= 0;

/** Super Admin uchun bitta ro'yxat: ishlayotganlar tepada (muddati yaqini birinchi), muzlaganlar pastda */
export function AdminShops() {
  const { toast, plans, ask, profile } = useApp();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState<Record<string, string>>({}); // do'kon → oxirgi eslatma vaqti
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [act, setAct] = useState<Row | null>(null);
  const [setup, setSetup] = useState<Row | null>(null);
  const [geo, setGeo] = useState<Row | null>(null);
  const [limit, setLimit] = useState(30);
  const [cheks, setCheks] = useState<Record<string, number>>({});

  const load = useCallback(async () => {
    const { data, error } = await fetchAll<Store>((a, z) => supabase.rpc('stores_full').select('*, owner:profiles!stores_owner_id_fkey(email,full_name,phone)').neq('status', 'PENDING').order('plan_paid_until', { ascending: true, nullsFirst: true }).order('id').range(a, z));
    if (error) { setFailed(true); toast(errText(error), 'error'); return; }
    setFailed(false); setRows((data as Row[]) || []); newChecks().then(setCheks);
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
    toast(Number(data) > 0 ? tf('{0} — eslatma paneliga va telefoniga yuborildi', s.name) : tf('{0} — eslatma paneliga yuborildi', s.name));
  };
  const setStatus = async (s: Row, status: 'APPROVED' | 'BLOCKED') => {
    if (!(await ask(status === 'BLOCKED' ? tf('{0} muzlatilsinmi? Mijozlarga ko‘rinmaydi, panellari ham ochilmaydi. Ma’lumotlari saqlanadi.', s.name) : tf('{0} muzdan ochilsinmi?', s.name), status === 'BLOCKED' ? 'Muzlatish' : 'Ochish'))) return;
    const { error } = await supabase.rpc('admin_set_store_status', { p_store: s.id, p_status: status, p_months: 0 });
    if (error) { toast(errText(error), 'error'); return; }
    toast(status === 'BLOCKED' ? tf('{0} muzlatildi', s.name) : tf('{0} ochildi', s.name)); load();
  };

  const wipe = async (s: Row) => {
    const mine = s.owner_id === profile?.id; // o'z do'koni: hisobi qoladi
    if (!(await ask(mine ? tf('{0} butunlay o‘chirilsinmi? Mahsulotlari, zakazlari tarixi va panellari o‘chadi, sizning hisobingiz qoladi. Buni qaytarib bo‘lmaydi.', s.name) : tf('{0} butunlay o‘chirilsinmi? Mahsulotlari, zakazlari tarixi, panellari va egasining hisobi o‘chadi. Buni qaytarib bo‘lmaydi. Egasining raqami bo‘shaydi — yangi do‘kon ochsa bo‘ladi.', s.name), 'Butunlay o‘chirish'))) return;
    setBusy(s.id);
    const error = await wipeStore(s);
    setBusy('');
    if (error) { toast(errText(error), 'error'); return; }
    toast(tf('{0} o‘chirildi', s.name)); load();
  };

  if (!rows) return failed ? <div className="card col g-3" style={{ padding: 20, textAlign: 'center' }}><strong>Do‘konlar yuklanmadi</strong><button type="button" className="btn btn-primary" onClick={load}>Qayta urinish</button></div> : <Loader kind="list" />;
  const t = q.trim().toLowerCase(); const digits = t.replace(/\D/g, '');
  const found = rows.filter((s) => !t || fold(s.name).includes(fold(t)) || (digits.length > 3 && (s.phone + (s.owner?.email || '')).includes(digits)));
  const live = found.filter((s) => !isFrozen(s)), cold = found.filter(isFrozen);
  const list = [...live, ...cold];
  return (
    <div className="col g-3">
      {rows.length > 5 && <input className="input" type="search" value={q} onChange={(e) => { setQ(e.target.value); setLimit(30); }} placeholder="Do‘kon nomi yoki telefon" aria-label="Do‘kon qidirish" />}
      <h2 className="rs-menu">{tj('Ishlayotgan {0}', <span className="tabular">{live.length}</span>)}</h2>
      {!live.length && <Empty>{t ? 'Topilmadi.' : 'Hali ochiq do‘kon yo‘q.'}</Empty>}
      {list.slice(0, limit).map((s, i) => {
        const left = leftMs(s); const over = left <= 0; const days = Math.ceil(left / DAY);
        const phone = (s.owner && loginPhone(s.owner)) || s.phone;
        const ice = isFrozen(s);
        return (
          <Fragment key={s.id}>
          {i === live.length && <div className="col g-1" style={{ marginTop: 12 }}><h2 className="rs-menu">{tj('Muzlagan {0}', <span className="tabular">{cold.length}</span>)}</h2><p className="hint">Mijozlarga ko‘rinmaydi, panellari ochilmaydi. To‘lov kelsa, shu yerdan ochasiz.</p></div>}
          <div className="card shop-row">
            <div className="shop-top">
              <Img small src={s.logo_url || s.banner_url} alt="" fallback={svgFallback(s.name)} className="app-logo" />
              <div className="shop-info">
                <strong>{s.name}</strong>
                <span>{s.owner?.full_name || 'Egasi'} • {plans.find((p) => p.id === s.plan_id)?.name || s.plan_id}</span>
              </div>
              <span className={'badge ' + (ice ? 'badge-red' : left <= 3 * DAY ? 'badge-amber' : 'badge-green')}>{ice ? (s.status === 'BLOCKED' && !s.approved_at ? 'Rad etilgan' : 'Muzlagan') : trialWaits(s) ? 'Mahsulot kutilyapti' : tf('{0} kun qoldi', days)}</span>
            </div>
            <div className="shop-when">
              {trialWaits(s) ? <>{tj('Muddat boshlanmagan: birinchi mahsulot kutilyapti, {0} gacha', <strong>{expiryWhen(s.trial_wait_until as string)}</strong>)}</> : s.plan_paid_until ? <>{tj('Tarif {0}: {1}', over ? 'tugagan' : 'tugaydi', <strong>{expiryWhen(s.plan_paid_until)}</strong>)}</> : 'Tarif to‘lanmagan'}
              {(() => { const d = planDue({ ...s, status: 'APPROVED' }, plans); return d.amount !== null ? <span>{tj('Keyingi to‘lov: {0}', <strong className="tabular">{fmt(d.amount)} ({d.name})</strong>)}</span> : null; })()}
              <span>{tj('15 kunlik ishlatilgan: {0}', <strong>{s.used15 ? 'ha' : 'yo‘q'}</strong>)}</span>
              {!ice && <span>{tj('QR shartlari: {0}', <strong>{([['joy', 'eshik va kassa'], ['stol', 'stollar'], ['vizitka', 'vizitka'], ['havola', 'Instagram va Telegram']] as const).map(([k, l]) => ((s.qr_done || []).includes(k) ? '✓ ' : '✕ ') + tr(l)).join(' • ')}</strong>)}</span>}
              {!ice && <span>{tj('Lokatsiya: {0}', <strong>{s.geo_enabled ? 'yoqilgan' : 'o‘chirilgan'}</strong>)}</span>}
              {cheks[s.id] && <span>{tj('Chek keldi: {0}', <strong className="tabular">{fmt(cheks[s.id])}</strong>)}</span>}
              {sent[s.id] && <span>{tj('Oxirgi eslatma: {0}', agoLabel(sent[s.id]))}</span>}
            </div>
            <div className="shop-acts">
              {ice ? (over
                ? <button type="button" className="btn btn-primary" onClick={() => setAct(s)}>{cheks[s.id] ? 'Chekni tekshirish' : 'To‘lov qildi — ochish'}</button>
                : <button type="button" className="btn btn-primary" onClick={() => setStatus(s, 'APPROVED')}>Muzdan ochish</button>)
                : <button type="button" className="btn btn-primary" onClick={() => setAct(s)}>{cheks[s.id] ? 'Chekni tekshirish' : 'To‘lov qildi — uzaytirish'}</button>}
              {s.status === 'APPROVED' && <button type="button" className="btn btn-outline" disabled={busy === s.id} onClick={() => remind(s)}><TIcon name="bell" size={17} sw={2} />{busy === s.id ? 'Yuborilmoqda...' : 'Eslatma yuborish'}</button>}
              <a className="btn btn-outline" href={'tel:' + phone} aria-label={tf('Qo‘ng‘iroq: {0}', prettyPhone(phone))}>{tj('{0}Qo‘ng‘iroq', <TIcon name="phone" size={17} sw={2} />)}</a>
              {!ice && <button type="button" className="btn btn-outline" onClick={() => setSetup(s)}>Tarif</button>}
              {!ice && <button type="button" className="btn btn-outline" onClick={() => setGeo(s)}><TIcon name="map-pin" size={17} sw={2} />Lokatsiya</button>}
              {!ice && <button type="button" className="btn btn-danger-soft" onClick={() => setStatus(s, 'BLOCKED')}><TIcon name="lock" size={17} sw={2} />Muzlatish</button>}
              {s.status === 'BLOCKED' && <button type="button" className="btn btn-danger-soft" disabled={busy === s.id} onClick={() => wipe(s)}><TIcon name="trash" size={17} sw={2} />{busy === s.id ? 'O‘chirilmoqda...' : 'Butunlay o‘chirish'}</button>}
            </div>
          </div>
          </Fragment>
        );
      })}
      {list.length > limit && <button type="button" className="btn btn-outline" onClick={() => setLimit((n) => n + 30)}>Yana ko‘rsatish</button>}
      {setup && <ShopSetup s={setup} onClose={() => setSetup(null)} onDone={() => { setSetup(null); load(); }} />}
      {geo && <GeoModal s={geo} onClose={() => setGeo(null)} onDone={() => { setGeo(null); load(); }} />}
      {act && <ApproveModal s={act} onClose={() => setAct(null)} onDone={() => { setAct(null); load(); }} />}
    </div>
  );
}
