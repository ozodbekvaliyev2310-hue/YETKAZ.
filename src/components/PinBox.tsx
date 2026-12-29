'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/app';
import { joinHouse, splitHouse } from '@/lib/address';
import { districtAt, districtNamed, streetAt, whereAmI, type GeoFail } from '@/lib/joy';
import { tf } from '@/lib/i18n';
import type { District } from '@/lib/types';
import { TIcon } from './Icons';
import { loadMfys, mfyMatch } from './MfyPicker';

const PinMap = dynamic(() => import('./PinMap'), { ssr: false, loading: () => <div className="pin-map wait" /> });

export interface PinPlace { regionId: string; district: string; mfy: string; address: string; landmark: string; lat: number; lng: number; accuracy: number | null }
const FAIL: Record<GeoFail | 'chet', string> = {
  yopiq: 'Joylashuvga ruxsat berilmagan. Telefon sozlamasida brauzerga joylashuvni yoqing yoki manzilni pastda yozing.',
  topilmadi: 'Joyingiz aniqlanmadi. GPS’ni yoqib, qayta bosing yoki manzilni pastda yozing.',
  yoq: 'Bu brauzer joyni aniqlay olmaydi. Manzilni pastda yozing.',
  chet: 'Bu joy O‘zbekistonda emas. Manzilni pastda yozing.',
};

/**
 * Bir bosishda turgan joyni aniqlaydi: nuqta, tuman, topilsa ko'cha, uy va mahalla o'zi to'ladi. Xarita surilsa nuqta to'g'rilanadi.
 * Joylashuv faqat shu tugma bosilganda so'raladi.
 */
export function PinBox({ value, pinned, onPin, onClear, shop }: { value: PinPlace; pinned: boolean; onPin: (v: PinPlace) => void; onClear: () => void; shop?: boolean }) {
  const { districts } = useApp();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const now = useRef(value); now.current = value;
  const put = useRef(onPin); put.current = onPin;
  const turn = useRef(0);
  // Biz qo'ygan tumanni odam qo'lda almashtirsa, eslab qolamiz
  const last = useRef<number | null>(null), fixed = useRef<number | null>(null);
  const cur = districts.find((x) => x.region_id === value.regionId && x.name === value.district)?.id ?? null;
  useEffect(() => { if (last.current && cur && cur !== last.current) { fixed.current = cur; last.current = cur; } }, [cur]);

  const place = async (lat: number, lng: number, accuracy: number, fresh: boolean) => {
    const n = ++turn.current, old = now.current;
    const mine = districts.find((x) => x.region_id === old.regionId && x.name === old.district);
    const at = await districtAt(lat, lng, districts).catch(() => undefined);
    if (n !== turn.current) return;
    if (at === undefined) { setErr('Internet uzildi. Qayta bosing.'); return; }
    if (at === null) { setErr(FAIL.chet); return; }
    // Odam tumanni o'zi to'g'rilab, qayta bosdi: yaqin tuman bo'lsa, o'shanisi qoladi
    const kept = !!fixed.current && !!mine && fixed.current === mine.id && Math.hypot((mine.lat - lat) * 111, (mine.lng - lng) * 85) < 60;
    const move = (d: District): PinPlace => ({ ...now.current, lat, lng, accuracy, ...(d.name !== now.current.district || d.region_id !== now.current.regionId ? { regionId: d.region_id, district: d.name, mfy: '', address: '', landmark: '' } : {}) });
    const set = (v: PinPlace) => { now.current = v; const d = districts.find((x) => x.region_id === v.regionId && x.name === v.district); last.current = d?.id ?? null; put.current(v); };
    set(move(kept ? mine : at.d));
    const s = await streetAt(lat, lng);
    if (n !== turn.current || !s) return;
    if (!kept && !at.sure) { const d = districtNamed(s, lat, lng, districts); if (d) set(move(d)); }
    const next = { ...now.current }, h = splitHouse(next.address);
    if (s.street && (fresh || !h.street)) next.address = joinHouse({ street: s.street, house: s.house, flat: h.flat, noHouse: false });
    const dist = districts.find((x) => x.region_id === next.regionId && x.name === next.district);
    if (dist && !next.mfy && s.places.length) {
      const list = await loadMfys(dist.id).catch(() => [] as string[]);
      if (n !== turn.current) return;
      const hit = s.places.map((p) => list.filter((m) => mfyMatch(m, p) && mfyMatch(p, m))).find((x) => x.length === 1);
      if (hit) next.mfy = hit[0];
    }
    set(next);
  };
  const again = !!cur && ((!!last.current && cur !== last.current) || fixed.current === cur);
  const find = async () => {
    setBusy(true); setErr('');
    try { const p = await whereAmI(); await place(p.lat, p.lng, p.accuracy, true); }
    catch (e) { setErr(FAIL[e as GeoFail] || FAIL.topilmadi); }
    setBusy(false);
  };
  return (
    <div className="pin-box">
      <button type="button" className={'btn ' + (pinned ? 'btn-outline' : 'btn-primary')} disabled={busy} onClick={find}>
        <TIcon name="map-pin" size={18} sw={2.1} />{busy ? 'Aniqlanmoqda...' : pinned ? 'Qayta aniqlash' : shop ? 'Do‘kon joyini aniqlash' : 'Turgan joyimni aniqlash'}
      </button>
      {!pinned && !err && <p className="hint">{again ? 'Tuman almashdi. Shu yerda turgan bo‘lsangiz, yana bir marta bosing.' : shop ? 'Do‘konda turib bosing. Kuryer va mijoz aynan shu nuqtaga keladi.' : 'Bir bosasiz: manzil o‘zi to‘ladi, kuryer aynan shu nuqtaga boradi.'}</p>}
      {err && <div className="notice red" role="alert">{err}</div>}
      {pinned && (
        <>
          <PinMap lat={value.lat} lng={value.lng} accuracy={value.accuracy || 0} onMove={(la, ln) => { setErr(''); place(la, ln, 1, false); }} />
          <span className="pin-where"><TIcon name="map-pin" size={15} sw={2.2} /><b>{value.district}</b><small>Noto‘g‘ri bo‘lsa, pastdan almashtiring</small></span>
          <div className="between g-2">
            <span className="hint">{value.accuracy && value.accuracy > 25 ? tf('Aniqlik {0} metr. Xaritani surib, belgini eshik ustiga qo‘ying.', value.accuracy) : 'Belgi noto‘g‘ri joyda bo‘lsa, xaritani suring.'}{shop ? '' : ' Uy raqami yoki mo‘ljalni yozsangiz, kuryer tezroq topadi.'}</span>
            <button type="button" className="auth-link soft" onClick={() => { turn.current++; setErr(''); onClear(); }}>Olib tashlash</button>
          </div>
        </>
      )}
    </div>
  );
}
