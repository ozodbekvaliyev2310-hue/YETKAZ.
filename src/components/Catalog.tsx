'use client';

import { CARDS_MIN, QR_MIN, type QrKey } from '@/lib/rules';
import { errText, supabase } from '@/lib/supabase';
import { tf, tj } from '@/lib/i18n';
import Link from 'next/link';
import { useEffect, useState, useRef } from 'react';
import { useApp } from '@/lib/app';
import { deliveryQuote, districtIdOf, fmt, monogram, nextOpenLabel, prettyPhone, siteUrl, storeOpenNow, svgFallback } from '@/lib/format';
import { TIcon } from './Icons';
import { StoreLink } from './StoreLink';
import { productArt, storeArt } from '@/lib/art';
import { hasOptions, pickOf, priceText, type Picked } from '@/lib/options';
import { OptionPick } from './OptionPick';
import { photosOf, prepLabel, prepOf } from '@/lib/prep';
import type { Product, Store, StoreLayout } from '@/lib/types';
import { WORD, drawMark, drawWord } from '@/lib/brand';
import { copyText } from '@/lib/copy';
import { Gallery } from './Gallery';
import { flyToCart } from '@/lib/fly';
import { Img, Modal, ModalHead, Stepper } from './ui';

const qrLib = () => import('qrcode').then((m) => m.default); // faqat QR kerak bo'lganda yuklanadi

/** Yurakcha: do‘konni sevimlilarga qo'shish / olib tashlash */
export function FavButton({ s, className = '' }: { s: Pick<Store, 'id' | 'name'>; className?: string }) {
  const { favorites, toggleFavorite } = useApp();
  const on = favorites.includes(s.id);
  return (
    <button type="button" className={'fav-btn ' + className + (on ? ' on' : '')} aria-pressed={on} aria-label={on ? tf('{0} — sevimlilardan olib tashlash', s.name) : tf('{0} — sevimlilarga qo‘shish', s.name)} onClick={() => toggleFavorite(s.id)}>
      <TIcon name="heart" size={20} sw={2} />
    </button>
  );
}

/** Do'kon logotipi. Yuklanmagan bo'lsa nomining bosh harflaridan belgi yasaladi: rangi nomga bog'langan, har safar bir xil (073) */
export function StoreLogo({ s, className = '' }: { s: Pick<Store, 'name' | 'logo_url'>; className?: string }) {
  if (s.logo_url) return <Img small src={s.logo_url} alt="" fallback={svgFallback(monogram(s.name))} className={'slogo ' + className} />;
  let n = 0; for (const ch of s.name) n = (n * 31 + (ch.codePointAt(0) || 0)) % 997;
  return <span className={'slogo c' + (n % 6) + ' ' + className} data-raw="" aria-hidden="true">{monogram(s.name)}</span>;
}
/** Kartaning ko'rinishi: bosh sahifada ham, ariza va sozlamadagi “Mijozga shunday ko'rinadi”da ham bitta (073, egasi tanlagan A) */
export function StoreLook({ s, tag, off, line, rating, eager }: { s: Pick<Store, 'name' | 'logo_url' | 'banner_url' | 'category'> & { storefront_url?: string | null }; tag: string; off?: boolean; line: React.ReactNode; rating: string; eager?: boolean }) {
  return (
    <>
      <div className="sb-img">
        <Img small eager={eager} src={s.banner_url || s.storefront_url} alt="" fallback={storeArt(s.name, s.category)} />
        <span className={'sb-tag' + (off ? ' off' : '')}>{tag}</span>
      </div>
      <div className="sb-body">
        <StoreLogo s={s} className="sb-logo" />
        <div className="sb-name"><strong>{s.name}</strong><span className="truncate">{line}</span></div>
        <span className="rating-pill tabular"><TIcon name="star" size={13} sw={2.2} />{rating}</span>
      </div>
    </>
  );
}

/** Do'kon kartasi: rasmi, logotipi va nomi. Mahsulotlari do'kon ichida (31-dekabr, egasi so'rovi) */
export function StoreCard({ s, eager }: { s: Store; eager?: boolean }) {
  const { location, districts } = useApp();
  const open = storeOpenNow(s);
  // narx faqat shu do‘konning o'z sozlamasidan, mijoz tumani bo'yicha
  const q = deliveryQuote(s, districtIdOf(districts, location.regionId, location.city), 0, location.mfy);
  return (
    <article className={'card sb' + (open ? '' : ' sb-off')}>
      <StoreLink slug={s.slug} store={s} className="sb-link">
        <StoreLook s={s} eager={eager} tag={open ? 'Ochiq' : nextOpenLabel(s)} off={!open} rating={s.rating_count ? (s.rating_sum / s.rating_count).toFixed(1) : 'Yangi'} line={<>
          {q.status !== 'ok' && s.pickup_enabled ? 'O‘zingiz olib ketasiz'
            : q.status === 'off' ? <em>Hozir yetkazmayapti</em>
              : q.status === 'outside' ? <em>{q.mfyMiss ? 'Mahallangizga yetkazmaydi' : 'Tumaningizga yetkazmaydi'}</em>
                : q.areaFee ? tf('Yetkazish {0}', fmt(q.areaFee)) : 'Bepul yetkazish'}
          {open && s.real_minutes ? ' • ' + tf('~{0} daq', s.real_minutes) : null}</>} />
      </StoreLink>
      <FavButton s={s} className="sb-fav" />
    </article>
  );
}

