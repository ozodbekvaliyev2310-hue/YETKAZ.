'use client';

import { useEffect, useRef, useState } from 'react';
import { whereAmI, type GeoFail } from '@/lib/joy';
import type { Pin } from '@/lib/types';
import { TIcon } from './Icons';
import YaMap from './YaMap';

const SAY: Record<GeoFail | 'xarita', string> = {
  yopiq: 'Joylashuvga ruxsat berilmadi. Manzilni pastda yozing, buyurtma baribir boradi.',
  topilmadi: 'Joyingiz aniqlanmadi. Manzilni pastda yozing, buyurtma baribir boradi.',
  yoq: 'Bu brauzer joyni aniqlay olmaydi. Manzilni pastda yozing.',
  xarita: 'Xarita ochilmadi. Manzilni pastda yozing, buyurtma baribir boradi.',
};

/**
 * 087: lokatsiya yoqilgan do'konda mijoz uyini xaritada belgilaydi. Ruxsat faqat tugma bosilganda so'raladi.
 * Nuqta shart emas: ruxsat bo'lmasa, joy topilmasa yoki xarita ochilmasa, manzil qo'lda yozilaveradi.
 */
export function GeoBox({ apiKey, pin, onPin, far }: { apiKey: string; pin: Pin | null; onPin: (p: Pin | null) => void; far?: string }) {
  const [busy, setBusy] = useState(false);
  const [say, setSay] = useState('');
  const [down, setDown] = useState(false); // xarita ochilmadi
  const [found, setFound] = useState<Pin | null>(null); // aniqlandi, xarita ochilishini kutyapti
  const shown = found || pin;
  const on = useRef(true);
  useEffect(() => { on.current = true; return () => { on.current = false; }; }, []);
  const find = async () => {
    setBusy(true); setSay('');
    try {
      const p = await whereAmI();
      if (!on.current) return;
      if (p.lat < 37 || p.lat > 46 || p.lng < 55.5 || p.lng > 73.5) throw 'topilmadi';
      setDown(false);
      // Xarita ochiq bo'lsa nuqta darrov saqlanadi; bo'lmasa xarita ochilgach: mijoz ko'rmagan nuqta yuborilmaydi
      if (shown && !down && !found) onPin({ lat: p.lat, lng: p.lng }); else setFound({ lat: p.lat, lng: p.lng });
    } catch (e) { if (on.current) setSay(SAY[e as GeoFail] || SAY.topilmadi); }
    if (on.current) setBusy(false);
  };
  return (
    <div className="pin-box">
      <button type="button" className={'btn ' + (shown ? 'btn-outline' : 'btn-primary')} disabled={busy} onClick={find}>
        <TIcon name="map-pin" size={18} sw={2.1} />{busy ? 'Aniqlanmoqda...' : 'Joylashuvimni aniqlash'}
      </button>
      {say && <p className="hint" role="status">{say}</p>}
      {shown && !down && (
        <>
          <strong className="geo-say">Nuqtani uyingiz ustiga aniq qo‘ying</strong>
          <YaMap apiKey={apiKey} lat={shown.lat} lng={shown.lng} onMove={(lat, lng) => { setFound(null); onPin({ lat, lng }); }}
            onReady={() => { if (found) { onPin(found); setFound(null); } }}
            onFail={() => { setDown(true); setFound(null); setSay(SAY.xarita); }} />
          {far && <div className="notice">{far}</div>}
          <div className="between g-2">
            <span className="hint">Nuqtani suring yoki xaritada uyingizni bosing.</span>
            <button type="button" className="auth-link soft" onClick={() => { setFound(null); onPin(null); }}>Olib tashlash</button>
          </div>
        </>
      )}
    </div>
  );
}
