'use client';

import { fold, lotin } from '@/lib/search';
import { tf, tj } from '@/lib/i18n';
import { mapAddress } from '@/lib/address';
import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { isPinned, pointOn } from '@/lib/joy';
import { useApp } from '@/lib/app';
import { errText, supabase } from '@/lib/supabase';
import { LoadMore } from '@/components/Net';
import { WindowList } from '@/components/WindowList';
import { fmt, mfyLine, deliveryQuote, monogram, nextOpenLabel, prettyPhone, ratingLabel, storeOpenNow, districtIdOf, todayHours } from '@/lib/format';
import { TIcon } from '@/components/Icons';
import { storeArt, storeCover } from '@/lib/art';
import { cachedStore, getPeek, keepStore, loadStore, type StoreBundle } from '@/lib/store-cache';
import { clearGoing, takeGoing } from '@/components/StoreLink';
import type { Product, Store } from '@/lib/types';
import { panelHere } from '@/lib/panels';
import { StoreDoor } from '@/components/StoreDoor';
import { FavButton, ProductCard, QrModal } from '@/components/Catalog';
import { takeDraft, useDeadEnd, writeDraft } from '@/lib/resume';
import { Empty, Img, Loader, Modal, ModalHead, SkProds } from '@/components/ui';
import { LoyaltyNote, useLoyalty } from '@/components/Loyalty';
import { activePromo, promoUntilLabel } from '@/lib/promo';

const NO_CATS: Record<string, number> = {};
const NO_PRODUCTS: Product[] = [];
/** Qidiruvda o‘ / o' / oʻ farqi yo'q */

/** Do'kon mijozlarga ko'rinmayotganda ham (tarif tugagan, hali tasdiqlanmagan) egasi va xodimlari paneliga kira oladi */
function HiddenDoor({ slug }: { slug: string }) {
  const [d, setD] = useState<{ id: string; name: string } | null>(null);
  useEffect(() => { if (slug) supabase.rpc('panel_door', { p_slug: slug }).then(({ data }) => setD((data as { id: string; name: string } | null) || null)); }, [slug]);
  return d ? <StoreDoor store={{ ...d, slug }} /> : null;
}

