'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useApp } from '@/lib/app';
import { deliveryQuote, districtIdOf, fmt, freeLabel, haversineKm, hoursLabel, nextOpenLabel, siteUrl, storeOpenNow } from '@/lib/format';
import { TIcon } from './Icons';
import { catTheme, productArt, storeArt } from '@/lib/art';
import type { Product, Store } from '@/lib/types';
import { Img, Modal, ModalHead, Stepper } from './ui';

export function StoreCard({ s }: { s: Store }) {
  const { location, districts } = useApp();
  const km = haversineKm(s.lat, s.lng, location.lat, location.lng);
  const open = storeOpenNow(s);
  // narx faqat shu kafening o'z sozlamasidan, mijoz tumani bo'yicha
  const q = deliveryQuote(s, districtIdOf(districts, location.regionId, location.city));
  const t = catTheme(s.category);
  return (
    <Link href={'/store/?slug=' + encodeURIComponent(s.slug)} className={'card sc' + (open ? '' : ' sc-closed')}>
      <div className="media-store">
        <Img src={s.banner_url} alt={s.name} fallback={storeArt(s.name, s.category)} />
        {!open && <span className="sc-closed-tag">{nextOpenLabel(s)}</span>}
        <span className="sc-logo" style={{ color: t.dark, background: '#fff' }}>
          {s.logo_url ? <Img src={s.logo_url} alt="" fallback={storeArt(s.name, s.category)} className="sc-logo-img" /> : <TIcon name={t.icon} size={26} sw={1.7} />}
        </span>
      </div>
      <div className="sc-body">
        <div className="between" style={{ gap: 8 }}>
          <strong className="truncate" style={{ fontSize: 16, letterSpacing: '-0.015em' }}>{s.name}</strong>
          <span className="rating-pill tabular"><TIcon name="star" size={14} sw={2.2} />{s.rating_count ? (s.rating_sum / s.rating_count).toFixed(1) : 'Yangi'}</span>
        </div>
        <div className="sc-row">
          <span>{s.category}</span><span className="dot" /><span className="tabular">{km.toFixed(1)} km</span>
          {s.prep_minutes ? <><span className="dot" /><span className="tabular">~{s.prep_minutes} daq</span></> : <><span className="dot" /><span>{hoursLabel(s)}</span></>}
        </div>
        <div className="sc-foot">
          {q.status === 'off'
            ? <span style={{ color: 'var(--amber)' }}>Yetkazish yoqilmagan</span>
            : q.status === 'outside'
              ? <span style={{ color: 'var(--amber)' }}>Tumaningizga yetkazmaydi</span>
              : <span className="tabular"><TIcon name="truck-delivery" size={15} sw={2} />{q.areaFee ? 'Yetkazish ' + fmt(q.areaFee) : 'Bepul yetkazish'}{q.areaFee && s.free_from ? <span className="sc-free"> • {freeLabel(s)}</span> : null}</span>}
          {s.min_order > 0 && <span className="sc-min tabular">Min. {fmt(s.min_order)}</span>}
        </div>
      </div>
    </Link>
  );
}

function useAdd() {
  const { addToCart, toast } = useApp();
  const [conflict, setConflict] = useState<{ p: Product; storeName: string } | null>(null);
  const add = (p: Product, storeName: string, force = false) => {
    const r = addToCart(p, storeName, force);
    if (r === 'ok') toast(p.name + ' savatga qo‘shildi', 'success', true);
    else if (r === 'nostock') toast(p.stock > 0 ? 'Zaxirada jami ' + p.stock + ' ta mavjud' : 'Mahsulot tugagan', 'error');
    else setConflict({ p, storeName });
  };
  return { add, conflict, setConflict };
}

function ConflictModal({ c, onClose, onConfirm }: { c: { p: Product; storeName: string } | null; onClose: () => void; onConfirm: () => void }) {
  const { cartStoreName } = useApp();
  return (
    <Modal open={!!c} onClose={onClose}>
      <div className="col g-4">
        <h3 style={{ fontSize: 18, fontWeight: 800 }}>Savatni almashtirasizmi?</h3>
        <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>
          Savatda <strong>{cartStoreName}</strong> mahsulotlari bor. <strong>{c?.storeName}</strong> mahsulotini qo‘shish uchun savat tozalanadi.
        </p>
        <div className="grid-2">
          <button type="button" className="btn btn-outline" onClick={onClose}>Bekor qilish</button>
          <button type="button" className="btn btn-primary" onClick={onConfirm}>Savatni tozalab qo‘shish</button>
        </div>
      </div>
    </Modal>
  );
}

