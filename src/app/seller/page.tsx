'use client';

import { nowMs } from '@/lib/clock';
import { ErrorBox } from '@/components/ui';
import { tf, tj } from '@/lib/i18n';
import { useSection } from '@/lib/resume';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { AccessDenied, PanelLoading, PanelShell, usePanelAccess, type NavItem } from '@/components/panel/PanelShell';
import Link from 'next/link';
import { Img } from '@/components/ui';
import { QrModal } from '@/components/Catalog';
import { storeCover } from '@/lib/art';
import { dateLabel, planDue, planPrice, SUPPORT_TG, SUPPORT_TG_URL, expiryWhen, nextOpenShort, storeOpenNow } from '@/lib/format';
import { PanelPasswords } from '@/components/panel/PanelPasswords';
import { AlertSetup, OwnerAlerts, StoreAlertWarn } from '@/components/panel/AlertSetup';
import { ProBoard, ProMonth, Reviews } from '@/components/panel/ProBoard';
import { doorPath, panelHere, panelInfo } from '@/lib/panels';
import { NEW_COUNT, OPEN_ORDERS } from '@/components/OrderBell';
import { PlatformPay } from '@/components/PlatformPay';
import { FrozenScreen, useFrozen } from '@/components/panel/Frozen';
import { DeliveryBoard } from '@/components/panel/DeliveryBoard';
import { LinkCard } from '@/components/panel/LinkCard';
import { LayoutCard } from '@/components/panel/LayoutPick';
import { FirstSteps } from '@/components/panel/FirstSteps';
import { OwnerNotice } from '@/components/panel/OwnerNotice';
import { TelegramReminders } from '@/components/panel/TelegramReminders';
import { OwnerPassword, needsPassword } from '@/components/panel/OwnerPassword';
import { CustomersList, InventoryLog, OrdersBoard, PayoutSettings, ProductsAdmin, PromosAdmin, StaffAdmin, StoreSettings } from '@/components/panel/StorePanel';

/** Panel tepasidagi aniq "qaysi do‘kondasiz" kartasi: surat, nom, holat, tezkor yopish/ochish (faqat Admin) */
function StoreHero({ store, boss, sells, planName, onChanged }: { store: Store; boss: boolean; sells: boolean; planName?: string; onChanged: () => void }) {
  const { toast, ask } = useApp();
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(false);
  const live = store.status === 'APPROVED' && !!store.plan_paid_until && new Date(store.plan_paid_until).getTime() > nowMs(); // tarifi tugagan do'kon buyurtma olmaydi
  const open = live && storeOpenNow(store);
  const byAdmin = !store.is_open && !store.paused_at; // Admin paneli yopgan: sotuvchi ocholmaydi
  const toggle = async () => {
    if (!boss && store.is_open && !(await ask('Do‘kon vaqtincha yopilsinmi? Mijozlar buyurtma bera olmaydi. Ertalab 05:00 da o‘zi ochiladi.', 'Vaqtincha yopish'))) return;
    setBusy(true);
    const { error } = boss ? await supabase.from('stores').update({ is_open: !store.is_open }).eq('id', store.id) : await supabase.rpc('seller_set_open', { p_open: !store.is_open });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); onChanged(); return; }
    toast(store.is_open ? 'Buyurtma qabul qilish to‘xtatildi' : 'Buyurtma qabul qilish yoqildi');
    onChanged();
  };
  return (
    <div className="store-hero">
      <Img src={store.banner_url} alt={store.name} fallback={storeCover(store.name, store.category)} className="store-hero-img" />
      <div className="store-hero-info">
        <span className="store-hero-kicker">{store.category}{planName ? ' • ' + planName : ''}</span>
        <strong className="truncate" style={{ fontSize: 18, letterSpacing: '-0.02em' }}>{store.name}</strong>
        <span className={'store-hero-status ' + (open ? 'on' : 'off')}>
          <i />{open ? 'Hozir buyurtma qabul qilinmoqda' : !live ? 'Mijozlarga ko‘rinmaydi' : store.is_open ? tf('Ish vaqti emas — {0}', nextOpenShort(store)) : sells && byAdmin ? 'Admin paneli yopgan' : 'Buyurtma qabul qilish to‘xtatilgan'}
        </span>
      </div>
      <div className="store-hero-actions">
        <Link href={'/store/?slug=' + encodeURIComponent(store.slug)} className="btn btn-outline btn-sm">Mijoz ko‘rinishi</Link>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setQr(true)}>QR kod</button>
        {(boss || (sells && live && !byAdmin)) && (
          <button type="button" className={'btn btn-sm ' + (store.is_open ? 'btn-outline' : 'btn-primary')} disabled={busy} onClick={toggle}>
            {store.is_open ? 'Vaqtincha yopish' : 'Qabulni yoqish'}
          </button>
        )}
      </div>
      <QrModal kit duty={boss} store={store} open={qr} onClose={() => setQr(false)} />
    </div>
  );
}