function StoreInner() {
  const param = useSearchParams().get('slug') || '';
  const slug = param || takeGoing();
  // Kartadan bosilganda sahifa darhol ochiladi, manzil shu yerda to'g'rilanadi (yangilash va ulashish uchun)
  useEffect(() => { if (param) clearGoing(); else if (slug) window.history.replaceState(null, '', '/store/?slug=' + encodeURIComponent(slug)); }, [param, slug]);
  const { profile, location, locSaved, adoptArea, districts, regions, setLocOpen, cartStoreId, clearCart } = useApp();
  const cartOf = useRef({ id: cartStoreId, clear: clearCart }); cartOf.current = { id: cartStoreId, clear: clearCart };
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
      if (!data.store && old?.store && old.store.id === cartOf.current.id) cartOf.current.clear(); // o'chirilgan yoki yopilgan do'kon savati osilib qolmasin
      if (data.store) keepStore(slug, data);
    }).catch((e) => { if (on && !old) setLoadErr(errText(e)); });
    return () => { on = false; };
  }, [slug, tryNo]);
  const store: Store | null | undefined = bundle ? bundle.store : bundle === null ? null : getPeek(slug) || undefined;
  useDeadEnd(bundle === null);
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

  // Menyu ochiq qolib, 5 daqiqadan keyin qaytilsa: tugagan taom va narx o'zi yangilanadi
  const seenAt = useRef(0);
  useEffect(() => { seenAt.current = Date.now(); }, [bundle]);
  useEffect(() => {
    const on = () => { if (!document.hidden && Date.now() - seenAt.current > 5 * 60000) { seenAt.current = Date.now(); setTryNo((n) => n + 1); } };
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);

  // QR orqali birinchi marta kirgan mijoz: manzili hali yo'q — do‘kon tumani taxminiy olinadi
  // (Farg'ona markazi emas), aniq narx uchun manzilni belgilash taklif qilinadi
  useEffect(() => {
    if (!store || locSaved !== false) return;
    const d = districts.find((x) => x.region_id === store.region_id && x.name === store.district);
    adoptArea({ regionId: store.region_id, city: store.district, lat: d ? d.lat : store.lat, lng: d ? d.lng : store.lng });
  }, [store, locSaved, districts, adoptArea]);

  // brauzer sarlavhasi — ulashganda va tarixda do‘kon nomi ko'rinadi
  useEffect(() => {
    if (!store) return;
    const prev = document.title, mine = tf('{0} — YETKAZ', store.name);
    const put = () => { if (document.title !== mine) document.title = mine; };
    put();
    // Next sahifaning umumiy sarlavhasini kechroq qo'yib, do‘kon nomini o'chirib yuborardi
    const mo = new MutationObserver(put);
    mo.observe(document.head, { childList: true, subtree: true, characterData: true });
    return () => { mo.disconnect(); if (document.title === mine) document.title = prev; };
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
    if (qd) query = query.ilike('name_key', '%' + fold(qd).replace(/[%_\\]/g, '') + '%'); // 045: tutuq belgisi farq qilmaydi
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
  const loyalty = useLoyalty(store);
  const cats = useMemo(() => ['Barchasi', ...Object.keys(catCounts).sort((a, b) => catCounts[b] - catCounts[a])], [catCounts]);

  if (loadErr) {
    return (
      <div className="card col g-3" style={{ padding: 28, maxWidth: 460, margin: '0 auto', textAlign: 'center', alignItems: 'center' }}>
        <strong style={{ fontSize: 17 }}>Do‘kon sahifasi ochilmadi</strong>
        <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{loadErr}</p>
        <button type="button" className="btn btn-primary" onClick={() => setTryNo((n) => n + 1)}>Qayta urinish</button>
      </div>
    );
  }
  if (store === undefined) return <Loader kind="store" />;
  if (store === null) {
    return (
      <div className="card col g-3" style={{ padding: 28, maxWidth: 460, margin: '0 auto', textAlign: 'center', alignItems: 'center' }}>
        <strong style={{ fontSize: 17 }}>Bu do‘kon hozir ishlamayapti</strong>
        <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>Do‘kon vaqtincha yopilgan yoki havola noto‘g‘ri. QR kod bilan kirgan bo‘lsangiz, keyinroq yana skanerlang.</p>
        <Link href="/" className="btn btn-primary">Boshqa do‘konlarni ko‘rish</Link>
        <HiddenDoor slug={slug} />
      </div>
    );
  }

  const open = storeOpenNow(store);
  // narx faqat shu do‘konning o'z sozlamasidan
  // Hamma hududda narx bir xil bo'lsa, manzil so'ramasdan aytamiz (bosh sahifadagi kartada ham shu narx turadi)
  const fees = new Set((store.delivery_areas || []).flatMap((a) => [a.fee ?? store.delivery_fee, ...(a.mfys || []).map((m) => m.fee ?? a.fee ?? store.delivery_fee)]));
  const oneFee = fees.size === 1 ? ([...fees][0] ?? null) : null;
  const quote = deliveryQuote(store, districtIdOf(districts, location.regionId, location.city), 0, location.mfy);
  const promo = activePromo(store);
  const regionName = (regions || []).find((r) => r.id === store.region_id)?.name;
  const mapLink = isPinned(store.lat, store.lng, districts.find((d) => d.region_id === store.region_id && d.name === store.district)) ? pointOn(store.lat, store.lng) : 'https://yandex.uz/maps/?text=' + encodeURIComponent([regionName, store.district, store.mfy, mapAddress(store.address)].filter(Boolean).join(', '));
  const approx = locSaved === false; // manzil hali belgilanmagan (masalan QR orqali birinchi kirish)

  const areaNames = (store.delivery_areas || []).map((a) => districts.find((d) => d.id === a.district_id)?.name).filter(Boolean).join(', ');

  const here = panelHere(profile, store);
  const canAdd = here === 'sotuvchi'; // taomni faqat sotuvchi qo'shadi (033)

  return (
    <div className="col g-5">
      <section className="card rs-top">
        <div className="media-cover rs-cover">
          <Link href="/" className="cover-back" aria-label="Orqaga"><TIcon name="chevron-left" size={22} sw={2.2} /></Link>
          <FavButton s={store} className="cover-fav" />
          <Img eager src={store.banner_url} alt={store.name} fallback={storeCover(store.name, store.category)} />
        </div>
        <div className="rs-id">
          <StoreDoor mini store={store} />
          {store.logo_url
            ? <Img src={store.logo_url} alt="" fallback={storeArt(store.name, store.category)} className="rs-logo" />
            : <span className="rs-logo">{monogram(store.name)}</span>}
          <h1>{store.name}</h1>
          <p>{[store.category, store.district].filter(Boolean).join(' • ')}</p>
          {store.phone && <a className="rs-tel tabular" href={'tel:' + store.phone}><TIcon name="phone" size={15} sw={2.2} />{prettyPhone(store.phone)}</a>}
          <div className="rs-state">
            <span className={'badge ' + (open ? 'badge-green' : 'badge-red')}>{open ? tf('Ochiq • {0}', todayHours(store)) : nextOpenLabel(store)}</span>
            {store.rating_count ? <span className="badge badge-amber tabular"><TIcon name="star" size={13} sw={2.2} />{ratingLabel(store)}</span> : null}
          </div>
        </div>
        <div className="rs-acts">
          <a className="btn btn-outline" href={'tel:' + store.phone} aria-label={tf('Qo‘ng‘iroq: {0}', prettyPhone(store.phone))}>{tj('{0}Qo‘ng‘iroq', <TIcon name="phone" size={18} sw={2} />)}</a>
          <button type="button" className="btn btn-outline" onClick={() => setFront(true)}>{tj('{0}Manzil', <TIcon name="map-pin" size={18} sw={2} />)}</button>
          <button type="button" className="btn btn-outline" onClick={() => setQr(true)}>{tj('{0}QR kod', <TIcon name="qrcode" size={18} sw={2} />)}</button>
        </div>
      </section>

      <Modal open={front} onClose={() => setFront(false)} wide>
        <div className="col g-3">
          <ModalHead title="Manzil" sub={store.name} onClose={() => setFront(false)} />
          {store.storefront_url && <Img src={store.storefront_url} alt={tf('{0} kirishi', store.name)} fallback={storeArt(store.name, store.category)} className="store-entry-full" />}
          <div className="rs-addr"><strong>{[store.mfy, store.address].filter(Boolean).join(', ') || store.district}</strong><span>{store.district}{store.landmark ? tf(' • Mo‘ljal: {0}', store.landmark) : ''}</span></div>
          <a className="btn btn-primary" href={mapLink} target="_blank" rel="noopener noreferrer">Xaritada ochish</a>
        </div>
      </Modal>

      {promo && (
        <div className="promo-banner" role="note">
          <span className="promo-banner-ic"><TIcon name="flame" size={22} sw={2} /></span>
          <div className="col" style={{ minWidth: 0 }}>
            <span className="promo-banner-kicker">{tj('Aksiya{0}', store.promo_until ? ' • ' + promoUntilLabel(store.promo_until) : '')}</span>
            <strong>{promo}</strong>
          </div>
        </div>
      )}

      {store.description && <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{store.description}</p>}
      {!open && total > 0 && <div className="notice">Hozir yopiq. Taomlarni savatga solib qo‘yishingiz mumkin.</div>}
      <LoyaltyNote info={loyalty} />
      {store.pickup_enabled && <div className="co-ready" role="note"><TIcon name="building-store" size={18} sw={2} /><span><strong>{quote.status === 'off' ? 'Bu do‘kondan o‘zingiz olib ketasiz' : 'O‘zingiz olib ketsangiz ham bo‘ladi'}</strong><small>Yetkazish puli yo‘q. Savatda tanlaysiz</small></span></div>}
      {total > 0 && quote.status === 'off' && !store.pickup_enabled && <div className="notice red">Bu do‘kon hozir yetkazib bermayapti. Hozircha buyurtma berib bo‘lmaydi.</div>}
      {total > 0 && approx && quote.status !== 'off' && (
        <div className="notice between wrap g-2">
          <span>{oneFee === null ? 'Yetkazish narxi manzilingizga qarab hisoblanadi.' : oneFee ? tf('Yetkazish {0}. Aniq manzilingizni belgilang.', fmt(oneFee)) : 'Bepul yetkazish. Aniq manzilingizni belgilang.'}</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setLocOpen(true)}>Manzilimni belgilash</button>
        </div>
      )}
      {total > 0 && !approx && quote.status === 'ok' && quote.partial && (
        <div className="notice">{tj('Bu do‘kon {0}da faqat tanlangan mahallalarga yetkazadi: {1}.', location.city, mfyLine(quote.mfys))}</div>
      )}
      {total > 0 && !approx && quote.status === 'outside' && (
        <div className="notice between wrap g-2">
          <span>{quote.mfyMiss
            ? <>{tj('Bu do‘kon {0}da faqat shu mahallalarga yetkazadi: {1}.', location.city, mfyLine(quote.mfys))}</>
            : <>{tj('Bu do‘kon {0}ga yetkazib bermaydi. {1}', location.city, areaNames ? tf('Yetkazadi: {0}.', areaNames) : '')}</>}</span>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setLocOpen(true)}>Manzilni o‘zgartirish</button>
        </div>
      )}

      <h2 className="rs-menu">{tj('Menyu{0}', total > 0 ? <span className="tabular">{tj('{0} ta', total)}</span> : null)}</h2>
      {!(bundle && total === 0) && (
      <div className={layout ? 'lay-cats-bar' : 'sticky-cats'}>
        <div className="between wrap g-2">
          {layout !== 'A' && <div className="row g-2 no-scrollbar" style={layout === 'B' ? { flexWrap: 'wrap' } : { overflowX: 'auto', flexWrap: 'nowrap', maxWidth: '100%' }}>
            {cats.map((c) => (
              <button key={c} type="button" className={'chip' + (cat === c ? ' active' : '')} onClick={() => setCat(c)}>
                {c === 'Barchasi' ? 'Hammasi' : c} {total > 0 && <span className="chip-count tabular">{c === 'Barchasi' ? total : catCounts[c]}</span>}
              </button>
            ))}
          </div>}
          <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Menyudan qidirish..." aria-label="Menyudan qidirish" style={{ height: 44 }} />
        </div>
      </div>
      )}
      {list.length === 0 && waiting ? <SkProds grid={gridCls} /> : (
        <WindowList items={list} chunk={12} className={gridCls} render={(p) => <ProductCard key={p.id} p={p} storeName={store.name} storePrep={store.prep_minutes} layout={layout} />} />
      )}
      {!waiting && !err && end && total === 0 && !q.trim() && (
        <div className="card rs-empty">
          <span><TIcon name="building-store" size={28} sw={1.8} /></span>
          <strong>{canAdd ? 'Do‘koningiz ochiq!' : 'Menyu tayyorlanmoqda'}</strong>
          <p>{canAdd ? 'Birinchi taomni qo‘shing — mijozlar darhol buyurtma bera boshlaydi.' : 'Taomlar tez orada shu yerda chiqadi.'}</p>
          {canAdd ? <Link href="/seller/" className="btn btn-primary">Taom qo‘shish</Link> : <Link href="/" className="btn btn-outline">Boshqa do‘konlar</Link>}
        </div>
      )}
      {!waiting && !err && end && list.length === 0 && (total > 0 || q.trim()) && <Empty>{q.trim() ? tf('“{0}” bo‘yicha taom topilmadi.', q.trim()) : 'Ushbu bo‘limda taom yo‘q.'}</Empty>}
      {bundle && <LoadMore onMore={() => (whole ? setShown((n) => n + PAGE) : loadPage(products.length === 0))} busy={!whole && busy} done={end} error={whole ? null : err} label="Yana taomlar" />}
      <QrModal kit={!!here} store={store} open={qr} onClose={() => setQr(false)} />
    </div>
  );
}

export default function StorePage() {
  return <Suspense fallback={<Loader kind="store" />}><StoreInner /></Suspense>;
}