function useAdd() {
  const { addToCart, toast, cart } = useApp();
  const [conflict, setConflict] = useState<{ p: Product; storeName: string; pick?: Picked; qty?: number } | null>(null);
  const add = (p: Product, storeName: string, force = false, pick?: Picked, qty?: number) => {
    const r = addToCart(p, storeName, force, pick, qty);
    if (r === 'ok') { // ketma-ket “+”da xabar ustma-ust chiqmaydi: rasm uchgani va soni yetadi
      if (pick || !cart.some((i) => i.product_id === p.id)) toast(tf('{0} savatga qo‘shildi', ((pick && pickOf(p, pick)?.name) || p.name)), 'success', true);
    }
    else if (r === 'nostock') toast(p.stock > 0 && !p.sold_out ? tf('Zaxirada jami {0} ta mavjud', p.stock) : 'Mahsulot tugagan', 'error');
    else setConflict({ p, storeName, pick, qty });
    return r;
  };
  return { add, conflict, setConflict };
}

function ConflictModal({ c, onClose, onConfirm }: { c: { p: Product; storeName: string } | null; onClose: () => void; onConfirm: () => void }) {
  const { cartStoreName } = useApp();
  return (
    <Modal open={!!c} onClose={onClose}>
      <div className="col g-4">
        <h3 style={{ fontSize: 18, fontWeight: 800 }}>Savatni almashtirasizmi?</h3>
        <p style={{ fontSize: 13.5, color: 'var(--muted)' }}>{tj('Savatda {0} mahsulotlari bor. {1} mahsulotini qo‘shish uchun savat tozalanadi.', <strong>{cartStoreName}</strong>, <strong>{c?.storeName}</strong>)}</p>
        <div className="grid-2">
          <button type="button" className="btn btn-outline" onClick={onClose}>Bekor qilish</button>
          <button type="button" className="btn btn-primary" onClick={onConfirm}>Savatni tozalab qo‘shish</button>
        </div>
      </div>
    </Modal>
  );
}

