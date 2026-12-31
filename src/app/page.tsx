'use client';

import { hasCyr, lotin } from '@/lib/search';
import { tf, tj } from '@/lib/i18n';
import { InstallCard } from '@/components/Install';
import { LangBar } from '@/components/Lang';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import { fmt, freeTrial, paidTrial } from '@/lib/format';
import { useRouter } from 'next/navigation';
import { fastRpc } from '@/lib/fast';
import { takeDraft, writeDraft } from '@/lib/resume';
import type { Product, Store } from '@/lib/types';
import { ProductCard, StoreCard } from '@/components/Catalog';
import { Empty, Loader } from '@/components/ui';
import { LoadMore } from '@/components/Net';
import { WindowList } from '@/components/WindowList';
import { AreaAsk } from '@/components/AreaAsk';
import { CourierJoin } from '@/components/CourierJoin';
import { IconSearch, TIcon } from '@/components/Icons';

type Sort = 'near' | 'rating' | 'popular' | 'open';

const PAGE = 10; // do‘konlar 10 tadan yuklanadi, saralash serverda
interface HomeData { items: Store[]; total: number; open: number; cats: { c: string; total: number; open: number }[] }
type SaleProduct = Product & { store_name: string; store_slug: string };

/** Do‘konni ko'rib ortga qaytganda ro'yxat boshidan emas, qolgan joyidan davom etadi */
const HEAD = 12; // kuryerlik qatoridan oldingi do‘konlar: 1, 2 va 3 ustunda ham to'liq qator bo'ladi
let memo: { key: string; at: number; y: number; data: HomeData; sort: Sort } | null = null;
const MEMO_MS = 5 * 60000;
const KEPT = 'yetkaz_bosh_v1';
function readKept(): { key: string; at: number; data: HomeData } | null {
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
  const [products, setProducts] = useState<SaleProduct[]>([]);
  const [finding, setFinding] = useState(false); // mahsulot qidirilyapti: “topilmadi” shoshilib chiqmasin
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
    const r = await ask(lotin(q)); // "палов" → "palov"; topilmasa, yozilganicha ham qidiriladi (nomi kirillcha do‘kon)
    return hasCyr(q) && !r.error && !(r.data as HomeData | null)?.total ? ask(q) : r;
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Ortga qaytganda eski ro'yxat darhol ko'rinadi, orqa fonda jimgina yangilanadi (yangi do‘kon, ochiq/yopiq, narx) */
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
    const { data: r, error, old } = await fetchPage(from, PAGE);
    if (my !== gen.current) return;
    setBusy(false);
    if (old) setTimeout(() => { if (my === gen.current) refresh(PAGE); }, 50); // tez nusxa ko'rindi, yangisi orqada
    if (error) { setErr(errText(error)); return; }
    const d = r as HomeData;
    setData((old) => {
      if (!from || !old) return d;
      const have = new Set(old.items.map((s) => s.id));
      const fresh = d.items.filter((s) => !have.has(s.id));
      // hech narsa qo'shilmasa — ro'yxat tugagan (yuklash paytida tartib o'zgargan bo'lishi mumkin)
      return { ...d, items: [...old.items, ...fresh], total: fresh.length ? d.total : old.items.length };
    });
  }, [key, refresh]); // eslint-disable-line react-hooks/exhaustive-deps

  const used = useRef(false);
  useEffect(() => {
    if (!locSaved) return; // saqlangan manzil hali o'qilmadi yoki mijoz hududini hali tanlamagan (074)
    if (!used.current && first && first.key === key) {
      used.current = true;
      setData(first.data);
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, first.y)));
      refresh(first.data.items.length);
      return;
    }
    const fresh = !used.current;
    used.current = true;
    // Oldingi kirishdagi ro'yxat darhol ko'rinadi, yangisi orqa fonda keladi
    const k = fresh ? readKept() : null;
    if (k && k.key === key) { setData(k.data); refresh(PAGE); return; }
    setData(null);
    load(0);
  }, [key, load, refresh, locSaved, first]);

  // Ilova orqa fonda turib qaytganda (5 daqiqadan keyin) ro'yxat o'zi yangilanadi: ochiq/yopiq, yangi do‘kon, narx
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
    try { localStorage.setItem(KEPT, JSON.stringify({ key, at: Date.now(), data: { ...data, items: data.items.slice(0, PAGE) } })); } catch { /* xotira to'la */ }
  }, [data, key]); // eslint-disable-line react-hooks/exhaustive-deps
  // Do‘kon sahifasi qobig'i oldindan tayyor turadi (hamma do‘kon uchun bitta)
  const router = useRouter();
  useEffect(() => { const t = setTimeout(() => router.prefetch('/store/'), 600); return () => clearTimeout(t); }, [router]);

  // Sahifadan chiqayotganda joyini eslab qolamiz
  const live = useRef({ key, data, sort, y: 0 });
  live.current = { ...live.current, key, data, sort };
  useEffect(() => {
    // do'kon ochilayotganda sahifa tepaga suriladi: u hisobga olinmaydi, aks holda ortga qaytganda ro'yxat boshiga tushib qolardi
    const on = () => { if (window.location.pathname !== '/') return; live.current.y = window.scrollY; if (memo) memo.y = window.scrollY; }; // til almashsa yangi sahifa memo'ni eskisi yopilmasdan o'qiydi
    window.addEventListener('scroll', on, { passive: true });
    return () => {
      window.removeEventListener('scroll', on);
      const l = live.current;
      memo = l.data ? { key: l.key, at: Date.now(), y: l.y, data: l.data, sort: l.sort } : null;
    };
  }, []);

  // Qidirilgan taomlar. Aksiyalar bosh sahifada chiqmaydi: faqat do'konning o'z sahifasida (egasi tanlagan, 29-dekabr)
  const has = !!data;
  useEffect(() => {
    if (!has || favOnly) return;
    let on = true;
    const base = { p_region: location.regionId, p_district: location.city, p_mfy: location.mfy || '', p_category: null };
    if (q.length >= 2) {
      const ask = (text: string) => supabase.rpc('home_products', { ...base, p_q: text, p_limit: 12 });
      setFinding(true);
      ask(lotin(q)).then((a) => (hasCyr(q) && !a.error && !a.data?.length ? ask(q) : a)).then(({ data: r }) => { if (on) { setProducts((r as SaleProduct[]) || []); setFinding(false); } });
    }
    else { setProducts([]); setFinding(false); }
    return () => { on = false; };
  }, [has, q, favOnly, location.regionId, location.city, location.mfy]);

  const stores = data?.items || [];
  const total = data?.total || 0;
  const trial = freeTrial(plans), paid = paidTrial(plans);
  const anyStore = (data?.cats || []).length > 0;

  return (
    <div className="col g-4 home">
      <h1 className="home-title">Bugun nima buyurtma qilamiz?</h1>
      {!q && !favOnly && <LangBar />}
      <div className="sa-search">
        <IconSearch size={18} />
        <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Osh, lavash, pitsa, do‘kon nomi..." aria-label="Qidirish" />
      </div>

      {favOnly && (
        <div className="cat-bar">
          <button type="button" className="chip active" onClick={() => setFavOnly(false)} aria-pressed="true">{tj('{0}Sevimlilar{1}', <TIcon name="heart" size={16} sw={2} />, <span aria-hidden="true">×</span>)}</button>
        </div>
      )}

      {/* Do'konlar */}
      {locSaved === false && <AreaAsk />}
      {locSaved !== false && <section id="stores-section" className="col g-3">
        {(!q || !data || stores.length > 0) && <div className="sec-head">
          <div className="row g-2" style={{ alignItems: 'baseline', minWidth: 0 }}>
            <h2>{favOnly ? 'Sevimli do‘konlar' : 'Do‘konlar'}</h2>
            {total > 0 ? <span className="sec-sub">{tj('{0} ta ochiq{1}', data?.open, total > (data?.open || 0) ? tf(' • jami {0}', total) : '')}</span> : null}
          </div>
          {(total > 1 || sort === 'open') && <select className="sort-mini" value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Saralash">
            <option value="near">Tavsiya</option>
            <option value="rating">Reyting</option>
            <option value="popular">Ommabop</option>
            <option value="open">Faqat ochiq</option>
          </select>}
        </div>}
        {!data ? (err ? <LoadMore onMore={() => load(0)} busy={false} done={false} error={err} /> : <Loader kind="cards" />) : stores.length ? (
          <>
            <WindowList items={stores.slice(0, HEAD)} chunk={6} className="grid-3" render={(s) => <StoreCard key={s.id} s={s} eager={s.id === stores[0].id || s.id === stores[1]?.id} />} />
            {total > PAGE && <div className="cj-row"><CourierJoin /></div>}
            {stores.length > HEAD && <WindowList items={stores.slice(HEAD)} chunk={6} className="grid-3" render={(s) => <StoreCard key={s.id} s={s} />} />}
            <LoadMore onMore={() => load(stores.length)} busy={busy} done={stores.length >= total} error={err} label={tf('Yana do‘konlar ({0} ta)', (total - stores.length))} />
          </>
        ) : favOnly ? (
          <Empty>{favorites.length ? 'Sevimli do‘konlar bu hududda topilmadi.' : 'Hali sevimli do‘kon yo‘q. Do‘kon yonidagi yurakchani bossangiz, shu yerda turadi.'}</Empty>
        ) : q ? (products.length || finding ? null : <Empty>{tf('“{0}” topilmadi. Boshqacha yozib ko‘ring.', q)}</Empty>) : anyStore ? (
          <Empty>Do‘kon topilmadi.</Empty>
        ) : (
          <div className="empty-hero">
            <span className="empty-hero-ic"><TIcon name="building-store" size={34} /></span>
            <strong>Bu hududda do‘konlar endi ulanmoqda</strong>
            <p>YETKAZGO yangi ishga tushdi. Birinchi do‘konlar tez orada shu yerda paydo bo‘ladi.</p>
            <div className="row g-2 wrap" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn btn-outline" onClick={() => setLocOpen(true)}>Boshqa hududni ko‘rish</button>
            </div>
          </div>
        )}
      </section>}

      {/* Qidiruv bo'yicha topilgan taomlar (faqat qidirilganda) */}
      {q.length >= 2 && products.length > 0 && (
        <section className="col g-3">
          <div className="sec-head">
            <h2>Topilgan mahsulotlar</h2>
            <span className="sec-sub">{tj('{0} ta', products.length)}</span>
          </div>
          <div className="h-scroll no-scrollbar">
            {products.map((p) => <ProductCard key={p.id} p={p} storeName={p.store_name} />)}
          </div>
        </section>
      )}

      {/* Birinchi marta kirgan odam uchun: qanday ishlashi va do‘kon egasiga taklif */}
      {(has || locSaved === false) && !q && !favOnly && stores.length >= total && (
        <>
          <section className="col g-3" aria-label="Qanday ishlaydi">
            <h2 className="how-h">Qanday ishlaydi</h2>
            <ol className="card how">
              <li><span><TIcon name="building-store" size={22} sw={2} /></span><div><strong>Do‘konni tanlang</strong><small>Mahsulotlarni savatga qo‘shing</small></div></li>
              <li><span><TIcon name="map-pin" size={22} sw={2} /></span><div><strong>Manzilingizni yozing</strong><small>Ro‘yxatdan o‘tish shart emas</small></div></li>
              <li><span><TIcon name="motorbike" size={22} sw={2} /></span><div><strong>Eshigingizda kutib oling</strong><small>Naqd to‘lasangiz ham bo‘ladi</small></div></li>
            </ol>
          </section>
          <section className="card partner">
            <div><strong>Do‘kon yoki oshxonangiz bormi?</strong><span>{trial && settings.trial_left !== 0 ? tf('Mahsulotlaringizni qo‘ying va buyurtma oling: {0} kun bepul.', trial.period_days) : paid ? tf('Mahsulotlaringizni qo‘ying va buyurtma oling: {0} kun sinov — {1}.', paid.period_days, fmt(paid.price)) : 'Mahsulotlaringizni qo‘ying va onlayn buyurtma oling.'}</span></div>
            <Link href="/pricing/" className="btn btn-primary">Do‘konimni qo‘shish</Link>
          </section>
          <InstallCard />
        </>
      )}
    </div>
  );
}
