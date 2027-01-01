'use client';

import { nowMs } from '@/lib/clock';
import { ErrorBox } from '@/components/ui';
import { tf, tj } from '@/lib/i18n';
import { useSection } from '@/lib/resume';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import type { Product, Store } from '@/lib/types';
import { fetchAll } from '@/lib/all';
import { KitchenBoard } from '@/components/panel/KitchenBoard';
import { PairsEditor } from '@/components/panel/PairsEditor';
import { SaleCard } from '@/components/panel/SaleCard';
import { AccessDenied, PanelHub, PanelLoading, PanelShell, usePanelAccess, type HubRow, type NavItem } from '@/components/panel/PanelShell';
import { QrModal } from '@/components/Catalog';
import { MENU_SECTIONS, SHOP_SECTIONS, dateLabel, planDue, planPrice, longPlan, monthlyPlan, trialWaits, SUPPORT_TG, SUPPORT_TG_URL, expiryWhen, fmt, hoursLabel, nextOpenShort, prettyPhone, storeOpenNow } from '@/lib/format';
import { PanelPasswords } from '@/components/panel/PanelPasswords';
import { CashBoard } from '@/components/panel/CashBoard';
import { PanelTour } from '@/components/panel/PanelTour';
import { InviteShop } from '@/components/panel/InviteShop';
import { AlertSetup, OwnerAlerts } from '@/components/panel/AlertSetup';
import { ProBoard, ProMonth, TodayBox, Reviews } from '@/components/panel/ProBoard';
import { panelInfo } from '@/lib/panels';
import { NEW_COUNT, OPEN_ORDERS } from '@/components/OrderBell';
import { PlatformPay } from '@/components/PlatformPay';
import { FrozenScreen, useFrozen } from '@/components/panel/Frozen';
import { DeliveryBoard } from '@/components/panel/DeliveryBoard';
import { LinkCard } from '@/components/panel/LinkCard';
import { LayoutCard } from '@/components/panel/LayoutPick';
import { NoCourier } from '@/components/panel/NoCourier';
import { FirstSteps } from '@/components/panel/FirstSteps';
import { OwnerNotice } from '@/components/panel/OwnerNotice';
import { TelegramReminders } from '@/components/panel/TelegramReminders';
import { OwnerPassword, needsPassword } from '@/components/panel/OwnerPassword';
import { CustomersList, InventoryLog, OrdersBoard, PaperPick, PayoutSettings, ProductsAdmin, PromosAdmin, StaffAdmin, StoreSettings, type SetPart } from '@/components/panel/StorePanel';

/** Panel tepasidagi holat: do'kon ochiqmi. Bosilsa — vaqtincha yopiladi yoki ochiladi */
function OpenPill({ store, boss, onChanged }: { store: Store; boss: boolean; onChanged: () => void }) {
  const { toast, ask } = useApp();
  const [busy, setBusy] = useState(false);
  const live = store.status === 'APPROVED' && !!store.plan_paid_until && new Date(store.plan_paid_until).getTime() > nowMs(); // tarifi tugagan do'kon buyurtma olmaydi
  const open = live && storeOpenNow(store);
  const locked = !boss && !store.is_open && !store.paused_at; // egasi yopgan: sotuvchi ocholmaydi
  const toggle = async () => {
    if (!live) { toast('Do‘kon hozir mijozlarga ko‘rinmaydi', 'info'); return; }
    if (locked) { toast('Do‘konni egasi yopgan. Uni egasi ochadi', 'info'); return; }
    if (store.is_open && !(await ask(boss ? 'Do‘kon yopilsinmi? Mijozlar buyurtma bera olmaydi. Ochish uchun shu tugmani yana bosasiz.' : 'Do‘kon vaqtincha yopilsinmi? Mijozlar buyurtma bera olmaydi. Ertalab 05:00 da o‘zi ochiladi.', 'Vaqtincha yopish'))) return;
    setBusy(true);
    const { error } = boss ? await supabase.from('stores').update({ is_open: !store.is_open }).eq('id', store.id) : await supabase.rpc('seller_set_open', { p_open: !store.is_open });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); onChanged(); return; }
    toast(store.is_open ? 'Buyurtma qabul qilish to‘xtatildi' : 'Buyurtma qabul qilish yoqildi');
    onChanged();
  };
  const label = open ? 'Ochiq' : !live ? 'Ko‘rinmaydi' : store.is_open ? nextOpenShort(store) : 'Yopiq';
  return <button type="button" className={'open-pill ' + (open ? 'on' : 'off')} disabled={busy} onClick={toggle} aria-label={tf('Do‘kon holati: {0}', label)}><i />{label}</button>;
}

