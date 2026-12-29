'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

/** Kichik xarita: belgi o'rtada turadi, odam xaritani suradi. Nuqta — xaritaning o'rtasi */
export default function PinMap({ lat, lng, accuracy, onMove }: { lat: number; lng: number; accuracy: number; onMove: (lat: number, lng: number) => void }) {
  const box = useRef<HTMLDivElement>(null), map = useRef<L.Map | null>(null), ring = useRef<L.Circle | null>(null);
  const cb = useRef(onMove); cb.current = onMove;
  const at = useRef({ lat, lng });
  useEffect(() => {
    if (!box.current) return;
    const m = L.map(box.current, { center: [at.current.lat, at.current.lng], zoom: 17, zoomControl: false, attributionControl: true, scrollWheelZoom: 'center', doubleClickZoom: 'center', touchZoom: 'center' });
    m.attributionControl.setPrefix(false);
    L.control.zoom({ position: 'bottomright', zoomInTitle: 'Kattalashtirish', zoomOutTitle: 'Kichraytirish' }).addTo(m);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin', attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> · <a href="https://www.geoboundaries.org" target="_blank" rel="noopener">geoBoundaries</a>' }).addTo(m);
    m.on('dragend', () => { const c = m.getCenter(); at.current = { lat: c.lat, lng: c.lng }; cb.current(c.lat, c.lng); });
    map.current = m;
    const ro = new ResizeObserver(() => m.invalidateSize()); ro.observe(box.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);
  // Yangi aniqlangan joy kelsa, xarita o'sha yerga o'tadi (odam surganda emas)
  useEffect(() => {
    const m = map.current; if (!m) return;
    if (Math.abs(at.current.lat - lat) > 1e-7 || Math.abs(at.current.lng - lng) > 1e-7) { at.current = { lat, lng }; m.setView([lat, lng], Math.max(m.getZoom(), 17)); }
    ring.current?.remove(); ring.current = accuracy > 25 ? L.circle([lat, lng], { radius: accuracy, weight: 1, color: '#119B55', fillOpacity: 0.08, interactive: false }).addTo(m) : null;
  }, [lat, lng, accuracy]);
  return <div className="pin-map" data-raw=""><div ref={box} /><i aria-hidden="true"><svg width="38" height="46" viewBox="0 0 38 46"><path d="M19 45C19 45 35 28 35 17A16 16 0 1 0 3 17c0 11 16 28 16 28z" fill="#0E8447" stroke="#fff" strokeWidth="2.5" /><circle cx="19" cy="17" r="6" fill="#fff" /></svg></i></div>;
}
