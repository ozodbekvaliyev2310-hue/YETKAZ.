'use client';

import { useSection } from '@/lib/resume';
import { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase } from '@/lib/supabase';
import type { Store } from '@/lib/types';
import { AccessDenied, PanelLoading, PanelShell, usePanelAccess, type NavItem } from '@/components/panel/PanelShell';
import Link from 'next/link';
import { Img } from '@/components/ui';
import { QrModal, QrWelcome } from '@/components/Catalog';
import { storeCover } from '@/lib/art';
import { SUPPORT_TG, SUPPORT_TG_URL, expiryWhen, nextOpenLabel, storeOpenNow } from '@/lib/format';
import { OwnerNotice } from '@/components/panel/OwnerNotice';
import { TelegramReminders } from '@/components/panel/TelegramReminders';
import { OwnerPassword, needsPassword } from '@/components/panel/OwnerPassword';
import { CustomersList, InventoryLog, OrdersBoard, ProductsAdmin, PromosAdmin, StaffAdmin, StoreSettings, StoreStats, TodayCard } from '@/components/panel/StorePanel';

/** Panel tepasidagi aniq "qaysi kafedasiz" kartasi: surat, nom, holat, tezkor yopish/ochish */
function StoreHero({ store, isOwner, planName, onChanged }: { store: Store; isOwner: boolean; planName?: string; onChanged: () => void }) {
  const { toast } = useApp();
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(false);
  const open = storeOpenNow(store);
  const toggle = async () => {
    setBusy(true);
    const { error } = await supabase.from('stores').update({ is_open: !store.is_open }).eq('id', store.id);
    setBusy(false);
    if (error) { toast('Saqlanmadi: ' + error.message); return; }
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
          <i />{open ? 'Hozir buyurtma qabul qilinmoqda' : store.is_open ? 'Ish vaqti emas — ' + nextOpenLabel(store).replace('Yopiq • ', '').replace(' da', ' da ochiladi').replace('ochiladi ochiladi', 'ochiladi') : 'Buyurtma qabul qilish to‘xtatilgan'}
        </span>
      </div>
      <div className="store-hero-actions">
        <Link href={'/store/?slug=' + encodeURIComponent(store.slug)} className="btn btn-outline btn-sm">Mijoz ko‘rinishi</Link>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setQr(true)}>QR kod</button>
        {isOwner && (
          <button type="button" className={'btn btn-sm ' + (store.is_open ? 'btn-outline' : 'btn-primary')} disabled={busy} onClick={toggle}>
            {store.is_open ? 'Vaqtincha yopish' : 'Qabulni yoqish'}
          </button>
        )}
      </div>
      <QrModal store={store} open={qr} onClose={() => setQr(false)} />
    </div>
  );
}

/** Menyu bo'sh: yangi egasi panelga kirganda nima qilishni darrov ko'radi */
function FirstDish({ store, onGo }: { store: Store; onGo: () => void }) {
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    let on = true;
    supabase.from('products').select('id').eq('store_id', store.id).limit(1).then(({ data, error }) => { if (on && !error) setEmpty(!(data || []).length); });
    return () => { on = false; };
  }, [store.id]);
  if (!empty) return null;
  return (
    <div className="card first-dish">
      <div><strong>Menyu hali bo‘sh</strong><span>Birinchi mahsulotni qo‘shing — mijozlar shundan keyin buyurtma beradi.</span></div>
      <button type="button" className="btn btn-primary" onClick={onGo}>Mahsulot qo‘shish</button>
    </div>
  );
}