/** layout: A — katta rasm (qatorda 1 ta), B — qatorda 2 ta. storePrep — do‘konning umumiy vaqti. demo — sotuvchi oynasidagi namuna (bosilmaydi) */
export function ProductCard({ p, storeName, storePrep, layout, demo, top }: { p: Product; /** 069: do'kon sahifasining tepasidagi katta karta yozuvi */ top?: string; storeName: string; storePrep?: number | null; layout?: StoreLayout | null; demo?: boolean }) {
  const { cart, setQty } = useApp();
  const { add: put, conflict, setConflict } = useAdd();
  const [open, setOpen] = useState(false);
  const card = useRef<HTMLElement>(null);
  // Qo'shilsa rasm savatga uchadi: oyna ochiq bo'lsa oynadagi rasm, bo'lmasa kartadagi
  const add: typeof put = (...a) => { const img = document.querySelector('.modal .gal-big img') || card.current?.querySelector('img'), r = put(...a); if (r === 'ok') flyToCart(img); return r; };
  const opts = hasOptions(p); // tanlovli taom: tugma tanlash oynasini ochadi
  const inC = opts ? undefined : cart.find((i) => i.product_id === p.id);
  const picked = opts ? cart.reduce((n, i) => n + (i.product_id === p.id ? i.qty : 0), 0) : 0;
  const pct = p.old_price && p.old_price > p.price ? Math.round(((p.old_price - p.price) / p.old_price) * 100) : 0;
  const fb = productArt(p.name, p.category);
  const out = p.stock <= 0 || !!p.sold_out;
  const big = layout === 'A';
  const urls = photosOf(p);
  const prep = prepOf(p.prep_minutes, storePrep), time = prepLabel(prep);
  const show = () => { if (!demo) setOpen(true); };
  const plus = () => { if (demo) return; if (opts) setOpen(true); else add(p, storeName); };

  return (
    <article ref={card} className={'card pc' + (top ? ' pc-b pc-top' : big ? ' pc-big' : layout ? ' pc-b' : '')} style={{ opacity: out ? 0.6 : 1 }}>
      <Gallery small urls={urls} alt={p.name} fallback={fb} onOpen={show}>
        {pct > 0 && <span className="badge badge-red" style={{ position: 'absolute', top: 8, left: 8 }}>-{pct}%</span>}
        {!out && p.stock <= 5 && <span className="badge badge-amber tabular" style={{ position: 'absolute', bottom: 8, left: 8, fontSize: 10.5 }}>{tj('{0} ta qoldi', p.stock)}</span>}
        {out && <span className="badge badge-ink" style={{ position: 'absolute', bottom: 8, left: 8 }}>Tugadi</span>}
      </Gallery>
      {!layout && !inC && !out && (
        <button type="button" className="pc-add" onClick={plus} aria-label={tf('{0} savatga qo‘shish', p.name)}>{picked || '+'}</button>
      )}
      <div className="pc-body">
        {top && <span className="pc-tag"><TIcon name="flame" size={16} sw={2} />{top}</span>}
        <div className="tabular"><span className="pc-price">{priceText(p)}</span>{p.old_price ? <span className="pc-old">{fmt(p.old_price)}</span> : null}</div>
        <button type="button" className="pc-name" onClick={show}>{p.name}</button>
        {(!layout || (p.unit && !/^1 (dona|porsiya)$/.test(p.unit))) && <div className="pc-meta truncate">{p.unit}{storeName && !layout ? ' • ' + storeName : ''}</div>}
        {p.description && layout && <button type="button" className="pc-desc" onClick={show}>{p.description}</button>}
        {time && <div className="pc-time tabular"><TIcon name="clock" size={14} sw={2.2} />{time}</div>}
        {layout && !inC && <button type="button" className="btn btn-primary pc-buy" disabled={out} onClick={plus} aria-label={tf('{0} savatga qo‘shish', p.name)}>{out ? 'Tugadi' : opts ? (picked ? tf('Yana tanlash ({0})', picked) : 'Tanlash') : '+ Savatga'}</button>}
        {inC && (
          <div className="pc-step"><Stepper qty={inC.qty} onMinus={() => setQty(p.id, inC.qty - 1)} onPlus={() => add(p, storeName)} /></div>
        )}
      </div>

      <Modal open={open} onClose={() => setOpen(false)}>
        <div className="col g-3">
          <ModalHead title={p.name} sub={storeName} onClose={() => setOpen(false)} />
          <div className="gal-big">
            <Gallery urls={urls} alt={p.name} fallback={fb}>
              {pct > 0 && <span className="badge badge-red" style={{ position: 'absolute', top: 10, left: 10 }}>-{pct}%</span>}
            </Gallery>
          </div>
          <div className="between">
            <div className="tabular">
              <strong style={{ fontSize: 22 }}>{priceText(p)}</strong>
              {p.old_price ? <span className="pc-old" style={{ fontSize: 13 }}>{fmt(p.old_price)}</span> : null}
              <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>{p.unit}</div>
            </div>
            <span className={'badge tabular ' + (!out ? 'badge-green' : 'badge-red')}>{out ? 'Tugadi' : p.stock_mode === 'CHEKSIZ' ? 'Sotuvda' : tf('Zaxirada: {0} ta', p.stock)}</span>
          </div>
          {(time || p.description) && <div className="pd-facts">
            {time && <div><TIcon name="clock" size={18} sw={2} />Tayyor bo‘lishi<strong className="tabular">{prep === 0 ? 'Tayyor turadi' : tf('~{0} daqiqa', prep)}</strong></div>}
            {p.description && <div className="pd-text"><b>Ma’lumot</b><p className="pd-info">{p.description}</p></div>}
          </div>}
          {opts && !out && <OptionPick p={p} left={p.stock - picked} onAdd={(v, n) => { if (add(p, storeName, false, v, n) !== 'nostock') setOpen(false); }} />}
          {/* Hali qo'shilmagan taomda asosiy tugma bitta — qo'shish; savatga o'tish qo'shilgandan keyin chiqadi */}
          {!opts && (inC ? (
            <div className="grid-2">
              <Stepper wide qty={inC.qty} onMinus={() => setQty(p.id, inC.qty - 1)} onPlus={() => add(p, storeName)} />
              <Link href="/cart/" className="btn btn-primary" onClick={() => setOpen(false)}>Savatga o‘tish</Link>
            </div>
          ) : (
            <button type="button" className="btn btn-primary" disabled={out} onClick={() => add(p, storeName)}>{out ? 'Tugadi' : 'Savatga qo‘shish'}</button>
          ))}
        </div>
      </Modal>

      <ConflictModal c={conflict} onClose={() => setConflict(null)} onConfirm={() => { if (conflict) add(conflict.p, conflict.storeName, true, conflict.pick, conflict.qty); setConflict(null); }} />
    </article>
  );
}

/** Do'konning doimiy qisqa havolasi (057): yetkazgo.com/nomi, worker/index.js do'konga olib boradi. Eski /store/?slug= havola va QR ham ishlaydi — QR kod shu manzilga olib boradi (slug o'zgarmaydi) */
export function storeLink(slug: string): string {
  return siteUrl() + '/' + encodeURIComponent(slug);
}

type QrStore = Pick<Store, 'slug' | 'name'> & Partial<Pick<Store, 'category' | 'logo_url' | 'phone'>>;

/** Q: QR'ning choragi yog' bo'lsa yoki tirnalsa ham o'qiladi (stol va vizitka uchun) */
const QR_LEVEL = 'Q' as const;
const POSTER_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

function rrect(x: CanvasRenderingContext2D, l: number, t: number, w: number, h: number, r: number) {
  x.beginPath();
  x.moveTo(l + r, t); x.lineTo(l + w - r, t); x.quadraticCurveTo(l + w, t, l + w, t + r);
  x.lineTo(l + w, t + h - r); x.quadraticCurveTo(l + w, t + h, l + w - r, t + h);
  x.lineTo(l + r, t + h); x.quadraticCurveTo(l, t + h, l, t + h - r);
  x.lineTo(l, t + r); x.quadraticCurveTo(l, t, l + r, t);
  x.closePath();
}

/** Logo surati (CORS bilan) — yuklanmasa yoki 4 soniyada kelmasa null, karta bosh harflar bilan chiziladi */
function loadLogo(src?: string | null): Promise<HTMLImageElement | null> {
  if (!src) return Promise.resolve(null);
  return new Promise((res) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const t = setTimeout(() => res(null), 4000);
    img.onload = () => { clearTimeout(t); res(img); };
    img.onerror = () => { clearTimeout(t); res(null); };
    img.src = src;
  });
}