/** Menyu bo'sh: sotuvchi darrov taom qo'shadi, egasi esa Sotuvchi paneliga yo'l oladi */
function FirstDish({ store, onGo }: { store: Store; onGo?: () => void }) {
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    let on = true;
    supabase.from('products').select('id').eq('store_id', store.id).limit(1).then(({ data, error }) => { if (on && !error) setEmpty(!(data || []).length); });
    return () => { on = false; };
  }, [store.id]);
  if (!empty) return null;
  return (
    <div className="card first-dish">
      <div><strong>Menyu hali bo‘sh</strong><span>{onGo ? 'Birinchi mahsulotni qo‘shing — mijozlar shundan keyin buyurtma beradi.' : 'Taomlarni Sotuvchi panelida qo‘shasiz. Ochish uchun uning parolini yozasiz.'}</span></div>
      {onGo ? <button type="button" className="btn btn-primary" onClick={onGo}>Mahsulot qo‘shish</button>
        : <Link href={doorPath(store.slug, 'sotuvchi')} className="btn btn-primary">Sotuvchi paneli</Link>}
    </div>
  );
}

export default function SellerPage() {
  const { status, profile } = usePanelAccess(['seller', 'manager', 'super_admin'], '/seller/');
  // Uch panel uch xil ish qiladi (033; baza ham tekshiradi): PRO — tushum va karta, Admin — boshqaruv, Sotuvchi — buyurtma va taomlar
  const isOwner = profile?.role === 'seller' || profile?.role === 'super_admin';
  const boss = profile?.panel === 'admin';
  const sells = !!profile && !isOwner && !boss;
  const { plans } = useApp();
  const [store, setStore] = useState<Store | null | undefined>(undefined);
  const [picked, setSection] = useSection('seller', 'orders');
  // Bildirishnomadan kelsa — Jamoa bo'limi ochiladi
  useEffect(() => { if (new URLSearchParams(window.location.search).get('b') === 'staff') setSection('staff'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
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
      ? supabase.from('stores').select('*').eq('id', profile.store_id).maybeSingle()
      : supabase.from('stores').select('*').eq('owner_id', profile.id).maybeSingle();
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

  const nav: NavItem[] = isOwner ? [{ key: 'stats', label: 'Tushum', icon: 'chart-bar' }]
    : boss ? [
      { key: 'orders', label: 'Buyurtmalar', icon: 'receipt', badge: newCount },
      { key: 'staff', label: 'Jamoa', icon: 'users', badge: apps },
      { key: 'panels', label: 'Parollar', icon: 'lock', badge: noPass },
      { key: 'store', label: 'Do‘kon sozlamalari', icon: 'settings' },
      { key: 'promos', label: 'Promokodlar', icon: 'discount' },
      { key: 'customers', label: 'Mijozlar', icon: 'address-book' },
    ] : [
      { key: 'orders', label: 'Buyurtmalar', icon: 'receipt', badge: newCount },
      { key: 'products', label: 'Mahsulotlar', icon: 'package' },
      { key: 'inventory', label: 'Ombor jurnali', icon: 'list-check' },
      { key: 'delivery', label: 'Yetkazish', icon: 'motorbike' },
    ];
  const here = panelInfo(panelHere(profile, store) || 'sotuvchi');
  const section = nav.some((n) => n.key === picked) ? picked : nav[0].key;
  const plan = plans.find((p) => p.id === store.plan_id);
  const due = planDue(store, plans);
  const paid = store.plan_paid_until ? new Date(store.plan_paid_until) : null;
  const left = paid ? paid.getTime() - nowMs() : -1;
  const pay = <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="warn-link">{SUPPORT_TG}</a>;
  const warn = store.status === 'BLOCKED' ? 'Do‘kon muzlatilgan. Oxirgi zakazlarni tugating, keyin panel yopiladi.'
    : !paid || left <= 0 ? <>{tj('{0} tugagan — do‘kon mijozlarga ko‘rinmaydi. Oxirgi zakazlarni tugating, keyin panel muzlaydi. To‘lov: {1}', plan?.is_trial ? 'Sinov muddati' : 'Tarif muddati', pay)}</>
      : left <= 864e5 ? <>{tj('{0} — tarif {1} da tugaydi, keyin do‘kon muzlaydi. To‘lov: {2}', <strong>Obunani uzaytiring</strong>, expiryWhen(store.plan_paid_until as string), pay)}</>
        : left <= 3 * 864e5 ? <>{tj('Tarif {0} da tugaydi. Uzaytirish: {1}', expiryWhen(store.plan_paid_until as string), pay)}</> : null;

  if (needsPassword(profile) && (!isOwner || store.status === 'APPROVED')) return <OwnerPassword storeName={store.name} />;

  return (
    <PanelShell role={isOwner ? 'seller' : profile.role} title={tf('{0} paneli', here.title)} icon={here.icon} subtitle={store.name} nav={nav} section={section} onSection={setSection} warn={warn} viewOrders={boss} noGuide={isOwner || section !== nav[0].key}
      hero={(section === 'orders' || section === 'store') && <StoreHero store={store} boss={boss} sells={sells} planName={plan?.name} onChanged={loadStore} />}>
      {isOwner && (
        <div className="col g-4">
          <OwnerNotice storeId={store.id} />
          {store.status === 'APPROVED' && <OwnerAlerts slug={store.slug} />}
          {store.status === 'APPROVED' && left <= 864e5 && due.amount !== 0 && <PlatformPay amount={due.amount} planName={due.plan?.name} storeName={store.name} app={store} phone={store.phone} renew />}
          {store.status === 'PENDING' && <div className="notice">Do‘kon hali tasdiqlanmagan. Tasdiqlangach panellar to‘liq ishlaydi.</div>}
          {store.status === 'APPROVED' && <FirstSteps store={store} />}
          {store.status === 'APPROVED' && <LinkCard store={store} />}
          {store.status === 'APPROVED' && <LayoutCard key={'k' + store.layout} store={store} onSaved={loadStore} />}
          <ProMonth />
          <ProBoard />
          <PayoutSettings storeId={store.id} />
          <div className="card col g-1" style={{ padding: 15, fontSize: 13.5 }}>
            <div>{tj('Tarif: {0}{1}', <strong>{plan?.name || store.plan_id}</strong>, plan ? ' — ' + planPrice(plan, store.custom_price).amount + ' ' + planPrice(plan, store.custom_price).per : '')}</div>
            <div>{tj('To‘langan muddat: {0}', <strong>{paid ? dateLabel(paid) : 'to‘lanmagan'}</strong>)}</div>
          </div>
          <TelegramReminders hideWhenLinked kind="owner" />
          <Link href={doorPath(store.slug)} className="btn btn-outline">Boshqa panelga o‘tish</Link>
        </div>
      )}
      {!isOwner && store.status === 'PENDING' && <div className="notice">Do‘kon hali tasdiqlanmagan. Tasdiqlangach buyurtmalar shu yerga tushadi.</div>}
      {section === 'orders' && sells && <FirstDish store={store} onGo={() => setSection('products')} />}
      {section === 'orders' && sells && <AlertSetup place="top" />}
      {section === 'orders' && boss && store.status === 'APPROVED' && <FirstSteps store={store} admin onSettings={() => { setSection('store'); window.scrollTo({ top: 0 }); }} />}
      {section === 'orders' && boss && store.status === 'APPROVED' && <StoreAlertWarn />}
      {section === 'delivery' && <DeliveryBoard store={store} />}
      {section === 'store' && store.status === 'APPROVED' && <div className="col g-4"><LinkCard store={store} /><LayoutCard key={'k' + store.layout} store={store} onSaved={loadStore} /></div>}
      {section === 'orders' && <OrdersBoard store={store} onNewCount={setNewCount} view={!sells} />}
      {/* Yordamchi kartalar buyurtmalardan keyin — ish paytida birinchi bo'lib buyurtma ko'rinadi */}
      {section === 'orders' && <div className="after-orders">{boss ? <TelegramReminders hideWhenLinked kind="admin" /> : <AlertSetup place="bottom" />}</div>}
      {section === 'products' && <ProductsAdmin store={store} plan={plan} />}
      {section === 'staff' && <StaffAdmin store={store} onChange={() => setBump((n) => n + 1)} />}
      {section === 'panels' && <PanelPasswords store={store} onChange={() => setBump((n) => n + 1)} />}
      {section === 'promos' && <PromosAdmin store={store} />}
      {section === 'store' && <StoreSettings key={store.id} store={store} onSaved={loadStore} />}
      {section === 'customers' && <div className="col g-5"><CustomersList /><Reviews /></div>}
      {section === 'inventory' && <InventoryLog store={store} />}
    </PanelShell>
  );
}
