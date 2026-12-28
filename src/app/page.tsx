'use client';

import { hasCyr, lotin } from '@/lib/search';
import { tf, tj } from '@/lib/i18n';
import { InstallCard } from '@/components/Install';
import { LangHero } from '@/components/Lang';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { fmt, freeTrial, paidTrial } from '@/lib/format';
import { productArt } from '@/lib/art';
import { useRouter } from 'next/navigation';
import { fastRpc } from '@/lib/fast';
import { StoreLink } from '@/components/StoreLink';
import { takeDraft, writeDraft } from '@/lib/resume';
import type { Product, Store } from '@/lib/types';
import { ProductCard, StoreCard } from '@/components/Catalog';
import { Empty, Img, Loader } from '@/components/ui';
import { LoadMore } from '@/components/Net';
import { WindowList } from '@/components/WindowList';
import { CourierJoin } from '@/components/CourierJoin';
import { IconSearch, TIcon } from '@/components/Icons';

type Sort = 'near' | 'rating' | 'popular' | 'open';
const salePct = (p: Product) => Math.round((((p.old_price || p.price) - p.price) / (p.old_price || p.price || 1)) * 100);

const PAGE = 10; // kafelar 10 tadan yuklanadi, saralash serverda
interface HomeData { items: Store[]; total: number; open: number; cats: { c: string; total: number; open: number }[] }
type SaleProduct = Product & { store_name: string; store_slug: string };

/** Kafeni ko'rib ortga qaytganda ro'yxat boshidan emas, qolgan joyidan davom etadi */
const HEAD = 12; // kuryerlik qatoridan oldingi kafelar: 1, 2 va 3 ustunda ham to'liq qator bo'ladi
let memo: { key: string; at: number; y: number; data: HomeData; sales: SaleProduct[]; sort: Sort } | null = null;
const MEMO_MS = 5 * 60000;
const KEPT = 'yetkaz_bosh_v1';
function readKept(): { key: string; at: number; data: HomeData; sales: SaleProduct[] } | null {
  try { const v = JSON.parse(localStorage.getItem(KEPT) || 'null'); return v && Date.now() - v.at < 864e5 && Array.isArray(v.data?.items) ? v : null; } catch { return null; }
}

