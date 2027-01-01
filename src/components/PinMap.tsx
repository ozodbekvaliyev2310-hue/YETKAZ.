'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface View { lat: number; lng: number; zoom: number }
const PIN = '<svg width="38" height="46" viewBox="0 0 38 46"><path d="M19 45C19 45 35 28 35 17A16 16 0 1 0 3 17c0 11 16 28 16 28z" fill="#0E8447" stroke="#fff" stroke-width="2.5" /><circle cx="19" cy="17" r="6" fill="#fff" /></svg>';

/**
 * O'z xaritamiz: Leaflet + OpenStreetMap. onMove berilsa belgi ekran o'rtasida turadi va odam xaritani suradi (nuqta — xaritaning o'rtasi).
 * onMove bo'lmasa belgi joyga qadalgan: faqat ko'rish. mark — solishtirish uchun avvalgi nuqta.
 */
export default function PinMap({ view, accuracy = 0, mark, onMove, onZoom, onTiles }: { view: View; accuracy?: number; mark?: { lat: number; lng: number } | null; onMove?: (lat: number, lng: number) => void; onZoom?: (z: number) => void; onTiles?: (ok: boolean) => void }) {
  const box = useRef<HTMLDivElement>(null), map = useRef<L.Map | null>(null), ring = useRef<L.Circle | null>(null);
  const cb = useRef({ onMove, onZoom, onTiles }); cb.current = { onMove, onZoom, onTiles };
  const at = useRef(view), free = !!onMove;
  const mLat = mark?.lat, mLng = mark?.lng;
  useEffect(() => {
    if (!box.current) return;
    const v = at.current, by = free ? 'center' : true;
    // inertia o'chiq: barmoq qo'yib yuborilgan joy — aynan saqlanadigan joy
    const m = L.map(box.current, { center: [v.lat, v.lng], zoom: v.zoom, zoomControl: false, inertia: false, scrollWheelZoom: by, doubleClickZoom: by, touchZoom: by });
    m.attributionControl.setPrefix(false);
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Kattalashtirish', zoomOutTitle: 'Kichraytirish' }).addTo(m);
    let good = false, bad = 0;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://www.geoboundaries.org" target="_blank" rel="noopener">geoBoundaries</a>' })
      .on('tileload', () => { if (!good) { good = true; cb.current.onTiles?.(true); } }).on('tileerror', () => { if (!good && ++bad === 3) cb.current.onTiles?.(false); }).addTo(m);
    m.on('dragend', () => { const c = m.getCenter(); at.current = { lat: c.lat, lng: c.lng, zoom: m.getZoom() }; cb.current.onMove?.(c.lat, c.lng); });
    m.on('zoomend', () => cb.current.onZoom?.(m.getZoom()));
    if (!free) L.marker([v.lat, v.lng], { icon: L.divIcon({ html: PIN, className: 'pin-set', iconSize: [38, 46], iconAnchor: [19, 45] }), interactive: false, keyboard: false }).addTo(m);
    if (mLat !== undefined && mLng !== undefined) L.circleMarker([mLat, mLng], { radius: 7, weight: 2, color: '#fff', fillColor: '#F5A524', fillOpacity: 1, interactive: false }).addTo(m);
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize()); ro.observe(box.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, [free, mLat, mLng]);
  // Yangi aniqlangan joy kelsa, xarita o'sha yerga o'tadi (odam surganda emas)
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (Math.abs(at.current.lat - view.lat) > 1e-7 || Math.abs(at.current.lng - view.lng) > 1e-7 || m.getZoom() !== view.zoom) { at.current = view; m.setView([view.lat, view.lng], view.zoom, { animate: false }); }
    ring.current?.remove(); ring.current = accuracy > 25 ? L.circle([view.lat, view.lng], { radius: accuracy, weight: 1, color: '#119B55', fillOpacity: 0.08, interactive: false }).addTo(m) : null;
  }, [view, accuracy]);
  return <div className="pin-map" data-raw=""><div ref={box} />{free && <i aria-hidden="true" dangerouslySetInnerHTML={{ __html: PIN }} />}</div>;
}