/** Yoniga taklif: qaysi mahsulotga nima taklif qilinadi */
function Pairs({ store, onDone }: { store: Store; onDone: () => void }) {
  const [items, setItems] = useState<Product[] | null>(null);
  useEffect(() => { let on = true; fetchAll<Product>((a, z) => supabase.from('products').select('*').eq('store_id', store.id).order('id').range(a, z)).then(({ data }) => { if (on) setItems((data as Product[]) || []); }); return () => { on = false; }; }, [store.id]);
  return items ? <PairsEditor pairs={store.pairs || null} items={items} base={store.category === 'Do‘kon' ? SHOP_SECTIONS : MENU_SECTIONS} onClose={onDone} onSaved={onDone} onAdd={onDone} /> : <PanelLoading />;
}

/** Kam kerak bo'limlar: hammasi “Do‘kon” (sotuvchida “Yana”) ichida */
const SECTIONS: Record<string, string> = {
  vaqt: 'Ish vaqti', yetkaz: 'Yetkazish', nom: 'Nomi va telefon', rasm: 'Rasm va ko‘rinish', manzil: 'Manzil', bonus: 'Aksiya va bonus', promos: 'Promokodlar',
  customers: 'Mijozlar', staff: 'Jamoa', panels: 'Parollar', havola: 'QR kod va havola', xabar: 'Ovoz va Telegram', inventory: 'Ombor jurnali', delivery: 'O‘zim yetkazaman', tarif: 'Tarif va to‘lov', dost: '1 oy bepul olish', chegirma: 'Chegirma', yoniga: 'Yoniga taklif',
};
const PARTS: SetPart[] = ['vaqt', 'yetkaz', 'nom', 'rasm', 'manzil', 'bonus', 'xabar'];
const SELLER_IN = ['xabar', 'inventory', 'yoniga'], OWNER_IN = Object.keys(SECTIONS).filter((k) => !['inventory', 'yoniga'].includes(k));

