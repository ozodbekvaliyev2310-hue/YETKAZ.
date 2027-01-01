'use client';

import { useEffect, useRef } from 'react';
import { loadYandex, type YMap, type YPin } from '@/lib/yandex';

/** Yandex xarita va suriladigan nuqta. Nuqtani surish yoki xaritada kerakli joyni bosish mumkin */
export default function YaMap({ apiKey, lat, lng, onMove, onReady, onFail }: { apiKey: string; lat: number; lng: number; onMove?: (lat: number, lng: number) => void; onReady?: () => void; onFail: () => void }) {
  const box = useRef<HTMLDivElement>(null), map = useRef<YMap | null>(null), pin = useRef<YPin | null>(null);
  const cb = useRef({ onMove, onReady, onFail }); cb.current = { onMove, onReady, onFail };
  const at = useRef([lat, lng]);
  useEffect(() => {
    let on = true, ro: ResizeObserver | null = null;
    loadYandex(apiKey).then((y) => {
      if (!on || !box.current) return;
      const m = new y.Map(box.current, { center: at.current, zoom: 17, controls: ['zoomControl'] }, { yandexMapDisablePoiInteractivity: true, minZoom: 6 });
      const p = new y.Placemark(at.current, {}, { draggable: !!cb.current.onMove, preset: 'islands#greenDotIcon', iconColor: '#0E8447' });
      const tell = (c: number[]) => { at.current = c; cb.current.onMove?.(c[0], c[1]); };
      p.events.add('dragend', () => tell(p.geometry.getCoordinates()));
      if (cb.current.onMove) m.events.add('click', (e) => { const c = e.get('coords'); p.geometry.setCoordinates(c); tell(c); });
      m.geoObjects.add(p);
      map.current = m; pin.current = p;
      ro = new ResizeObserver(() => m.container.fitToViewport()); ro.observe(box.current);
      cb.current.onReady?.();
    }).catch(() => { if (on) cb.current.onFail(); });
    return () => { on = false; ro?.disconnect(); map.current?.destroy(); map.current = null; pin.current = null; };
  }, [apiKey]);
  // Qayta aniqlangan joy: xarita va nuqta o'sha yerga o'tadi (odam surganda emas)
  useEffect(() => {
    if (Math.abs(at.current[0] - lat) < 1e-7 && Math.abs(at.current[1] - lng) < 1e-7) return;
    at.current = [lat, lng]; pin.current?.geometry.setCoordinates(at.current); map.current?.setCenter(at.current, 17);
  }, [lat, lng]);
  return <div className="pin-map ya" data-raw=""><div ref={box} /></div>;
}