export default function HomePage() {
  const { plans, settings, location, locSaved, search, setSearch, setLocOpen, favorites, favOnly, setFavOnly } = useApp();
  const [first] = useState(() => (memo && Date.now() - memo.at < MEMO_MS ? memo : null));
  const [sort, setSort] = useState<Sort>(first?.sort || 'near');
  // Sayt qayta ochilganda: saralash va qidiruv ham joyida (birinchi yuklashdan oldin ishlaydi)
  useEffect(() => { const b = takeDraft<{ sort: Sort; search: string }>('bosh'); if (b && !memo) { setSort(b.sort); if (b.search) { setSearch(b.search); setQ(b.search.trim()); } } }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const seen = useRef(false);
  useEffect(() => { if (!seen.current) { seen.current = true; return; } writeDraft('bosh', { sort, search }); }, [sort, search]);
  const [data, setData] = useState<HomeData | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sales, setSales] = useState<SaleProduct[]>([]);
  const [products, setProducts] = useState<SaleProduct[]>([]);
  const gen = useRef(0); // eski so'rov javobi yangisini buzmasligi uchun

  const [q, setQ] = useState(search.trim()); // har harfda so'rov yubormaslik uchun kechiktiriladi
  useEffect(() => { const t = setTimeout(() => setQ(search.trim()), 300); return () => clearTimeout(t); }, [search]);
  const favKey = favOnly ? favorites.join() : '';
  const key = JSON.stringify([location.regionId, location.city, location.mfy || '', sort, q, favOnly, favKey]);

  const fetchPage = useCallback(async (from: number, limit: number) => {
    const ask = (text: string) => fastRpc<HomeData>('home_stores', {
      p_region: location.regionId, p_district: location.city, p_mfy: location.mfy || '', p_category: null,
      p_q: text || null, p_sort: sort, p_ids: favOnly ? favorites : null, p_offset: from, p_limit: limit,
    });
    const r = await ask(lotin(q)); // "палов" → "palov"; topilmasa, yozilganicha ham qidiriladi (nomi kirillcha kafe)
    return hasCyr(q) && !r.error && !(r.data as HomeData | null)?.total ? ask(q) : r;
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Ortga qaytganda eski ro'yxat darhol ko'rinadi, orqa fonda jimgina yangilanadi (yangi kafe, ochiq/yopiq, narx) */
  const refresh = useCallback(async (count: number) => {
    const my = ++gen.current;
    let items: HomeData['items'] = []; let last: HomeData | null = null;
    for (let from = 0; from < Math.max(count, PAGE); from += 30) {
      const { data: r, error } = await fetchPage(from, Math.min(30, Math.max(count, PAGE) - from));
      if (error || my !== gen.current) return; // internet yo'q — eskisi turaveradi
      last = r as HomeData;
      const have = new Set(items.map((s) => s.id));
      items = [...items, ...last.items.filter((s) => !have.has(s.id))];
    }
    const d = last;
    if (d) setData((old) => {
      const have = new Set(items.map((s) => s.id));
      const more = (old?.items.slice(count) || []).filter((s) => !have.has(s.id)); // shu orada yuklangan keyingilari
      return { ...d, items: [...items, ...more] };
    });
  }, [fetchPage]);

  const load = useCallback(async (from: number) => {
    const my = from ? gen.current : ++gen.current;
    setBusy(true); setErr(null);
    const { data: r, error } = await fetchPage(from, PAGE);
    if (my !== gen.current) return;
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    const d = r as HomeData;
    setData((old) => {
      if (!from || !old) return d;
      const have = new Set(old.items.map((s) => s.id));
      const fresh = d.items.filter((s) => !have.has(s.id));
      // hech narsa qo'shilmasa — ro'yxat tugagan (yuklash paytida tartib o'zgargan bo'lishi mumkin)
      return { ...d, items: [...old.items, ...fresh], total: fresh.length ? d.total : old.items.length };
    });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  const used = useRef(false);
  useEffect(() => {
    if (locSaved === null) return; // saqlangan manzil hali o'qilmadi
    if (!used.current && first && first.key === key) {
      used.current = true;
      setData(first.data); setSales(first.sales);
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, first.y)));
      refresh(first.data.items.length);
      return;
    }
    const fresh = !used.current;
    used.current = true;
    // Oldingi kirishdagi ro'yxat darhol ko'rinadi, yangisi orqa fonda keladi
    const k = fresh ? readKept() : null;
    if (k && k.key === key) { setData(k.data); setSales(k.sales); refresh(PAGE); return; }
    setData(null);
    load(0);
  }, [key, load, refresh, locSaved, first]);

  // Ilova orqa fonda turib qaytganda (5 daqiqadan keyin) ro'yxat o'zi yangilanadi: ochiq/yopiq, yangi kafe, narx
  const shownAt = useRef(0);
  useEffect(() => { shownAt.current = Date.now(); }, [data]);
  const count = data?.items.length || 0;
  useEffect(() => {
    const on = () => { if (!document.hidden && count && Date.now() - shownAt.current > MEMO_MS) { shownAt.current = Date.now(); refresh(count); } };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, [count, refresh]);

  // Asosiy ro'yxat (filtrsiz) telefonda saqlanadi
  useEffect(() => {
    if (!data || sort !== 'near' || q || favOnly) return;
    try { localStorage.setItem(KEPT, JSON.stringify({ key, at: Date.now(), data: { ...data, items: data.items.slice(0, PAGE) }, sales })); } catch { /* xotira to'la */ }
  }, [data, sales, key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Kafe sahifasi qobig'i oldindan tayyor turadi (hamma kafe uchun bitta)
  const router = useRouter();
  useEffect(() => { const t = setTimeout(() => router.prefetch('/store/'), 600); return () => clearTimeout(t); }, [router]);

  // Sahifadan chiqayotganda joyini eslab qolamiz
  const live = useRef({ key, data, sales, sort, y: 0 });
  live.current = { ...live.current, key, data, sales, sort };
  useEffect(() => {
    const on = () => { live.current.y = window.scrollY; };
    window.addEventListener('scroll', on, { passive: true });
    return () => {
      window.removeEventListener('scroll', on);
      const l = live.current;
      memo = l.data ? { key: l.key, at: Date.now(), y: l.y, data: l.data, sales: l.sales, sort: l.sort } : null;
    };
  }, []);

  // Aksiyalar va qidirilgan taomlar — yengil alohida so'rov
  const has = !!data;
  useEffect(() => {
    if (!has || favOnly) return;
    let on = true;
    const base = { p_region: location.regionId, p_district: location.city, p_mfy: location.mfy || '', p_category: null };
    if (q.length >= 2) {
      const ask = (text: string) => supabase.rpc('home_products', { ...base, p_q: text, p_limit: 12 });
      ask(lotin(q)).then((a) => (hasCyr(q) && !a.error && !a.data?.length ? ask(q) : a)).then(({ data: r }) => { if (on) setProducts((r as SaleProduct[]) || []); });
    }
    else { setProducts([]); if (!q) supabase.rpc('home_products', base).then(({ data: r }) => { if (on) setSales((r as SaleProduct[]) || []); }); }
    return () => { on = false; };
  }, [has, q, favOnly, location.regionId, location.city, location.mfy]);

  const stores = data?.items || [];
  const total = data?.total || 0;
  const trial = freeTrial(plans), paid = paidTrial(plans);
  const anyStore = (data?.cats || []).length > 0;

  return (
    <div className="col g-4 home">
      <h1 className="home-title">Bugun nima buyurtma qilamiz?</h1>
      {!q && !favOnly && <LangHero />}
      <div className="sa-search">
        <IconSearch size={18} />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Osh, lavash, pitsa, kafe nomi..." aria-label="Qidirish" />
      </div>

      {favOnly && (
        <div className="cat-bar">
          <button type="button" className="chip active" onClick={() => setFavOnly(false)} aria-pressed="true">{tj('{0}Sevimlilar{1}', <TIcon name="heart" size={16} sw={2} />, <span aria-hidden="true">×</span>)}</button>
        </div>
      )}

      {/* Aksiyalar: kafe o'zi chegirma qo'ygan taomlar (faqat ochiq va sizga yetkazadigan kafelardan) */}
      {!favOnly && !q && sales.length > 0 && (
        <section className="col g-2" aria-label="Aksiyalar">
          <div className="sec-head"><h2>Aksiyalar</h2><span className="sec-sub">{tj('{0} ta taom', sales.length)}</span></div>
          <div className="sale-row no-scrollbar">
            {sales.map((p) => (
                <StoreLink key={p.id} slug={p.store_slug} className="card sale-card">
                  <Img small src={p.image_url} alt="" fallback={productArt(p.name, p.category)} className="sale-img" />
                  <span className="sale-txt">
                    <strong className="truncate">{p.name}</strong>
                    <small className="truncate">{p.store_name}</small>
                    <span className="tabular"><b>{fmt(p.price)}</b> <s>{fmt(p.old_price as number)}</s></span>
                  </span>
                  <span className="sale-pct tabular">-{salePct(p)}%</span>
                </StoreLink>
            ))}
          </div>
        </section>
      )}

      {/* Do'konlar */}
      <section id="stores-section" className="col g-3">
        <div className="sec-head">
          <div className="row g-2" style={{ alignItems: 'baseline', minWidth: 0 }}>
            <h2>{favOnly ? 'Sevimli kafelar' : 'Kafelar'}</h2>
            {total > 0 ? <span className="sec-sub">{tj('{0} ta ochiq{1}', data?.open, total > (data?.open || 0) ? tf(' • jami {0}', total) : '')}</span> : null}
          </div>
          {(total > 1 || sort === 'open') && <select className="sort-mini" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Saralash">
            <option value="near">Tavsiya</option>
            <option value="rating">Reyting</option>
            <option value="popular">Ommabop</option>
            <option value="open">Faqat ochiq</option>
          </select>}
        </div>
        {!data ? (err ? <LoadMore onMore={() => load(0)} busy={false} done={false} error={err} /> : <Loader kind="cards" />) : stores.length ? (
          <>
            <WindowList items={stores.slice(0, HEAD)} chunk={6} className="grid-3" render={(s) => <StoreCard key={s.id} s={s} eager={s.id === stores[0].id || s.id === stores[1]?.id} />} />
            {total > PAGE && <div className="cj-row"><CourierJoin /></div>}
            {stores.length > HEAD && <WindowList items={stores.slice(HEAD)} chunk={6} className="grid-3" render={(s) => <StoreCard key={s.id} s={s} />} />}
            <LoadMore onMore={() => load(stores.length)} busy={busy} done={stores.length >= total} error={err} label={tf('Yana kafelar ({0} ta)', (total - stores.length))} />
          </>
        ) : favOnly ? (
          <Empty>{favorites.length ? 'Sevimli kafelar bu hududda topilmadi.' : 'Hali sevimli kafe yo‘q. Kafe yonidagi yurakchani bossangiz, shu yerda turadi.'}</Empty>
        ) : anyStore ? (
          <Empty>{q ? tf('“{0}” nomli kafe topilmadi.', q) : 'Kafe topilmadi.'}</Empty>
        ) : (
          <div className="empty-hero">
            <span className="empty-hero-ic"><TIcon name="building-store" size={34} /></span>
            <strong>Bu hududda kafelar endi ulanmoqda</strong>
            <p>YETKAZ yangi ishga tushdi. Birinchi kafelar tez orada shu yerda paydo bo‘ladi.</p>
            <div className="row g-2 wrap" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn btn-outline" onClick={() => setLocOpen(true)}>Boshqa hududni ko‘rish</button>
            </div>
          </div>
        )}
      </section>

      {/* Qidiruv bo'yicha topilgan taomlar (faqat qidirilganda) */}
      {q.length >= 2 && products.length > 0 && (
        <section className="col g-3">
          <div className="sec-head">
            <h2>Topilgan taomlar</h2>
            <span className="sec-sub">{tj('{0} ta', products.length)}</span>
          </div>
          <div className="h-scroll no-scrollbar">
            {products.map((p) => <ProductCard key={p.id} p={p} storeName={p.store_name} />)}
          </div>
        </section>
      )}

      {/* Birinchi marta kirgan odam uchun: qanday ishlashi va kafe egasiga taklif */}
      {has && !q && !favOnly && stores.length >= total && (
        <>
          <section className="col g-3" aria-label="Qanday ishlaydi">
            <h2 className="how-h">Qanday ishlaydi</h2>
            <ol className="card how">
              <li><span><TIcon name="building-store" size={22} sw={2} /></span><div><strong>Kafeni tanlang</strong><small>Menyudan taomlarni savatga qo‘shing</small></div></li>
              <li><span><TIcon name="map-pin" size={22} sw={2} /></span><div><strong>Manzilingizni yozing</strong><small>Ro‘yxatdan o‘tish shart emas</small></div></li>
              <li><span><TIcon name="motorbike" size={22} sw={2} /></span><div><strong>Eshigingizda kutib oling</strong><small>Naqd to‘lasangiz ham bo‘ladi</small></div></li>
            </ol>
          </section>
          <section className="card partner">
            <div><strong>Kafe yoki oshxonangiz bormi?</strong><span>{trial && settings.trial_left !== 0 ? tf('Menyuni qo‘ying va buyurtma oling: {0} kun bepul.', trial.period_days) : paid ? tf('Menyuni qo‘ying va buyurtma oling: {0} kun sinov — {1}.', paid.period_days, fmt(paid.price)) : 'Menyuni qo‘ying va onlayn buyurtma oling.'}</span></div>
            <Link href="/pricing/" className="btn btn-primary">Kafemni qo‘shish</Link>
          </section>
          <InstallCard />
        </>
      )}
    </div>
  );
}
