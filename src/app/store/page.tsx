'use client';

import { fold, lotin } from '@/lib/search';
import { tf, tj, tr } from '@/lib/i18n';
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
import { FavButton, ProductCard, QrModal, StorePhotos } from '@/components/Catalog';
import { takeDraft, useDeadEnd, writeDraft } from '@/lib/resume';
import { Empty, Img, Loader, Modal, ModalHead, SkProds } from '@/components/ui';
import { LoyaltyNote, useLoyalty } from '@/components/Loyalty';
import { groupOf, groupsIn, spans } from '@/lib/groups';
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
  const [pics, setPics] = useState(false);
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
    const take = ({ data, error, old: copy }: Awaited<ReturnType<typeof loadStore>>) => {
      if (!on) return;
      if (copy) setTimeout(() => { if (on) loadStore(slug).then((r) => { if (!r.error) take(r); }).catch(() => undefined); }, 50); // tez nusxa ko'rindi, yangisi orqada
      if (copy && !data?.store) return; // endi ochilgan do'kon: yangi javob kutiladi
      // tarmoq xatosi "topilmadi" emas — qayta urinish taklif qilinadi (eskisi ko'rinib tursa — turaveradi)
      if (error || !data) { if (!old) setLoadErr(errText(error)); return; }
      setBundle(data.store ? data : null);
      if (!data.store && old?.store && old.store.id === cartOf.current.id) cartOf.current.clear(); // o'chirilgan yoki yopilgan do'kon savati osilib qolmasin
      if (data.store) keepStore(slug, data);
    };
    loadStore(slug).then(take).catch((e) => { if (on && !old) setLoadErr(errText(e)); });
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
    const prev = document.title, mine = tf('{0} — YETKAZGO', store.name);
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
  // 067: kataklar (Taomlar, Suvlar, ...) — har birida menyuning bir nechta bo'limi bo'lishi mumkin
  const groups = useMemo(() => groupsIn(catCounts), [catCounts]);
  const catsKey = (groups.find((g) => g.key === cat)?.cats || []).join('|');
  const loadPage = useCallback(async (reset: boolean) => {
    if (!storeId) return;
    const my = reset ? ++gen.current : gen.current;
    const from = reset ? 0 : products.length;
    setBusy(true); setErr(null);
    let query = supabase.from('products').select('*').eq('store_id', storeId).eq('is_active', true);
    if (catsKey) query = query.in('category', catsKey.split('|'));
    if (qd) query = query.ilike('name_key', '%' + fold(qd).replace(/[%_\\]/g, '') + '%'); // 045: tutuq belgisi farq qilmaydi
    const { data, error } = await query.order('popular', { ascending: false }).order('name').order('id').range(from, from + PAGE - 1);
    if (my !== gen.current) return;
    setBusy(false);
    if (error) { setErr(errText(error)); return; }
    const rows = (data as Product[]) || [];
    setProducts((prev) => (reset ? rows : [...prev, ...rows.filter((r) => !prev.some((p) => p.id === r.id))]));
    setDone(rows.length < PAGE);
  }, [storeId, catsKey, qd, products.length]);

  // do'kon, bo'lim yoki qidiruv o'zgarsa — boshidan 20 ta
  useEffect(() => { setShown(PAGE); if (storeId && !whole) { setProducts([]); setDone(false); loadPage(true); } }, [storeId, whole, catsKey, qd]); // eslint-disable-line react-hooks/exhaustive-deps
  const local = useMemo(() => {
    if (!whole || !bundle) return NO_PRODUCTS;
    const t = fold(q);
    const rank = (p: Product) => groups.findIndex((g) => g.key === groupOf(p.category).key);
    return bundle.products.filter((p) => (cat === 'Barchasi' || groupOf(p.category).key === cat) && (!t || fold(p.name).includes(t))).map((p, i) => ({ p, i, r: rank(p) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.p);
  }, [whole, bundle, cat, q, groups]);
  useEffect(() => { setShown(PAGE); }, [q]);
  // 069: tepadagi bitta mahsulot — haqiqiy savdodan (30 kun), hali savdo kam bo'lsa do'kon "Ommabop" deb belgilagani
  const hero = useMemo(() => {
    const ok = (p: Product) => p.stock > 0 && !p.sold_out;
    if (!bundle || bundle.products.length < 4) return null;
    const sold = bundle.products.find((p) => p.id === bundle.store?.top_product && ok(p));
    const best = sold || bundle.products.find((p) => p.popular && ok(p));
    return best ? { p: best, text: sold ? 'Eng ko‘p olinadi' : 'Do‘kon tavsiyasi' } : null;
  }, [bundle]);
  const lead = hero && cat === 'Barchasi' && !q.trim() ? hero : null;
  const list = (whole ? local.slice(0, shown) : products).filter((p) => p.id !== lead?.p.id);
  const waiting = !bundle || (!whole && busy);
  const end = whole ? shown >= local.length : done;

  const total = useMemo(() => Object.values(catCounts).reduce((a, b) => a + b, 0), [catCounts]);
  const layout = store?.layout || null;
  const gridCls = layout === 'A' ? 'grid-a' : 'grid-b';
  // Eslab qolingan bo'lim menyudan olib tashlangan bo'lsa — hammasi ko'rsatiladi
  useEffect(() => { if (bundle?.store && cat !== 'Barchasi' && !groups.some((g) => g.key === cat)) setCat('Barchasi'); }, [bundle, cat, groups]);
  const loyalty = useLoyalty(store);
  const pick = (k: string) => { setCat(cat === k ? 'Barchasi' : k); document.getElementById('menyu')?.scrollIntoView({ block: 'start', behavior: 'smooth' }); };
  const after = cat === 'Barchasi' || groups.length < 2 ? null : groups[(groups.findIndex((g) => g.key === cat) + 1) % groups.length];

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

  // Bitta qator: yetkazish narxi va tayyorlanish vaqti
  const shipFee = !approx && quote.status === 'ok' ? quote.fee : oneFee;
  const shipLine = [shipFee === null || shipFee === undefined || quote.status === 'off' ? '' : shipFee ? tf('Yetkazish {0}', fmt(shipFee)) : tr('Bepul yetkazish'), store.real_minutes ? tf('~{0} daq', store.real_minutes) : ''].filter(Boolean).join(' • ');

  const areaNames = (store.delivery_areas || []).map((a) => districts.find((d) => d.id === a.district_id)?.name).filter(Boolean).join(', ');

  const here = panelHere(profile, store);
  const canAdd = here === 'sotuvchi'; // taomni faqat sotuvchi qo'shadi (033)

  return (
    <div className="col g-5">
      {/* Egasi tanlagan A ko'rinish (30-dekabr): do'kon ma'lumoti ixcham, menyu birinchi ekranda */}
      <section className="card rs-top">
        {(store.banner_url || store.storefront_url) && <button type="button" className="rs-photos" onClick={() => setPics(true)} aria-label="Do‘kon rasmlari"><StorePhotos s={store} eager /></button>}
        <div className="rs-id">
          <Link href="/" className="cover-back" aria-label="Orqaga"><TIcon name="chevron-left" size={22} sw={2.2} /></Link>
          {store.logo_url
            ? <Img src={store.logo_url} alt="" fallback={storeArt(store.name, store.category)} className="rs-logo" />
            : <span className="rs-logo">{monogram(store.name)}</span>}
          <div className="rs-name">
            <h1>{store.name}</h1>
            <p className="rs-state"><b className={open ? 'on' : 'off'}>{open ? tf('Ochiq • {0}', todayHours(store)) : nextOpenLabel(store)}</b>
              {store.rating_count ? <span className="rs-star tabular"><TIcon name="star" size={13} sw={2.2} />{ratingLabel(store)}</span> : null}</p>
            {shipLine && <p className="rs-ship">{shipLine}</p>}
          </div>
          <FavButton s={store} className="rs-fav" />
        </div>
        <div className="rs-acts">
          <a className="btn btn-outline" href={'tel:' + store.phone} aria-label={tf('Qo‘ng‘iroq: {0}', prettyPhone(store.phone))}>{tj('{0}Qo‘ng‘iroq', <TIcon name="phone" size={18} sw={2} />)}</a>
          <button type="button" className="btn btn-outline" onClick={() => setFront(true)}>{tj('{0}Manzil', <TIcon name="map-pin" size={18} sw={2} />)}</button>
          <button type="button" className="btn btn-outline" onClick={() => setQr(true)}>{tj('{0}QR', <TIcon name="qrcode" size={18} sw={2} />)}</button>
          <StoreDoor mini store={store} />
        </div>
      </section>

      <Modal open={pics} onClose={() => setPics(false)} wide>
        <div className="rs-pics">
          <ModalHead title="Do‘kon rasmlari" sub={store.name} onClose={() => setPics(false)} />
          {store.banner_url && <figure><Img src={store.banner_url} alt={store.name} fallback={storeArt(store.name, store.category)} /></figure>}
          {store.storefront_url && <figure><Img src={store.storefront_url} alt={tf('{0} kirishi', store.name)} fallback={storeArt(store.name, store.category)} /><figcaption>Do‘konning kirishi</figcaption></figure>}
          {store.logo_url && <figure className="lg"><Img src={store.logo_url} alt="" fallback={storeArt(store.name, store.category)} /><figcaption>Logotipi</figcaption></figure>}
        </div>
      </Modal>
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

      {!open && total > 0 && <div className="notice">Hozir yopiq. Taomlarni savatga solib qo‘yishingiz mumkin.</div>}
      <LoyaltyNote info={loyalty} />
      {total > 0 && quote.status === 'off' && !store.pickup_enabled && <div className="notice red">Bu do‘kon hozir yetkazib bermayapti. Hozircha buyurtma berib bo‘lmaydi.</div>}
      {total > 0 && approx && quote.status !== 'off' && (
        <div className="notice rs-where">
          <span>{oneFee === null ? 'Yetkazish narxi manzilga qarab.' : 'Aniq manzilingizni belgilang.'}</span>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setLocOpen(true)}>Belgilash</button>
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

      {lead && <ProductCard p={lead.p} storeName={store.name} layout="B" top={lead.text} />}
      <h2 className="sr-only">{tj('Menyu{0}', total > 0 ? <span className="tabular">{tj('{0} ta', total)}</span> : null)}</h2>
      {groups.length > 1 && !q.trim() && (
        <div id="menyu" className="jts" role="group" aria-label="Bo‘limlar">
          {groups.map((g, k) => (
            <button key={g.key} type="button" className={'jt' + (cat === g.key ? ' on' : '')} style={{ gridColumn: 'span ' + spans(groups.length)[k] }} aria-pressed={cat === g.key} onClick={() => pick(g.key)}><TIcon name={g.icon} size={30} sw={1.7} /><span>{g.key}</span></button>
          ))}
        </div>
      )}
      {(total > 8 || q) && <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nima qidiryapsiz?" aria-label="Menyudan qidirish" style={{ height: 48 }} />}
      {list.length === 0 && waiting ? <SkProds grid={gridCls} /> : (
        (whole && total > 6 && cat === 'Barchasi' && !q.trim() ? groups.map((g) => ({ g, l: list.filter((p) => groupOf(p.category).key === g.key) })).filter((x) => x.l.length) : [{ g: null, l: list }]).map(({ g, l }) => (
          <section key={g?.key || 'hammasi'} className="jt-sec">
            {g && groups.length > 1 && <h3>{g.key}</h3>}
            <WindowList items={l} chunk={12} className={gridCls} render={(p) => <ProductCard key={p.id} p={p} storeName={store.name} layout={layout || 'B'} />} />
          </section>
        ))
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
      {after && end && !waiting && !q.trim() && <button type="button" className="card jt-next" onClick={() => pick(after.key)}><TIcon name={after.icon} size={28} sw={1.7} /><span><small>Yana olasizmi?</small><strong>{after.key}</strong></span><TIcon name="chevron-right" size={22} sw={2.2} /></button>}
      {store.pickup_enabled && <div className="co-ready" role="note"><TIcon name="building-store" size={18} sw={2} /><span><strong>{quote.status === 'off' ? 'Bu do‘kondan o‘zingiz olib ketasiz' : 'O‘zingiz olib ketsangiz ham bo‘ladi'}</strong><small>Yetkazish puli yo‘q. Savatda tanlaysiz</small></span></div>}
      {store.description && <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{store.description}</p>}
      <QrModal kit={!!here} store={store} open={qr} onClose={() => setQr(false)} />
    </div>
  );
}

export default function StorePage() {
  return <Suspense fallback={<Loader kind="store" />}><StoreInner /></Suspense>;
}