export function ProductCard({ p, storeName }: { p: Product; storeName: string }) {
  const { cart, setQty } = useApp();
  const { add, conflict, setConflict } = useAdd();
  const [open, setOpen] = useState(false);
  const inC = cart.find((i) => i.product_id === p.id);
  const pct = p.old_price && p.old_price > p.price ? Math.round(((p.old_price - p.price) / p.old_price) * 100) : 0;
  const fb = productArt(p.name, p.category);
  const out = p.stock <= 0;

  return (
    <article className="card pc" style={{ opacity: out ? 0.6 : 1 }}>
      <button type="button" className="media-prod" onClick={() => setOpen(true)} aria-label={p.name}>
        <Img src={p.image_url} alt={p.name} fallback={fb} />
        {pct > 0 && <span className="badge badge-red" style={{ position: 'absolute', top: 8, left: 8 }}>-{pct}%</span>}
        {p.stock > 0 && p.stock <= 5 && <span className="badge badge-amber tabular" style={{ position: 'absolute', bottom: 8, left: 8, fontSize: 10.5 }}>{p.stock} ta qoldi</span>}
        {out && <span className="badge badge-ink" style={{ position: 'absolute', bottom: 8, left: 8 }}>Tugadi</span>}
      </button>
      {!inC && !out && (
        <button type="button" className="pc-add" onClick={() => add(p, storeName)} aria-label={p.name + ' savatga qo‘shish'}>+</button>
      )}
      <div className="pc-body">
        <div className="tabular"><span className="pc-price">{fmt(p.price)}</span>{p.old_price ? <span className="pc-old">{fmt(p.old_price)}</span> : null}</div>
        <button type="button" className="pc-name" onClick={() => setOpen(true)}>{p.name}</button>
        <div className="pc-meta truncate">{p.unit}{storeName ? ' • ' + storeName : ''}</div>
        {inC && (
          <div className="pc-step"><Stepper qty={inC.qty} onMinus={() => setQty(p.id, inC.qty - 1)} onPlus={() => add(p, storeName)} /></div>
        )}
      </div>

      <Modal open={open} onClose={() => setOpen(false)}>
        <div className="col g-3">
          <ModalHead title={p.name} sub={storeName} onClose={() => setOpen(false)} />
          <div className="media-prod" style={{ borderRadius: 14 }}>
            <Img src={p.image_url} alt={p.name} fallback={fb} />
            {pct > 0 && <span className="badge badge-red" style={{ position: 'absolute', top: 10, left: 10 }}>-{pct}%</span>}
          </div>
          {p.description && <p style={{ fontSize: 13.5, color: 'var(--ink-2)' }}>{p.description}</p>}
          <div className="between">
            <div className="tabular">
              <strong style={{ fontSize: 22 }}>{fmt(p.price)}</strong>
              {p.old_price ? <span className="pc-old" style={{ fontSize: 13 }}>{fmt(p.old_price)}</span> : null}
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{p.unit}</div>
            </div>
            <span className={'badge tabular ' + (p.stock > 0 ? 'badge-green' : 'badge-red')}>{p.stock > 0 ? 'Zaxirada: ' + p.stock + ' ta' : 'Tugadi'}</span>
          </div>
          <div className="grid-2">
            {inC ? (
              <Stepper wide qty={inC.qty} onMinus={() => setQty(p.id, inC.qty - 1)} onPlus={() => add(p, storeName)} />
            ) : (
              <button type="button" className="btn btn-soft" disabled={out} onClick={() => add(p, storeName)}>Savatga qo‘shish</button>
            )}
            <Link href="/cart/" className="btn btn-primary" onClick={() => setOpen(false)}>Savatga o‘tish</Link>
          </div>
        </div>
      </Modal>

      <ConflictModal c={conflict} onClose={() => setConflict(null)} onConfirm={() => { if (conflict) add(conflict.p, conflict.storeName, true); setConflict(null); }} />
    </article>
  );
}

/** Do'konning doimiy havolasi — QR kod shu manzilga olib boradi (slug o'zgarmaydi) */
export function storeLink(slug: string): string {
  return siteUrl() + '/store/?slug=' + encodeURIComponent(slug);
}