export default function SellerPage() {
  const { status, profile } = usePanelAccess(['seller', 'manager', 'super_admin'], '/seller/');
  const isOwner = profile?.role === 'seller' || profile?.role === 'super_admin';
  const { plans } = useApp();
  const [store, setStore] = useState<Store | null | undefined>(undefined);
  const [picked, setSection] = useSection('seller', 'orders');
  // Bildirishnomadan kelsa — Jamoa bo'limi ochiladi
  useEffect(() => { if (new URLSearchParams(window.location.search).get('b') === 'staff') setSection('staff'); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [newCount, setNewCount] = useState(0);
  const [apps, setApps] = useState(0); // kuryer bo'lmoqchi bo'lganlar
  const [bump, setBump] = useState(0);
  const ownStore = isOwner ? store?.id : undefined;
  useEffect(() => {
    if (!ownStore) return;
    const f = () => { if (!document.hidden) supabase.from('courier_applications').select('id').eq('store_id', ownStore).eq('status', 'NEW').limit(100).then(({ data }) => setApps((data || []).length)); };
    f(); const t = setInterval(f, 60000); return () => clearInterval(t);
  }, [ownStore, picked, bump]);

  const loadStore = useCallback(async () => {
    if (!profile) return;
    const q = profile.store_id
      ? supabase.from('stores').select('*').eq('id', profile.store_id).maybeSingle()
      : supabase.from('stores').select('*').eq('owner_id', profile.id).maybeSingle();
    const { data } = await q;
    setStore((data as Store) || null);
  }, [profile]);
  useEffect(() => { if (status === 'ok') loadStore(); }, [status, loadStore]);

  if (status === 'loading') return <PanelLoading />;
  if (status === 'denied' || !profile || (profile.role === 'super_admin' && !profile.store_id)) return <AccessDenied profile={profile!} need="do‘kon egalari va menejerlar" />;
  if (store === undefined) return <PanelLoading />;
  if (!store) return <div className="notice red">Sizga do‘kon biriktirilmagan. Administrator bilan bog‘laning.</div>;

  const nav: NavItem[] = [
    { key: 'orders', label: 'Buyurtmalar', icon: 'receipt', badge: newCount },
    { key: 'products', label: 'Mahsulotlar', icon: 'package' },
    ...(isOwner ? [{ key: 'staff', label: 'Jamoa', icon: 'users', badge: apps }, { key: 'promos', label: 'Promokodlar', icon: 'discount' }, { key: 'store', label: 'Kafe sozlamalari', icon: 'settings' }, { key: 'customers', label: 'Mijozlar', icon: 'address-book' }, { key: 'stats', label: 'Hisobot', icon: 'chart-bar' }] : []),
    { key: 'inventory', label: 'Ombor jurnali', icon: 'list-check' },
  ];
  const section = nav.some((n) => n.key === picked) ? picked : 'orders';
  const plan = plans.find((p) => p.id === store.plan_id);
  const paid = store.plan_paid_until ? new Date(store.plan_paid_until) : null;
  const left = paid ? paid.getTime() - Date.now() : -1;
  const pay = <a href={SUPPORT_TG_URL} target="_blank" rel="noopener noreferrer" className="warn-link">{SUPPORT_TG}</a>;
  const warn = store.status === 'BLOCKED' ? 'Do‘kon bloklangan — mijozlarga ko‘rinmaydi.'
    : !paid || left <= 0 ? <>Tarif muddati tugagan — do‘kon mijozlarga ko‘rinmaydi. Obunani yangilash: {pay}</>
      : left <= 864e5 ? <><strong>Obunani uzaytiring</strong> — tarif {expiryWhen(store.plan_paid_until as string)} da tugaydi. To‘lov: {pay}</>
        : left <= 3 * 864e5 ? <>Tarif {expiryWhen(store.plan_paid_until as string)} da tugaydi. Uzaytirish: {pay}</> : null;
  const soon = !!paid && left > 0 && left <= 3 * 864e5;

  if (needsPassword(profile) && (!isOwner || store.status === 'APPROVED')) return <OwnerPassword storeName={store.name} />;

  return (
    <PanelShell role={isOwner ? 'seller' : profile.role} subtitle={store.name} nav={nav} section={section} onSection={setSection} warn={warn}
      hero={(section === 'orders' || section === 'store') && <StoreHero store={store} isOwner={isOwner} planName={plan?.name} onChanged={loadStore} />}>
      {isOwner && <OwnerNotice storeId={store.id} />}
      {(soon || section === 'store') && section !== 'orders' && <TelegramReminders hideWhenLinked={section !== 'store'} />}
      {section === 'orders' && isOwner && <FirstDish store={store} onGo={() => setSection('products')} />}
      {section === 'orders' && isOwner && <TodayCard store={store} />}
      {section === 'orders' && <OrdersBoard store={store} onNewCount={setNewCount} />}
      {/* Yordamchi kartalar buyurtmalardan keyin — ish paytida birinchi bo'lib buyurtma ko'rinadi */}
      {section === 'orders' && <div className="after-orders"><TelegramReminders hideWhenLinked />{isOwner && store.status === 'APPROVED' && !!paid && left > 0 && <QrWelcome store={store} />}</div>}
      {section === 'products' && <ProductsAdmin store={store} plan={plan} />}
      {section === 'staff' && isOwner && <StaffAdmin store={store} onChange={() => setBump((n) => n + 1)} />}
      {section === 'promos' && isOwner && <PromosAdmin store={store} />}
      {section === 'store' && isOwner && <StoreSettings key={store.id + store.name} store={store} onSaved={loadStore} />}
      {section === 'customers' && isOwner && <CustomersList />}
      {section === 'stats' && isOwner && <StoreStats store={store} plan={plan} />}
      {section === 'inventory' && <InventoryLog store={store} />}
    </PanelShell>
  );
}
