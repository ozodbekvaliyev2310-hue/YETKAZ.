'use client';

import { OrderItems } from '@/components/OrderItems';
import { clearDraft, takeDraft, writeDraft } from '@/lib/resume';
import { orderNo, orderNoText, uz } from '@/lib/format';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import {
  MENU_SECTIONS, SHOP_SECTIONS, STORE_TYPES, PAY_LABEL, PAY_STATUS_LABEL, STATUS_LABEL, statusOf, dateTimeLabel, fmt, normalizePhone, prettyPhone, scheduleError, tashkentDate, cleanDelivery, deliveryMode, deliveryProblem,
  planLimits, planPrice, siteUrl, dateLabel,
} from '@/lib/format';
import type { CourierApplication, Order, OrderStatus, Plan, Product, Profile, Store } from '@/lib/types';
import { Empty, Img, Loader, Modal, ModalHead, StatCard } from '../ui';
import { ProductCard, QrModal } from '../Catalog';
import { removeImages, uploadToImages } from '@/lib/upload';
import { promoEnd, promoUntilLabel } from '@/lib/promo';
import { DeliveryEditor, LocationPicker, ScheduleEditor, type DeliveryValue, type LocValue } from '../StoreForm';
import { MoneyInput } from '../MoneyInput';
import { ImagePicker } from '../ImagePicker';
import { PhotoSlots } from '../PhotoSlots';
import { PrepPick } from '../PrepPick';
import { PREP_CHOICES, PREP_ERR, photosOf, prepLabel, prepOf, readPrep } from '@/lib/prep';
import { OptionRows } from '../OptionRows';
import { priceText, readRows, toRows, type OptRow } from '@/lib/options';
import { guessSection, productArt, storeArt } from '@/lib/art';
import { NotifyToggle } from './NotifyToggle';
import { SoundButton } from '../OrderBell';
import { getPaper, printTicket, setPaper, type Paper } from '@/lib/ticket';
import { TIcon } from '../Icons';
import { QuickMenu } from './QuickMenu';
import { fetchAll } from '@/lib/all';
import { Blacklist } from './Blacklist';
import { CourierCard } from './CourierCard';
import { WindowList } from '../WindowList';
import { PhoneInput } from '../PhoneInput';
import { ResetPassword } from './ResetPassword';
import { INVITE_ROLE, prettyCode } from '../Invite';


/* ------------------------------------------------------------------ */
/* Buyurtmalar (sotuvchi / menejer)                                    */
/* ------------------------------------------------------------------ */
type OFilter = 'new' | 'work' | 'done';
const GROUPS: Record<OFilter, OrderStatus[]> = {
  new: ['YANGI'],
  work: ['TASDIQLANDI', 'TAYYORLANMOQDA', 'TAYYOR', 'ON_THE_WAY'],
  done: ['YETKAZILDI', 'BEKOR', 'RAD_ETILDI'],
};
const PAGE = 30;
type Counts = { new: number; work: number; done: number; today: number };