export default function SellerPage() {
  const { status, profile } = usePanelAccess(['seller', 'manager', 'super_admin'], '/seller/');
  // 067: Egasi — do'kon ma'lumoti va tushum; Sotuvchi — faqat mahsulot (zakazni ko'radi); zakazni kuryer qabul qiladi va yetkazadi
  const isOwner = profile?.role === 'seller' || profile?.role === 'super_admin';
  const boss = isOwner || profile?.panel === 'admin';
  const { plans } = useApp();
  const [store, setStore] = useState<Store | null | undefined>(undefined);
  const [picked, setSection] = useSection('seller', '');
  // Bildirishnomadan kelsa — Jamoa bo'limi ochiladi
  useEffect(() => { const b = new URLSearchParams(window.location.search).get('b'); if (b === 'staff' || b === 'tarif') setSection(b); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [newCount, setNewCount] = useState(0);
  // Yangi buyurtmalar soni qaysi bo'limda tursa ham to'g'ri (umumiy qo'ng'iroqdan keladi)
  useEffect(() => {
    const n = (e: Event) => setNewCount(Number((e as CustomEvent).detail) || 0), o = () => setSection('orders');
    window.addEventListener(NEW_COUNT, n); window.addEventListener(OPEN_ORDERS, o);
    return () => { window.removeEventListener(NEW_COUNT, n); window.removeEventListener(OPEN_ORDERS, o); };
  }, [setSection]);
  const [noPass, setNoPass] = useState(0); // paroli hali qo'yilmagan panellar
  const [apps, setApps] = useState(0); // kuryer bo'lmoqchi bo'lganlar
  const [bump, setBump] = useState(0);
  const ownStore = boss ? store?.id : undefined;
  useEffect(() => {
    if (!ownStore) return;
    const f = () => { if (!document.hidden) supabase.from('courier_applications').select('id').eq('store_id', ownStore).eq('status', 'NEW').limit(100).then(({ data }) => { if (data) setApps(data.length); }); };
    supabase.from('profiles').select('panel').eq('store_id', ownStore).not('panel', 'is', null).then(({ data, error }) => { if (!error) { const has = ((data as { panel: string }[]) || []).map((p) => p.panel); setNoPass(['sotuvchi', 'kuryer'].filter((k) => !has.includes(k)).length); } });
    f(); const t = setInterval(f, 60000); return () => clearInterval(t);
  }, [ownStore, picked, bump]);

  const [loadErr, setLoadErr] = useState('');
  const loadStore = useCallback(async () => {
    if (!profile) return;
    const q = profile.store_id
      ? supabase.rpc('stores_full').select('*').eq('id', profile.store_id).maybeSingle()
      : supabase.rpc('stores_full').select('*').eq('owner_id', profile.id).maybeSingle();
    const { data, error } = await q;
    if (error) { setLoadErr(errText(error)); return; } // internet uzildi: ochiq panel joyida turadi
    setLoadErr(''); setStore((old) => { const n = (data as Store) || null; return old && n && JSON.stringify(old) === JSON.stringify(n) ? old : n; }); // o'zgarmagan bo'lsa ekran qayta chizilmaydi
  }, [profile]);
  useEffect(() => { if (status === 'ok') loadStore(); }, [status, loadStore]);
  // Boshqa telefondan yopilgan, 05:00 da o'zi ochilgan yoki tarifi uzaytirilgan do'kon holati ekranda eskirib qolmasin
  useEffect(() => {
    if (status !== 'ok') return;
    const f = () => { if (!document.hidden) loadStore(); };
    const t = setInterval(f, 60000);
    document.addEventListener('visibilitychange', f);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', f); };
  }, [status, loadStore]);
  useEffect(() => { if (!loadErr) return; window.addEventListener('yetkaz:online', loadStore); const t = setTimeout(loadStore, 8000); return () => { window.removeEventListener('yetkaz:online', loadStore); clearTimeout(t); }; }, [loadErr, loadStore]);

  const frozen = useFrozen(store);
  if (status === 'loading') return <PanelLoading />;
  if (status === 'denied' || !profile || (profile.role === 'super_admin' && !profile.store_id)) return <AccessDenied profile={profile!} need="do‘kon egalari va menejerlar" />;
  if (store === undefined) return loadErr ? <ErrorBox text={loadErr} onRetry={loadStore} /> : <PanelLoading />;
  if (!store) return <div className="notice red">Sizga do‘kon biriktirilmagan. Administrator bilan bog‘laning.</div>;
  if (frozen === undefined) return <PanelLoading />;
  if (frozen) return <FrozenScreen store={store} owner={isOwner} />;

  const inside = boss ? OWNER_IN.filter((k) => !['tarif', 'dost'].includes(k) || isOwner) : SELLER_IN;
  const nav: NavItem[] = [
    ...(boss ? [{ key: 'store', label: 'Do‘kon', icon: 'building-store', badge: apps + noPass }, ...(isOwner ? [{ key: 'stats', label: 'Tushum', icon: 'cash' }] : [])] : [{ key: 'products', label: 'Mahsulot', icon: 'package' }]),
    { key: 'orders', label: 'Zakazlar', icon: 'receipt', badge: newCount },
    ...(boss ? [] : [{ key: 'store', label: 'Yana', icon: 'layout-grid' }]),
  ];
  const here = panelInfo(boss ? 'pro' : 'sotuvchi');
  const section = nav.some((n) => n.key === picked) || inside.includes(picked) ? picked : nav[0].key;
  const parent = nav.some((n) => n.key === section) ? undefined : 'store';
  const plan = plans.find((p) => p.id === store.plan_id);
  const due = planDue(store, plans);
  const paid = store.plan_paid_until ? new Date(store.plan_paid_until) : null;
  const left = paid ? paid.getTime() - nowMs() : -1;
  const pay = <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="warn-link">{SUPPORT_TG}</a>;
  const waits = trialWaits(store); // sinov hali boshlanmagan (078)
  const warn = store.status === 'BLOCKED' ? 'Do‘kon muzlatilgan. Oxirgi zakazlarni tugating, keyin panel yopiladi.'
    : waits ? <>{tj('{0} Mahsulot joylang va kuryerni ulang: {1} kun shundan keyin sanaladi. Ko‘pi bilan {2} gacha kutamiz.', <strong>Sinov hali boshlanmadi.</strong>, plan?.period_days ?? 7, expiryWhen(store.trial_wait_until as string))}</>
    : !paid || left <= 0 ? <>{tj('{0} tugagan — do‘kon mijozlarga ko‘rinmaydi. Oxirgi zakazlarni tugating, keyin panel muzlaydi. To‘lov: {1}', plan?.is_trial ? 'Sinov muddati' : 'Tarif muddati', pay)}</>
      : left <= 864e5 ? <>{tj('{0} — tarif {1} da tugaydi, keyin do‘kon muzlaydi. To‘lov: {2}', <strong>Obunani uzaytiring</strong>, expiryWhen(store.plan_paid_until as string), pay)}</>
        : left <= 3 * 864e5 ? <>{tj('Tarif {0} da tugaydi. Uzaytirish: {1}', expiryWhen(store.plan_paid_until as string), pay)}</> : null;
  const live = left > 0;
  const payNow = isOwner && store.status === 'APPROVED' && left <= 3 * 864e5 && due.amount !== 0;

  if (needsPassword(profile) && (!isOwner || store.status === 'APPROVED')) return <OwnerPassword storeName={store.name} />;

  const home = () => { setSection('store'); window.scrollTo({ top: 0 }); };
  const saved = () => { loadStore(); home(); };
  const areas = store.delivery_areas || [];
  const row = (key: string, icon: string, text = '', badge = 0): HubRow => ({ key, label: SECTIONS[key], icon, text, badge });
  const site: HubRow[] = [
    ...(profile.role === 'super_admin' ? [] : [{ key: 'yordam', label: 'YETKAZGO’ga yozish', icon: 'message-circle', text: 'Muammo yoki taklif', href: '/yordam/' }]),
    { key: 'sayt', label: 'Do‘konni mijozdek ko‘rish', icon: 'search', href: '/store/?slug=' + encodeURIComponent(store.slug) },
    { key: 'profil', label: isOwner ? 'Profil, parol va chiqish' : 'Profil va chiqish', icon: 'user', href: '/profile/' },
  ];
  const groups = boss ? [
    { title: 'Do‘kon', rows: [
      row('vaqt', 'clock', hoursLabel(store)),
      row('yetkaz', 'truck-delivery', areas.length ? tf('{0} ta tuman', areas.length) : store.delivery_fee === null ? 'Narx yozilmagan' : fmt(store.delivery_fee)),
      row('nom', 'edit', [store.name, prettyPhone(store.phone)].filter(Boolean).join(' • ')),
      row('rasm', 'layout-grid', store.banner_url ? 'Do‘kon rasmi va logotipi' : 'Do‘kon rasmi yo‘q'),
      row('manzil', 'map-pin', [store.district, store.mfy].filter(Boolean).join(', ')),
    ] },
    ...(isOwner ? [{ title: 'Bonus', rows: [row('dost', 'discount', '2 ta do‘kon olib keling')] }] : []),
    { title: 'Mijozlar', rows: [
      row('chegirma', 'discount', store.sale_pct ? tf('Yoqilgan: {0}%', store.sale_pct) : 'O‘chiq'),
      row('havola', 'qrcode', 'Instagram, eshik va stol uchun'),
      row('bonus', 'flame', store.promo_text || (store.loyalty_every ? tf('Har {0}-buyurtmaga {1}%', store.loyalty_every, store.loyalty_pct || 0) : 'O‘chiq')),
      row('promos', 'discount', 'Chegirma kodi'),
      row('customers', 'address-book', 'Kim, necha marta olgan, izohlar'),
    ] },
    { title: 'Ishchilar', rows: [
      row('staff', 'users', apps ? tf('{0} ta yangi ariza', apps) : 'Kuryerlar', apps),
      row('panels', 'lock', noPass ? 'Parol qo‘yilmagan' : 'Sotuvchi va kuryer paroli', noPass),
      row('delivery', 'motorbike', 'Kuryersiz ishlasangiz'),
    ] },
    { title: 'Boshqa', rows: [
      row('xabar', 'bell', 'Zakaz ovozi, xabar, chek qog‘ozi'),
      ...(isOwner ? [row('tarif', 'credit-card', waits ? 'Sinov hali boshlanmadi' : paid ? tf('{0} gacha', dateLabel(paid)) : 'To‘lanmagan')] : []),
      ...site,
    ] },
  ] : [{ title: 'Yana', rows: [
    row('xabar', 'bell', 'Zakaz ovozi, xabar, chek qog‘ozi'),
    row('yoniga', 'plus', 'Zakazga suv, non kabilarni taklif qilish'),
    row('inventory', 'list-check', 'Mahsulot kirim-chiqimi'),
    ...site,
  ] }];
  const part = PARTS.find((p) => p === section);

  return (
    <PanelShell role={isOwner ? 'seller' : profile.role} title={store.name} icon={here.icon} subtitle={tf('{0} paneli', here.title)} nav={nav} section={section} parent={parent} sectionTitle={SECTIONS[section]} onSection={setSection}
      warn={section === nav[0].key || section === 'tarif' ? warn && <>{warn}{payNow && section !== 'tarif' && <button type="button" className="btn btn-primary btn-sm" style={{ marginTop: 10, width: '100%' }} onClick={() => { setSection('tarif'); window.scrollTo({ top: 0 }); }}>To‘lash</button>}</> : null}
      status={<OpenPill store={store} boss={boss} onChanged={loadStore} />}>
      {store.status === 'PENDING' && section === nav[0].key && <div className="notice" style={{ marginBottom: 12 }}>Do‘kon hali tasdiqlanmagan. Tasdiqlangach mijozlar buyurtma bera boshlaydi.</div>}
      {section === nav[0].key && live && <NoCourier store={store} boss={boss} />}
      {section === nav[0].key && store.status === 'APPROVED' && <PanelTour who={boss ? 'egasi' : 'sotuvchi'} />}
      {section === nav[0].key && isOwner && <OwnerNotice storeId={store.id} />}
      {section === (boss ? 'orders' : nav[0].key) && <AlertSetup place="bar" onOpen={() => { setSection('xabar'); window.scrollTo({ top: 0 }); }} />}
      {section === 'orders' && (boss ? <OrdersBoard store={store} onNewCount={setNewCount} onSelf={() => { setSection('delivery'); window.scrollTo({ top: 0 }); }} /> : <KitchenBoard store={store} />)}
      {section === 'store' && isOwner && store.status === 'APPROVED' && <TodayBox onOpen={() => { setSection('stats'); window.scrollTo({ top: 0 }); }} />}
      {section === 'store' && boss && store.status === 'APPROVED' && <FirstSteps store={store} onGo={(k) => { setSection(k); window.scrollTo({ top: 0 }); }} />}
      {section === 'products' && !boss && <ProductsAdmin store={store} plan={plan} onStore={loadStore} />}
      {section === 'delivery' && <><DeliveryBoard store={store} />{!isOwner && <CashBoard />}</>}
      {section === 'chegirma' && <SaleCard store={store} onSaved={loadStore} />}
      {section === 'yoniga' && <Pairs store={store} onDone={() => { loadStore(); home(); }} />}
      {section === 'stats' && <div className="col g-4"><CashBoard /><ProBoard /><ProMonth /><PayoutSettings storeId={store.id} /></div>}
      {section === 'store' && <PanelHub groups={groups} onPick={(k) => { setSection(k); window.scrollTo({ top: 0 }); }} />}

      {part && <div className="col g-4">
        {part === 'rasm' && <LayoutCard key={'k' + store.layout} store={store} onSaved={loadStore} />}
        {part === 'xabar' && <><AlertSetup place="top" /><AlertSetup place="bottom" /><PaperPick />{boss && <OwnerAlerts slug={store.slug} />}</>}
        {(part !== 'xabar' || (isOwner && store.daily_report !== undefined)) && <StoreSettings key={store.id + part} store={store} part={part} onSaved={saved} />}
      </div>}
      {section === 'havola' && <div className="col g-4"><LinkCard store={store} /><QrOpen store={store} duty={boss} /></div>}
      {section === 'staff' && <StaffAdmin store={store} onChange={() => setBump((n) => n + 1)} />}
      {section === 'panels' && <PanelPasswords store={store} onChange={() => setBump((n) => n + 1)} />}
      {section === 'promos' && <PromosAdmin store={store} />}
      {section === 'customers' && <div className="col g-5"><CustomersList store={store} /><Reviews /></div>}
      {section === 'inventory' && <InventoryLog store={store} />}
      {section === 'dost' && <InviteShop store={store} />}
      {section === 'tarif' && <div className="col g-4">
        <div className="card col g-1" style={{ padding: 15, fontSize: 14 }}>
          <div>{tj('Tarif: {0}{1}', <strong>{plan?.name || store.plan_id}</strong>, plan ? ' — ' + planPrice(plan, store.custom_price, store.launch_price).amount + ' ' + planPrice(plan, store.custom_price, store.launch_price).per : '')}</div>
          <div>{tj('To‘langan muddat: {0}', <strong>{waits ? 'sinov hali boshlanmadi' : paid ? dateLabel(paid) : 'to‘lanmagan'}</strong>)}</div>
          {due.amount !== null && <div>{tj('Keyingi to‘lov: {0}', <strong className="tabular">{due.was ? <s className="was">{fmt(due.was)}</s> : null}{fmt(due.amount)} ({due.name})</strong>)}</div>}
        </div>
        {isOwner && store.status === 'APPROVED' && <NextPlan store={store} onDone={loadStore} />}
        {payNow && <PlatformPay amount={due.amount} was={due.was} planName={due.name} storeName={store.name} app={store} phone={store.phone} renew />}
        <TelegramReminders kind="plan" />
      </div>}
    </PanelShell>
  );
}

/** Keyingi to'lov: oylik yoki 3 oylik (birinchi oydan keyin, 078). Hozirgi to'langan muddat o'zgarmaydi */
function NextPlan({ store, onDone }: { store: Store; onDone: () => void }) {
  const { plans, toast } = useApp();
  const [busy, setBusy] = useState(false);
  const month = monthlyPlan(plans), long = longPlan(plans), cur = plans.find((p) => p.id === store.plan_id);
  if (!month || !long || cur?.is_custom || store.custom_price != null) return null;
  if (!store.first_used) return <p className="hint">{tj('{0} oylik tarif ({1}) birinchi oydan keyin shu yerda ochiladi.', long.months, fmt(long.price))}</p>;
  const pick = async (id: string) => {
    if (id === store.plan_id || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc('choose_plan', { p_plan: id });
    setBusy(false);
    if (error) toast(errText(error), 'error'); else { toast('Keyingi to‘lov tanlandi. To‘langan muddatingiz o‘zgarmadi'); onDone(); }
  };
  return (
    <div><span className="field-label">Keyingi to‘lovni tanlang</span>
      <div className="plan-pick">{[month, long].map((p) => { const pr = planPrice(p, null, store.launch_price); return (
        <button key={p.id} type="button" className={'plan-opt' + (store.plan_id === p.id ? ' active' : '')} aria-pressed={store.plan_id === p.id} disabled={busy} onClick={() => pick(p.id)}><strong>{p.name}</strong><span className="tabular">{pr.amount} {pr.per}</span></button>); })}</div>
    </div>
  );
}

function QrOpen({ store, duty }: { store: Store; duty: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card col g-3" style={{ padding: 15 }}>
      <strong>QR kod</strong>
      <p className="hint">Eshik, kassa va stollarga qo‘yasiz. Mijoz skanerlasa, do‘koningiz ochiladi.</p>
      <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>QR kodni ochish</button>
      <QrModal kit duty={duty} store={store} open={open} onClose={() => setOpen(false)} />
    </section>
  );
}
