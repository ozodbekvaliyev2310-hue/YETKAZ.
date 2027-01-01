'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { districtAt, placeName, routeTo, streetAt, whereAmI, type Street } from '@/lib/joy';
import { useApp } from '@/lib/app';
import { tf } from '@/lib/i18n';
import type { Pin } from '@/lib/types';
import { TIcon } from './Icons';
import { Modal } from './ui';
import type { View } from './PinMap';

const PinMap = dynamic(() => import('./PinMap'), { ssr: false, loading: () => <div className="pin-map wait" /> });
const isPhone = () => (typeof navigator !== 'undefined' && /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent) ? 'IPHONE' : 'ANDROID');

/** Joylashuvga ruxsat berish: oddiy tilda, o'z telefoniniki birinchi */
function HowTo({ onAgain }: { onAgain: () => void }) {
  const list = [
    { k: 'ANDROID', s: ['Brauzerda yuqoridagi qulf belgisini bosing', 'Ruxsatlar', 'Joylashuv', 'Ruxsat berish'] },
    { k: 'IPHONE', s: ['Sozlamalar', 'Maxfiylik', 'Joylashuv xizmatlari', 'Brauzeringizni tanlang', 'Ilova ishlatilganda'] },
  ].sort((a) => (a.k === isPhone() ? -1 : 1));
  return (
    <div className="mapx-how">
      {list.map((x) => <div key={x.k}><strong>{x.k}</strong><ol>{x.s.map((t) => <li key={t}>{t}</li>)}</ol></div>)}
      <button type="button" className="btn btn-primary" onClick={onAgain}>Ruxsat berdim, qayta aniqlash</button>
    </div>
  );
}

interface PickProps {
  title: string; start?: Pin | null; /** nuqta bo'lmasa xarita shu yerda ochiladi (tuman) */ around: { lat: number; lng: number; name?: string };
  /** ochilganda joylashuv so'ralsin */ ask?: boolean; ok: string; say?: string; mark?: Pin | null; busy?: boolean;
  onOk: (p: Pin, s: Street | null) => void; onClose: () => void; children?: ReactNode; foot?: ReactNode;
}