export function OrdersBoard({ store, onNewCount }: { store: Store; onNewCount?: (n: number) => void }) {
  const { toast, ask } = useApp();
  const [needCall, setNeedCall] = useState<number[]>([]); // yangi raqam: avval gaplashish kerak (baza hisoblaydi)
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [counts, setCounts] = useState<Counts>({ new: 0, work: 0, done: 0, today: 0 });
  const [filter, setFilter] = useState<OFilter>('new');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [rejectFor, setRejectFor] = useState<Order | null>(null);
  const [reason, setReason] = useState('');
  const [busyId, setBusyId] = useState<number | null>(null);
  const [paper, setPaperState] = useState<Paper>(80);
  useEffect(() => { setPaperState(getPaper()); }, []);

  // Sonlar serverda hisoblanadi — buyurtma ko'p bo'lsa ham hammasi yuklanmaydi
  const loadCounts = useCallback(async () => {
    const { data } = await supabase.rpc('order_counts', { p_store: store.id });
    if (!data) return;
    const c = data as Counts;
    setCounts(c);
    onNewCount?.(c.new);
  }, [store.id, onNewCount]);

  const load = useCallback(async () => {
    let query = supabase.from('orders').select('*, order_items(*)').eq('store_id', store.id).in('status', GROUPS[filter]);
    const t = q.trim().replace(/^#/, '');
    if (/^\d{3}\s?\d{3}$|^\d{6,9}$/.test(t)) query = query.eq('id', Number(t.replace(/\s/g, '')));
    else if (/^[+\d\s]{5,}$/.test(t)) query = query.ilike('customer_phone', '%' + t.replace(/\s/g, '') + '%');
    else if (t) query = query.ilike('customer_name', '%' + t + '%');
    const [{ data, error }, calls] = await Promise.all([
      query.order('created_at', { ascending: filter !== 'done' ? true : false }).limit(limit),
      filter === 'new' ? supabase.rpc('store_need_calls', { p_store: store.id }) : null,
    ]);
    if (error) { toast(errText(error), 'error'); return; }
    if (calls?.data) setNeedCall((calls.data as (number | string)[]).map(Number));
    setOrders((data as Order[]) || []);
  }, [store.id, filter, q, limit, toast]);

  const refresh = useCallback(() => { loadCounts(); load(); }, [loadCounts, load]);

  useEffect(() => { const t = setTimeout(load, q ? 250 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => { loadCounts(); }, [loadCounts]);
  useEffect(() => { setLimit(PAGE); }, [filter, q]);
  useEffect(() => {
    const ch = supabase.channel('store-orders-' + store.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: 'store_id=eq.' + store.id }, () => refresh())
      .subscribe();
    const t = setInterval(refresh, 20000); // zaxira: realtime uzilsa ham 20 soniyada yangilanadi
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [store.id, refresh]);

  const setStatus = async (o: Order, s: OrderStatus, r?: string) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('set_order_status', { p_order_id: o.id, p_status: s, p_reason: r ?? null });
    setBusyId(null);
    if (error) { toast(errText(error), 'error'); refresh(); return false; }
    toast(orderNo(o.id) + ' → ' + (o.pickup && o.status === 'TAYYOR' && s === 'RAD_ETILDI' ? 'Kelmadi' : statusOf(o, s)));
    refresh();
    return true;
  };

  const confirmCall = async (o: Order) => {
    setBusyId(o.id);
    const { error } = await supabase.rpc('confirm_call', { p_order_id: o.id });
    setBusyId(null);
    if (error) toast(errText(error), 'error'); else toast(orderNo(o.id) + ' → ' + STATUS_LABEL.TASDIQLANDI);
    refresh();
  };
  const markFake = async (o: Order) => {
    if (!(await ask('Aniqmi? ' + orderNo(o.id) + ' yopiladi va ' + prettyPhone(o.customer_phone) + ' soxta deb belgilanadi.', 'Ha, soxta'))) return;
    setBusyId(o.id);
    const { data, error } = await supabase.rpc('flag_fake_order', { p_order_id: o.id });
    setBusyId(null);
    const where = (data as { blocked?: string | null } | null)?.blocked;
    if (error) toast(errText(error), 'error');
    else toast('Buyurtma yopildi. ' + (where === 'all' ? 'Raqam hamma kafeda bloklandi' : where === 'store' ? 'Raqam kafengizda bloklandi' : 'Raqam belgilandi'));
    refresh();
  };
  const isNew = (o: Order) => o.status === 'YANGI' && needCall.includes(o.id);

  const tabs: [OFilter, string, number][] = [['new', 'Yangi', counts.new], ['work', 'Jarayonda', counts.work], ['done', 'Tugagan', counts.done]];

  return (
    <div className="col g-3">
      <div className="kpi-row">
        {tabs.map(([k, l, n]) => (
          <button key={k} type="button" className={'kpi' + (filter === k ? ' active' : '')} onClick={() => setFilter(k)} aria-pressed={filter === k}>
            <span>{l}</span><strong className="tabular" style={{ color: k === 'new' && n ? 'var(--green)' : undefined }}>{n}</strong>
          </button>
        ))}
        <div className="kpi"><span>Bugun</span><strong className="tabular">{counts.today}</strong></div>
      </div>
      <div className="toolbar">
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Qidirish: #100 001, telefon yoki ism" />
        <SoundButton tune="order" />
        <NotifyToggle testTitle={'🔔 ' + store.name} testUrl="/seller/" />
      </div>
      {orders === null ? <Loader kind="list" /> : !orders.length ? <Empty>{q ? 'Qidiruv bo‘yicha buyurtma topilmadi.' : 'Bu bo‘limda buyurtma yo‘q.'}</Empty> : orders.map((o) => (
        <article key={o.id} className={'card oc' + (o.status === 'YANGI' ? ' new' : '')} style={busyId === o.id ? { opacity: 0.6 } : undefined}>
          <header className="oc-head">
            <div><strong>{orderNo(o.id)}</strong><span>{dateTimeLabel(o.created_at)}</span></div>
            <span className={'badge ' + (o.status === 'BEKOR' || o.status === 'RAD_ETILDI' ? 'badge-red' : 'badge-green')}>{statusOf(o)}</span>
          </header>
          {o.pickup && <span className="badge badge-ink" style={{ alignSelf: 'flex-start' }}><TIcon name="building-store" size={14} sw={2.2} />Olib ketish — mijoz o‘zi keladi</span>}

          <OrderItems items={o.order_items} />
          {o.comment && <div className="notice">Izoh: <strong>{o.comment}</strong></div>}

          <div className="oc-who">
            <div><TIcon name="users" size={18} sw={2} /><span><strong>{o.customer_name}</strong><a className="tabular" href={'tel:' + o.customer_phone}>{prettyPhone(o.customer_phone)}</a></span></div>
            {!o.pickup && <div><TIcon name="map-pin" size={18} sw={2} /><span><strong>{[o.district, o.mfy, o.address].filter(Boolean).join(', ')}</strong>{o.landmark ? <small>Mo‘ljal: {o.landmark}</small> : null}</span></div>}
            {o.courier_name ? <div><TIcon name="motorbike" size={18} sw={2} /><span><strong>{o.courier_name}</strong><small>Kuryer</small></span></div> : null}
            {o.call_checked_at && <div><TIcon name="phone" size={18} sw={2} /><span><strong>{o.call_checked_name || 'Xodim'}</strong><small>Mijoz bilan gaplashdi • {dateTimeLabel(o.call_checked_at)}</small></span></div>}
          </div>

          <div className="oc-sum">
            {o.discount > 0 && <span>{o.bonus_pct ? 'Bonus ' + o.bonus_pct + '%' : 'Chegirma'}<b className="tabular">-{fmt(o.discount)}</b></span>}
            {!o.pickup && <span>Yetkazish<b className="tabular">{o.delivery_fee ? fmt(o.delivery_fee) : 'Bepul'}</b></span>}
            {o.service_fee > 0 && <span>Xizmat haqi<b className="tabular">{fmt(o.service_fee)}</b></span>}
            <span className="oc-total">Jami<b className="tabular">{fmt(o.total)}</b></span>
            <em className={o.payment_status === 'PAID' ? 'ok' : ''}>{PAY_LABEL[o.payment_method]} • {PAY_STATUS_LABEL[o.payment_status]}</em>
          </div>
          {o.reject_reason && <div className="notice red">Sabab: {o.reject_reason}</div>}
          {isNew(o) && <p className="oc-tip">Yangi mijoz: avval qo‘ng‘iroq qilib, buyurtmani so‘rang.</p>}

          <div className="oc-main">
            <a className="btn btn-soft" href={'tel:' + o.customer_phone}><TIcon name="phone" size={18} sw={2} />Qo‘ng‘iroq</a>
            {isNew(o) && <button type="button" className="btn btn-primary" disabled={busyId === o.id} onClick={() => confirmCall(o)}>Gaplashdim, tasdiqlash</button>}
            {o.status === 'YANGI' && !isNew(o) && <button type="button" className="btn btn-primary" disabled={busyId === o.id} onClick={() => setStatus(o, 'TASDIQLANDI')}>Tasdiqlash</button>}
            {o.status === 'TASDIQLANDI' && <button type="button" className="btn btn-primary" disabled={busyId === o.id} onClick={() => setStatus(o, 'TAYYORLANMOQDA')}>Tayyorlashni boshlash</button>}
            {o.status === 'TAYYORLANMOQDA' && <button type="button" className="btn btn-primary" disabled={busyId === o.id} onClick={() => setStatus(o, 'TAYYOR')}>{o.pickup ? 'Tayyor — mijozga xabar' : 'Tayyor — kuryerga'}</button>}
            {o.pickup && o.status === 'TAYYOR' && <button type="button" className="btn btn-primary" disabled={busyId === o.id} onClick={() => setStatus(o, 'YETKAZILDI')}>Mijoz olib ketdi</button>}
            {o.pickup && o.status === 'TAYYOR' && <button type="button" className="btn btn-danger-soft" disabled={busyId === o.id} onClick={async () => { if (await ask(orderNo(o.id) + ': mijoz kelmadimi? Buyurtma yopiladi, zaxira qaytmaydi.', 'Ha, kelmadi')) setStatus(o, 'RAD_ETILDI'); }}>Kelmadi</button>}
          </div>
          <div className="oc-more">
            <button type="button" onClick={() => printTicket(o, paper)}>Chek</button>
            {['YANGI', 'TASDIQLANDI', 'TAYYORLANMOQDA'].includes(o.status) && <button type="button" className="red" onClick={() => { setReason(''); setRejectFor(o); }}>Rad etish</button>}
            {GROUPS.done.includes(o.status) || o.status === 'AWAITING_PAYMENT' || o.payment_status !== 'PENDING' ? null : <button type="button" className="red" disabled={busyId === o.id} onClick={() => markFake(o)}>Soxta buyurtma</button>}
          </div>
        </article>
      ))}
      {orders && orders.length >= limit && (
        <div className="load-more"><button type="button" className="btn btn-outline" onClick={() => setLimit((l) => l + PAGE)}>Yana {PAGE} ta ko‘rsatish</button></div>
      )}

      <label className="paper-sel">Chek qog‘ozi
        <select className="select" value={paper} onChange={(e) => { const v: Paper = e.target.value === '58' ? 58 : 80; setPaper(v); setPaperState(v); }}>
          <option value="80">80 mm</option><option value="58">58 mm</option>
        </select>
      </label>

      <Modal open={!!rejectFor} onClose={() => setRejectFor(null)}>
        <div className="col g-3">
          <ModalHead title={orderNo(rejectFor?.id || '') + ' ni rad etish'} onClose={() => setRejectFor(null)} />
          <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Sabab (masalan: mahsulot tugagan)" autoFocus />
          <div className="grid-2">
            <button type="button" className="btn btn-outline" onClick={() => setRejectFor(null)}>Bekor</button>
            <button type="button" className="btn btn-danger" onClick={async () => { if (rejectFor && (await setStatus(rejectFor, 'RAD_ETILDI', reason))) setRejectFor(null); }}>Rad etish</button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Rasm yuklash                                                        */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* Mahsulotlar                                                         */
/* ------------------------------------------------------------------ */
interface PForm { id?: string; name: string; category: string; unit: string; description: string; price: string; old_price: string; cost: string; stock: string; popular: boolean; is_active: boolean; photos: string[]; prep: string; prepOther: boolean; variants?: OptRow[]; extras?: OptRow[] }
const emptyForm = (cat: string, unit: string): PForm => ({ name: '', category: cat, unit, description: '', price: '', old_price: '', cost: '', stock: '10', popular: false, is_active: true, photos: [], prep: '', prepOther: false });

export function ProductsAdmin({ store, plan }: { store: Store; plan?: Plan }) {
  const { toast, ask } = useApp();
  const [items, setItems] = useState<Product[] | null>(null);
  const [costs, setCosts] = useState<Record<string, number>>({});
  const dk = 'taom2_' + store.id;
  const [back] = useState(() => takeDraft<{ form: PForm; uploads: string[]; orig: string[] }>(dk)); // yozib turib chiqib ketgan taom
  const [form, setForm] = useState<PForm | null>(back?.form || null);
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState('');
  const [quick, setQuick] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  // Oynada yuklangan, lekin saqlanmagan rasmlar — bekor qilinsa ombordan o'chiriladi (ortiqcha fayl qolmaydi)
  const uploads = useRef<string[]>(back?.uploads || []);
  const origImages = useRef<string[]>(back?.orig || []);
  const turn = useRef(0); // oyna raqami: yopilgandan keyin yuklanib bo'lgan rasm ham o'chiriladi
  const [photoBusy, setPhotoBusy] = useState(false);
  const shop = store.category === 'Do‘kon';
  const layout = store.layout || null;
  useEffect(() => { if (form) writeDraft(dk, { form, uploads: uploads.current, orig: origImages.current }); else clearDraft(dk); }, [form, dk]);
  // Panelning boshqa bo'limiga o'tilsa ham saqlanmagan rasmlar omborda qolmaydi
  useEffect(() => () => { turn.current++; removeImages(uploads.current); uploads.current = []; clearDraft(dk); }, [dk]);
  const openForm = (f: PForm) => { turn.current++; uploads.current = []; origImages.current = f.photos; setPhotoBusy(false); setForm(f); };
  const closeForm = () => { turn.current++; removeImages(uploads.current); uploads.current = []; setForm(null); };

  const load = useCallback(async () => {
    const { data, error } = await fetchAll<Product>((a, z) => supabase.from('products').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).order('id').range(a, z));
    if (error) { toast(errText(error), 'error'); return; }
    const list = (data as Product[]) || [];
    setItems(list);
    if (list.length) {
      const { data: c } = await supabase.from('product_costs').select('product_id,cost_price').in('product_id', list.map((p) => p.id));
      const m: Record<string, number> = {};
      (c || []).forEach((r: { product_id: string; cost_price: number }) => { m[r.product_id] = r.cost_price; });
      setCosts(m);
    }
  }, [store.id, toast]);
  useEffect(() => { load(); }, [load]);

  const base = shop ? SHOP_SECTIONS : MENU_SECTIONS;
  const upload = async (f: File) => {
    const my = turn.current;
    const u = await uploadToImages(store.id, f, 'product');
    if (my !== turn.current) { removeImages([u]); return null; }
    uploads.current.push(u);
    return u;
  };

  const save = async () => {
    if (!form || photoBusy) return;
    const vs = readRows(form.variants || [], 'Porsiya'), es = readRows(form.extras || [], 'Qo‘shimcha');
    if (vs.err || es.err) { toast(vs.err || es.err, 'error'); return; }
    const price = vs.list.length ? Math.min(...vs.list.map((x) => x.price)) : Math.round(Number(form.price)), stock = Math.round(Number(form.stock)), cost = Math.round(Number(form.cost || 0));
    const old = form.old_price && !vs.list.length ? Math.round(Number(form.old_price)) : null;
    if (form.name.trim().length < 2) { toast('Nomini kiriting', 'error'); return; }
    if (!(price > 0)) { toast('Narx 0 dan katta bo‘lsin', 'error'); return; }
    if (!(stock >= 0)) { toast('Zaxira 0 yoki ko‘p', 'error'); return; }
    if (old !== null && !(old > price)) { toast('Eski narx joriy narxdan katta bo‘lsin (yoki bo‘sh qoldiring)', 'error'); return; }
    if (!(cost >= 0)) { toast('Tannarx 0 yoki ko‘p bo‘lsin', 'error'); return; }
    const prep = readPrep(form.prep, form.prepOther);
    if (!prep.ok) { toast(PREP_ERR, 'error'); return; }
    setBusy(true);
    const row = {
      store_id: store.id, name: form.name.trim(), category: layout === 'A' && !form.id ? guessSection(form.name, base) : form.category, unit: form.unit.trim() || '1 dona',
      description: form.description.trim(), price, old_price: old, stock, popular: form.popular, is_active: form.is_active,
      image_url: form.photos[0] || null, extra_images: form.photos.slice(1), prep_minutes: prep.value, variants: vs.list, extras: es.list,
    };
    let id = form.id;
    if (id) {
      const { error } = await supabase.from('products').update(row).eq('id', id);
      if (error) { setBusy(false); toast(errText(error), 'error'); return; }
    } else {
      const { data, error } = await supabase.from('products').insert(row).select('id').single();
      if (error) { setBusy(false); toast(errText(error), 'error'); return; }
      id = (data as { id: string }).id;
    }
    await supabase.from('product_costs').upsert({ product_id: id, cost_price: Math.max(0, cost) });
    // saqlangan rasmdan boshqa barcha vaqtinchalik va eski rasmlarni o'chiramiz
    turn.current++;
    removeImages([...uploads.current, ...origImages.current].filter((u) => !form.photos.includes(u)));
    uploads.current = [];
    setBusy(false);
    setForm(null);
    toast(form.id ? 'Mahsulot yangilandi' : 'Mahsulot qo‘shildi');
    load();
  };

  const patch = async (p: Product, v: Partial<Product>, done?: string) => {
    setPending(p.id);
    const { error } = await supabase.from('products').update(v).eq('id', p.id);
    setPending(null);
    if (error) { toast(errText(error), 'error'); return; }
    if (done) toast(done, 'info');
    load();
  };

  const del = async (p: Product) => {
    if (!(await ask('"' + p.name + '" butunlay o‘chirilsinmi? Buni qaytarib bo‘lmaydi.', 'O‘chirish'))) return;
    const { error } = await supabase.from('products').delete().eq('id', p.id);
    if (error) toast(error.message.includes('foreign key') ? 'Buyurtmalarda bor — o‘chirish o‘rniga “Faol emas” qiling' : errText(error), 'error');
    else { removeImages([p.image_url, ...(p.extra_images || [])]); toast('Mahsulot o‘chirildi', 'info'); load(); }
  };

  if (!items) return <Loader kind="list" />;
  const list = items.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const low = items.filter((p) => p.stock <= 5).length;
  const timeOf = (p: Product) => prepLabel(prepOf(p.prep_minutes, store.prep_minutes));

  return (
    <div className="col g-4">
      <div className="between wrap">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>Mahsulotlar</h2>
        <div className="row g-2 wrap">
          <button type="button" className="btn btn-soft btn-sm" onClick={() => setQuick(true)}>Tez menyu</button>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => openForm(emptyForm(base[0], shop ? '1 dona' : '1 portsiya'))}>+ Yangi mahsulot</button>
        </div>
      </div>
      <div className="stat-grid">
        <StatCard label="Mahsulotlar" value={`${items.length}${plan ? ' / ' + planLimits(store, plan).products : ''} ta`} />
        <StatCard label="Kam qolgan" value={low + ' ta'} color="var(--amber)" />
        <StatCard label="Tugagan" value={items.filter((p) => p.sold_out || p.stock <= 0).length + ' ta'} color={items.some((p) => p.sold_out || p.stock <= 0) ? 'var(--red)' : undefined} />
        <StatCard label="Rasmsiz" value={items.filter((p) => !p.image_url).length + ' ta'} color={items.some((p) => !p.image_url) ? 'var(--amber)' : 'var(--green)'} />
      </div>
      {items.some((p) => !p.image_url) && (
        <div className="notice">
          {items.filter((p) => !p.image_url).length} ta mahsulotda haqiqiy surat yo‘q. “Tahrir” → “Rasm yuklash” orqali o‘z mahsulotingizni suratga olib qo‘ying — telefon surati avtomatik kesiladi va siqiladi.
        </div>
      )}
      <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Mahsulot qidirish..." style={{ maxWidth: 320 }} />
      {!list.length ? items.length ? <Empty>Bunday taom topilmadi.</Empty> : (
        <div className="card qm-empty"><strong>Menyuni 2 daqiqada to‘ldiring</strong><p>Tayyor ro‘yxatdan o‘zingizda bor taomlarga narx yozasiz — hammasi birdan qo‘shiladi. Keyin rasm qo‘yasiz.</p>
          <button type="button" className="btn btn-primary" onClick={() => setQuick(true)}>Tez menyu</button></div>
      ) : (
        <WindowList items={list} chunk={12} className="pr-list" render={(p) => {
            const none = p.stock <= 0;
            const off = none || !!p.sold_out;
            return (
              <article key={p.id} className={'card pr' + (p.is_active ? '' : ' hid')}>
                <Img small src={p.image_url} alt="" fallback={productArt(p.name, p.category)} className="pr-img" />
                <div className="pr-main">
                  <strong>{p.name}</strong>
                  <small>{layout === 'A' ? '' : p.category + ' • '}{p.unit}{timeOf(p) ? ' • ' + timeOf(p) : ''}{p.extra_images?.length ? ' • ' + (p.extra_images.length + 1) + ' ta rasm' : ''}{p.variants?.length ? ' • ' + p.variants.length + ' porsiya' : ''}{p.extras?.length ? ' • ' + p.extras.length + ' qo‘shimcha' : ''}</small>
                  <span className="tabular"><b>{priceText(p)}</b>{p.old_price ? <s>{fmt(p.old_price)}</s> : null}</span>
                  {costs[p.id] ? <small className="tabular">Tannarx {fmt(costs[p.id])}</small> : null}
                </div>
                <button type="button" className={'so-btn' + (off ? ' off' : '')} aria-pressed={off} disabled={pending === p.id}
                  onClick={() => (none ? patch(p, { stock: 10, sold_out: false }, p.name + ': yana 10 ta qo‘shildi') : patch(p, { sold_out: !p.sold_out }, p.sold_out ? p.name + ' yana sotuvda' : p.name + ' — “Tugadi” qilindi'))}>
                  <span>{off ? 'Tugagan' : 'Sotuvda'}</span><small>{none ? '+10 ta qo‘shish' : off ? 'Sotuvga qaytarish' : 'Tugadi qilish'}</small>
                </button>
                <div className="pr-foot">
                  <div className="row g-2">
                    <span className="pr-k">Zaxira</span>
                    <button type="button" className="btn btn-outline btn-xs" aria-label={p.name + ' zaxirasini 1 ta kamaytirish'} onClick={() => patch(p, { stock: Math.max(0, p.stock - 1) })}>-1</button>
                    <strong className="tabular" style={{ color: p.stock <= 5 ? 'var(--amber)' : undefined }}>{p.stock}</strong>
                    <button type="button" className="btn btn-outline btn-xs" onClick={() => patch(p, { stock: p.stock + 10 })}>+10</button>
                  </div>
                  <label className="check-row"><input type="checkbox" checked={p.is_active} onChange={(e) => patch(p, { is_active: e.target.checked })} /> Ko‘rinadi</label>
                  <label className="check-row"><input type="checkbox" checked={p.popular} onChange={(e) => patch(p, { popular: e.target.checked })} /> Ommabop</label>
                  <div className="row g-2 pr-acts">
                    <button type="button" className="btn btn-outline btn-xs" onClick={() => openForm({
                      id: p.id, name: p.name, category: p.category, unit: p.unit, description: p.description, price: String(p.price),
                      old_price: p.old_price ? String(p.old_price) : '', cost: String(costs[p.id] || ''), stock: String(p.stock),
                      popular: p.popular, is_active: p.is_active, photos: photosOf(p),
                      prep: p.prep_minutes === null || p.prep_minutes === undefined ? '' : String(p.prep_minutes),
                      prepOther: p.prep_minutes !== null && p.prep_minutes !== undefined && !PREP_CHOICES.includes(p.prep_minutes),
                      variants: toRows(p.variants), extras: toRows(p.extras),
                    })}>Tahrir</button>
                    <button type="button" className="btn btn-danger-soft btn-xs" onClick={() => del(p)}>O‘chirish</button>
                  </div>
                </div>
              </article>
            );
          }} />
      )}

      {quick && <QuickMenu storeId={store.id} storePrep={store.prep_minutes} have={items.map((p) => p.name)} onClose={() => setQuick(false)} onDone={() => { setQuick(false); load(); }} />}
      <Modal open={!!form} onClose={closeForm}>
        {form && (
          <form className="col g-3" noValidate onSubmit={(e) => { e.preventDefault(); save(); }}>
            <ModalHead title={form.id ? 'Mahsulotni tahrirlash' : 'Yangi mahsulot'} onClose={closeForm} />
            <PhotoSlots value={form.photos} upload={upload} onBusy={setPhotoBusy} onChange={(fn) => setForm((x) => (x ? { ...x, photos: fn(x.photos) } : x))} />
            <div><label className="field-label" htmlFor="pf-name">Nomi</label><input id="pf-name" className="input" maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
            {!form.variants?.length && <div className="grid-2 pf-2">
              <div><label className="field-label" htmlFor="pf-old">Eski narx (ixtiyoriy)</label><input id="pf-old" className="input tabular" type="number" inputMode="numeric" min={0} value={form.old_price} onChange={(e) => setForm({ ...form, old_price: e.target.value })} /></div>
              <div><label className="field-label" htmlFor="pf-price">Yangi narx (so‘m)</label><input id="pf-price" className="input tabular" type="number" inputMode="numeric" min={1} value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></div>
            </div>}
            <OptionRows id="pf-variants" title="Porsiyalar (ixtiyoriy)" add="Porsiya qo‘shish" sample="Masalan: Kichik" max={6} rows={form.variants || []} onChange={(variants) => setForm({ ...form, variants })}
              hint={form.variants?.length ? 'Mijoz bittasini tanlaydi. Menyuda eng arzoni ko‘rinadi. Zaxira hammasiga umumiy' : 'Kichik, katta kabi har xil narx bo‘lsa yozing: 2–6 ta'} />
            <OptionRows id="pf-extras" plus title="Qo‘shimchalar (ixtiyoriy)" add="Qo‘shimcha qo‘shish" sample="Masalan: Pishloq" max={15} rows={form.extras || []} onChange={(extras) => setForm({ ...form, extras })}
              hint="Pishloq, sous kabi. Narxi taom narxiga qo‘shiladi, 0 — bepul. 15 tagacha" />
            <div className="grid-2 pf-2">
              <div><label className="field-label" htmlFor="pf-stock">Nechta bor</label><input id="pf-stock" className="input tabular" type="number" inputMode="numeric" min={0} value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value })} /></div>
              {layout !== 'A' && (
                <div><label className="field-label" htmlFor="pf-cat">Bo‘lim</label>
                  <select id="pf-cat" className="select" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                    {Array.from(new Set([...base, ...items.map((p) => p.category), form.category])).map((c) => <option key={c}>{c}</option>)}
                  </select>
                </div>
              )}
            </div>
            <div>
              <span className="field-label">Tayyor bo‘lish vaqti (ixtiyoriy)</span>
              <PrepPick id="pf-prep" value={form.prep} other={form.prepOther} onChange={(prep, prepOther) => setForm({ ...form, prep, prepOther })}
                hint={form.prep || form.prepOther ? undefined : store.prep_minutes ? 'Tanlamasangiz umumiy vaqt ko‘rinadi: ~' + store.prep_minutes + ' daq' : 'Tanlamasangiz vaqt ko‘rsatilmaydi'} />
            </div>
            <details className="pf-more">
              <summary>Qo‘shimcha: tannarx, o‘lchov, tavsif</summary>
              <div className="col g-3">
                <div className="grid-2 pf-2">
                  <div><label className="field-label" htmlFor="pf-cost">Tannarx (mijozga ko‘rinmaydi)</label><input id="pf-cost" className="input tabular" type="number" inputMode="numeric" min={0} value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} /></div>
                  <div><label className="field-label" htmlFor="pf-unit">O‘lchov</label><input id="pf-unit" className="input" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="1 portsiya / 0.5 L / 1 dona" /></div>
                </div>
                <div><label className="field-label" htmlFor="pf-desc">Tavsif</label><textarea id="pf-desc" className="textarea" value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></div>
                <div className="row g-4">
                  <label className="check-row"><input type="checkbox" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} /> Faol</label>
                  <label className="check-row"><input type="checkbox" checked={form.popular} onChange={(e) => setForm({ ...form, popular: e.target.checked })} /> Ommabop</label>
                </div>
              </div>
            </details>
            <div className="pf-view">
              <span className="field-label">Mijozga shunday ko‘rinadi</span>
              <div className={layout === 'A' ? 'pf-view-a' : 'pf-view-b'}>
                <ProductCard demo storeName={store.name} layout={layout} storePrep={store.prep_minutes} p={{
                  id: 'namuna', store_id: store.id, category: form.category, name: form.name.trim() || 'Taom nomi', unit: form.unit.trim() || '1 dona', description: '',
                  variants: form.variants?.length ? readRows(form.variants, 'Porsiya').list.filter((x) => x.price > 0) : [], extras: readRows(form.extras || [], 'Qo‘shimcha').list.filter((x) => x.price >= 0),
                  price: form.variants?.length ? Math.min(...[...readRows(form.variants, 'Porsiya').list.map((x) => x.price).filter((x) => x > 0), 1e9]) % 1e9 : Math.max(0, Math.round(Number(form.price) || 0)), old_price: !form.variants?.length && Number(form.old_price) > Number(form.price) ? Math.round(Number(form.old_price)) : null,
                  stock: Math.max(0, Math.round(Number(form.stock) || 0)), popular: false, is_active: true, image_url: form.photos[0] || null, extra_images: form.photos.slice(1),
                  prep_minutes: readPrep(form.prep, form.prepOther).value, created_at: '',
                }} />
              </div>
            </div>
            <div className="grid-2 pf-2">
              <button type="button" className="btn btn-outline" onClick={closeForm}>Bekor</button>
              <button type="submit" className="btn btn-primary" disabled={busy || photoBusy}>{busy ? 'Saqlanmoqda...' : photoBusy ? 'Rasm yuklanmoqda...' : 'Saqlash'}</button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Xodimlar                                                            */
/* ------------------------------------------------------------------ */
interface Invite { id: number; role: 'manager' | 'courier'; name: string; code: string; expires_at: string }
const TEAM = {
  manager: { title: 'Menejer', hint: 'Buyurtma va menyu', icon: 'list-check' },
  courier: { title: 'Kuryer', hint: 'Faqat kafengiz buyurtmalari', icon: 'motorbike' },
} as const;

/** Jamoa: menejer va kafening o'z kuryerlari. Odam taklif kodi bilan o'zi ro'yxatdan o'tadi va parolini o'zi qo'yadi */
export function StaffAdmin({ store, onChange }: { store: Store; onChange?: () => void }) {
  const { toast, ask } = useApp();
  const [staff, setStaff] = useState<Profile[] | null>(null);
  const [invites, setInvites] = useState<Invite[]>([]);
  const [apps, setApps] = useState<CourierApplication[]>([]);
  const [deciding, setDeciding] = useState(0);
  const [role, setRole] = useState<'manager' | 'courier'>('courier');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    const [a, b, c] = await Promise.all([
      supabase.from('profiles').select('*').eq('store_id', store.id).is('panel', null).in('role', ['manager', 'courier']).order('created_at'),
      supabase.from('store_invites').select('id,role,name,code,expires_at').eq('store_id', store.id).is('used_at', null).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }),
      supabase.from('courier_applications').select('*').eq('store_id', store.id).in('status', ['NEW', 'APPROVED']).is('claimed_at', null).order('created_at', { ascending: false }).limit(100),
    ]);
    if (a.error || b.error) { toast(errText(a.error || b.error), 'error'); setStaff((x) => x || []); return; }
    setStaff((a.data as Profile[]) || []); setInvites((b.data as Invite[]) || []); setApps((c.data as CourierApplication[]) || []);
  }, [store.id, toast]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(); }, 20000); return () => clearInterval(t); }, [load]);

  const decide = async (a: CourierApplication, ok: boolean) => {
    if (!(await ask(a.full_name + (ok ? ' kuryer qilib olinsinmi?' : ' arizasi rad etilsinmi?'), ok ? 'Qabul qilish' : 'Rad etish'))) return;
    setDeciding(a.id);
    const { error } = await supabase.rpc('store_decide_courier', { p_id: a.id, p_ok: ok });
    setDeciding(0);
    if (error) toast(errText(error), 'error'); else { toast(ok ? a.full_name + ' qabul qilindi — qo‘ng‘iroq qilib xabar bering' : 'Ariza rad etildi', ok ? 'success' : 'info'); onChange?.(); }
    load();
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) { setErr('Ismini yozing'); return; }
    setBusy(true); setErr('');
    const { error } = await supabase.rpc('create_invite', { p_role: role, p_name: name.trim() });
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    setName(''); toast('Kod tayyor — unga yuboring'); load();
  };
  const send = async (i: Invite) => {
    const text = `${i.name}, sizni «${store.name}» kafesiga ${INVITE_ROLE[i.role]} qilib taklif qilamiz.\nTaklif kodi: ${prettyCode(i.code)}\nOching, ro‘yxatdan o‘ting va o‘zingiz parol qo‘ying: ${siteUrl()}/login/?taklif=${i.code}`;
    if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if ((e as Error).name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); toast('Taklif matni nusxalandi — Telegramda yuboring'); }
    catch { toast('Nusxalab bo‘lmadi. Kodni o‘zingiz yuboring: ' + prettyCode(i.code), 'info'); }
  };
  const cancel = async (i: Invite) => {
    if (!(await ask(i.name + ' uchun taklif bekor qilinsinmi?', 'Bekor qilish'))) return;
    const { error } = await supabase.rpc('cancel_invite', { p_id: i.id });
    if (error) toast(errText(error), 'error'); else load();
  };
  const remove = async (p: Profile) => {
    if (!(await ask(p.full_name + ' jamoadan olinsinmi? U panelga kira olmaydi.', 'Jamoadan olish'))) return;
    const { error } = await supabase.rpc('remove_staff', { p_user: p.id });
    if (error) toast(errText(error), 'error'); else { toast('Jamoadan olindi', 'info'); load(); }
  };

  return (
    <div className="col g-4">
      <div className="col g-1">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>Jamoa</h2>
        <p style={{ fontSize: 13, color: 'var(--muted)' }}>Kod yarating va yuboring. Odam shu kod bilan ro‘yxatdan o‘tadi, parolini o‘zi qo‘yadi — paneli darhol ochiladi.</p>
      </div>
      {apps.length > 0 && (
        <section className="col g-2">
          <h3 className="tm-h">Kuryer bo‘lmoqchi bo‘lganlar</h3>
          {apps.map((a) => <CourierCard key={a.id} a={a} busy={deciding === a.id} onDecide={(ok) => decide(a, ok)} />)}
        </section>
      )}

      <form className="card col g-3" style={{ padding: 14 }} onSubmit={create} noValidate>
        <div className="kind-grid" role="radiogroup" aria-label="Kimni qo‘shasiz?">
          {(['courier', 'manager'] as const).map((r) => (
            <button key={r} type="button" role="radio" aria-checked={role === r} className={'kind' + (role === r ? ' on' : '')} onClick={() => setRole(r)}>
              <TIcon name={TEAM[r].icon} size={19} sw={1.9} /><span><strong>{TEAM[r].title}</strong><small>{TEAM[r].hint}</small></span>
            </button>
          ))}
        </div>
        <div><label className="field-label" htmlFor="tm-name">Ismi</label><input id="tm-name" className="input" value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setErr(''); }} placeholder="Masalan: Botir Aliyev" /></div>
        {err && <div className="notice red" role="alert">{err}</div>}
        <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? 'Yaratilmoqda...' : 'Taklif kodi yaratish'}</button>
      </form>

      {invites.length > 0 && (
        <section className="col g-2">
          <h3 className="tm-h">Kutilayotgan takliflar</h3>
          {invites.map((i) => (
            <div key={i.id} className="card tm-row">
              <div className="tm-main"><strong>{i.name}</strong><span>{TEAM[i.role].title} • {dateTimeLabel(i.expires_at)} gacha</span></div>
              <b className="tm-code tabular">{prettyCode(i.code)}</b>
              <div className="tm-acts"><button type="button" className="btn btn-soft btn-sm" onClick={() => send(i)}>Yuborish</button><button type="button" className="btn btn-outline btn-sm" onClick={() => cancel(i)}>Bekor qilish</button></div>
            </div>
          ))}
        </section>
      )}

      <section className="col g-2">
        <h3 className="tm-h">Ishlayotganlar</h3>
        {!staff ? <Loader kind="list" /> : !staff.length ? <Empty>Hali hech kim yo‘q. Kuryer qo‘shmasangiz, buyurtmani hududdagi platforma kuryerlari oladi.</Empty> : staff.map((p) => (
          <div key={p.id} className="card tm-row">
            <div className="tm-main"><strong>{p.full_name || prettyPhone(p.phone)}</strong><span>{TEAM[p.role as 'manager' | 'courier'].title}{p.phone ? ' • ' + prettyPhone(p.phone) : ''}</span></div>
            <div className="tm-acts">{p.phone && <a href={'tel:' + p.phone} className="btn btn-soft btn-sm">Qo‘ng‘iroq</a>}<ResetPassword p={p} /><button type="button" className="btn btn-danger-soft btn-sm" onClick={() => remove(p)}>Jamoadan olish</button></div>
          </div>
        ))}
        {!!staff?.some((p) => p.role === 'courier') && <p style={{ fontSize: 12.5, color: 'var(--muted)' }}>{store.needs_courier ? '“Kuryer kerak” yoqilgan: buyurtmalarni platforma kuryerlari ham ko‘radi.' : 'Buyurtmalarni faqat o‘z kuryerlaringiz ko‘radi. Yetishmasa, Kafe sozlamalarida “Kuryer kerak”ni yoqing.'}</p>}
      </section>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Do'kon sozlamalari                                                  */
