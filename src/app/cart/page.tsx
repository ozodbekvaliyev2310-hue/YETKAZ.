'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { useApp } from '@/lib/app';
import { supabase, errText } from '@/lib/supabase';
import {
  CLICK_SERVICE_ID, PAYME_MERCHANT_ID, deliveryQuote, districtIdOf, fmt, haversineKm, nextOpenLabel, normalizePhone, paymentUrl, storeOpenNow, todayHours,
} from '@/lib/format';
import { getGps, nearestDistrict, reverseGeocode } from '@/lib/geo';
import type { CartItem, PaymentMethod, Product, Store } from '@/lib/types';
import { Img, Loader, Stepper } from '@/components/ui';
import { AddressFields } from '@/components/AddressFields';
import { IconCart, IconGps, TIcon } from '@/components/Icons';
import { productArt } from '@/lib/art';


export default function CartPage() {
  const app = useApp();
  const { cart, cartStoreId, setQty, removeItem, clearCart, replaceCart, settings, location, setLocation, locSaved, adoptArea, districts, profile, toast, setLocOpen, guest, setGuest, saveOrder } = app;
  const router = useRouter();
  const [store, setStore] = useState<Store | null | undefined>(undefined);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [comment, setComment] = useState('');
  const [pay, setPay] = useState<PaymentMethod>('CASH');
  const [promoInput, setPromoInput] = useState('');
  const [promo, setPromo] = useState<{ code: string; pct: number } | null>(null);
  const [promoErr, setPromoErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  // Telefonda xulosa kartasi ko'rinmasligi mumkin — xatoni bildirishnoma qilib ham ko'rsatamiz
  useEffect(() => { if (err) toast(err, 'error'); }, [err, toast]);

  useEffect(() => {
    if (profile) {
      setName((v) => v || profile.full_name);
      setPhone((v) => v || profile.phone);
      if (!location.mfy && profile.home_mfy && profile.home_region === location.regionId && profile.home_district === location.city) {
        setLocation({ ...location, mfy: profile.home_mfy });
      }
    } else {
      setName((v) => v || guest.name);
      setPhone((v) => (v && v !== '+998 ' ? v : guest.phone || '+998 '));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile, guest]);

  // Do'kon va mahsulotlarning hozirgi narx/zaxirasini serverdan yangilash
  useEffect(() => {
    if (!cartStoreId) { setStore(null); return; }
    let on = true;
    (async () => {
      const { data: s } = await supabase.from('stores').select('*').eq('id', cartStoreId).maybeSingle();
      if (!on) return;
      setStore((s as Store) || null);
      const ids = cart.map((i) => i.product_id);
      const { data: ps } = await supabase.from('products').select('*').in('id', ids);
      if (!on || !ps) return;
      const map = new Map((ps as Product[]).map((p) => [p.id, p]));
      let changed = false;
      const next: CartItem[] = [];
      for (const i of cart) {
        const p = map.get(i.product_id);
        if (!p || !p.is_active || p.stock <= 0) { changed = true; continue; }
        const qty = Math.min(i.qty, p.stock);
        if (qty !== i.qty || p.price !== i.price || p.stock !== i.stock || p.name !== i.name) changed = true;
        next.push({ ...i, qty, price: p.price, stock: p.stock, name: p.name, image_url: p.image_url });
      }
      if (changed) { replaceCart(next); toast('Savat yangilandi: narx yoki zaxira o‘zgargan', 'info'); }
    })();
    return () => { on = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cartStoreId]);

  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  const discount = promo ? Math.round((subtotal * promo.pct) / 100) : 0;
  const afterDisc = Math.max(0, subtotal - discount);
  // Manzil hali belgilanmagan bo'lsa (QR orqali kirib, sahifani yangilagan mijoz) — kafe tumani taxminiy olinadi
  useEffect(() => {
    if (!store || locSaved !== false) return;
    const d = districts.find((x) => x.region_id === store.region_id && x.name === store.district);
    adoptArea({ regionId: store.region_id, city: store.district, lat: d ? d.lat : store.lat, lng: d ? d.lng : store.lng });
  }, [store, locSaved, districts, adoptArea]);

  const km = store ? haversineKm(store.lat, store.lng, location.lat, location.lng) : 0;
  // Yetkazish narxi faqat shu kafening o'z sozlamasidan (boshqa kafe narxi aralashmaydi); server ham aynan shunday hisoblaydi
  const quote = store ? deliveryQuote(store, districtIdOf(districts, location.regionId, location.city), subtotal) : { status: 'ok' as const, fee: 0, free: false, areaFee: 0 };
  const toFree = store && quote.status === 'ok' && !quote.free && store.free_from ? store.free_from - subtotal : 0;
  const service = cart.length && settings.service_fee_enabled ? settings.service_fee_amount : 0;
  const total = afterDisc + quote.fee + service;
  const open = store ? storeOpenNow(store) : false;
  // Kafe belgilagan eng kam buyurtma (chegirmagacha bo'lgan summa bo'yicha, server ham shunday tekshiradi)
  const minOrder = store?.min_order || 0;
  const short = Math.max(0, minOrder - subtotal);
  const pct = minOrder ? Math.min(100, Math.round((subtotal / minOrder) * 100)) : 100;
  const blockReason = !store ? '' : quote.status === 'off' ? 'Bu do‘kon yetkazib berishni yoqmagan'
    : quote.status === 'outside' ? (locSaved === false ? 'Avval manzilingizni aniqlang' : 'Bu kafe ' + location.city + 'ga yetkazmaydi') : !open ? 'Kafe hozir yopiq' : short > 0 ? 'Yana ' + fmt(short) + ' qo‘shing' : '';

  const payMethods = useMemo(() => {
    const m: [PaymentMethod, string][] = [['CASH', 'Naqd pul']];
    if (CLICK_SERVICE_ID) m.push(['CLICK', 'Click']);
    if (PAYME_MERCHANT_ID) m.push(['PAYME', 'Payme']);
    return m;
  }, []);

  const moveTo = async (lat: number, lng: number, accuracy: number | null = null) => {
    const nd = nearestDistrict(lat, lng, districts);
    const base = { ...location, lat, lng, accuracy, regionId: nd?.region_id || location.regionId, city: nd?.name || location.city };
    setLocation(base);
    const addr = await reverseGeocode(lat, lng);
    if (addr) setLocation({ ...base, address: addr });
  };

  const gps = async () => {
    try {
      toast('GPS aniqlanmoqda...', 'info');
      const p = await getGps();
      await moveTo(p.lat, p.lng, p.accuracy);
      toast('Aniqlik: ±' + p.accuracy + ' metr');
    } catch (e) { toast((e as Error).message, 'error'); }
  };

  const applyPromo = async () => {
    setPromoErr('');
    const code = promoInput.trim().toUpperCase();
    if (!code) { setPromo(null); return; }
    const { data, error } = await supabase.rpc('check_promo', { p_store: cartStoreId, p_code: code, p_subtotal: subtotal });
    if (error) { setPromo(null); setPromoErr(errText(error)); return; }
    setPromo({ code, pct: Number(data) });
    toast(code + ' qo‘llandi: -' + data + '%');
  };

  const placeOrder = async () => {
    setErr('');
    if (!store) return;
    const ph = normalizePhone(phone);
    if (name.trim().length < 2) { setErr('Ismingizni kiriting'); return; }
    if (!ph) { setErr('Telefon raqamini +998 90 123 45 67 ko‘rinishida kiriting'); return; }
    if (!location.city) { setErr('Tuman / shaharni tanlang'); return; }
    if ((location.mfy || '').trim().length < 2) { setErr('MFY (mahalla) nomini kiriting'); return; }
    if (location.address.trim().length < 3) { setErr('Ko‘cha va uy raqamini kiriting'); return; }
    if (blockReason) { setErr(blockReason === 'Kafe hozir yopiq' ? 'Kafe hozir yopiq' : short > 0 ? 'Bu kafeda eng kam buyurtma ' + fmt(minOrder) + '. Yana ' + fmt(short) + 'lik taom qo‘shing.' : blockReason); return; }

    setBusy(true);
    const { data, error } = await supabase.rpc('place_order', {
      p_store_id: store.id,
      p_items: cart.map((i) => ({ product_id: i.product_id, qty: i.qty })),
      p_lat: location.lat, p_lng: location.lng,
      p_region: location.regionId, p_district: location.city, p_mfy: (location.mfy || '').trim(),
      p_address: location.address, p_landmark: location.landmark, p_comment: comment,
      p_name: name.trim(), p_phone: ph, p_payment: pay, p_promo: promo?.code || null,
    });
    if (error) { setBusy(false); setErr(errText(error)); return; }
    const res = data as { id: number; token: string };
    saveOrder(res);
    setGuest({ name: name.trim(), phone: ph });
    clearCart();
    if (pay === 'CASH') {
      toast('Buyurtma #' + res.id + ' qabul qilindi!');
      router.push('/track/?t=' + res.token);
      return;
    }
    const { data: tr } = await supabase.rpc('track_order', { p_token: res.token });
    const realTotal = Number((tr as { order?: { total?: number } } | null)?.order?.total || total);
    window.location.href = paymentUrl(pay, res.id, realTotal, res.token);
  };

  if (!cart.length) {
    return (
      <div className="card col g-4" style={{ padding: '60px 20px', textAlign: 'center', alignItems: 'center' }}>
        <div style={{ width: 68, height: 68, borderRadius: 20, background: 'var(--green-soft)', color: 'var(--green)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}><IconCart size={32} sw={1.8} /></div>
        <h2 style={{ fontSize: 22, fontWeight: 800 }}>Savatingiz bo‘sh</h2>
        <p style={{ fontSize: 14, color: 'var(--muted)', maxWidth: 340 }}>Do‘konlardan mahsulot tanlab buyurtma berishni boshlang.</p>
        <Link href="/" className="btn btn-primary">Do‘konlarga qaytish</Link>
      </div>
    );
  }
  if (store === undefined) return <Loader kind="list" />;
  if (store === null) {
    return (
      <div className="card col g-3 empty-box" style={{ alignItems: 'center' }}>
        <p>Bu do‘kon hozir faol emas.</p>
        <button type="button" className="btn btn-danger-soft" onClick={clearCart}>Savatni tozalash</button>
      </div>
    );
  }

  return (
    <div className="col g-5">
      <div className="between wrap">
        <h1 style={{ fontSize: 24, fontWeight: 800 }}>Savat va Buyurtma</h1>
        <button type="button" className="btn btn-danger-soft btn-sm" onClick={clearCart}>Savatni tozalash</button>
      </div>
      <div className="grid-checkout">
        <div className="col g-4">
          <div className="card col g-3" style={{ padding: 18 }}>
            <div className="between">
              <Link href={'/store/?slug=' + encodeURIComponent(store.slug)} style={{ fontSize: 16, fontWeight: 750, color: 'var(--ink)' }}>{store.name}</Link>
              <span className="badge badge-green tabular">{cart.length} tur</span>
            </div>
            {!open && <div className="notice red">Kafe hozir yopiq — {nextOpenLabel(store).replace('Yopiq • ', '')}. Bugungi ish vaqti: {todayHours(store)}</div>}
            {minOrder > 0 && (
              <div className="col g-1">
                <div className="between" style={{ fontSize: 12, fontWeight: 650, color: 'var(--muted)' }}>
                  <span>{short > 0 ? 'Eng kam buyurtma ' + fmt(minOrder) + ' — yana ' + fmt(short) : 'Eng kam buyurtma summasi bajarildi'}</span>
                  <span className="tabular" style={{ color: short > 0 ? 'var(--amber)' : 'var(--green)' }}>{pct}%</span>
                </div>
                <div className="bar-track"><div className={'bar-fill' + (short > 0 ? ' warn' : '')} style={{ width: pct + '%' }} /></div>
              </div>
            )}
            {cart.map((i) => (
              <div key={i.product_id} className="between wrap" style={{ padding: '12px 0', borderTop: '1px solid var(--line)' }}>
                <div className="row g-3">
                  <Img src={i.image_url} alt={i.name} fallback={productArt(i.name, i.category || '')} style={{ width: 52, height: 52, borderRadius: 11, objectFit: 'cover' }} />
                  <div><strong style={{ fontSize: 14 }}>{i.name}</strong><div className="tabular" style={{ fontSize: 12, color: 'var(--muted)' }}>{fmt(i.price)}</div></div>
                </div>
                <div className="row g-2">
                  <Stepper qty={i.qty} onMinus={() => setQty(i.product_id, i.qty - 1)}
                    onPlus={() => { if (i.qty >= i.stock) toast('Zaxirada jami ' + i.stock + ' ta mavjud', 'error'); else setQty(i.product_id, i.qty + 1); }} />
                  <button type="button" className="btn btn-outline btn-xs" onClick={() => removeItem(i.product_id)} aria-label="O‘chirish">×</button>
                </div>
              </div>
            ))}
          </div>

          {/* Yetkazish: kafe → mijoz (xaritasiz, aniq raqamlar) */}
          <div className="card col g-3" style={{ padding: 18 }}>
            <strong style={{ fontSize: 16 }}>Yetkazish</strong>
            <div className="route-line">
              <span className="row g-2" style={{ minWidth: 0 }}><TIcon name="building-store" size={17} /><span className="truncate">{store.name}</span></span>
              <TIcon name="arrow-right" size={16} />
              <span className="row g-2" style={{ minWidth: 0 }}><TIcon name="home" size={17} /><span className="truncate">{location.city}</span></span>
            </div>
            <div className="dl-grid">
              <div className="dl-cell"><span>Masofa</span><strong className="tabular">{km.toFixed(1)} km</strong></div>
              <div className="dl-cell"><span>Yetkazish</span><strong className="tabular" style={{ color: quote.status !== 'ok' ? 'var(--red)' : quote.free ? 'var(--green)' : undefined }}>{quote.status === 'off' ? 'Yoqilmagan' : quote.status === 'outside' ? 'Tumaningizga yo‘q' : quote.free ? 'Bepul' : fmt(quote.fee)}</strong></div>
              <div className="dl-cell"><span>Tayyor bo‘ladi</span><strong className="tabular">{store.prep_minutes ? '~' + store.prep_minutes + ' daq' : 'Kafe tasdiqlaydi'}</strong></div>
              <div className="dl-cell"><span>Manzil aniqligi</span>
                {location.accuracy
                  ? <strong className="tabular" style={{ color: 'var(--green)' }}>GPS ✓ ±{location.accuracy} m</strong>
                  : <strong style={{ color: 'var(--amber)' }}>Taxminiy (tuman)</strong>}
              </div>
            </div>
            <button type="button" className={'btn ' + (location.accuracy ? 'btn-outline' : 'btn-primary')} onClick={gps}>
              <IconGps size={15} />{location.accuracy ? 'Joylashuvni qayta aniqlash' : 'Joylashuvimni aniqlash (GPS)'}
            </button>
            {!location.accuracy && <span style={{ fontSize: 12, color: 'var(--muted)' }}>GPS bilan kuryer sizni aniq topadi va yetkazish narxi to‘g‘ri hisoblanadi.</span>}
            {quote.status === 'off' && <div className="notice red">Bu do‘kon yetkazib berishni yoqmagan. Buyurtma berib bo‘lmaydi — boshqa kafeni tanlang.</div>}
            {quote.status === 'outside' && locSaved === false && <div className="notice">Manzilingiz hali aniqlanmagan. GPS tugmasini bosing yoki pastda tuman va manzilni kiriting.</div>}
            {quote.status === 'outside' && locSaved !== false && <div className="notice red">Bu kafe {location.city}ga yetkazib bermaydi. Pastda boshqa tumanni tanlang yoki boshqa kafeni tanlang.</div>}
            {toFree > 0 && <div className="notice">Yana <strong className="tabular">{fmt(toFree)}</strong>lik taom qo‘shsangiz, yetkazish bepul ({fmt(store.free_from || 0)}dan).</div>}
            {quote.status === 'ok' && quote.free && quote.areaFee > 0 && <div className="notice green">Buyurtma {fmt(store.free_from || 0)}dan oshdi — yetkazish bepul.</div>}
          </div>

          <div className="card col g-3" style={{ padding: 18 }}>
            <strong style={{ fontSize: 16 }}>Qabul qiluvchi va manzil</strong>
            <div className="grid-2">
              <div><label className="field-label">Ism</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
              <div><label className="field-label">Telefon</label><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+998 90 123 45 67" inputMode="tel" autoComplete="tel" /></div>
            </div>
            <AddressFields regionId={location.regionId} district={location.city} mfy={location.mfy || ''}
              onChange={(v) => {
                const moved = v.lat !== undefined && v.lng !== undefined;
                setLocation({ ...location, regionId: v.regionId, city: v.district, mfy: v.mfy,
                  ...(moved ? { lat: v.lat as number, lng: v.lng as number, accuracy: null } : {}) });
              }} />
            <div><label className="field-label">Ko‘cha, uy, xonadon</label><input className="input" value={location.address} onChange={(e) => setLocation({ ...location, address: e.target.value })} placeholder="Masalan: Navoiy ko‘chasi 12, 5-xonadon" /></div>
            <div><label className="field-label">Mo‘ljal</label><input className="input" value={location.landmark} onChange={(e) => setLocation({ ...location, landmark: e.target.value })} placeholder="Masalan: maktab yonida" /></div>
            <div><label className="field-label">Kuryer uchun izoh</label><textarea className="textarea" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Kirish raqami, qavat yoki qo‘shimcha izoh..." /></div>
            <div>
              <label className="field-label">To‘lov usuli</label>
              <div className="grid-3">
                {payMethods.map(([k, l]) => (
                  <button key={k} type="button" className={'pay-card' + (pay === k ? ' active' : '')} onClick={() => setPay(k)}>{l}</button>
                ))}
              </div>
            </div>
          </div>
        </div>

        <div className="card col g-4" style={{ padding: 20, position: 'sticky', top: 88 }}>
          <strong style={{ fontSize: 17 }}>Buyurtma xulosasi</strong>
          <div className="row g-2">
            <input className="input" value={promoInput} onChange={(e) => setPromoInput(e.target.value)} placeholder="Promokod" />
            <button type="button" className="btn btn-soft" onClick={applyPromo}>Qo‘llash</button>
          </div>
          {promoErr && <div className="err-text">{promoErr}</div>}
          <div className="col g-2" style={{ fontSize: 13.5 }}>
            <div className="between"><span style={{ color: 'var(--muted)' }}>Mahsulotlar</span><strong className="tabular">{fmt(subtotal)}</strong></div>
            {discount > 0 && <div className="between"><span style={{ color: 'var(--green)' }}>Chegirma ({promo?.code})</span><strong className="tabular" style={{ color: 'var(--green)' }}>-{fmt(discount)}</strong></div>}
            <div className="between"><span style={{ color: 'var(--muted)' }}>Masofa</span><strong className="tabular">{km.toFixed(1)} km</strong></div>
            <div className="between"><span style={{ color: 'var(--muted)' }}>Yetkazib berish</span>
              <strong className="tabular" style={{ color: quote.status !== 'ok' ? 'var(--red)' : quote.free ? 'var(--green)' : 'var(--ink)' }}>{quote.status !== 'ok' ? '—' : quote.free ? 'Bepul' : fmt(quote.fee)}</strong>
            </div>
            {service > 0 && <div className="between"><span style={{ color: 'var(--muted)' }}>Xizmat haqi</span><strong className="tabular">{fmt(service)}</strong></div>}
            <div className="between" style={{ paddingTop: 12, borderTop: '1px solid var(--line)', fontSize: 18 }}>
              <strong>Jami to‘lov</strong><strong className="tabular" style={{ color: 'var(--green)' }}>{fmt(total)}</strong>
            </div>
          </div>
          {err && <div className="notice red">{err}</div>}
          <button type="button" className="btn btn-primary" disabled={busy || !!blockReason} onClick={placeOrder}>
            {busy ? <span className="spinner" style={{ width: 16, height: 16, borderWidth: 2, borderColor: 'rgba(255,255,255,0.4)', borderTopColor: '#fff' }} /> : null}
            {blockReason || 'Buyurtma berish — ' + fmt(total)}
          </button>
          <p style={{ fontSize: 11.5, color: 'var(--muted)' }}>Ro‘yxatdan o‘tish shart emas. Yakuniy summa server tomonidan hisoblanadi.</p>
        </div>
      </div>

      {/* Telefonda: pastda doim ko'rinadigan to'lov qatori */}
      <div className="paybar">
        <div className="col" style={{ lineHeight: 1.2, flexShrink: 0 }}>
          <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 650, whiteSpace: 'nowrap' }}>Jami to‘lov</span>
          <strong className="tabular" style={{ fontSize: 17, whiteSpace: 'nowrap' }}>{fmt(total)}</strong>
        </div>
        <button type="button" className="btn btn-primary paybar-btn" disabled={busy || !!blockReason} onClick={placeOrder}>
          {busy ? 'Yuborilmoqda...' : blockReason || 'Buyurtma berish'}
        </button>
      </div>
    </div>
  );
}