/** Nomni kenglikka sig'diradi: avval kichraytiradi, keyin 2–3 qatorga bo'ladi. Hech qachon kesmaydi */
function fitName(x: CanvasRenderingContext2D, name: string, maxW: number): { lines: string[]; size: number } {
  for (let size = 92; size >= 64; size -= 4) {
    x.font = `800 ${size}px ${POSTER_FONT}`;
    if (x.measureText(name).width <= maxW) return { lines: [name], size };
  }
  const words = name.split(/\s+/);
  if (words.length === 1) { // bitta uzun so'z — bo'lib bo'lmaydi, ko'proq kichraytiriladi
    for (let size = 60; size >= 48; size -= 4) {
      x.font = `800 ${size}px ${POSTER_FONT}`;
      if (x.measureText(name).width <= maxW) return { lines: [name], size };
    }
  }
  const wrap = () => {
    const out: string[] = [];
    for (const w of words) {
      const last = out[out.length - 1];
      if (last !== undefined && x.measureText(last + ' ' + w).width <= maxW) out[out.length - 1] = last + ' ' + w; else out.push(w);
    }
    return out;
  };
  const fits = (l: string[], rows: number) => l.length <= rows && l.every((r) => x.measureText(r).width <= maxW);
  for (let size = 68; size >= 48; size -= 4) { x.font = `800 ${size}px ${POSTER_FONT}`; const l = wrap(); if (fits(l, 2)) return { lines: l, size }; }
  for (let size = 46; size >= 26; size -= 2) { x.font = `800 ${size}px ${POSTER_FONT}`; const l = wrap(); if (fits(l, 3)) return { lines: l, size }; }
  // juda uzun bitta so'z: harfma-harf bo'linadi, hech narsa kesilmaydi
  const size = 44, l: string[] = [];
  x.font = `800 ${size}px ${POSTER_FONT}`;
  let cur = '';
  for (const ch of name) { if (x.measureText(cur + ch).width > maxW && cur) { l.push(cur); cur = ch; } else cur += ch; }
  l.push(cur);
  return { lines: l, size };
}