/* ------------------------------------------------------------------ */
type PromoDays = 'keep' | 'none' | '0' | '2' | '6';

export function StoreSettings({ store, onSaved, payout = true }: { store: Store; onSaved: () => void; payout?: boolean }) {
  const { toast, districts } = useApp();
  const dk = 'sozlama_' + store.id;
  const initial = {
    name: store.name, category: store.category, description: store.description, phone: store.phone,
    loc: { regionId: store.region_id, district: store.district, mfy: store.mfy || '', address: store.address, landmark: store.landmark, lat: store.lat, lng: store.lng } as LocValue,
    schedule: store.schedule, dl: { fee: store.delivery_fee, freeFrom: store.free_from, areas: store.delivery_areas || [], mode: deliveryMode(store.delivery_fee, store.delivery_areas || []) } as DeliveryValue, minOrder: String(store.min_order || 0),
    is_open: store.is_open, banner_url: store.banner_url, logo_url: store.logo_url, storefront_url: store.storefront_url,
    prep: store.prep_minutes ? String(store.prep_minutes) : '',
    report: store.daily_report ?? true, needCourier: store.needs_courier ?? false,
    pickup: store.pickup_enabled ?? false,
    loyalty: !!store.loyalty_every, every: String(store.loyalty_every || 5), lpct: String(store.loyalty_pct || 10),
    promo: store.promo_text || '',
    promoDays: (store.promo_until ? 'keep' : 'none') as PromoDays,
  };
  // Saqlamay chiqib ketgan bo'lsa — yozganlari joyida
  const [back] = useState(() => takeDraft<{ f: typeof initial; uploads: string[] }>(dk));
  const [f, setF] = useState(back?.f || initial);
  const uploads = useRef<string[]>(back?.uploads || []);
  useEffect(() => { if (back) toast('Saqlanmagan o‘zgarishlaringiz tiklandi', 'info'); return () => clearDraft(dk); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const started = useRef(false);
  useEffect(() => { if (!started.current) { started.current = true; return; } writeDraft(dk, { f, uploads: uploads.current }); }, [f, dk]);
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(false);
  const track = async (p: Promise<string>) => { const u = await p; uploads.current.push(u); return u; };

  const save = async () => {
    if (f.name.trim().length < 2) { toast('Nomini kiriting', 'error'); return; }
    const prep = f.prep.trim() ? Math.round(Number(f.prep)) : null;
    if (prep !== null && !(prep >= 5 && prep <= 180)) { toast('Tayyorlash vaqti 5–180 daqiqa bo‘lsin', 'error'); return; }
    const se = scheduleError(f.schedule); if (se) { toast(se, 'error'); return; }
    const de = deliveryProblem(f.dl, districts); if (de) { toast(de, 'error'); return; }
    const dl = cleanDelivery(f.dl);
    const minOrder = Math.round(Number(f.minOrder) || 0);
    if (!(minOrder >= 0 && minOrder <= 1000000)) { toast('Eng kam buyurtma 0 – 1 000 000 so‘m', 'error'); return; }
    if (!districts.some((d) => d.region_id === f.loc.regionId && d.name === f.loc.district)) { toast('Tuman yoki shaharni tanlang', 'error'); return; }
    if (f.loc.mfy.trim().length < 2) { toast('Mahallani (MFY) tanlang', 'error'); return; }
    if (f.loc.address.trim().length < 5) { toast('Ko‘cha va uy raqamini yozing', 'error'); return; }
    const every = Math.round(Number(f.every)), lpct = Math.round(Number(f.lpct));
    if (f.loyalty && !(every >= 2 && every <= 50)) { toast('Bonus: har nechanchi buyurtma — 2 dan 50 gacha', 'error'); return; }
    if (f.loyalty && !(lpct >= 1 && lpct <= 50)) { toast('Bonus: chegirma 1% dan 50% gacha', 'error'); return; }
    const promoText = f.promo.trim().replace(/\s+/g, ' ');
    if (promoText && promoText.length < 3) { toast('Aksiya matni kamida 3 ta belgi bo‘lsin', 'error'); return; }
    const promoPatch = () => promoText
      ? { promo_text: promoText, promo_until: f.promoDays === 'keep' ? store.promo_until : promoEnd(f.promoDays === 'none' ? null : Number(f.promoDays)) }
      : { promo_text: null, promo_until: null };
    setBusy(true);
    const { error } = await supabase.from('stores').update({
      name: f.name.trim(), category: f.category, description: f.description.trim(), phone: normalizePhone(f.phone) || f.phone.trim(),
      region_id: f.loc.regionId, district: f.loc.district, mfy: f.loc.mfy.trim(), address: f.loc.address.trim(), landmark: f.loc.landmark.trim(), lat: f.loc.lat, lng: f.loc.lng,
      schedule: f.schedule, delivery_fee: dl.fee, free_from: f.dl.freeFrom, delivery_areas: dl.areas, min_order: minOrder, is_open: f.is_open,
      banner_url: f.banner_url, logo_url: f.logo_url, storefront_url: f.storefront_url, prep_minutes: prep,
      ...(store.pickup_enabled !== undefined ? { pickup_enabled: f.pickup, loyalty_every: f.loyalty ? every : null, loyalty_pct: f.loyalty ? lpct : null } : {}),
      ...(store.needs_courier !== undefined && f.needCourier !== store.needs_courier ? { needs_courier: f.needCourier } : {}),
      // faqat 008 ishga tushgan bo'lsa va o'zgargan bo'lsa (aks holda saqlash buzilmasin)
      ...(store.daily_report !== undefined && f.report !== store.daily_report ? { daily_report: f.report } : {}),
      ...(store.promo_text !== undefined ? promoPatch() : {}),
    }).eq('id', store.id);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    const keep = [f.banner_url, f.logo_url, f.storefront_url];
    removeImages([...uploads.current, store.banner_url, store.logo_url, store.storefront_url].filter((u) => u && !keep.includes(u)));
    uploads.current = []; clearDraft(dk);
    toast('Kafe ma’lumotlari saqlandi'); onSaved();
  };



  return (
    <div className="col g-4">
      <div className="between wrap">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>Kafe sozlamalari</h2>
        <div className="row g-2">
          <button type="button" className={'btn btn-sm ' + (f.is_open ? 'btn-soft' : 'btn-danger-soft')} onClick={() => setF({ ...f, is_open: !f.is_open })}>{f.is_open ? 'Buyurtma qabul qilinadi' : 'Qabul to‘xtatilgan'}</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setQr(true)}>QR kod</button>
        </div>
      </div>

      <section className="card col g-3 set-sec">
        <h3>Asosiy ma’lumotlar</h3>
        <div className="grid-2">
          <div><label className="field-label">Nomi</label><input aria-label="Nomi" className="input" value={f.name} maxLength={80} onChange={(e) => setF({ ...f, name: e.target.value })} /></div>
          <div><label className="field-label">Turi</label>
            <select aria-label="Turi" className="select" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{STORE_TYPES.map((c) => <option key={c}>{c}</option>)}</select>
          </div>
        </div>
        <div><label className="field-label">Tavsif</label><textarea aria-label="Tavsif" className="textarea" rows={2} maxLength={300} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
        <div className="grid-2">
          <div><label className="field-label" htmlFor="st-phone">Telefon</label><PhoneInput id="st-phone" value={f.phone} onChange={(phone) => setF((x) => ({ ...x, phone }))} /><p className="hint">Mijozlar shu raqamga qo‘ng‘iroq qiladi</p></div>
          <div><label className="field-label">O‘rtacha tayyorlash, daqiqa</label><input aria-label="O‘rtacha tayyorlash, daqiqa" className="input tabular" type="number" min={5} max={180} value={f.prep} onChange={(e) => setF({ ...f, prep: e.target.value })} placeholder="Masalan: 20" /></div>
        </div>
      </section>

      <section className="card col g-3 set-sec">
        <h3>Suratlar</h3>
        <ImagePicker label="Muqova (16:7)" hint="Mijozlar birinchi shuni ko‘radi" ratio="16 / 7" value={f.banner_url} fallback={storeArt(f.name, f.category)}
          upload={(file) => track(uploadToImages(store.id, file, 'banner'))} onChange={(url) => setF((x) => ({ ...x, banner_url: url }))} />
        <div className="grid-2">
          <div className="logo-pick"><ImagePicker label="Logo (1:1)" hint="Ixtiyoriy" ratio="1 / 1" value={f.logo_url} fallback={storeArt(f.name, f.category)}
            upload={(file) => track(uploadToImages(store.id, file, 'logo'))} onChange={(url) => setF((x) => ({ ...x, logo_url: url }))} /></div>
          <ImagePicker label="Kafe kirish surati (4:3)" hint="Kirish eshigi va peshtaxta — do‘kon sahifasida hamma ko‘radi" ratio="4 / 3" value={f.storefront_url} fallback={storeArt(f.name, f.category)}
            upload={(file) => track(uploadToImages(store.id, file, 'storefront'))} onChange={(url) => setF((x) => ({ ...x, storefront_url: url }))} />
        </div>
      </section>

      <section className="card col g-3 set-sec">
        <h3>Manzil</h3>
        <LocationPicker value={f.loc} onChange={(loc) => setF((x) => ({ ...x, loc }))} />
      </section>

      <section className="card col g-3 set-sec">
        <h3>Ish jadvali</h3>
        <ScheduleEditor value={f.schedule} onChange={(schedule) => setF((x) => ({ ...x, schedule }))} />
      </section>

      <section className="card col g-3 set-sec">
        <h3>Yetkazish</h3>
        <p className="hint">Narxni faqat siz belgilaysiz — u faqat sizning kafengiz buyurtmalariga qo‘shiladi.</p>
        <DeliveryEditor value={f.dl} onChange={(dl) => setF((x) => ({ ...x, dl }))} homeRegion={f.loc.regionId} />
        <div className="grid-2">
          <div><label className="field-label">Eng kam buyurtma, so‘m</label><MoneyInput value={f.minOrder === '' ? null : Number(f.minOrder)} onChange={(v) => setF((x) => ({ ...x, minOrder: v === null ? '' : String(v) }))} placeholder="0 — cheklovsiz" label="Eng kam buyurtma" /></div>
          <div />
        </div>
      </section>

      {store.pickup_enabled !== undefined && (
        <section className="card col g-2 set-sec">
          <h3>Olib ketish</h3>
          <label className="check-row"><input id="set-pickup" type="checkbox" checked={f.pickup} onChange={(e) => setF((x) => ({ ...x, pickup: e.target.checked }))} /> Mijoz o‘zi kelib olib ketishi mumkin</label>
          <p className="hint">Savatda “O‘zim olib ketaman” chiqadi. Yetkazish puli va eng kam buyurtma qo‘llanmaydi, kuryer chaqirilmaydi. Taom tayyor bo‘lsa mijozga xabar boradi.</p>
        </section>
      )}

      {store.pickup_enabled !== undefined && (
        <section className="card col g-3 set-sec">
          <h3>Doimiy mijozga bonus</h3>
          <label className="check-row"><input id="set-loyalty" type="checkbox" checked={f.loyalty} onChange={(e) => setF((x) => ({ ...x, loyalty: e.target.checked }))} /> Bonus yoqilsin</label>
          {f.loyalty && (
            <div className="grid-2 pf-2">
              <div><label className="field-label" htmlFor="set-every">Har nechanchi buyurtmaga</label><input id="set-every" className="input tabular" type="number" inputMode="numeric" min={2} max={50} value={f.every} onChange={(e) => setF((x) => ({ ...x, every: e.target.value }))} /></div>
              <div><label className="field-label" htmlFor="set-lpct">Chegirma, %</label><input id="set-lpct" className="input tabular" type="number" inputMode="numeric" min={1} max={50} value={f.lpct} onChange={(e) => setF((x) => ({ ...x, lpct: e.target.value }))} /></div>
            </div>
          )}
          <p className="hint">Telefon raqami bo‘yicha o‘zi hisoblanadi: yetkazilgan va olib ketilgan buyurtmalar, avvalgilari ham sanaladi. Chegirma taom narxidan va sizning hisobingizdan. Promokod bilan qo‘shilmaydi, kattarog‘i olinadi.</p>
        </section>
      )}

      {payout && <PayoutSettings storeId={store.id} />}

      {store.promo_text !== undefined && (
        <section className="card col g-3 set-sec">
          <h3>Aksiya banneri</h3>
          <div className="grid-2">
            <div>
              <label className="field-label" htmlFor="set-promo">E’lon matni</label>
              <input id="set-promo" className="input" value={f.promo} maxLength={80} placeholder="Masalan: Bugun osh -20% yoki 2 ta lag‘mon olsangiz choy bepul"
                onChange={(e) => setF({ ...f, promo: e.target.value })} />
            </div>
            <div>
              <label className="field-label" htmlFor="set-promo-days">Muddati</label>
              <select id="set-promo-days" className="select" value={f.promoDays} onChange={(e) => setF({ ...f, promoDays: e.target.value as PromoDays })}>
                {f.promoDays === 'keep' && <option value="keep">Joriy: {promoUntilLabel(store.promo_until)}</option>}
                <option value="0">Bugun oxirigacha</option>
                <option value="2">3 kun</option>
                <option value="6">7 kun</option>
                <option value="none">Muddatsiz (o‘zim o‘chiraman)</option>
              </select>
            </div>
          </div>
          {f.promo.trim().length >= 3 && (
            <div className="promo-banner" aria-label="Ko‘rinishi">
              <span className="promo-banner-ic"><TIcon name="flame" size={22} sw={2} /></span>
              <div className="col" style={{ minWidth: 0 }}>
                <span className="promo-banner-kicker">Aksiya • mijozlar shunday ko‘radi</span>
                <strong>{f.promo.trim()}</strong>
              </div>
            </div>
          )}
          <div className="between wrap g-2">
            <p className="hint">Kafe sahifasida banner va kafe kartasida “Aksiya” belgisi bo‘lib chiqadi. Muddat tugasa o‘zi yo‘qoladi. Narxlarni o‘zgartirish uchun — Mahsulotlar yoki Promokodlar bo‘limi.</p>
            {f.promo && <button type="button" className="btn btn-danger-soft btn-sm" onClick={() => setF({ ...f, promo: '', promoDays: 'none' })}>Aksiyani o‘chirish</button>}
          </div>
        </section>
      )}

      {store.needs_courier !== undefined && (
        <section className="card col g-2 set-sec">
          <h3>Kuryer</h3>
          <label className="check-row"><input type="checkbox" checked={f.needCourier} onChange={(e) => setF({ ...f, needCourier: e.target.checked })} /> Kuryer kerak — kuryer qidirilsin</label>
          <p className="hint">Kuryerlikka ariza berayotganlar hududda kuryer kerakligini ko‘radi, admin esa sizga kuryer tanlaydi. Topilgach belgini olib tashlang.</p>
        </section>
      )}

      {store.daily_report !== undefined && (
        <section className="card col g-2 set-sec">
          <h3>Kunlik hisobot</h3>
          <label className="check-row"><input type="checkbox" checked={f.report} onChange={(e) => setF({ ...f, report: e.target.checked })} /> Har kech 23:50 da Telegramga hisobot yuborilsin</label>
          <p className="hint">Bugun nechta buyurtma yetkazildi, savdo, o‘rtacha chek, kechagiga nisbatan va eng ko‘p sotilgan taom. Faqat kafe egasi va sotuvchilarga (Telegramni ulaganlarga) boradi; buyurtma bo‘lmagan kuni xabar kelmaydi.</p>
        </section>
      )}


      <div className="save-bar">
        <button type="button" className="btn btn-primary" disabled={busy} onClick={save}>{busy ? 'Saqlanmoqda...' : 'O‘zgarishlarni saqlash'}</button>
      </div>
      <QrModal store={store} open={qr} onClose={() => setQr(false)} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Kafe kartasi — mijoz "Kafe kartasiga o'tkazma" tanlasa, buyurtmadan keyin shu karta ko'rsatiladi */
/* ------------------------------------------------------------------ */
function PayoutSettings({ storeId }: { storeId: string }) {
  const { toast } = useApp();
  const [card, setCard] = useState('');
  const [holder, setHolder] = useState('');
  const [has, setHas] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let on = true;
    supabase.from('store_payout').select('card_number, card_holder').eq('store_id', storeId).maybeSingle().then(({ data, error }) => {
      if (!on) return;
      if (error) { toast(errText(error), 'error'); setHas(false); return; }
      setHas(!!data);
      if (data) { setCard(data.card_number); setHolder(data.card_holder); }
    });
    return () => { on = false; };
  }, [storeId, toast]);
  const digits = card.replace(/\D/g, '').slice(0, 16);
  const show = digits.replace(/(\d{4})(?=\d)/g, '$1 ');
  const save = async () => {
    if (digits.length !== 16) { toast('Karta raqami 16 ta raqam bo‘lsin', 'error'); return; }
    if (holder.trim().length < 2) { toast('Karta egasining ism-familiyasini yozing', 'error'); return; }
    setBusy(true);
    const { error } = await supabase.from('store_payout').upsert({ store_id: storeId, card_number: digits, card_holder: holder.trim(), updated_at: new Date().toISOString() });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    setHas(true); toast('Karta saqlandi — mijozlar endi o‘tkazma bilan to‘lay oladi');
  };
  const remove = async () => {
    setBusy(true);
    const { error } = await supabase.from('store_payout').delete().eq('store_id', storeId);
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    setHas(false); setCard(''); setHolder(''); toast('Karta o‘chirildi — o‘tkazma usuli yopildi');
  };
  return (
    <section className="card col g-3 set-sec">
      <h3>Kartaga o‘tkazma</h3>
      <p className="hint">Mijoz “Kafe kartasiga o‘tkazma”ni tanlasa, buyurtmadan keyin faqat o‘sha mijozga shu karta ko‘rsatiladi. Karta kiritilmasa — bu usul yopiq.</p>
      {has === null ? <Loader kind="inline" /> : (
        <>
          <div className="grid-2">
            <div><label className="field-label" htmlFor="po-card">Karta raqami</label>
              <input id="po-card" className="input tabular" inputMode="numeric" autoComplete="off" value={show} onChange={(e) => setCard(e.target.value)} placeholder="8600 0000 0000 0000" /></div>
            <div><label className="field-label" htmlFor="po-holder">Karta egasi</label>
              <input id="po-holder" className="input" value={holder} onChange={(e) => setHolder(e.target.value)} placeholder="Ism Familiya" /></div>
          </div>
          <div className="row g-2 wrap">
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={save}>{has ? 'Kartani yangilash' : 'Kartani saqlash'}</button>
            {has && <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={remove}>O‘tkazmani o‘chirish</button>}
            <span className={'badge ' + (has ? 'badge-green' : 'badge-amber')}>{has ? 'O‘tkazma yoqilgan' : 'O‘tkazma yopiq'}</span>
          </div>
        </>
      )}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Promokodlar — do'kon egasi o'zi yaratadi, faqat o'z do'koniga amal qiladi */
/* ------------------------------------------------------------------ */
interface Promo { id: string; code: string; pct: number; min_amount: number; max_uses: number | null; used_count: number; expires_at: string | null; active: boolean }
const emptyPromo = { code: '', pct: '10', min: '0', max: '', until: '' };

export function PromosAdmin({ store }: { store: Store }) {
  const { toast } = useApp();
  const [items, setItems] = useState<Promo[] | null>(null);
  const [np, setNp] = useState(emptyPromo);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('promos').select('*').eq('store_id', store.id).order('created_at', { ascending: false });
    if (error) { toast(errText(error), 'error'); setItems([]); return; }
    setItems((data as Promo[]) || []);
  }, [store.id, toast]);
  useEffect(() => { load(); }, [load]);

  const add = async () => {
    const code = np.code.trim().toUpperCase();
    const pct = Math.round(Number(np.pct));
    if (!/^[A-Z0-9]{3,20}$/.test(code)) { toast('Kod 3–20 ta lotin harf yoki raqam bo‘lsin (masalan NAVBAHOR10)', 'error'); return; }
    if (!(pct >= 1 && pct <= 90)) { toast('Chegirma 1% dan 90% gacha', 'error'); return; }
    if (items?.some((x) => x.code === code)) { toast('Bu kod allaqachon bor', 'error'); return; }
    const until = np.until ? new Date(np.until + 'T23:59:59+05:00').toISOString() : null;
    if (until && new Date(until) < new Date()) { toast('Tugash sanasi o‘tib ketgan', 'error'); return; }
    setBusy(true);
    const { error } = await supabase.from('promos').insert({
      store_id: store.id, code, pct, min_amount: Math.max(0, Math.round(Number(np.min) || 0)),
      max_uses: np.max ? Math.max(1, Math.round(Number(np.max))) : null, expires_at: until, active: true,
    });
    setBusy(false);
    if (error) toast(errText(error), 'error'); else { toast(code + ' qo‘shildi'); setNp(emptyPromo); load(); }
  };
  const toggle = async (p: Promo) => {
    const { error } = await supabase.from('promos').update({ active: !p.active }).eq('id', p.id);
    if (error) toast(errText(error), 'error'); else load();
  };
  const remove = async (p: Promo) => {
    const { error } = await supabase.from('promos').delete().eq('id', p.id);
    if (error) toast(errText(error), 'error'); else { toast(p.code + ' o‘chirildi', 'info'); load(); }
  };
  const state = (p: Promo) => {
    if (!p.active) return { t: 'O‘chiq', c: 'badge-amber' };
    if (p.expires_at && new Date(p.expires_at) < new Date()) return { t: 'Muddati tugagan', c: 'badge-red' };
    if (p.max_uses && p.used_count >= p.max_uses) return { t: 'Limit tugagan', c: 'badge-red' };
    return { t: 'Faol', c: 'badge-green' };
  };

  return (
    <div className="col g-4">
      <div className="between wrap g-2">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>Promokodlar</h2>
        <span className="badge badge-white tabular">{items?.length ?? 0} / 30</span>
      </div>
      <div className="notice">Promokod faqat <strong>{store.name}</strong> buyurtmalariga amal qiladi. Chegirma sizning daromadingizdan chiqadi.</div>
      <div className="card col g-3" style={{ padding: 15 }}>
        <div className="promo-form">
          <div><label className="field-label">Kod</label><input aria-label="Kod" className="input" value={np.code} maxLength={20} onChange={(e) => setNp({ ...np, code: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} placeholder="NAVBAHOR10" /></div>
          <div><label className="field-label">Chegirma, %</label><input aria-label="Chegirma, %" className="input tabular" type="number" min={1} max={90} value={np.pct} onChange={(e) => setNp({ ...np, pct: e.target.value })} /></div>
          <div><label className="field-label">Min. buyurtma, so‘m</label><input aria-label="Min. buyurtma, so‘m" className="input tabular" type="number" min={0} value={np.min} onChange={(e) => setNp({ ...np, min: e.target.value })} /></div>
          <div><label className="field-label">Necha marta (ixt.)</label><input aria-label="Necha marta (ixt.)" className="input tabular" type="number" min={1} value={np.max} onChange={(e) => setNp({ ...np, max: e.target.value })} placeholder="Cheksiz" /></div>
          <div><label className="field-label">Tugash sanasi (ixt.)</label><input aria-label="Tugash sanasi (ixt.)" className="input" type="date" value={np.until} onChange={(e) => setNp({ ...np, until: e.target.value })} /></div>
        </div>
        <button type="button" className="btn btn-primary" style={{ width: 'fit-content' }} disabled={busy} onClick={add}>Promokod qo‘shish</button>
      </div>
      {items === null ? <Loader kind="list" /> : items.length === 0 ? <Empty>Hali promokod yo‘q. Masalan, yangi mijozlar uchun 10% chegirma yarating.</Empty> : (
        <div className="card" style={{ overflowX: 'auto' }}>
          <table className="t-cards">
            <thead><tr><th>Kod</th><th>Chegirma</th><th>Min. summa</th><th>Ishlatildi</th><th>Muddat</th><th>Holat</th><th /></tr></thead>
            <tbody>{items.map((p) => {
              const st = state(p);
              return (
                <tr key={p.id}>
                  <td className="td-main"><strong>{p.code}</strong></td><td data-l="Chegirma" className="tabular">{p.pct}%</td><td data-l="Min. summa" className="tabular">{fmt(p.min_amount)}</td>
                  <td data-l="Ishlatildi" className="tabular">{p.used_count}{p.max_uses ? ' / ' + p.max_uses : ''}</td>
                  <td data-l="Muddat">{p.expires_at ? dateLabel(p.expires_at) : '—'}</td>
                  <td data-l="Holat"><span className={'badge ' + st.c}>{st.t}</span></td>
                  <td className="td-act"><div className="row g-2">
                    <button type="button" className="btn btn-outline btn-xs" onClick={() => toggle(p)}>{p.active ? 'O‘chirish' : 'Yoqish'}</button>
                    {p.used_count === 0 && <button type="button" className="btn btn-danger-soft btn-xs" onClick={() => remove(p)}>Yo‘q qilish</button>}
                  </div></td>
                </tr>
              );
            })}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Ombor jurnali                                                       */
/* ------------------------------------------------------------------ */
export function InventoryLog({ store }: { store: Store }) {
  const [rows, setRows] = useState<{ id: number; type: string; text: string; created_at: string }[] | null>(null);
  useEffect(() => {
    supabase.from('inventory_logs').select('*').eq('store_id', store.id).order('created_at', { ascending: false }).limit(150)
      .then(({ data }) => setRows(data || []));
  }, [store.id]);
  if (!rows) return <Loader kind="list" />;
  return (
    <div className="col g-4">
      <h2 style={{ fontSize: 20, fontWeight: 800 }}>Ombor harakatlari jurnali</h2>
      {!rows.length ? <Empty>Jurnal bo‘sh.</Empty> : (
        <div className="card" style={{ padding: 14 }}>
          {rows.map((l) => (
            <div key={l.id} className="row g-2 wrap" style={{ fontSize: 12, padding: '7px 0', borderTop: '1px solid var(--line)' }}>
              <strong style={{ fontFamily: 'monospace' }}>{dateTimeLabel(l.created_at)}</strong>
              <span className={'badge ' + (l.type === 'BAND' ? 'badge-amber' : l.type === 'QAYTIM' ? 'badge-ink' : 'badge-green')}>{l.type}</span>
              <span>{uz(orderNoText(l.text))}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Do'kon hisoboti                                                     */
/* ------------------------------------------------------------------ */
export function StoreStats({ store, plan }: { store: Store; plan?: Plan }) {
  const { toast } = useApp();
  const [from, setFrom] = useState(tashkentDate(new Date(Date.now() - 29 * 864e5)));
  const [to, setTo] = useState(tashkentDate());
  const [s, setS] = useState<{ revenue: number; cost: number; orders: number } | null>(null);

  useEffect(() => {
    if (!from || !to) return;
    supabase.rpc('store_stats', { p_from: from, p_to: to }).then(({ data, error }) => {
      if (error) toast(errText(error), 'error'); else setS(data as { revenue: number; cost: number; orders: number });
    });
  }, [from, to, toast]);

  const paid = store.plan_paid_until ? new Date(store.plan_paid_until) : null;
  return (
    <div className="col g-4">
      <div className="between wrap">
        <h2 style={{ fontSize: 20, fontWeight: 800 }}>Davr bo‘yicha hisob</h2>
        <div className="row g-2">
          <input className="input" type="date" aria-label="Sanadan" value={from} onChange={(e) => setFrom(e.target.value)} style={{ height: 36 }} />
          <input className="input" type="date" aria-label="Sanagacha" value={to} onChange={(e) => setTo(e.target.value)} style={{ height: 36 }} />
        </div>
      </div>
      {!s ? <Loader kind="list" /> : (
        <div className="stat-grid">
          <StatCard label="Taomlar savdosi" value={fmt(s.revenue)} />
          <StatCard label="Tannarx" value={fmt(s.cost)} />
          <StatCard label="Yalpi foyda" value={fmt(s.revenue - s.cost)} color="var(--green)" />
          <StatCard label="Yetkazilgan" value={s.orders + ' ta'} />
        </div>
      )}
      <div className="card col g-1" style={{ padding: 15, fontSize: 13 }}>
        <div>Tarif: <strong>{plan?.name || store.plan_id}</strong>{plan ? ' — ' + planPrice(plan, store.custom_price).amount + ' ' + planPrice(plan, store.custom_price).per : ''}</div>
        <div>To‘langan muddat: <strong>{paid ? dateLabel(paid) : 'to‘lanmagan'}</strong></div>
        <span style={{ fontSize: 12, color: 'var(--muted)' }}>Hisobotga faqat “Yetkazildi” holatidagi buyurtmalar kiradi. Tannarx mahsulotga kiritilgan qiymatdan olinadi.</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bugungi hisob (faqat kafe egasi)                                    */
/* ------------------------------------------------------------------ */
interface TodayData { revenue: number; yesterday: number; orders: number; delivered: number; cancelled: number; top: { name: string; qty: number }[] }

export function TodayCard({ store }: { store: Store }) {
  const [d, setD] = useState<TodayData | null>(null);
  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('store_today');
    if (!error && data) setD(data as TodayData);
  }, []);
  useEffect(() => {
    load();
    const ch = supabase.channel('store-today-' + store.id)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: 'store_id=eq.' + store.id }, () => load())
      .subscribe();
    const t = setInterval(load, 60000);
    return () => { supabase.removeChannel(ch); clearInterval(t); };
  }, [store.id, load]);
  if (!d) return null;
  const diff = d.revenue - d.yesterday;
  return (
    <section className="card today" aria-label="Bugungi hisob">
      <div className="today-main">
        <span>Bugungi tushum</span>
        <strong className="tabular">{fmt(d.revenue)}</strong>
        <small className="tabular">{d.yesterday ? <>Kecha jami {fmt(d.yesterday)}{diff > 0 ? <b> • {fmt(diff)} ko‘p</b> : null}</> : 'Kecha yetkazilgan buyurtma bo‘lmagan'}</small>
      </div>
      <dl className="today-nums">
        <div><dt>Buyurtma</dt><dd className="tabular">{d.orders}</dd></div>
        <div><dt>Yetkazildi</dt><dd className="tabular">{d.delivered}</dd></div>
        <div><dt>Bekor</dt><dd className="tabular">{d.cancelled}</dd></div>
      </dl>
      {d.top.length > 0 && <p className="today-top">Ko‘p sotildi: {d.top.map((t, i) => <span key={t.name}>{i ? ', ' : ''}<strong>{t.name}</strong> {t.qty} ta</span>)}</p>}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Mijozlar (faqat kafe egasi)                                         */
/* ------------------------------------------------------------------ */
interface CustomerRow { phone: string; name: string; orders: number; total: number; last_at: string }

export function CustomersList() {
  const { toast } = useApp();
  const [list, setList] = useState<CustomerRow[] | null>(null);
  const [all, setAll] = useState(false);
  const [black, setBlack] = useState(false);
  const [q, setQ] = useState('');
  useEffect(() => {
    supabase.rpc('store_customers').then(({ data, error }) => {
      if (error) { toast(errText(error), 'error'); setList([]); return; }
      setList((data as CustomerRow[]) || []);
    });
  }, [toast]);
  if (!list) return <Loader kind="list" />;
  const loyal = list.filter((c) => c.orders >= 2).length;
  const t = q.trim().toLowerCase(), digits = t.replace(/\D/g, '');
  const rows = list.filter((c) => (all || c.orders >= 2) && (!t || c.name.toLowerCase().includes(t) || (digits.length > 2 && c.phone.includes(digits))));
  return (
    <div className="col g-3">
      <h2 style={{ fontSize: 20, fontWeight: 800 }}>Mijozlar</h2>
      <div className="row g-2 wrap">
        <button type="button" className={'chip' + (!all && !black ? ' active' : '')} aria-pressed={!all && !black} onClick={() => { setAll(false); setBlack(false); }}>Doimiy <span className="chip-count tabular">{loyal}</span></button>
        <button type="button" className={'chip' + (all && !black ? ' active' : '')} aria-pressed={all && !black} onClick={() => { setAll(true); setBlack(false); }}>Hammasi <span className="chip-count tabular">{list.length}{list.length >= 200 ? '+' : ''}</span></button>
        <button type="button" className={'chip' + (black ? ' active' : '')} aria-pressed={black} onClick={() => setBlack(true)}>Qora ro‘yxat</button>
        {!black && <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ism yoki telefon" aria-label="Mijoz qidirish" style={{ maxWidth: 240, height: 38 }} />}
      </div>
      {black ? <Blacklist /> : <>
      {!rows.length ? <Empty>{q ? 'Mijoz topilmadi.' : all ? 'Hali yetkazilgan buyurtma yo‘q.' : 'Kamida 2 marta buyurtma olgan mijoz hali yo‘q.'}</Empty> : (
        <div className="card cu-list">
          {rows.map((c) => (
            <div key={c.phone} className="cu">
              <span className="cu-n tabular" title="Yetkazilgan buyurtmalar">{c.orders}</span>
              <div className="cu-main">
                <strong className="truncate">{c.name}</strong>
                <small className="tabular nowrap">{prettyPhone(c.phone)}</small>
                <small>{dateTimeLabel(c.last_at)}</small>
              </div>
              <strong className="tabular cu-sum">{fmt(Number(c.total))}</strong>
              <a className="cu-call" href={'tel:' + c.phone} aria-label={c.name + 'ga qo‘ng‘iroq qilish'}><TIcon name="phone" size={19} sw={2} /></a>
            </div>
          ))}
        </div>
      )}
      <span style={{ fontSize: 12, color: 'var(--muted)' }}>Faqat yetkazilgan buyurtmalar sanaladi (yetkazish puli kirmaydi). Bu ro‘yxatni faqat siz ko‘rasiz.</span>
      </>}
    </div>
  );
}