/** Stolga qo'yiladigan chop etish kartasi: do'kon nomi + QR + ko'rsatma (1200×1600 PNG) */
async function qrPoster(name: string, link: string): Promise<string> {
  const W = 1200, H = 1600;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  if (!x) throw new Error('canvas');
  x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#119B55'; x.fillRect(0, 0, W, 210);
  x.fillStyle = '#FFFFFF'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.font = '800 84px Inter, Arial, sans-serif'; x.fillText('YETKAZ', W / 2, 105);
  // do'kon nomi — sig'guncha kichraytiriladi
  let size = 92;
  x.fillStyle = '#17211C';
  do { x.font = `800 ${size}px Inter, Arial, sans-serif`; size -= 4; } while (x.measureText(name).width > W - 140 && size > 40);
  x.fillText(name, W / 2, 330);
  x.fillStyle = '#5B6B63'; x.font = '600 40px Inter, Arial, sans-serif';
  x.fillText('Menyu va yetkazib berish', W / 2, 410);
  const qr = document.createElement('canvas');
  await QRCode.toCanvas(qr, link, { width: 820, margin: 2, errorCorrectionLevel: 'M', color: { dark: '#17211C', light: '#FFFFFF' } });
  x.drawImage(qr, (W - 820) / 2, 470);
  x.strokeStyle = '#E5ECE8'; x.lineWidth = 4; x.strokeRect((W - 820) / 2 - 10, 460, 840, 840);
  x.fillStyle = '#17211C'; x.font = '700 44px Inter, Arial, sans-serif';
  x.fillText('Telefon kamerasini QR kodga qarating', W / 2, 1385);
  x.fillStyle = '#5B6B63'; x.font = '500 30px Inter, Arial, sans-serif';
  const short = link.replace(/^https?:\/\//, '');
  x.fillText(short.length > 64 ? short.slice(0, 61) + '...' : short, W / 2, 1460);
  x.fillStyle = '#119B55'; x.fillRect(0, H - 40, W, 40);
  return c.toDataURL('image/png');
}

export function QrModal({ store, open, onClose }: { store: Pick<Store, 'slug' | 'name'>; open: boolean; onClose: () => void }) {
  const { toast } = useApp();
  const [svg, setSvg] = useState('');
  const link = storeLink(store.slug);
  const local = /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(link);

  useEffect(() => {
    if (!open) return;
    QRCode.toString(link, { type: 'svg', margin: 1, width: 200, errorCorrectionLevel: 'M', color: { dark: '#17211C', light: '#FFFFFF' } })
      .then(setSvg).catch(() => setSvg(''));
  }, [open, link]);

  const save = (href: string, file: string) => { const a = document.createElement('a'); a.href = href; a.download = file; a.click(); };
  const download = async (format: 'svg' | 'png' | 'poster') => {
    try {
      if (format === 'svg') {
        const s = await QRCode.toString(link, { type: 'svg', margin: 2, width: 512, errorCorrectionLevel: 'M' });
        const url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml;charset=utf-8' }));
        save(url, store.slug + '-qr.svg');
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else if (format === 'png') {
        save(await QRCode.toDataURL(link, { margin: 2, width: 1024, errorCorrectionLevel: 'M' }), store.slug + '-qr.png');
      } else {
        save(await qrPoster(store.name, link), store.slug + '-stol-kartasi.png');
      }
      toast(format === 'poster' ? 'Chop etish kartasi yuklab olindi' : 'QR ' + format.toUpperCase() + ' yuklab olindi');
    } catch { toast('Yuklab bo‘lmadi', 'error'); }
  };

  return (
    <Modal open={open} onClose={onClose}>
      <div className="col g-4" style={{ alignItems: 'center', textAlign: 'center' }}>
        <div style={{ width: '100%' }}><ModalHead title={store.name + ' — QR kodi'} sub="Skanerlansa shu do‘konning menyusi ochiladi" onClose={onClose} /></div>
        <div className="qr-box" dangerouslySetInnerHTML={{ __html: svg }} />
        <div style={{ fontSize: 12, fontFamily: 'monospace', color: 'var(--muted)', wordBreak: 'break-all' }}>{link}</div>
        {local && <div className="notice red" style={{ width: '100%', textAlign: 'left' }}>Bu sinov manzili. Serverga qo‘yganda .env da NEXT_PUBLIC_SITE_URL ni haqiqiy domen qiling — QR o‘sha manzilga ishlaydi.</div>}
        <button type="button" className="btn btn-primary" style={{ width: '100%' }} onClick={() => download('poster')}>Stol uchun chop etish kartasi (PNG)</button>
        <div className="grid-3" style={{ width: '100%', gap: 8 }}>
          <button type="button" className="btn btn-soft btn-sm" onClick={() => navigator.clipboard?.writeText(link).then(() => toast('Havola nusxalandi')).catch(() => toast('Nusxalab bo‘lmadi', 'error'))}>Havoladan nusxa</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => download('svg')}>SVG</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => download('png')}>PNG</button>
        </div>
      </div>
    </Modal>
  );
}
