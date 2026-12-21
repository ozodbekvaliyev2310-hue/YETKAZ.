import type { District } from './types';
import { haversineKm } from './format';

export function nearestDistrict(lat: number, lng: number, districts: District[]): District | null {
  let best: District | null = null, min = Infinity;
  for (const d of districts) {
    const k = haversineKm(lat, lng, d.lat, d.lng);
    if (k < min) { min = k; best = d; }
  }
  return best;
}

let lastCall = 0;

/**
 * OpenStreetMap Nominatim orqali koordinatadan manzil topish.
 * Nominatim qoidasi: sekundiga 1 tadan ko'p so'rov yubormaslik — shu sababli cheklov qo'yilgan.
 */
export async function reverseGeocode(lat: number, lng: number): Promise<string | null> {
  const wait = 1100 - (Date.now() - lastCall);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastCall = Date.now();
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    const res = await fetch(
      `https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1&accept-language=uz`,
      { signal: ctrl.signal, headers: { Accept: 'application/json' } }
    );
    clearTimeout(t);
    if (!res.ok) return null;
    const j = await res.json();
    const a = j.address || {};
    const street = [a.road || a.pedestrian || a.neighbourhood, a.house_number].filter(Boolean).join(' ');
    const area = a.suburb || a.quarter || a.city_district || '';
    const city = a.city || a.town || a.village || '';
    const parts = [street, area, city].filter(Boolean);
    return parts.length ? parts.join(', ') : (j.display_name ? String(j.display_name).split(',').slice(0, 3).join(',') : null);
  } catch {
    return null;
  }
}

export function getGps(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject(new Error('Brauzer GPS ni qo‘llab-quvvatlamaydi'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: Math.round(p.coords.accuracy || 0) }),
      (err) => reject(new Error(err.code === 1 ? 'GPS ruxsati berilmadi. Telefon sozlamasida joylashuvga ruxsat bering yoki tuman va manzilni qo‘lda kiriting.' : 'GPS aniqlanmadi. Ochiq joyda qayta urinib ko‘ring yoki manzilni qo‘lda kiriting.')),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  });
}

/** Har viloyatning markazi — ro'yxatda birinchi turadi */
const CAPITALS: Record<string, string> = {
  karakalpakstan: 'Nukus shahri', andijan: 'Andijon shahri', bukhara: 'Buxoro shahri', jizzakh: 'Jizzax shahri',
  kashkadarya: 'Qarshi shahri', navoi: 'Navoiy shahri', namangan: 'Namangan shahri', samarkand: 'Samarqand shahri',
  surkhandarya: 'Termiz shahri', syrdarya: 'Guliston shahri', tashkent: 'Nurafshon shahri', fergana: 'Farg‘ona shahri',
  khorezm: 'Urganch shahri',
};

/** Tartib: viloyat markazi → boshqa shaharlar → tumanlar (alifbo bo'yicha) */
export function sortDistricts<T extends { region_id: string; name: string }>(list: T[]): T[] {
  const rank = (d: T) => (CAPITALS[d.region_id] === d.name ? 0 : / shahri$/.test(d.name) ? 1 : 2);
  return [...list].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'uz', { numeric: true, sensitivity: 'base' }));
}
