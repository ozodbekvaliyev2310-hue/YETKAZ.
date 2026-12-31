'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useBack } from '@/lib/back';
import { whiteBack } from '@/lib/white';
import { TIcon } from './Icons';

interface Job { file: File; url: string; ratio: number; title: string; hint?: string; band?: number; sharp?: boolean; /** “Oq fon” tugmasi */ white?: boolean; done: (f: File | null) => void }

/**
 * Rasmni joylash oynasi: barmoq bilan suriladi, ikki barmoq yoki surgich bilan kattalashadi, buriladi.
 * Ramka ichida nima ko'rinsa — saytda ham aynan shu chiqadi. edit() tayyor kesilgan rasmni qaytaradi (bekor qilinsa — null).
 */
export function usePhotoEditor() {
  const [job, setJob] = useState<Job | null>(null);
  const live = useRef<Job | null>(null);
  const edit = useCallback((file: File, ratio: number, title: string, hint?: string, band?: number, sharp?: boolean, white?: boolean) => new Promise<File | null>((res, rej) => {
    if (!file.type.startsWith('image/') && !/\.(heic|heif)$/i.test(file.name)) { rej(new Error('Faqat rasm fayli tanlang (JPG, PNG, WEBP)')); return; }
    if (file.size > 20 * 1024 * 1024) { rej(new Error('Rasm juda katta (20 MB dan oshmasin)')); return; }
    const url = URL.createObjectURL(file);
    const probe = new Image();
    probe.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Rasmni o‘qib bo‘lmadi. Boshqa surat tanlang')); };
    probe.onload = () => {
      if (probe.naturalWidth < 200 || probe.naturalHeight < 120) { URL.revokeObjectURL(url); rej(new Error('Rasm juda kichik — kamida 200 piksel bo‘lsin')); return; }
      live.current?.done(null);
      const j: Job = { file, url, ratio, title, hint, band, sharp, white, done: (f) => { if (live.current === j) { live.current = null; setJob(null); } setTimeout(() => URL.revokeObjectURL(url), 1000); res(f); } };
      live.current = j; setJob(j);
    };
    probe.src = url;
  }), []);
  useEffect(() => () => { live.current?.done(null); }, []);
  return { edit, editor: job ? <Editor key={job.url} job={job} /> : null };
}

/** Rasm ramkani to'ldirmasa, bo'sh joyga o'sha rasmning xira nusxasi tushadi (oq chet chiqmaydi). Kichraytirib kattalashtirish: hamma telefonda ishlaydi */
function softCopy(img: HTMLImageElement, nat: { w: number; h: number }, rot: number, ratio: number): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 24; c.height = Math.max(1, Math.round(24 / ratio));
  const g = c.getContext('2d'); if (!g) return c;
  const s = rot % 2 ? { w: nat.h, h: nat.w } : nat, k = Math.max(c.width / s.w, c.height / s.h);
  g.imageSmoothingQuality = 'high'; g.translate(c.width / 2, c.height / 2); g.rotate((rot * Math.PI) / 2); g.scale(k, k);
  g.drawImage(img, -nat.w / 2, -nat.h / 2, nat.w, nat.h);
  return c;
}

/** Rasmning buralgan nusxasi (chetlarini o'lchash va davom ettirish uchun) */
function turned(img: HTMLImageElement, nat: { w: number; h: number }, rot: number, max: number): HTMLCanvasElement {
  const s = rot % 2 ? { w: nat.h, h: nat.w } : nat, k = Math.min(1, max / Math.max(s.w, s.h));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(s.w * k)); c.height = Math.max(1, Math.round(s.h * k));
  const g = c.getContext('2d'); if (!g) return c;
  g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2); g.rotate((rot * Math.PI) / 2); g.scale(k, k); g.drawImage(img, -nat.w / 2, -nat.h / 2, nat.w, nat.h);
  return c;
}
/** Chetlari tekis rangmi (logotip, oq fonli rasm). Shunda fonini davom ettirsa bo'ladi: rasm qirqilmaydi, chok ko'rinmaydi */
function plainEdge(img: HTMLImageElement, nat: { w: number; h: number }, rot: number, ratio: number): boolean {
  const c = turned(img, nat, rot, 48), g = c.getContext('2d'), w = c.width, h = c.height; if (!g || w < 8 || h < 8) return false;
  const d = g.getImageData(0, 0, w, h).data, side = w / h < ratio, n = side ? h : w, m = side ? w : h;
  const px = (deep: number, i: number, far: boolean) => { const a = far ? m - 1 - deep : deep, j = side ? (i * w + a) * 4 : (a * w + i) * 4; return [d[j], d[j + 1], d[j + 2]]; };
  const gap = (a: number[], b: number[]) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
  for (const far of [false, true]) {
    let bad = 0;
    for (let i = 0; i < n; i++) if (gap(px(0, i, far), px(2, i, far)) > 16 || (i && gap(px(0, i, far), px(0, i - 1, far)) > 16)) bad++;
    if (bad > n * 0.04) return false;
  }
  return true;
}
/** Bo'sh qolgan joyga rasmning eng chetidagi rangi davom etadi */
function paintEdges(g: CanvasRenderingContext2D, W: number, H: number, src: HTMLCanvasElement, r: { x: number; y: number; w: number; h: number }) {
  const { width: sw, height: sh } = src;
  if (r.x > 0) { g.drawImage(src, 0, 0, 1, sh, 0, r.y, r.x + 1, r.h); g.drawImage(src, sw - 1, 0, 1, sh, r.x + r.w - 1, r.y, W - r.x - r.w + 1, r.h); }
  if (r.y > 0) { g.drawImage(src, 0, 0, sw, 1, r.x, 0, r.w, r.y + 1); g.drawImage(src, 0, sh - 1, sw, 1, r.x, r.y + r.h - 1, r.w, H - r.y - r.h + 1); }
}

