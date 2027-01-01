'use client';

import { useApp } from '@/lib/app';
import { mapAddress } from '@/lib/address';
import { isPinned, routeTo } from '@/lib/joy';
import type { Pin } from '@/lib/types';
import { TIcon } from './Icons';

/** 087: mijoz nuqtasigacha Yandex xaritada yo'l. Nuqta yo'q bo'lsa tugma ham yo'q */
export function PointLink({ point, className = 'btn btn-primary btn-sm' }: { point?: Pin | null; className?: string }) {
  return point ? <a className={className} href={routeTo(point.lat, point.lng)} target="_blank" rel="noreferrer"><TIcon name="map-pin" size={16} sw={2} />Xaritada ochish</a> : null;
}

/** Yo'l: nuqta belgilangan bo'lsa aynan o'sha yerga, bo'lmasa manzil matni bo'yicha Yandex xaritada qidiruv */
export function RouteLink({ lat, lng, region, district, mfy, address, onlyExact, className = 'btn btn-outline btn-xs' }: {
  lat?: number | null; lng?: number | null; region?: string | null; district?: string | null; mfy?: string | null; address?: string | null;
  /** nuqta bo'lmasa hech narsa chiqmaydi */ onlyExact?: boolean; className?: string;
}) {
  const { regions, districts } = useApp();
  const exact = !!lat && !!lng && isPinned(lat, lng, districts.find((d) => d.region_id === region && d.name === district));
  if (!exact && onlyExact) return null;
  const text = [regions.find((r) => r.id === region)?.name, district, mfy, mapAddress(address)].filter(Boolean).join(', ');
  return (
    <a className={className} href={exact ? routeTo(lat!, lng!) : 'https://yandex.uz/maps/?text=' + encodeURIComponent(text)} target="_blank" rel="noreferrer">
      <TIcon name="map-pin" size={14} sw={2} />{exact ? 'Aniq nuqtaga yo‘l' : 'Yo‘l'}
    </a>
  );
}
