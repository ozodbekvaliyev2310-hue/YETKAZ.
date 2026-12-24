'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { LoadMore } from '@/components/Net';
import { WindowList } from '@/components/WindowList';
import { WEEKDAYS, dayLabel, deliveryQuote, fmt, monogram, nextOpenLabel, ratingLabel, storeOpenNow, deliveryFrom, districtIdOf, freeLabel, tashkentWeekday, todayHours } from '@/lib/format';
import { TIcon } from '@/components/Icons';
import { storeArt, storeCover } from '@/lib/art';
import { cachedStore, getPeek, keepStore, loadStore, type StoreBundle } from '@/lib/store-cache';
import { clearGoing, takeGoing } from '@/components/StoreLink';
import type { Product, Store } from '@/lib/types';
import { FavButton, ProductCard, QrModal } from '@/components/Catalog';
import { takeDraft, writeDraft } from '@/lib/resume';
import { Empty, Img, Loader, Modal, ModalHead, SkProds } from '@/components/ui';
import { activePromo, promoUntilLabel } from '@/lib/promo';

const NO_CATS: Record<string, number> = {};
const NO_PRODUCTS: Product[] = [];
/** Qidiruvda o‘ / o' / oʻ farqi yo'q */
const fold = (s: string) => s.toLowerCase().replace(/[‘’ʻʼ`']/g, '').trim();

function StoreInner() {
  const param = useSearchParams().get('slug') || '';
  const slug = param || takeGoing();
  // Kartadan bosilganda sahifa darhol ochiladi, manzil shu yerda to'g'rilanadi (yangilash va ulashish uchun)
  useEffect(() => { if (param) clearGoing(); else if (slug) window.history.replaceState(null, '', '/store/?slug=' + encodeURIComponent(slug)); }, [param, slug]);
  const { location, locSaved, adoptArea, districts, regions, setLocOpen, profile } = useApp();
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [tryNo, setTryNo] = useState(0);
  const [bundle, setBundle] = useState<StoreBundle | null | undefined>(undefined);
  const [shown, setShown] = useState(20);
  const PAGE = 20; // menyu 20 tadan yuklanadi — pastga tushgan sari keyingisi
  const [products, setProducts] = useState<Product[]>([]);
  // Qayta ochilganda bo'lim va qidiruv ham o'sha joyida
  const [back] = useState(() => { const d = takeDraft<{ slug: string; cat: string; q: string }>('dokon'); return d && d.slug === slug ? d : null; });
  const [cat, setCat] = useState(back ? back.cat : 'Barchasi');
  const [q, setQ] = useState(back ? back.q : '');
  const [qd, setQd] = useState(q.trim()); // kechiktirilgan qidiruv (har harfda so'rov yubormaslik uchun)
  const [qr, setQr] = useState(false);
  const [front, setFront] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const gen = useRef(0); // eski so'rov javobi yangisini buzmasligi uchun

  useEffect(() => {
    let on = true;
    setLoadErr(null);
    if (!slug) { setBundle(null); return; }
    const old = cachedStore(slug);
    setBundle(old || undefined); // oldin ochilgan bo'lsa — darhol, yangisi orqa fonda
    loadStore(slug).then(({ data, error }) => {
      if (!on) return;
      // tarmoq xatosi "topilmadi" emas — qayta urinish taklif qilinadi (eskisi ko'rinib tursa — turaveradi)
      if (error || !data) { if (!old) setLoadErr(errText(error)); return; }
      setBundle(data.store ? data : null);
      if (data.store) keepStore(slug, data);
    }).catch((e) => { if (on && !old) setLoadErr(errText(e)); });
    return () => { on = false; };
  }, [slug, tryNo]);
  const store: Store | null | undefined = bundle ? bundle.store : bundle === null ? null : getPeek(slug) || undefined;
  const catCounts = bundle?.cats || NO_CATS;
  // Menyu to'liq kelgan (120 tagacha): bo'lim va qidiruv internetsiz, bosilgan zahoti ishlaydi
  const whole = !!bundle && bundle.products.length >= bundle.total;

  // internet qaytsa o'zi qayta urinadi
  useEffect(() => {
    if (!loadErr) return;
    const r = () => setTryNo((n) => n + 1);
    window.addEventListener('yetkaz:online', r);
    return () => window.removeEventListener('yetkaz:online', r);
  }, [loadErr]);

  // QR orqali birinchi marta kirgan mijoz: manzili hali yo'q — kafe tumani taxminiy olinadi
  // (Farg'ona markazi emas), aniq narx uchun manzilni belgilash taklif qilinadi
  useEffect(() => {
    if (!store || locSaved !== false) return;
    const d = districts.find((x) => x.region_id === store.region_id && x.name === store.district);
    adoptArea({ regionId: store.region_id, city: store.district, lat: d ? d.lat : store.lat, lng: d ? d.lng : store.lng });
  }, [store, locSaved, districts, adoptArea]);

  // brauzer sarlavhasi — ulashganda va tarixda kafe nomi ko'rinadi
  useEffect(() => {
    if (!store) return;
    const prev = document.title;
    document.title = store.name + ' — YETKAZ';
    return () => { document.title = prev; };
  }, [store]);

  useEffect(() => { const t = setTimeout(() => setQd(q.trim()), 350); return () => clearTimeout(t); }, [q]);

  useEffect(() => { if (slug) writeDraft('dokon', { slug, cat, q }); }, [slug, cat, q]);
  const storeId = bundle?.store?.id;
  const loadPage = useCallback(async (reset: boolean) => {
    if (!storeId) return;
    const my = reset ? ++gen.current : gen.current;
    const from = reset ? 0 : products.length;
    setBusy(true); setErr(null);
    let query = supabase.from('products').select('*').eq('store_id', storeId).eq('is_active', true);
    if (cat !== 'Barchasi') query = query.eq('category', cat);
    if (qd) query = query.ilike('name', '%' + qd.replace(/[%_\\]/g, '') + '%');
    const { data, error } = await query.order('popular', { ascending: false }).order('name').order('id').range(from, from + PAGE - 1);
    if (my !== gen.current) return;
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    const rows = (data as Product[]) || [];
    setProducts((prev) => (reset ? rows : [...prev, ...rows.filter((r) => !prev.some((p) => p.id === r.id))]));
    setDone(rows.length < PAGE);
  }, [storeId, cat, qd, products.length]);

  // do'kon, bo'lim yoki qidiruv o'zgarsa — boshidan 20 ta
  useEffect(() => { setShown(PAGE); if (storeId && !whole) { setProducts([]); setDone(false); loadPage(true); } }, [storeId, whole, cat, qd]); // eslint-disable-line react-hooks/exhaustive-deps
  const local = useMemo(() => {
    if (!whole || !bundle) return NO_PRODUCTS;
    const t = fold(q);
    return bundle.products.filter((p) => (cat === 'Barchasi' || p.category === cat) && (!t || fold(p.name).includes(t)));
  }, [whole, bundle, cat, q]);
  useEffect(() => { setShown(PAGE); }, [q]);
  const list = whole ? local.slice(0, shown) : products;
  const waiting = !bundle || (!whole && busy);
  const end = whole ? shown >= local.length : done;

  const total = useMemo(() => Object.values(catCounts).reduce((a, b) => a + b, 0), [catCounts]);
  const layout = store?.layout || null;
  const gridCls = layout === 'A' ? 'grid-a' : layout === 'B' ? 'grid-b' : 'grid-prod';
  // A ko'rinishda bo'lim yo'q: eski tanlov qolib ketmasin
  useEffect(() => { if (layout === 'A') setCat('Barchasi'); }, [layout]);
  // Eslab qolingan bo'lim menyudan olib tashlangan bo'lsa — hammasi ko'rsatiladi
  useEffect(() => { if (bundle?.store && cat !== 'Barchasi' && !catCounts[cat]) setCat('Barchasi'); }, [bundle, cat, catCounts]);
  const cats = useMemo(() => ['Barchasi', ...Object.keys(catCounts).sort((a, b) => catCounts[b] - catCounts[a])], [catCounts]);

  if (loadErr) {
    return (
      <div className="card col g-3" style={{ padding: 28, maxWidth: 460, margin: '0 auto', textAlign: 'center', alignItems: 'center' }}>
        <strong style={{ fontSize: 17 }}>Kafe sahifasi ochilmadi</strong>
        <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{loadErr}</p>
        <button type="button" className="btn btn-primary" onClick={() => setTryNo((n) => n + 1)}>Qayta urinish</button>
      </div>
    );
  }
  if (store === undefined) return <Loader kind="store" />;
  if (store === null) {
    return (
      <div className="card col g-3" style={{ padding: 28, maxWidth: 460, margin: '0 auto', textAlign: 'center', alignItems: 'center' }}>
        <strong style={{ fontSize: 17 }}>Bu kafe hozir ishlamayapti</strong>
        <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>Kafe topilmadi yoki vaqtincha faol emas. QR kod eskirgan bo‘lishi ham mumkin.</p>
        <Link href="/" className="btn btn-primary">Boshqa kafelarni ko‘rish</Link>
      </div>
    );
  }

  const open = storeOpenNow(store);
  // narx faqat shu kafening o'z sozlamasidan
  const quote = deliveryQuote(store, districtIdOf(districts, location.regionId, location.city), 0, location.mfy);
  const dname = new Map(districts.map((d) => [d.id, d.name]));
  const promo = activePromo(store);
  const regionName = (regions || []).find((r) => r.id === store.region_id)?.name;
  const mapLink = 'https://yandex.uz/maps/?text=' + encodeURIComponent([regionName, store.district, store.mfy, store.address].filter(Boolean).join(', '));
  const approx = locSaved === false; // manzil hali belgilanmagan (masalan QR orqali birinchi kirish)

  const mine = !!profile && (store.owner_id === profile.id || (profile.store_id === store.id && (profile.role === 'seller' || profile.role === 'manager')));

  return (
    <div className="col g-5">
      {mine && (
        <div className="card own-bar">
          <div><strong>Bu sizning do‘koningiz</strong><span>Mijozlar uni shunday ko‘radi.</span></div>
          <Link href="/seller/" className="btn btn-primary">Do‘kon paneli</Link>
        </div>
      )}
      <section className="card" style={{ overflow: 'hidden' }}>
        <div className="media-cover">
          <Link href="/" className="cover-back" aria-label="Orqaga"><TIcon name="chevron-left" size={22} sw={2.2} /></Link>
          <FavButton s={store} className="cover-fav" />
          <Img eager src={store.banner_url} alt={store.name} fallback={storeCover(store.name, store.category)} />
          <div className="cover-scrim" />
          <div className="between wrap" style={{ position: 'absolute', left: 22, right: 22, bottom: 20, color: '#FFFFFF', gap: 14 }}>
            <div className="row g-3">
              {store.logo_url
                ? <Img src={store.logo_url} alt="" fallback={storeArt(store.name, store.category)} className="store-mono" style={{ width: 56, height: 56, objectFit: 'cover', padding: 0 }} />
                : <span className="store-mono" style={{ width: 56, height: 56, fontSize: 16 }}>{monogram(store.name)}</span>}
              <div>
                <h1 style={{ fontSize: 26, fontWeight: 800 }}>{store.name}</h1>
                <p style={{ fontSize: 13, color: 'rgba(255,255,255,0.86)' }}>{store.category} • {store.district}</p>
              </div>
            </div>
            <div className="row g-2">
              <span className={'badge ' + (open ? 'badge-solid' : 'badge-red')}>{open ? 'Ochiq' : 'Yopiq'}</span>
              <span className="badge badge-white tabular">{ratingLabel(store)}</span>
              <button type="button" className="btn btn-outline btn-sm" style={{ background: '#FFFFFF' }} onClick={() => setQr(true)}>QR kod</button>
            </div>
          </div>
        </div>
      </section>

      {promo && (
        <div className="promo-banner" role="note">
          <span className="promo-banner-ic"><TIcon name="flame" size={22} sw={2} /></span>
          <div className="col" style={{ minWidth: 0 }}>
            <span className="promo-banner-kicker">Aksiya{store.promo_until ? ' • ' + promoUntilLabel(store.promo_until) : ''}</span>
            <strong>{promo}</strong>
          </div>
        </div>
      )}

      <section className="card store-entry" aria-label="Kafe kirishi va manzili">
        {store.storefront_url && (
          <button type="button" className="store-entry-img" onClick={() => setFront(true)} aria-label="Kafe kirishi suratini kattalashtirish">
            <Img small src={store.storefront_url} alt={store.name + ' kirishi'} fallback={storeArt(store.name, store.category)} />
          </button>
        )}
        <div className="store-entry-info">
          <span className="store-entry-kicker"><TIcon name="map-pin" size={14} sw={2.2} />Kafe kirishi</span>
          <strong className="store-entry-addr">{[store.mfy, store.address].filter(Boolean).join(', ') || store.district}</strong>
          <span className="store-entry-sub">{store.district}{store.landmark ? ' • Mo‘ljal: ' + store.landmark : ''}</span>
          <div className="store-entry-acts">
            <a className="btn btn-soft btn-sm" href={mapLink} target="_blank" rel="noopener noreferrer">Xaritada</a>
          </div>
        </div>
      </section>
      {store.storefront_url && (
        <Modal open={front} onClose={() => setFront(false)} wide>
          <div className="col g-3">
            <ModalHead title={store.name + ' — kirish'} sub={[store.district, store.mfy, store.address].filter(Boolean).join(', ') + (store.landmark ? ' • ' + store.landmark : '')} onClose={() => setFront(false)} />
            <img src={store.storefront_url} alt={store.name + ' kirishi'} className="store-entry-full" />
          </div>
        </Modal>
      )}

      {store.description && <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{store.description}</p>}
      {!open && <div className="notice red">Kafe hozir yopiq — {nextOpenLabel(store).replace('Yopiq • ', '')}. Savatga qo‘shib qo‘yishingiz mumkin.</div>}
      {quote.status === 'off' && <div className="notice red">Bu do‘kon yetkazib berishni yoqmagan. Hozircha buyurtma berib bo‘lmaydi.</div>}
      {approx && quote.status !== 'off' && (
        <div className="notice between wrap g-2">
          <span>Yetkazish narxi manzilingizga qarab hisoblanadi.</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setLocOpen(true)}>Manzilimni belgilash</button>
        </div>
      )}
      {!approx && quote.status === 'ok' && quote.partial && (
        <div className="notice">Bu kafe {location.city}da faqat tanlangan mahallalarga yetkazadi: {quote.mfys.join(', ')}.</div>
      )}
      {!approx && quote.status === 'outside' && (
        <div className="notice between wrap g-2">
          <span>{quote.mfyMiss
            ? <>Bu kafe {location.city}da faqat shu mahallalarga yetkazadi: {quote.mfys.join(', ')}.</>
            : <>Bu kafe {location.city}ga yetkazib bermaydi. Yetkazadigan tumanlari pastda.</>}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setLocOpen(true)}>Manzilni o‘zgartirish</button>
        </div>
      )}

      <div className="info-strip">
        <div><span>Yetkazish</span><strong className="tabular">{quote.status === 'off' ? 'Yoqilmagan' : approx ? deliveryFrom(store) : quote.status === 'outside' ? (quote.mfyMiss ? 'Mahallangizga yo‘q' : 'Tumaningizga yo‘q') : quote.areaFee ? fmt(quote.areaFee) : 'Bepul'}</strong>
          {quote.status !== 'off' && store.free_from ? <em className="strip-note tabular">{freeLabel(store)}</em> : null}</div>
        <div><span>Eng kam buyurtma</span><strong className="tabular">{store.min_order ? fmt(store.min_order) : 'Yo‘q'}</strong></div>
        <div><span>Bugun</span><strong>{todayHours(store).replace('Bugun ', '')}</strong></div>
        <div><span>Tayyorlash</span><strong className="tabular">{store.prep_minutes ? '~' + store.prep_minutes + ' daq' : '—'}</strong></div>
      </div>
      <details className="store-more">
        <summary>Ish jadvali, yetkazish narxlari va manzil</summary>
        <div className="store-more-body">
          <div className="col g-1">
            {store.schedule.map((d, i) => (
              <div key={i} className={'between' + (i === tashkentWeekday() ? ' today' : '')} style={{ fontSize: 13 }}>
                <span>{WEEKDAYS[i]}</span><strong className="tabular">{dayLabel(d)}</strong>
              </div>
            ))}
          </div>
          <div className="col g-1">
            {store.delivery_fee === null
              ? <div style={{ fontSize: 13, color: 'var(--red)', fontWeight: 650 }}>Yetkazish yoqilmagan</div>
              : (store.delivery_areas || []).map((a) => {
                const f = a.fee ?? (store.delivery_fee as number);
                return (
                  <div key={a.district_id} className="col" style={{ fontSize: 13 }}>
                    <div className="between"><span>{dname.get(a.district_id) || '—'}{a.mfys?.length ? ' — ' + a.mfys.length + ' ta mahalla' : ''}</span><strong className="tabular">{f ? fmt(f) : 'Bepul'}</strong></div>
                    {a.mfys?.length ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>{a.mfys.map((m) => m.name + (m.fee !== null && m.fee !== f ? ' (' + (m.fee ? fmt(m.fee) : 'bepul') + ')' : '')).join(', ')}</span> : null}
                  </div>
                );
              })}
            {store.delivery_fee !== null && store.free_from ? <div style={{ fontSize: 12.5, color: 'var(--green)', fontWeight: 700 }}>{freeLabel(store)}</div> : null}
            <div style={{ fontSize: 12.5, color: 'var(--muted)', marginTop: 6 }}>{[store.mfy, store.address].filter(Boolean).join(', ')}{store.landmark ? ' • ' + store.landmark : ''}</div>
          </div>
        </div>
      </details>
      <div className={layout ? 'lay-cats-bar' : 'sticky-cats'}>
        <div className="between wrap g-2">
          {layout !== 'A' && <div className="row g-2 no-scrollbar" style={layout === 'B' ? { flexWrap: 'wrap' } : { overflowX: 'auto', flexWrap: 'nowrap', maxWidth: '100%' }}>
            {cats.map((c) => (
              <button key={c} type="button" className={'chip' + (cat === c ? ' active' : '')} onClick={() => setCat(c)}>
                {c === 'Barchasi' ? 'Hammasi' : c} {total > 0 && <span className="chip-count tabular">{c === 'Barchasi' ? total : catCounts[c]}</span>}
              </button>
            ))}
          </div>}
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Menyudan qidirish..." style={{ maxWidth: 260, height: 38 }} />
        </div>
      </div>
      {list.length === 0 && waiting ? <SkProds grid={gridCls} /> : (
        <WindowList items={list} chunk={12} className={gridCls} render={(p) => <ProductCard key={p.id} p={p} storeName={store.name} storePrep={store.prep_minutes} layout={layout} />} />
      )}
      {!waiting && !err && end && list.length === 0 && <Empty>{q.trim() ? '“' + q.trim() + '” bo‘yicha taom topilmadi.' : 'Ushbu bo‘limda taom yo‘q.'}</Empty>}
      {bundle && <LoadMore onMore={() => (whole ? setShown((n) => n + PAGE) : loadPage(products.length === 0))} busy={!whole && busy} done={end} error={whole ? null : err} label="Yana taomlar" />}
      <QrModal store={store} open={qr} onClose={() => setQr(false)} />
    </div>
  );
}

export default function StorePage() {
  return <Suspense fallback={<Loader kind="store" />}><StoreInner /></Suspense>;
}
