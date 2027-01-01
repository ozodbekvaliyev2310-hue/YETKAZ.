import { joinHouse, splitHouse } from './address';
import { districtAt, districtNamed, type Street } from './joy';
import { loadMfys, mfyMatch } from '@/components/MfyPicker';
import type { District, Pin } from './types';

interface Loc { regionId: string; district: string; mfy: string; address: string; landmark: string; lat: number; lng: number; accuracy?: number | null }
/**
 * Do'kon nuqtasi qo'yildi: tuman, topilsa ko'cha va mahalla o'zi to'ladi, yozilgani o'chmaydi.
 * keep — tumanni odam o'zi to'g'rilagan. Chegarasi taxminiy tumanda yaqin turgan tanlov qoladi.
 */
export async function fillPlace<T extends Loc>(was: T, p: Pin, s: Street | null, districts: District[], keep: boolean): Promise<T> {
  const v: T = { ...was, lat: p.lat, lng: p.lng, accuracy: 1 };
  const mine = districts.find((d) => d.region_id === was.regionId && d.name === was.district);
  const close = !!mine && Math.hypot((mine.lat - p.lat) * 111, (mine.lng - p.lng) * 85) < 60;
  if (!(keep && close)) {
    const at = await districtAt(p.lat, p.lng, districts).catch(() => undefined);
    const d = at?.sure ? at.d : (s && districtNamed(s, p.lat, p.lng, districts)) || (close ? mine : at?.d);
    if (d && d.id !== mine?.id) Object.assign(v, { regionId: d.region_id, district: d.name, mfy: '', address: '', landmark: '' });
  }
  const h = splitHouse(v.address);
  if (s?.street && !h.street) v.address = joinHouse({ street: s.street, house: s.house, flat: h.flat, noHouse: false });
  const dist = districts.find((d) => d.region_id === v.regionId && d.name === v.district);
  if (dist && !v.mfy && s?.places.length) {
    const list = await loadMfys(dist.id).catch(() => [] as string[]);
    const hit = s.places.map((x) => list.filter((m) => mfyMatch(m, x) && mfyMatch(x, m))).find((x) => x.length === 1);
    if (hit) v.mfy = hit[0];
  }
  return v;
}