/** Stolga qo'yiladigan chop etish kartasi — "Yashil premium": 1240×1754 PNG (A6 300 dpi, A5/A4 ga ham proporsional) */
async function qrPoster(store: QrStore, link: string, table = false): Promise<string> {
  const W = 1240, H = 1754, CX = W / 2;
  const GREEN = '#119B55', INK = '#17211C', MUTED = '#5B6B63', SOFT = '#E7F6EE';
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  if (!x) throw new Error('canvas');
  try { await document.fonts?.ready; } catch { /* shrift kutilmasa ham chiziladi */ }

  // fon
  x.fillStyle = '#F6FBF8'; x.fillRect(0, 0, W, H);

  // yashil tepa, pasti egri
  const band = 430;
  const grad = x.createLinearGradient(0, 0, W, band);
  grad.addColorStop(0, '#16B464'); grad.addColorStop(1, '#0E8A4A');
  x.fillStyle = grad;
  x.beginPath(); x.moveTo(0, 0); x.lineTo(W, 0); x.lineTo(W, band - 90);
  x.quadraticCurveTo(CX, band + 70, 0, band - 90); x.closePath(); x.fill();

  x.textAlign = 'center'; x.textBaseline = 'middle';
  // belgi va “yetkazgo” yozuvi o'rtada
  const wh = 74, ww = (wh * WORD.w) / WORD.h, ms = 96, bl = CX - (ms + 26 + ww) / 2;
  x.fillStyle = '#FFFFFF'; rrect(x, bl - 5, 47, ms + 10, ms + 10, 27); x.fill(); drawMark(x, bl, 52, ms); drawWord(x, bl + ms + 26, 70, wh, true);
  x.textAlign = 'center';

  // logo doirasi
  const LY = 262, LR = 104;
  x.save(); x.shadowColor = 'rgba(0,0,0,0.20)'; x.shadowBlur = 40; x.shadowOffsetY = 14;
  x.fillStyle = '#FFFFFF'; x.beginPath(); x.arc(CX, LY, LR, 0, Math.PI * 2); x.fill(); x.restore();
  const logo = await loadLogo(store.logo_url);
  let drewLogo = false;
  if (logo) {
    try {
      x.save(); x.beginPath(); x.arc(CX, LY, LR - 10, 0, Math.PI * 2); x.clip();
      const s = Math.max((LR * 2 - 20) / logo.width, (LR * 2 - 20) / logo.height);
      x.drawImage(logo, CX - (logo.width * s) / 2, LY - (logo.height * s) / 2, logo.width * s, logo.height * s);
      x.restore();
      x.getImageData(0, 0, 1, 1); // surat "ifloslantirgan" bo'lsa shu yerda xato beradi
      drewLogo = true;
    } catch { drewLogo = false; }
  }
  if (!drewLogo) {
    if (logo) { // ifloslangan canvasni tozalab qaytadan chizish o'rniga — doirani qayta bo'yaymiz
      return qrPoster({ ...store, logo_url: null }, link, table);
    }
    x.fillStyle = GREEN; x.font = `900 78px ${POSTER_FONT}`;
    x.fillText(monogram(store.name.replace(/[^\p{L}\p{N}\s]/gu, ' ')) || 'YK', CX, LY + 4);
  }

  // do'kon nomi QR ostida, katta (081)
  const { lines, size } = fitName(x, store.name.trim(), W - 160);
  const nameH = lines.length * size * 1.12;
  x.fillStyle = MUTED; x.font = `600 40px ${POSTER_FONT}`;
  const sub = (store.category ? store.category + ' • ' : '') + 'Mahsulotlar va yetkazib berish';
  x.fillText(sub, CX, 462);

  // pastki qism qat'iy joyda: yashil chiziq, uning ustida 3 qadam; QR nom va qadamlar orasining o'rtasida
  const BAR = 110;
  const sy = H - BAR - 190; // qadam doiralari markazi
  const QS = 548, PAD = 54, CARD = QS + PAD * 2;
  const free0 = 506, free1 = sy - 46 - 30, block = CARD + 34 + nameH;
  const top = Math.round(free0 + Math.max(0, (free1 - free0 - block) / 2));
  x.fillStyle = INK; x.font = `800 ${size}px ${POSTER_FONT}`;
  lines.forEach((ln, i) => x.fillText(ln, CX, top + CARD + 34 + size * 0.56 + i * size * 1.12));
  const left = CX - CARD / 2;
  x.save(); x.shadowColor = 'rgba(17,155,85,0.22)'; x.shadowBlur = 60; x.shadowOffsetY = 20;
  x.fillStyle = '#FFFFFF'; rrect(x, left, top, CARD, CARD, 44); x.fill(); x.restore();
  const qr = document.createElement('canvas');
  await (await qrLib()).toCanvas(qr, link, { width: QS, margin: 0, errorCorrectionLevel: QR_LEVEL, color: { dark: INK, light: '#FFFFFF' } });
  x.drawImage(qr, left + PAD, top + PAD, QS, QS);
  // burchak ramkalari
  x.strokeStyle = GREEN; x.lineWidth = 12; x.lineCap = 'round';
  const L = 78, o = 6;
  const corners: [number, number, number, number][] = [[left + o, top + o, 1, 1], [left + CARD - o, top + o, -1, 1], [left + o, top + CARD - o, 1, -1], [left + CARD - o, top + CARD - o, -1, -1]];
  corners.forEach(([cx0, cy0, dx, dy]) => {
    x.beginPath(); x.moveTo(cx0, cy0 + dy * L); x.lineTo(cx0, cy0 + dy * 18);
    x.quadraticCurveTo(cx0, cy0, cx0 + dx * 18, cy0); x.lineTo(cx0 + dx * L, cy0); x.stroke();
  });

  // 3 qadam
  const steps = table ? ['Skanerlang', 'Mahsulotlarni ko‘ring', 'Buyurtma bering'] : ['Skanerlang', 'Mahsulot tanlang', 'Eshikkacha'];
  steps.forEach((t, i) => {
    const sx = CX + (i - 1) * 360;
    x.fillStyle = SOFT; x.beginPath(); x.arc(sx, sy, 46, 0, Math.PI * 2); x.fill();
    x.fillStyle = GREEN; x.font = `800 44px ${POSTER_FONT}`; x.fillText(String(i + 1), sx, sy + 2);
    x.fillStyle = INK; x.font = `700 38px ${POSTER_FONT}`; x.fillText(t, sx, sy + 92);
  });

  // pastki yashil chiziq va manzil
  const host = link.replace(/^https?:\/\//, '').split('/')[0];
  x.fillStyle = GREEN; x.fillRect(0, H - BAR, W, BAR);
  x.fillStyle = '#FFFFFF'; x.font = `700 42px ${POSTER_FONT}`; x.fillText(host, CX, H - BAR / 2);

  return c.toDataURL('image/png');
}

/** A4 varaqda 4 ta stol kartasi (har biri A6): chop etib, chiziq bo'ylab kesiladi */
async function qrSheet(store: QrStore, link: string): Promise<Blob> {
  const src = await qrPoster(store, link, true);
  const img = await new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
  const W = 2480, H = 3508, w = 1172, h = Math.round((w * img.height) / img.width); // printer chetidan 3 mm qirqsa ham karta butun qoladi
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const x = c.getContext('2d'); if (!x) throw new Error('canvas');
  x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, W, H);
  for (const [cx, cy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) x.drawImage(img, (cx * W) / 2 + (W / 2 - w) / 2, (cy * H) / 2 + (H / 2 - h) / 2, w, h);
  x.strokeStyle = '#94A3B8'; x.lineWidth = 3; x.setLineDash([22, 16]);
  x.beginPath(); x.moveTo(W / 2, 0); x.lineTo(W / 2, H); x.moveTo(0, H / 2); x.lineTo(W, H / 2); x.stroke();
  return withDpi(await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png')), 300);
}

/** Bosmaxona vizitkasi: 90×50 mm, har chetidan 3 mm zaxira (96×56 mm), 300 dpi = 1134×661 px. QR — shu do'kon sahifasi */
export const CARD_MM = { w: 90, h: 50, bleed: 3, dpi: 300 };
async function qrCard(store: QrStore, link: string): Promise<Blob> {
  const px = (mm: number) => (mm * CARD_MM.dpi) / 25.4;
  const W = Math.round(px(CARD_MM.w + CARD_MM.bleed * 2)), H = Math.round(px(CARD_MM.h + CARD_MM.bleed * 2));
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const x = c.getContext('2d');
  if (!x) throw new Error('canvas');
  try { await document.fonts?.ready; } catch { /* shrift kutilmasa ham chiziladi */ }
  x.fillStyle = '#0B6B3A'; x.fillRect(0, 0, W, H);

  // o'ng: oq ramkada QR. Kesish chizig'idan 4 mm ichkarida
  const safe = px(CARD_MM.bleed + 4), box = Math.round(px(35)), pad = Math.round(px(3)); // QR atrofida 4 katak oq joy
  const bx = Math.round(W - safe - box), by = Math.round((H - box) / 2);
  x.fillStyle = '#FFFFFF'; rrect(x, bx, by, box, box, px(2.5)); x.fill();
  const qr = document.createElement('canvas');
  await (await qrLib()).toCanvas(qr, link, { width: (box - pad * 2) * 3, margin: 0, errorCorrectionLevel: QR_LEVEL, color: { dark: '#000000', light: '#FFFFFF' } });
  x.drawImage(qr, bx + pad, by + pad, box - pad * 2, box - pad * 2);

  // chap: nom, matn, telefon, YETKAZGO. Nom uzun bo'lsa kichrayadi va 3 qatorgacha bo'linadi
  const maxW = bx - safe - px(3), top = safe, bottom = H - safe;
  const font = (w: number, mm: number) => { x.font = `${w} ${px(mm)}px ${POSTER_FONT}`; };
  const wrap = (t: string) => {
    const out: string[] = [];
    for (const w of t.trim().split(/\s+/)) {
      const last = out[out.length - 1];
      if (last !== undefined && x.measureText(last + ' ' + w).width <= maxW) out[out.length - 1] = last + ' ' + w; else out.push(w);
    }
    return out;
  };
  const fit = (t: string, weight: number, from: number, to: number, rows: number) => {
    for (let mm = from; mm >= to; mm -= 0.2) { font(weight, mm); const l = wrap(t); if (l.length <= rows && l.every((r) => x.measureText(r).width <= maxW)) return { l, mm }; }
    font(weight, to); // juda uzun bitta so'z: harfma-harf bo'linadi, hech narsa kesilmaydi
    const l: string[] = [];
    for (const r of wrap(t)) { let cur = ''; for (const ch of r) { if (x.measureText(cur + ch).width > maxW && cur) { l.push(cur); cur = ch; } else cur += ch; } l.push(cur); }
    return { l, mm: to };
  };
  x.textAlign = 'left'; x.textBaseline = 'alphabetic'; x.fillStyle = '#FFFFFF';
  const name = fit(store.name, 800, 5.4, 2.6, 3);
  font(800, name.mm);
  let y = top + px(name.mm * 0.78);
  name.l.forEach((r) => { x.fillText(r, safe, y); y += px(name.mm * 1.14); });
  const brandY = bottom, phoneY = brandY - px(7);
  const say = fit('Keyingi zakazni telefon qilmasdan bering', 600, 3.6, 2.5, 3);
  font(600, say.mm); x.fillStyle = 'rgba(255,255,255,0.92)';
  const free0 = y - px(name.mm * 1.14) + px(name.mm * 0.3), free1 = phoneY - px(4.4), hText = px(say.mm * (0.78 + 1.25 * (say.l.length - 1)));
  let sy = free0 + Math.max(px(1), (free1 - free0 - hText) / 2) + px(say.mm * 0.78);
  say.l.forEach((r) => { x.fillText(r, safe, sy); sy += px(say.mm * 1.25); });
  x.fillStyle = '#FFFFFF';
  if (store.phone) { const t = prettyPhone(store.phone); const p = fit(t, 800, 4.2, 2.6, 1); font(800, p.mm); x.fillText(t, safe, phoneY); }
  drawWord(x, safe, brandY - px(3.3), px(4), true);

  const raw = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'));
  return withDpi(raw, CARD_MM.dpi);
}

/** PNG ichiga o'lchamini (dpi) yozadi: bosmaxona dasturi uni aynan 96×56 mm qilib ochadi */
async function withDpi(b: Blob, dpi: number): Promise<Blob> {
  const src = new Uint8Array(await b.arrayBuffer());
  const body = new Uint8Array(13), v = new DataView(body.buffer), ppm = Math.round(dpi / 0.0254);
  body.set([0x70, 0x48, 0x59, 0x73]); v.setUint32(4, ppm); v.setUint32(8, ppm); body[12] = 1; // pHYs
  let crc = 0xffffffff;
  for (const n of body) { crc ^= n; for (let k = 0; k < 8; k++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1; }
  const chunk = new Uint8Array(21), w = new DataView(chunk.buffer);
  w.setUint32(0, 9); chunk.set(body, 4); w.setUint32(17, (crc ^ 0xffffffff) >>> 0);
  return new Blob([src.slice(0, 33), chunk, src.slice(33)], { type: 'image/png' }); // 33 — imzo va IHDR dan keyin
}

/** Oddiy QR (PNG, SVG) ostida do'kon nomi katta yoziladi (081) */
async function qrNamed(name: string, link: string): Promise<string> {
  const q = document.createElement('canvas');
  await (await qrLib()).toCanvas(q, link, { margin: 4, width: 1024, errorCorrectionLevel: QR_LEVEL });
  const c = document.createElement('canvas'), x = c.getContext('2d'); if (!x) throw new Error('canvas');
  const { lines, size } = fitName(x, name, 940), h = Math.round(lines.length * size * 1.12 + 70);
  c.width = 1024; c.height = 1024 + h;
  x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, c.width, c.height); x.drawImage(q, 0, 0, 1024, 1024);
  x.fillStyle = '#000000'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = `800 ${size}px ${POSTER_FONT}`;
  lines.forEach((ln, i) => x.fillText(ln, 512, 1014 + size * 0.56 + i * size * 1.12));
  return c.toDataURL('image/png');
}
function svgNamed(svg: string, name: string): string {
  const m = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg); if (!m) return svg;
  const w = Number(m[1]), x = document.createElement('canvas').getContext('2d'); if (!x) return svg;
  const { lines, size } = fitName(x, name, 940), k = w / 1024, h = Math.round((lines.length * size * 1.12 + 70) * k * 100) / 100;
  const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const text = lines.map((ln, i) => `<text x="${w / 2}" y="${(w - 10 * k + (size * 0.9 + i * size * 1.12) * k).toFixed(2)}" font-family="Arial, sans-serif" font-weight="800" font-size="${(size * k).toFixed(2)}" text-anchor="middle" fill="#000000">${esc(ln)}</text>`).join('');
  return svg.replace(m[0], `viewBox="0 0 ${w} ${w + h}"`).replace(/height="[\d.]+"/, `height="${Math.round(512 * (w + h) / w)}"`).replace('<path', `<path fill="#ffffff" d="M0 0h${w}v${w + h}H0z"/><path`).replace('</svg>', text + '</svg>');
}

/** QR amallari: yuklab olish (SVG / PNG / stol kartasi), havoladan nusxa, Telegramda ulashish — QR oyna va "do'kon ochildi" kartasi uchun bitta joyda */
/** QR fayl shu telefonda yuklab olingan: "Birinchi 3 qadam"dagi belgi uchun */
export const QR_TAKEN = 'yetkaz:qr-olindi';
export const qrTaken = (slug: string) => { try { return localStorage.getItem('yetkaz_qr_olindi_' + slug) === '1'; } catch { return false; } };
export function useQrActions(store: QrStore) {
  const { toast } = useApp();
  const link = storeLink(store.slug);
  const local = /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(link);
  const save = (href: string, file: string) => { const a = document.createElement('a'); a.href = href; a.download = file; document.body.appendChild(a); a.click(); a.remove(); };
  const download = async (format: 'svg' | 'png' | 'poster' | 'sheet' | 'card' | 'start') => {
    try {
      if (format === 'svg') {
        const s = svgNamed(await (await qrLib()).toString(link, { type: 'svg', margin: 4, width: 512, errorCorrectionLevel: QR_LEVEL }), store.name.trim());
        const url = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml;charset=utf-8' }));
        save(url, store.slug + '-qr.svg');
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else if (format === 'png') {
        save(await qrNamed(store.name.trim(), link), store.slug + '-qr.png');
      } else if (format === 'card') {
        const url = URL.createObjectURL(await qrCard(store, link));
        save(url, store.slug + '-vizitka-90x50.png');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else if (format === 'start') {
        const [{ startSheet }, Q] = await Promise.all([import('@/lib/start-sheet'), qrLib()]);
        const png = await startSheet(store, link, POSTER_FONT, (c, w) => Q.toCanvas(c, link, { width: w, margin: 1, errorCorrectionLevel: QR_LEVEL }));
        const url = URL.createObjectURL(await withDpi(png, 300));
        save(url, store.slug + '-boshlash-varagi-A4.png');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else if (format === 'sheet') {
        const url = URL.createObjectURL(await qrSheet(store, link));
        save(url, store.slug + '-stol-qr-A4.png');
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      } else {
        save(await qrPoster(store, link), store.slug + '-eshik-kassa-qr.png');
      }
      if (format !== 'start') { try { localStorage.setItem('yetkaz_qr_olindi_' + store.slug, '1'); } catch { /* */ } window.dispatchEvent(new Event(QR_TAKEN)); }
      toast(format === 'start' ? 'Boshlash varag‘i yuklab olindi. A4 da chiqarib, jamoaga bering' : format === 'card' ? 'QR vizitka yuklab olindi. Bosmaxonaga shu faylni bering' : format === 'poster' ? 'Eshik va kassa uchun QR yuklab olindi. A5 yoki A4 qilib chiqaring' : format === 'sheet' ? 'Stol QR varag‘i yuklab olindi. A4 da chiqarib, chiziqdan kesing' : tf('QR {0} yuklab olindi', format.toUpperCase()));
    } catch { toast('Yuklab bo‘lmadi', 'error'); }
  };
  const copy = async () => { const ok = await copyText(link); toast(ok ? 'Havola nusxalandi' : 'Nusxalab bo‘lmadi', ok ? 'success' : 'error'); };
  const shareTelegram = () => {
    const url = 'https://t.me/share/url?url=' + encodeURIComponent(link) + '&text=' + encodeURIComponent(store.name + ' — mahsulotlar va yetkazib berish YETKAZGO’da');
    window.open(url, '_blank', 'noopener,noreferrer');
  };
  return { link, local, download, copy, shareTelegram };
}

/** QR kodning SVG ko'rinishi (ekranda) */
function useQrSvg(link: string, enabled = true) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    if (!enabled) return;
    let on = true;
    qrLib().then((Q) => Q.toString(link, { type: 'svg', margin: 1, width: 200, errorCorrectionLevel: QR_LEVEL, color: { dark: '#17211C', light: '#FFFFFF' } }))
      .then((x) => { if (on) setSvg(x); }).catch(() => { if (on) setSvg(''); });
    return () => { on = false; };
  }, [link, enabled]);
  return svg;
}

/** Admin paneldagi tugma: bosmaxona vizitkasini yuklab beradi */
/** Shart bo'lgan uch xil QR: nechta kerakligi, yuklab olish va (Admin panelida) "chiqardim" belgisi */
export function QrKit({ store, duty }: { store: QrStore & { qr_done?: string[] }; duty?: boolean }) {
  const { toast } = useApp();
  const { download, copy } = useQrActions(store);
  const [done, setDone] = useState<string[]>(store.qr_done || []);
  const [busy, setBusy] = useState('');
  const rows: [QrKey, 'poster' | 'sheet' | 'card', string, string, string][] = [
    ['joy', 'poster', 'Eshik va kassa', tf('kamida {0} ta', QR_MIN), 'A5 yoki A4 qog‘ozda. Bittasi kirish eshigida, bittasi kassada'],
    ['stol', 'sheet', 'Stollar', 'har stolga 1 ta', 'A4 varaqda 4 tasi bor: chiqarib, chiziqdan kesasiz'],
    ['vizitka', 'card', 'Vizitka', tf('kamida {0} ta', CARDS_MIN), 'Bosmaxona uchun tayyor: 90×50 mm, 300 dpi, chetida 3 mm zaxira'],
  ];
  const mark = async (k: QrKey, on: boolean) => {
    const old = done;
    setBusy(k); setDone(on ? [...done, k] : done.filter((x) => x !== k)); // belgi darhol ko'rinadi, saqlanmasa qaytadi
    const { data, error } = await supabase.rpc('store_qr_done', { p_key: k, p_done: on });
    setBusy('');
    if (error) { toast(errText(error), 'error'); setDone(old); } else setDone((data as string[]) || []);
  };
  return (
    <div className="qr-kit">
      {rows.map(([k, file, title, count, text]) => (
        <div key={k} className="qr-row">
          <div className="qr-row-t"><strong>{title} <em>{count}</em></strong><span>{text}</span></div>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => download(file)} aria-label={tf('{0}: yuklab olish', title)}>{k === 'vizitka' ? 'QR vizitka yuklab olish' : 'Yuklab olish'}</button>
          {duty && <label className="check-row"><input type="checkbox" checked={done.includes(k)} disabled={busy === k} onChange={(e) => mark(k, e.target.checked)} /><span>Chiqarib, joyiga qo‘ydim</span></label>}
        </div>
      ))}
      {duty && (
        <div className="qr-row">
          <div className="qr-row-t"><strong>Instagram va Telegram <em>shart</em></strong><span>Instagram profilingizga va Telegram kanalingizga do‘kon havolasini qo‘ying</span></div>
          <button type="button" className="btn btn-primary btn-sm" onClick={copy}>Havoladan nusxa</button>
          <label className="check-row"><input type="checkbox" checked={done.includes('havola')} disabled={busy === 'havola'} onChange={(e) => mark('havola', e.target.checked)} /><span>Ikkalasiga qo‘ydim</span></label>
        </div>
      )}
      {duty && (
        <div className="qr-row">
          <div className="qr-row-t"><strong>Boshlash varag‘i</strong><span>Jamoa uchun 1 bet A4: kim nima qiladi, har kungi tekshiruv, muammo bo‘lsa nima qilish</span></div>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => download('start')} aria-label="Boshlash varag‘i: yuklab olish">Yuklab olish</button>
        </div>
      )}
    </div>
  );
}

