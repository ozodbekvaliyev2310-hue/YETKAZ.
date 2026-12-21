'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { STORE_TYPES, deliveryQuote, districtIdOf, haversineKm, storeOpenNow } from '@/lib/format';
import { catTheme } from '@/lib/art';
import type { Product, Store } from '@/lib/types';
import { ProductCard, StoreCard } from '@/components/Catalog';
import { Empty, Loader } from '@/components/ui';
import { LoadMore } from '@/components/Net';
import { IconSearch, TIcon } from '@/components/Icons';

type Sort = 'near' | 'rating' | 'popular' | 'open';

export default function HomePage() {
  const { location, search, setSearch, setLocOpen, districts } = useApp();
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
      const { data } = await supabase.from('products').select('*').eq('is_active', true).gt('stock', 0)
        .ilike('name', '%' + qs.replace(/[%_\\]/g, '') + '%').order('created_at', { ascending: false }).limit(20);
      if (on) setProducts((data as Product[]) || []);
    }, 350);
    return () => { on = false; clearTimeout(t); };
  }, [qs]);
  useEffect(() => { setShown(12); }, [cat, sort, search]);

  const q = search.trim().toLowerCase();
  const dist = (s: Store) => haversineKm(s.lat, s.lng, location.lat, location.lng);

  const storeList = useMemo(() => {
    if (!stores) return [];
    let list = stores.filter((s) => {
      if (cat !== 'Barchasi' && s.category !== cat) return false;
      if (sort === 'open' && !storeOpenNow(s)) return false;
      if (q && !s.name.toLowerCase().includes(q) && !s.category.toLowerCase().includes(q)) return false;
      return true;
    });
    const avg = (s: Store) => (s.rating_count ? s.rating_sum / s.rating_count : 0);
    // Ochiq do'konlar doim yuqorida
    // Avval sizga yetkazadigan va ochiq kafelar; yetkazishi yoqilmagan yoki tumaningizga yetkazmaydiganlar pastda
    const did = districtIdOf(districts, location.regionId, location.city);
    const rank = (s: Store) => (deliveryQuote(s, did).status === 'ok' ? 2 : 0) + (storeOpenNow(s) ? 1 : 0);
    const openFirst = (a: Store, b: Store) => rank(b) - rank(a);
    if (sort === 'rating') list = [...list].sort((a, b) => openFirst(a, b) || avg(b) - avg(a));
    else if (sort === 'popular') list = [...list].sort((a, b) => openFirst(a, b) || b.rating_count - a.rating_count);
    else list = [...list].sort((a, b) => openFirst(a, b) || dist(a) - dist(b));
    return list;
  }, [stores, cat, sort, q, location, districts]); // eslint-disable-line react-hooks/exhaustive-deps

  const storeMap = useMemo(() => new Map((stores || []).map((s) => [s.id, s])), [stores]);

  const prodList = useMemo(() => products.filter((p) => {
    const st = storeMap.get(p.store_id);
    if (!st) return false;
    if (cat !== 'Barchasi' && st.category !== cat) return false;
    return true;
  }).slice(0, 12), [products, storeMap, q, cat]);

  const myDistrict = districtIdOf(districts, location.regionId, location.city);
  const nearOpen = (stores || []).filter((s) => storeOpenNow(s) && deliveryQuote(s, myDistrict).status === 'ok').length;
  // Bo'limlar: faqat joyi bor turlar, har birida hozir nechta ochiq ekani
  const catStats = useMemo(() => STORE_TYPES.map((c) => {
    const list = (stores || []).filter((s) => s.category === c);
    return { c, total: list.length, open: list.filter((s) => storeOpenNow(s)).length };
  }).filter((x) => x.total > 0).sort((a, b) => b.open - a.open || b.total - a.total), [stores]);
  const openCount = storeList.filter((s) => storeOpenNow(s)).length;

  return (
    <div className="col g-6">
      {/* Yashil tepa blok: qidiruv va qisqa ma'lumot */}
      <section className="sa-hero">
        <h1 className="sa-title">Bugun nima buyurtma qilamiz?</h1>
        <div className="sa-search">
          <IconSearch size={18} />
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Osh, lavash, pitsa, kafe nomi..." aria-label="Qidirish" />
        </div>
        <div className="sa-chips no-scrollbar">
          <span className="sa-chip"><TIcon name="building-store" size={15} />{stores ? (nearOpen ? nearOpen + ' ta kafe hozir sizga yetkazadi' : 'Hozir sizga yetkazadigan kafe yo‘q') : storeErr ? 'Aloqa yo‘q' : 'Yuklanmoqda...'}</span>
        </div>
      </section>

      {/* Platforma bannerlari (haqiqiy imkoniyatlar, soxta aksiya yo'q) */}
      <section className="banners no-scrollbar" aria-label="Imkoniyatlar">
        <Link href="/orders/" className="banner b-amber">
          <span className="banner-ic"><TIcon name="truck-delivery" size={22} /></span>
          <span className="banner-txt"><strong>Ro‘yxatdan o‘tmasdan buyurtma</strong><span>Ism, telefon va manzil kifoya — kuryerni jonli kuzating</span></span>
        </Link>
        <Link href="/pricing/" className="banner b-green">
          <span className="banner-ic"><TIcon name="chef-hat" size={22} /></span>
          <span className="banner-txt"><strong>Kafe yoki oshxonangiz bormi?</strong><span>YETKAZ’ga ulaning — menyu, buyurtma, kuryer bitta panelda</span></span>
        </Link>
        <button type="button" className="banner b-blue" onClick={() => setLocOpen(true)}>
          <span className="banner-ic"><TIcon name="map-pin" size={22} /></span>
          <span className="banner-txt"><strong>Manzilingizni aniqlang</strong><span>Yaqin kafelar va aniq yetkazish narxi chiqadi</span></span>
        </button>
      </section>

      {/* Bo'limlar — hammasi ko'rinadi, har birida nechta joy ochiq; tanlangan bo'lim qayta bosilsa bekor bo'ladi */}
      {stores === null && !storeErr && (
        <section className="cat-grid" aria-hidden="true">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="cat-tile is-sk">
              <span className="ci sk" />
              <span className="cat-tile-text"><span className="sk sk-line w80" /><span className="sk sk-line w55 thin" /></span>
            </div>
          ))}
        </section>
      )}
      {catStats.length > 0 && (
        <section className="cat-grid" aria-label="Bo‘limlar">
          {catStats.map(({ c, total, open }) => {
            const t = catTheme(c);
            const on = cat === c;
            return (
              <button key={c} type="button" className={'cat-tile' + (on ? ' active' : '')} onClick={() => setCat(on ? 'Barchasi' : c)} aria-pressed={on}
                title={on ? 'Bekor qilish' : c + ' — ' + open + ' ta ochiq'}>
                <span className="ci" style={{ background: t.bg, color: t.dark }}><TIcon name={t.icon} size={20} sw={1.8} /></span>
                <span className="cat-tile-text">
                  <strong className="truncate">{c}</strong>
                  <span className={'cat-tile-count' + (open ? ' on' : '')}>{open ? open + ' ta ochiq' : 'Hozir yopiq'}{total > open ? ' • ' + total + ' ta' : ''}</span>
                </span>
                {on && <span className="cat-tile-x" aria-hidden="true">×</span>}
              </button>
            );
          })}
        </section>
      )}

      {/* Do'konlar */}
      <section id="stores-section" className="col g-3">
        <div className="sec-head">
          <h2>{cat === 'Barchasi' ? 'Yaqin oshxona va kafelar' : cat}{stores ? <span className="sec-sub" style={{ marginLeft: 8 }}>{storeList.length} ta • {openCount} ochiq</span> : null}</h2>
          <select className="select" style={{ width: 'auto', minWidth: 150, height: 36 }} value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Saralash">
            <option value="near">Eng yaqin</option>
            <option value="rating">Yuqori reyting</option>
            <option value="popular">Ko‘p baholangan</option>
            <option value="open">Faqat ochiq</option>
          </select>
        </div>
        {stores === null ? (storeErr ? <LoadMore onMore={loadStores} busy={false} done={false} error={storeErr} /> : <Loader kind="cards" />) : (
          <div className="grid-3">
            {storeList.length ? storeList.slice(0, shown).map((s) => <StoreCard key={s.id} s={s} />) : stores.length ? (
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
