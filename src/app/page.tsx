'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { STORE_TYPES, deliveryQuote, districtIdOf, fmt, storeOpenNow } from '@/lib/format';
import { catTheme, productArt } from '@/lib/art';
import type { Product, Store } from '@/lib/types';
import { ProductCard, StoreCard } from '@/components/Catalog';
import { Empty, Img, Loader } from '@/components/ui';
import { LoadMore } from '@/components/Net';
import { IconSearch, TIcon } from '@/components/Icons';

type Sort = 'near' | 'rating' | 'popular' | 'open';
const salePct = (p: Product) => Math.round((((p.old_price || p.price) - p.price) / (p.old_price || p.price || 1)) * 100);

export default function HomePage() {
  const { location, search, setSearch, setLocOpen, districts, favorites, favOnly, setFavOnly } = useApp();
  const [sales, setSales] = useState<Product[]>([]);
  const [stores, setStores] = useState<Store[] | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [cat, setCat] = useState('Barchasi');
  const [sort, setSort] = useState<Sort>('near');

  const [storeErr, setStoreErr] = useState<string | null>(null);
  const [shown, setShown] = useState(12); // boshida faqat 12 ta joy kartasi; pastga tushgan sari yana 12 tadan

  // Kirishda faqat joylar ro'yxati (rasmlar brauzerda ekranga yaqinlashganda yuklanadi)
  const loadStores = useCallback(async () => {
    setStoreErr(null);
    const { data, error } = await supabase.from('stores').select('*').eq('status', 'APPROVED').gte('plan_paid_until', new Date().toISOString()).limit(300);
    if (error) { setStoreErr(errText(error)); return; }
    setStores((data as Store[]) || []);
  }, []);
  useEffect(() => { loadStores(); }, [loadStores]);
  useEffect(() => {
    const retry = () => { if (!stores) loadStores(); };
    window.addEventListener('yetkaz:online', retry);
    return () => window.removeEventListener('yetkaz:online', retry);
  }, [stores, loadStores]);

  // Taomlar bosh sahifada faqat qidirilganda chiqadi (kirishda yuklanmaydi)
  const qs = search.trim();
  useEffect(() => {
    if (qs.length < 2) { setProducts([]); return; }
    let on = true;
    const t = setTimeout(async () => {
      const { data } = await supabase.from('products').select('*').eq('is_active', true).eq('sold_out', false).gt('stock', 0)
        .ilike('name', '%' + qs.replace(/[%_\\]/g, '') + '%').order('created_at', { ascending: false }).limit(20);
      if (on) setProducts((data as Product[]) || []);
    }, 350);
    return () => { on = false; clearTimeout(t); };
  }, [qs]);
  useEffect(() => { setShown(12); }, [cat, sort, search, favOnly]);

  // Aksiyalar: eski narxi ko'rsatilgan taomlar (yengil so'rov, kafelar ro'yxatidan keyin yuklanadi)
  const hasStores = !!stores?.length;
  useEffect(() => {
    if (!hasStores) return;
    let on = true;
    supabase.from('products').select('*').eq('is_active', true).eq('sold_out', false).gt('stock', 0).not('old_price', 'is', null)
      .order('created_at', { ascending: false }).limit(60)
      .then(({ data }) => { if (on) setSales(((data as Product[]) || []).filter((p) => (p.old_price || 0) > p.price)); });
    return () => { on = false; };
  }, [hasStores]);

  const q = search.trim().toLowerCase();

  const storeList = useMemo(() => {
    if (!stores) return [];
    let list = stores.filter((s) => {
      if (favOnly && !favorites.includes(s.id)) return false;
      if (cat !== 'Barchasi' && s.category !== cat) return false;
      if (sort === 'open' && !storeOpenNow(s)) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.category.toLowerCase().includes(q)) return false;
      return true;
    });
    const avg = (s: Store) => (s.rating_count ? s.rating_sum / s.rating_count : 0);
    // Ochiq do'konlar doim yuqorida
    // Avval sizga yetkazadigan va ochiq kafelar; yetkazishi yoqilmagan yoki tumaningizga yetkazmaydiganlar pastda
    const did = districtIdOf(districts, location.regionId, location.city);
    const rank = (s: Store) => (deliveryQuote(s, did, 0, location.mfy).status === 'ok' ? 2 : 0) + (storeOpenNow(s) ? 1 : 0);
    const openFirst = (a: Store, b: Store) => rank(b) - rank(a);
    // Tavsiya: sizga yetkazadigan va ochiqlar → yetkazish arzoni → reyting
    const fee = (s: Store) => { const x = deliveryQuote(s, did, 0, location.mfy); return x.status === 'ok' ? x.areaFee : 1e9; };
    if (sort === 'rating') list = [...list].sort((a, b) => openFirst(a, b) || avg(b) - avg(a));
    else if (sort === 'popular') list = [...list].sort((a, b) => openFirst(a, b) || b.rating_count - a.rating_count);
    else list = [...list].sort((a, b) => openFirst(a, b) || fee(a) - fee(b) || avg(b) - avg(a));
    return list;
  }, [stores, cat, sort, q, location, districts, favOnly, favorites]); // eslint-disable-line react-hooks/exhaustive-deps

  const storeMap = useMemo(() => new Map((stores || []).map((s) => [s.id, s])), [stores]);

  const prodList = useMemo(() => products.filter((p) => {
    const st = storeMap.get(p.store_id);
    if (!st) return false;
    if (cat !== 'Barchasi' && st.category !== cat) return false;
    return true;
  }).slice(0, 12), [products, storeMap, q, cat]);

  const myDistrict = districtIdOf(districts, location.regionId, location.city);
  const saleList = useMemo(() => sales.filter((p) => {
    const s = storeMap.get(p.store_id);
    return !!s && (cat === 'Barchasi' || s.category === cat) && storeOpenNow(s) && deliveryQuote(s, myDistrict, 0, location.mfy).status === 'ok';
  }).sort((a, b) => salePct(b) - salePct(a)).slice(0, 10), [sales, storeMap, cat, myDistrict, location.mfy]);
  // Bo'limlar: faqat joyi bor turlar
  const catStats = useMemo(() => STORE_TYPES.map((c) => {
    const list = (stores || []).filter((s) => s.category === c);
    return { c, total: list.length, open: list.filter((s) => storeOpenNow(s)).length };
  }).filter((x) => x.total > 0).sort((a, b) => b.open - a.open || b.total - a.total), [stores]);
  const openCount = storeList.filter((s) => storeOpenNow(s)).length;

  return (
    <div className="col g-4 home">
      <h1 className="home-title">Bugun nima buyurtma qilamiz?</h1>
      <div className="sa-search">
        <IconSearch size={18} />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Osh, lavash, pitsa, kafe nomi..." aria-label="Qidirish" />
      </div>

      {/* Bo'limlar — bitta qatorda, o'ngga suriladi */}
      {stores === null && !storeErr && (
        <div className="cat-bar" aria-hidden="true">{[0, 1, 2, 3].map((i) => <span key={i} className="sk sk-chip" />)}</div>
      )}
      {stores !== null && (stores.length > 0 || favOnly) && (
        <section className="cat-bar no-scrollbar" aria-label="Bo‘limlar">
          <button type="button" className={'chip' + (cat === 'Barchasi' && !favOnly ? ' active' : '')} onClick={() => { setCat('Barchasi'); setFavOnly(false); }} aria-pressed={cat === 'Barchasi' && !favOnly}>Hammasi</button>
          {favOnly && (
            <button type="button" className="chip active" onClick={() => setFavOnly(false)} aria-pressed="true"><TIcon name="heart" size={16} sw={2} />Sevimlilar<span aria-hidden="true">×</span></button>
          )}
          {catStats.map(({ c, total, open }) => {
            const t = catTheme(c);
            const on = cat === c;
            return (
              <button key={c} type="button" className={'chip' + (on ? ' active' : '')} onClick={() => setCat(on ? 'Barchasi' : c)} aria-pressed={on}
                title={c + ' — ' + open + ' ta ochiq' + (total > open ? ', jami ' + total : '')}>
                <span style={{ color: on ? undefined : t.dark, display: 'inline-flex' }}><TIcon name={t.icon} size={17} sw={1.9} /></span>{c}
              </button>
            );
          })}
        </section>
      )}

      {/* Aksiyalar: kafe o'zi chegirma qo'ygan taomlar (faqat ochiq va sizga yetkazadigan kafelardan) */}
      {!favOnly && !q && saleList.length > 0 && (
        <section className="col g-2" aria-label="Aksiyalar">
          <div className="sec-head"><h2>Aksiyalar</h2><span className="sec-sub">{saleList.length} ta taom</span></div>
          <div className="sale-row no-scrollbar">
            {saleList.map((p) => {
              const st = storeMap.get(p.store_id) as Store;
              return (
                <Link key={p.id} href={'/store/?slug=' + encodeURIComponent(st.slug)} className="card sale-card">
                  <Img src={p.image_url} alt="" fallback={productArt(p.name, p.category)} className="sale-img" />
                  <span className="sale-txt">
                    <strong className="truncate">{p.name}</strong>
                    <small className="truncate">{st.name}</small>
                    <span className="tabular"><b>{fmt(p.price)}</b> <s>{fmt(p.old_price as number)}</s></span>
                  </span>
                  <span className="sale-pct tabular">-{salePct(p)}%</span>
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {/* Do'konlar */}
      <section id="stores-section" className="col g-3">
        <div className="sec-head">
          <div className="row g-2" style={{ alignItems: 'baseline', minWidth: 0 }}>
            <h2>{favOnly ? 'Sevimli kafelar' : cat === 'Barchasi' ? 'Kafelar' : cat}</h2>
            {stores && stores.length > 0 ? <span className="sec-sub">{openCount} ta ochiq{storeList.length > openCount ? ' • jami ' + storeList.length : ''}</span> : null}
          </div>
          {stores && stores.length > 1 && <select className="sort-mini" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Saralash">
            <option value="near">Tavsiya</option>
            <option value="rating">Reyting</option>
            <option value="popular">Ommabop</option>
            <option value="open">Faqat ochiq</option>
          </select>}
        </div>
        {stores === null ? (storeErr ? <LoadMore onMore={loadStores} busy={false} done={false} error={storeErr} /> : <Loader kind="cards" />) : (
          <div className="grid-3">
            {storeList.length ? storeList.slice(0, shown).map((s) => <StoreCard key={s.id} s={s} />) : favOnly ? (
              <Empty>{favorites.length ? 'Sevimli kafelar bu bo‘limda topilmadi.' : 'Hali sevimli kafe yo‘q. Kafe yonidagi yurakchani bossangiz, shu yerda turadi.'}</Empty>
            ) : stores.length ? (
              <Empty>Bu bo‘limda joy topilmadi. Boshqa bo‘limni tanlang yoki qidiruvni o‘zgartiring.</Empty>
            ) : (
              <div className="empty-hero">
                <span className="empty-hero-ic"><TIcon name="building-store" size={34} /></span>
                <strong>Bu hududda kafelar endi ulanmoqda</strong>
                <p>YETKAZ yangi ishga tushdi. Birinchi kafelar tez orada shu yerda paydo bo‘ladi.</p>
                <div className="row g-2 wrap" style={{ justifyContent: 'center' }}>
                  <Link href="/pricing/" className="btn btn-primary">Kafemni qo‘shish</Link>
                  <button type="button" className="btn btn-outline" onClick={() => setLocOpen(true)}>Boshqa hudud</button>
                </div>
              </div>
            )}
          </div>
        )}
        {stores !== null && storeList.length > shown && (
          <LoadMore onMore={() => setShown((n) => n + 12)} busy={false} done={false} label={'Yana joylar (' + (storeList.length - shown) + ' ta)'} />
        )}
      </section>

      {/* Qidiruv bo'yicha topilgan taomlar (faqat qidirilganda) */}
      {qs.length >= 2 && prodList.length > 0 && (
        <section className="col g-3">
          <div className="sec-head">
            <h2>Topilgan taomlar</h2>
            <span className="sec-sub">{prodList.length} ta</span>
          </div>
          <div className="h-scroll no-scrollbar">
            {prodList.map((p) => <ProductCard key={p.id} p={p} storeName={storeMap.get(p.store_id)?.name || ''} />)}
          </div>
        </section>
      )}

    </div>
  );
}