/** kit — do'kon xodimi: chop etiladigan QR'lar. Mijozga faqat QR va havola */
export function QrModal({ store, open, onClose, kit, duty }: { store: QrStore & { qr_done?: string[] }; open: boolean; onClose: () => void; kit?: boolean; duty?: boolean }) {
  const { link, local, download, copy, shareTelegram } = useQrActions(store);
  const svg = useQrSvg(link, open);

  return (
    <Modal open={open} onClose={onClose}>
      <div className="col g-4" style={{ alignItems: 'center', textAlign: 'center' }}>
        <div style={{ width: '100%' }}><ModalHead title={tf('{0} — QR kodi', store.name)} sub="Skanerlansa shu do‘kon ochiladi" onClose={onClose} /></div>
        <div className="qr-box" dangerouslySetInnerHTML={{ __html: svg }} />
        <strong className="qr-nm">{store.name}</strong>
        <div style={{ fontSize: 12, fontFamily: 'monospace', color: 'var(--muted)', wordBreak: 'break-all' }}>{link}</div>
        {local && <div className="notice red" style={{ width: '100%', textAlign: 'left' }}>Bu sinov manzili. Serverga qo‘yganda .env da NEXT_PUBLIC_SITE_URL ni haqiqiy domen qiling — QR o‘sha manzilga ishlaydi.</div>}
        {kit && <QrKit store={store} duty={duty} />}
        <div className="grid-3" style={{ width: '100%', gap: 8 }}>
          <button type="button" className="btn btn-soft btn-sm" onClick={copy}>Havoladan nusxa</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => download('svg')}>SVG</button>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => download('png')}>PNG</button>
        </div>
        <button type="button" className="btn btn-soft btn-sm" style={{ width: '100%' }} onClick={shareTelegram}>Telegramda ulashish</button>
      </div>
    </Modal>
  );
}