interface View { z: number; x: number; y: number; rot: number }
const MAX = 4; // eng ko'pi bilan 4 marta kattalashadi

function Editor({ job }: { job: Job }) {
  const frame = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [v, setV] = useState<View>({ z: 1, x: 0, y: 0, rot: 0 }); // z: 1 = ramkani to'ldirgan holat; x,y — ramka eniga nisbatan
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [oq, setOq] = useState<string | null>(null); // oq fonli nusxa
  const [making, setMaking] = useState(false);
  const [on, setOn] = useState(false); // hozir oq fon ko'rinib turibdi
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => () => { if (oq) URL.revokeObjectURL(oq); }, [oq]);
  const flip = async () => {
    if (making || busy || !img.current) return;
    setErr('');
    let u = oq;
    if (!on && !u) {
      setMaking(true);
      await new Promise((r) => setTimeout(r, 60)); // “kuting” yozuvi chizilib olsin
      try { u = URL.createObjectURL(await whiteBack(img.current)); if (!alive.current) { URL.revokeObjectURL(u); return; } setOq(u); } catch (e) { if (alive.current) { setMaking(false); setErr((e as Error).message); } return; }
      setMaking(false);
    }
    setNat(null); setV({ z: 1, x: 0, y: 0, rot: v.rot }); setOn(!on);
  };
  const pts = useRef(new Map<number, { x: number; y: number }>());

  useLayoutEffect(() => {
    const el = frame.current; if (!el) return;
    const m = () => setBox({ w: el.clientWidth, h: el.clientHeight });
    m(); const ro = new ResizeObserver(m); ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const wide = job.ratio > 1.4; // do'kon rasmi: fotosurat ramkani doim to'ldiradi, logotip esa butun turadi va foni davom etadi
  const [plain, setPlain] = useState(false);
  const soft = !wide && !(job.ratio === 1 && !job.sharp); // logo va profil rasmida emas: ular oq fonda toza ko'rinadi
  const size = (rot: number) => (nat ? (rot % 2 ? { w: nat.h, h: nat.w } : nat) : { w: 1, h: 1 });
  const cover = (rot: number) => { const s = size(rot); return Math.max(1 / s.w, 1 / job.ratio / s.h); }; // ramka eni = 1
  const minZ = (rot: number) => { if (wide && !plain) return 1; const s = size(rot); return Math.min(1 / s.w, 1 / job.ratio / s.h) / cover(rot); };
  /** Rasm ramkadan katta bo'lsa — bo'sh joy qolmaydi; kichik bo'lsa — o'rtada turadi */
  const fit = (n: View): View => {
    const s = size(n.rot), z = Math.min(MAX, Math.max(minZ(n.rot), n.z)), k = cover(n.rot) * z;
    const lx = Math.max(0, (s.w * k - 1) / 2), ly = Math.max(0, (s.h * k - 1 / job.ratio) / 2);
    return { rot: n.rot, z, x: Math.min(lx, Math.max(-lx, n.x)), y: Math.min(ly, Math.max(-ly, n.y)) };
  };
  /** (cx, cy) nuqta barmoq ostida qolgan holda kattalashtirish */
  const zoom = (p: View, z: number, cx = 0, cy = 0): View => { const q = Math.min(MAX, Math.max(minZ(p.rot), z)), k = q / p.z; return fit({ ...p, z: q, x: cx - (cx - p.x) * k, y: cy - (cy - p.y) * k }); };

  const at = (e: { clientX: number; clientY: number }) => { const r = (frame.current as HTMLDivElement).getBoundingClientRect(); return { x: (e.clientX - r.left - r.width / 2) / r.width, y: (e.clientY - r.top - r.height / 2) / r.width }; };
  const down = (e: React.PointerEvent) => { if (busy) return; e.preventDefault(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* */ } pts.current.set(e.pointerId, at(e)); };
  const move = (e: React.PointerEvent) => {
    const m = pts.current, old = m.get(e.pointerId); if (!old || busy) return;
    const now = at(e);
    if (m.size === 1) setV((p) => fit({ ...p, x: p.x + now.x - old.x, y: p.y + now.y - old.y }));
    else {
      const other = [...m].find(([id]) => id !== e.pointerId)?.[1]; if (!other) return;
      const d0 = Math.hypot(old.x - other.x, old.y - other.y) || 0.001, d1 = Math.hypot(now.x - other.x, now.y - other.y);
      const mx = (now.x - old.x) / 2, my = (now.y - old.y) / 2, cx = (now.x + other.x) / 2, cy = (now.y + other.y) / 2;
      setV((p) => zoom(fit({ ...p, x: p.x + mx, y: p.y + my }), p.z * (d1 / d0), cx, cy));
    }
    m.set(e.pointerId, now);
  };
  const up = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); };
  useEffect(() => {
    const el = frame.current; if (!el) return;
    const w = (e: WheelEvent) => { e.preventDefault(); const c = at(e); setV((p) => zoom(p, p.z * Math.exp(-e.deltaY * 0.0015), c.x, c.y)); };
    el.addEventListener('wheel', w, { passive: false });
    return () => el.removeEventListener('wheel', w);
  });
  useBack(true, () => job.done(null));
  // Ostidagi oyna (ariza, mahsulot) Escape'da yopilib ketmasin
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); e.preventDefault(); job.done(null); } };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [job]);
  const keys = (e: React.KeyboardEvent) => {
    const d = ({ ArrowLeft: [-0.02, 0], ArrowRight: [0.02, 0], ArrowUp: [0, -0.02], ArrowDown: [0, 0.02] } as Record<string, number[]>)[e.key];
    if (d) { e.preventDefault(); setV((p) => fit({ ...p, x: p.x + d[0], y: p.y + d[1] })); }
  };

  const save = async () => {
    if (!img.current || !nat || busy) return;
    setBusy(true); setErr('');
    try {
      const k = cover(v.rot) * v.z; // manba pikseli → ramka eni
      const W = Math.round(Math.min(2160, Math.max(480, 1 / k))), H = Math.round(W / job.ratio);
      const c = document.createElement('canvas'); c.width = W; c.height = H;
      const g = c.getContext('2d'); if (!g) throw new Error('Brauzer rasmni qayta ishlay olmadi');
      g.fillStyle = '#FFFFFF'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high';
      if (soft && v.z < 0.999) {
        const a = softCopy(img.current, nat, v.rot, job.ratio), b = document.createElement('canvas'); b.width = 96; b.height = Math.max(1, Math.round(96 / job.ratio));
        const m = b.getContext('2d'); if (m) { m.imageSmoothingQuality = 'high'; m.drawImage(a, 0, 0, b.width, b.height); g.drawImage(b, 0, 0, W, H); }
      }
      if (wide && plain) paintEdges(g, W, H, turned(img.current, nat, v.rot, 2160), place(W));
      g.translate(W / 2 + v.x * W, H / 2 + v.y * W); g.rotate((v.rot * Math.PI) / 2); g.scale(k * W, k * W);
      g.drawImage(img.current, -nat.w / 2, -nat.h / 2, nat.w, nat.h);
      const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.96));
      c.width = 0; c.height = 0;
      if (!b) throw new Error('Rasmni saqlab bo‘lmadi');
      job.done(new File([b], (job.file.name.replace(/\.[^.]+$/, '') || 'rasm') + '.jpg', { type: 'image/jpeg' }));
    } catch (e) { setBusy(false); setErr((e as Error).message || 'Rasmni saqlab bo‘lmadi'); }
  };

  // Keng rasm: chetlari tekis bo'lsa butunligicha qo'yiladi
  useLayoutEffect(() => {
    if (!wide || !nat || !img.current) return;
    let p = false; try { p = plainEdge(img.current, nat, v.rot, job.ratio); } catch { /* o'lchab bo'lmadi: to'ldirib turadi */ }
    setPlain(p); const s = v.rot % 2 ? { w: nat.h, h: nat.w } : nat;
    setV((o) => ({ ...o, x: 0, y: 0, z: p ? Math.min(1 / s.w, 1 / job.ratio / s.h) / Math.max(1 / s.w, 1 / job.ratio / s.h) : 1 }));
  }, [wide, nat, v.rot, job.ratio]);
  const edge = useRef<HTMLCanvasElement>(null);
  const place = (W: number) => { const s = size(v.rot), k = cover(v.rot) * v.z * W, w = s.w * k, h = s.h * k; return { x: (W - w) / 2 + v.x * W, y: (W / job.ratio - h) / 2 + v.y * W, w, h }; };
  useEffect(() => {
    const c = edge.current; if (!c || !wide || !plain || !nat || !img.current || !box.w) return;
    c.width = Math.round(box.w * 2); c.height = Math.round((box.w * 2) / job.ratio);
    const g = c.getContext('2d'); if (g) paintEdges(g, c.width, c.height, turned(img.current, nat, v.rot, 1200), place(c.width));
  }); // eslint-disable-line react-hooks/exhaustive-deps
  const [back, setBack] = useState('');
  useEffect(() => { if (soft && nat && img.current) try { setBack(softCopy(img.current, nat, v.rot, job.ratio).toDataURL()); } catch { /* oq qoladi */ } }, [soft, nat, v.rot, job.ratio]);
  const px = nat ? cover(v.rot) * v.z * box.w : 0;
  const lo = nat ? minZ(v.rot) : 1;
  // Ramkaga manbadan nechta piksel tushyapti: 700 dan kam bo'lsa telefonda xira chiqadi (logo kichik ko'rinadi, unga 300 yetadi)
  const poor = !!nat && 1 / (cover(v.rot) * v.z) < (job.ratio === 1 && !job.sharp ? 300 : 700);
  return createPortal(
    <div className="pe-back" role="dialog" aria-modal="true" aria-label={job.title}>
      <div className="pe">
        <div className="pe-head"><strong>{job.title}</strong><span>{job.hint || 'Suring va kattalashtiring. Ramkada ko‘ringani saytda chiqadi.'}</span></div>
        <div ref={frame} className="pe-frame" style={{ aspectRatio: String(job.ratio), maxWidth: job.ratio < 1.2 ? 340 : undefined }} tabIndex={0} aria-label="Rasmni surish" onKeyDown={keys}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {back && v.z < 0.999 && <img className="pe-fill" src={back} alt="" draggable={false} />}
          {wide && plain && <canvas ref={edge} className="pe-edge" aria-hidden="true" />}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img ref={img} src={on && oq ? oq : job.url} alt="" draggable={false} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })}
            style={nat ? { width: nat.w * px, height: nat.h * px, left: box.w / 2 + v.x * box.w, top: box.h / 2 + v.y * box.w, transform: 'translate(-50%, -50%) rotate(' + v.rot * 90 + 'deg)' } : { opacity: 0 }} />
          <i className="pe-grid" aria-hidden="true" />
          {job.band && <i className="pe-band" aria-hidden="true" style={{ top: 50 - (50 * job.ratio) / job.band + '%', bottom: 50 - (50 * job.ratio) / job.band + '%' }} />}
        </div>
        <div className="pe-tools">
          <button type="button" onClick={() => setV((p) => zoom(p, p.z / 1.2))} aria-label="Kichraytirish"><TIcon name="minus" size={20} sw={2.2} /></button>
          <input type="range" min={0} max={1000} value={Math.round((Math.log(v.z / lo) / Math.log(MAX / lo)) * 1000)} aria-label="Kattaligi"
            onChange={(e) => { const t = Number(e.target.value) / 1000; setV((p) => zoom(p, lo * Math.pow(MAX / lo, t))); }} />
          <button type="button" onClick={() => setV((p) => zoom(p, p.z * 1.2))} aria-label="Kattalashtirish"><TIcon name="plus" size={20} sw={2.2} /></button>
          <button type="button" onClick={() => setV((p) => fit({ z: 1, x: 0, y: 0, rot: (p.rot + 1) % 4 }))} aria-label="Burish"><TIcon name="rotate" size={20} sw={2} /></button>
        </div>
        {job.white && <button type="button" className={'pe-white' + (on ? ' on' : '')} aria-pressed={on} disabled={making || busy || (!nat && !on)} onClick={flip}><span aria-hidden="true" />{making ? 'Fon oqartirilmoqda, kuting...' : on ? 'Asl rasmga qaytarish' : 'Fonni oq qilish'}</button>}
        <div className="op-err" aria-live="polite">{err || (poor ? 'Bu joyi xira chiqadi. Kamroq kattalashtiring yoki tiniqroq surat tanlang.' : '')}</div>
        <div className="grid-2 pe-acts"><button type="button" className="btn btn-outline" disabled={busy} onClick={() => job.done(null)}>Bekor</button><button type="button" className="btn btn-primary pe-ok" disabled={busy || making || !nat} onClick={save}>{busy ? 'Tayyorlanmoqda...' : 'Tayyor'}</button></div>
      </div>
    </div>, document.body);
}