/** Xaritada joy belgilash: belgi doim o'rtada, odam xaritani suradi. Ruxsat, internet yoki manzil nomi bo'lmasa ham ishlaydi */
export function MapPick({ title, start, around, ask, ok, say, mark, busy, onOk, onClose, children, foot }: PickProps) {
  const { districts } = useApp();
  const [view, setView] = useState<View>(() => (start ? { lat: start.lat, lng: start.lng, zoom: 17 } : { ...around, zoom: 13 }));
  const [set, setSet] = useState(!!start); // joy aniqmi: GPS topdi yoki odam surdi
  const [gps, setGps] = useState(start?.src === 'gps');
  const [acc, setAcc] = useState(0);
  const [finding, setFinding] = useState(false);
  const [lost, setLost] = useState(false);
  const [how, setHow] = useState(false);
  const [tip, setTip] = useState('');
  const [tiles, setTiles] = useState(true);
  const [name, setName] = useState<string | null | undefined>(start ? start.name : null); // undefined — qidirilyapti
  const street = useRef<Street | null>(null), at = useRef({ lat: view.lat, lng: view.lng }), zoom = useRef(view.zoom), turn = useRef(0), near = useRef(false), moved = useRef(0);
  const alive = useRef(true), wait = useRef(0);
  useEffect(() => { alive.current = true; return () => { alive.current = false; clearTimeout(wait.current); }; }, []);

  /** Manzil nomi: odam to'xtagach so'raladi. Javob kelmasa ham joy belgilangan */
  const ask4 = (lat: number, lng: number) => {
    const n = ++turn.current; street.current = null; setName(undefined); clearTimeout(wait.current);
    wait.current = window.setTimeout(async () => {
      const s = await streetAt(lat, lng);
      if (n !== turn.current || !alive.current) return;
      street.current = s; setName(placeName(s) || null);
    }, 700);
  };
  const move = (lat: number, lng: number) => { moved.current++; at.current = { lat, lng }; setAcc(0); setSet(true); setTip(''); setView((v) => ({ lat, lng, zoom: zoom.current || v.zoom })); ask4(lat, lng); };
  const find = async () => {
    setHow(false); setLost(false); setTip(''); setFinding(true);
    const was = moved.current;
    try {
      const p = await whereAmI();
      if (!alive.current) return;
      if (moved.current === was) { // qidirayotganda odam o'zi sursa, joyi buzilmaydi
        if (await districtAt(p.lat, p.lng, districts).then((d) => d === null, () => p.lat < 37 || p.lat > 46 || p.lng < 55.5 || p.lng > 73.5)) throw 'topilmadi';
        if (!alive.current) return;
        zoom.current = 17; at.current = { lat: p.lat, lng: p.lng }; setView({ lat: p.lat, lng: p.lng, zoom: 17 }); setAcc(p.accuracy); setSet(true); setGps(true); ask4(p.lat, p.lng);
      }
    } catch { if (alive.current) setLost(true); }
    if (alive.current) setFinding(false);
  };
  useEffect(() => { if (ask) find(); /* faqat ochilganda */ }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const done = () => {
    if (!set) { near.current = false; setTip('Avval xaritani surib, belgini kerakli joy ustiga keltiring.'); return; }
    if (!gps && zoom.current < 16 && !near.current) { near.current = true; zoom.current = 17; setView({ ...at.current, zoom: 17 }); setTip('Xaritani yaqinlashtirdik. Belgi aniq joyda bo‘lsa, yana bosing. Bo‘lmasa, suring.'); return; }
    onOk({ ...at.current, name: name || null, src: gps ? 'gps' : 'qol' }, street.current);
  };
  const far = set && Math.hypot((around.lat - view.lat) * 111, (around.lng - view.lng) * 85) > 60 && around.name;
  return (
    <Modal open onClose={onClose}>
      <div className="mapx">
        <div className="mapx-top"><h3>{title}</h3><button type="button" className="btn btn-outline btn-sm" onClick={onClose}>Yopish</button></div>
        {how ? <HowTo onAgain={find} /> : <>
          <div className="mapx-map">
            <PinMap view={view} accuracy={acc} mark={mark} onMove={move} onZoom={(z) => { zoom.current = z; }} onTiles={setTiles} />
            <button type="button" className="mapx-me" disabled={finding} onClick={find} aria-label="Turgan joyimni aniqlash"><TIcon name="map-pin" size={18} sw={2.2} />{finding ? 'Aniqlanmoqda...' : 'Turgan joyim'}</button>
          </div>
          <div className="mapx-foot">
            {lost && !(set && moved.current) && <div className="mapx-lost" role="status"><p>Joylashuvingiz topilmadi. Xaritani surib, uyingizni belgining ostiga keltiring.</p><button type="button" className="btn btn-outline btn-sm" onClick={() => setHow(true)}>Qanday ruxsat beraman?</button></div>}
            {!tiles && <p className="hint">Xarita rasmi yuklanmadi. Internetni tekshiring.</p>}
            {tip && <div className="notice" role="alert">{tip}</div>}
            {set ? <p className="mapx-name" role="status"><TIcon name="map-pin" size={17} sw={2.2} /><span>{name === undefined ? 'Manzil nomi qidirilmoqda...' : name || 'Manzil nomi topilmadi, lekin joy belgilandi'}</span></p> : !lost && say && <p className="hint">{say}</p>}
            {far && <div className="notice">{tf('Nuqta {0}dan uzoqda. Tuman yoki nuqtani tekshiring.', far)}</div>}
            {children}
            <button type="button" className="btn btn-primary mapx-ok" disabled={busy} onClick={done}>{ok}</button>
            {foot}
          </div>
        </>}
      </div>
    </Modal>
  );
}

/** Nuqtani ko'rish: belgi joyida turadi, pastida yo'l tugmasi */
export function MapView({ title, lat, lng, name, onClose }: { title: string; lat: number; lng: number; name?: string | null; onClose: () => void }) {
  const [view] = useState<View>({ lat, lng, zoom: 17 }), [tiles, setTiles] = useState(true);
  return (
    <Modal open onClose={onClose}>
      <div className="mapx">
        <div className="mapx-top"><h3>{title}</h3><button type="button" className="btn btn-outline btn-sm" onClick={onClose}>Yopish</button></div>
        <div className="mapx-map"><PinMap view={view} onTiles={setTiles} /></div>
        <div className="mapx-foot">
          {!tiles && <p className="hint">Xarita rasmi yuklanmadi. Internetni tekshiring.</p>}
          {name && <p className="mapx-name"><TIcon name="map-pin" size={17} sw={2.2} /><span>{name}</span></p>}
          <a className="btn btn-primary mapx-ok" href={routeTo(lat, lng)} target="_blank" rel="noreferrer">Yo‘l ko‘rsat</a>
        </div>
      </div>
    </Modal>
  );
}
/** "Xaritada ochish": nuqta bizning xaritada ochiladi */
export function MapButton({ lat, lng, title, name, className = 'btn btn-outline btn-xs' }: { lat: number; lng: number; title: string; name?: string | null; className?: string }) {
  const [open, setOpen] = useState(false);
  return <><button type="button" className={className} onClick={() => setOpen(true)}><TIcon name="map-pin" size={16} sw={2} />Xaritada ochish</button>{open && <MapView title={title} lat={lat} lng={lng} name={name} onClose={() => setOpen(false)} />}</>;
}
