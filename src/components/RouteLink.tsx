'use client';

import { useState } from 'react';
import { useApp } from '@/lib/app';
import { mapAddress } from '@/lib/address';
import { isPinned, routeTo, searchOn } from '@/lib/joy';
import { forgetPoint } from '@/lib/order-phones';
import { orderNo } from '@/lib/format';
import { errText, supabase } from '@/lib/supabase';
import type { Order, Pin } from '@/lib/types';
import { TIcon } from './Icons';
import { MapButton, MapPick } from './MapScreen';

/** Mijoz nuqtasi (087 dan alohida ustunda; undan oldingi zakazda cust_lat/cust_lng ichida) */
export function usePoint(o: Order): Pin | null {
  const { districts } = useApp();
  if (o.point) return o.point;
  return !o.pickup && isPinned(o.cust_lat, o.cust_lng, districts.find((d) => d.region_id === o.region_id && d.name === o.district)) ? { lat: o.cust_lat, lng: o.cust_lng } : null;
}

/** 088: zakaz manzili ostidagi tugmalar. rider — shu zakazni olib borayotgan kuryer: nuqtani tasdiqlaydi yoki to'g'rilaydi */
export function PointActs({ o, rider, geo, onDone }: { o: Order; rider?: boolean; /** do'konda lokatsiya yoqilgan */ geo?: boolean; onDone?: () => void }) {
  const { districts, toast } = useApp();
  const p = usePoint(o);
  const [fix, setFix] = useState(false), [busy, setBusy] = useState(false);
  const there = !!rider && o.status === 'KURYERDA' && (!!geo || !!o.point);
  const save = async (x: Pin) => {
    setBusy(true);
    const { error } = await supabase.rpc('courier_point_ok', { p_order: o.id, p_lat: x.lat, p_lng: x.lng, p_name: x.name || null });
    setBusy(false);
    if (error) { toast(errText(error), 'error'); return; }
    forgetPoint(o.id); setFix(false); toast('Aniq joy saqlandi'); onDone?.();
  };
  const d = districts.find((x) => x.region_id === o.region_id && x.name === o.district);
  const map = there ? <button type="button" className="btn btn-outline btn-sm" onClick={() => setFix(true)}><TIcon name="map-pin" size={16} sw={2} />Xaritada ochish</button>
    : p && <MapButton className="btn btn-outline btn-sm" lat={p.lat} lng={p.lng} name={p.name} title={orderNo(o.id)} />;
  return (
    <>
      {map}
      {p && <a className="btn btn-primary btn-sm" href={routeTo(p.lat, p.lng)} target="_blank" rel="noreferrer">Yo‘l ko‘rsat</a>}
      {there && p && (p.ok ? <span className="geo-ok"><TIcon name="circle-check" size={16} sw={2.2} /> Joy tasdiqlangan</span>
        : <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => save({ ...p, name: p.name || null })}>Aniq joy shu yerda</button>)}
      {fix && <MapPick title={orderNo(o.id)} start={p} mark={p} around={{ lat: d?.lat ?? o.cust_lat, lng: d?.lng ?? o.cust_lng, name: o.district }} ok="Aniq joy shu yerda" busy={busy} onOk={save} onClose={() => setFix(false)}
        say="Xaritani surib, belgini mijozning eshigi ustiga qo‘ying.">
        {p && <div className="between g-2"><span className="hint">Joy xato bo‘lsa, xaritani surib to‘g‘rilang.</span><a className="btn btn-outline btn-sm" href={routeTo(p.lat, p.lng)} target="_blank" rel="noreferrer">Yo‘l ko‘rsat</a></div>}
      </MapPick>}
    </>
  );
}

/** Yo'l: nuqta belgilangan bo'lsa aynan o'sha yerga, bo'lmasa manzil matni bo'yicha xarita qidiruvi */
export function RouteLink({ lat, lng, region, district, mfy, address, onlyExact, className = 'btn btn-outline btn-xs' }: {
  lat?: number | null; lng?: number | null; region?: string | null; district?: string | null; mfy?: string | null; address?: string | null;
  /** nuqta bo'lmasa hech narsa chiqmaydi */ onlyExact?: boolean; className?: string;
}) {
  const { regions, districts } = useApp();
  const exact = !!lat && !!lng && isPinned(lat, lng, districts.find((d) => d.region_id === region && d.name === district));
  if (!exact && onlyExact) return null;
  const text = [regions.find((r) => r.id === region)?.name, district, mfy, mapAddress(address)].filter(Boolean).join(', ');
  return (
    <a className={className} href={exact ? routeTo(lat!, lng!) : searchOn(text)} target="_blank" rel="noreferrer">
      <TIcon name="map-pin" size={14} sw={2} />{exact ? 'Aniq nuqtaga yo‘l' : 'Yo‘l'}
    </a>
  );
}
