'use client';

import { useEffect, useRef } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';

export interface MapMarker {
  id: string;
  lat: number;
  lng: number;
  label: string;
  color: string;
  size?: number;
  draggable?: boolean;
  tooltip?: string;
}

interface Props {
  center: [number, number];
  zoom?: number;
  markers: MapMarker[];
  line?: [number, number][];
  accuracy?: { lat: number; lng: number; radius: number } | null;
  onPick?: (lat: number, lng: number) => void;
  /** qiymati o'zgarganda xarita barcha nuqtalarga moslanadi */
  fitKey?: string;
  /** qiymati o'zgarganda xarita center ga ko'chadi */
  centerKey?: string;
  height?: number | string;
  showRecenter?: boolean;
}

const TILE_URL = process.env.NEXT_PUBLIC_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTR = process.env.NEXT_PUBLIC_MAP_ATTRIBUTION || '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>';

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));
}

export default function MapView({
  center, zoom = 15, markers, line, accuracy, onPick, fitKey, centerKey, height = 260, showRecenter,
}: Props) {
  const elRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<Leaflet.Map | null>(null);
  const LRef = useRef<typeof Leaflet | null>(null);
  const layerRef = useRef<Leaflet.LayerGroup | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = onPick;
  const propsRef = useRef({ markers, line, accuracy });
  propsRef.current = { markers, line, accuracy };

  const draw = () => {
    const L = LRef.current, map = mapRef.current, group = layerRef.current;
    if (!L || !map || !group) return;
    group.clearLayers();
    const { markers: mk, line: ln, accuracy: acc } = propsRef.current;
    if (ln && ln.length > 1) L.polyline(ln, { color: '#119B55', weight: 4, dashArray: '7 6' }).addTo(group);
    if (acc && acc.radius > 0) {
      L.circle([acc.lat, acc.lng], { radius: acc.radius, color: '#119B55', fillColor: '#119B55', fillOpacity: 0.14, weight: 2 }).addTo(group);
    }
    mk.forEach((m) => {
      const sz = m.size || 30;
      const icon = L.divIcon({
        className: '',
        html: `<div class="yk-marker" style="width:${sz}px;height:${sz}px;background:${m.color};">${esc(m.label)}</div>`,
        iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2],
      });
      const marker = L.marker([m.lat, m.lng], { icon, draggable: !!m.draggable }).addTo(group);
      if (m.tooltip) marker.bindTooltip(esc(m.tooltip));
      if (m.draggable) {
        marker.on('dragend', () => {
          const p = marker.getLatLng();
          pickRef.current?.(p.lat, p.lng);
        });
      }
    });
  };

  const fitAll = () => {
    const L = LRef.current, map = mapRef.current;
    if (!L || !map) return;
    const pts = propsRef.current.markers.map((m) => [m.lat, m.lng] as [number, number]);
    if (pts.length > 1) map.fitBounds(L.latLngBounds(pts), { padding: [40, 40], maxZoom: 16 });
    else if (pts.length === 1) map.setView(pts[0], zoom);
  };

  // Xaritani bir marta yaratish
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const L = (await import('leaflet')).default;
      if (cancelled || !elRef.current || mapRef.current) return;
      LRef.current = L;
      const map = L.map(elRef.current, { zoomControl: true, attributionControl: true }).setView(center, zoom);
      L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTR }).addTo(map);
      layerRef.current = L.layerGroup().addTo(map);
      map.on('click', (e: Leaflet.LeafletMouseEvent) => pickRef.current?.(e.latlng.lat, e.latlng.lng));
      mapRef.current = map;
      draw();
      if (fitKey) fitAll();
      setTimeout(() => { try { map.invalidateSize(); } catch { /* */ } }, 150);
    })();
    return () => {
      cancelled = true;
      try { mapRef.current?.remove(); } catch { /* */ }
      mapRef.current = null; layerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Nuqtalar o'zgarsa qayta chizish
  useEffect(() => { draw(); }, [markers, line, accuracy]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (fitKey) fitAll(); }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (centerKey && mapRef.current) mapRef.current.setView(center, Math.max(mapRef.current.getZoom(), zoom));
  }, [centerKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="map-box" style={{ height }}>
      <div ref={elRef} style={{ width: '100%', height: '100%' }} />
      {showRecenter && (
        <button type="button" className="map-recenter" onClick={fitAll}>Markazga olish</button>
      )}
    </div>
  );
}
