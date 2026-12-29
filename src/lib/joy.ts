/**
 * Turgan joyni aniqlash. Tuman — o'zimizdagi chegara fayli bo'yicha (public/tumanlar.json: Toshkent, Sirdaryo, Jizzax,
 * Surxondaryo — OpenStreetMap, github.com/akbartus/geojson-uzbekistan; qolgani geoBoundaries, CC BY 3.0 IGO, chegarasi bir necha km gacha taxminiy).
 * Ko'cha nomi — OpenStreetMap Nominatim: faqat odam bosganda, sekundiga ko'pi bilan 1 ta so'rov, javob eslab qolinadi
 * (qoidasi: https://operations.osmfoundation.org/policies/nominatim/). Javob bermasa ham hammasi ishlaydi: nuqta va tuman bor, ko'cha qo'lda yoziladi.
 */
import type { District } from './types';
import { lotin } from './search';
import { joinHouse, MIN_LANDMARK, splitHouse } from './address';

type Row = [string, string, number[][], 0 | 1]; // viloyat, tuman, halqalar [lat*1000, lng*1000, ...], 1 — chegarasi aniq (OSM)
let rows: Promise<Row[]> | null = null;
const load = () => (rows ??= fetch('/tumanlar.json').then((r) => { if (!r.ok) throw new Error('chegara'); return r.json() as Promise<Row[]>; }).catch((e) => { rows = null; throw e; }));

function inside(rings: number[][], y: number, x: number): boolean {
  let hit = false;
  for (const r of rings) for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const yi = r[i], xi = r[i + 1], yj = r[j], xj = r[j + 1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Nuqta qaysi tumanda. null — O'zbekistondan tashqarida. sure=false: shu viloyat chegarasi taxminiy (bir necha km), OpenStreetMap javobi ustun */
export async function districtAt(lat: number, lng: number, districts: District[]): Promise<{ d: District; sure: boolean } | null> {
  const y = lat * 1000, x = lng * 1000;
  const hit = (await load()).find((r) => inside(r[2], y, x)); // kichigi oldin: shahar atrofidagi tumandan ustun
  const d = hit && districts.find((v) => v.region_id === hit[0] && v.name === hit[1]);
  return d ? { d, sure: hit[3] === 1 } : null;
}

const plain = (s: string) => lotin(s).toLowerCase().replace(/[‘’'`ʻʼ]/g, '').replace(/\s+/g, ' ').trim();
/** OpenStreetMap aytgan tuman yoki shahar nomini ro'yxatimizdan topadi */
export function districtNamed(s: Street, lat: number, lng: number, districts: District[]): District | null {
  const close = districts.filter((d) => Math.hypot((d.lat - lat) * 111, (d.lng - lng) * 85) < 80);
  for (const n of [...s.cities.map((c) => plain(c).replace(/ shahri$/, '') + ' shahri'), ...s.areas.map(plain)]) {
    const d = close.find((v) => plain(v.name) === n);
    if (d) return d;
  }
  return null;
}

export interface Street { street: string; house: string; places: string[]; cities: string[]; areas: string[] }
const seen = new Map<string, Street | null>();
let last = 0;
const clean = (s?: string) => lotin((s || '').replace(/[ʻʼ`’']/g, '‘')).replace(/\s+/g, ' ').trim();

export async function streetAt(lat: number, lng: number): Promise<Street | null> {
  const key = lat.toFixed(4) + ',' + lng.toFixed(4);
  if (seen.has(key)) return seen.get(key) || null;
  const wait = last + 1100 - Date.now(); last = Math.max(Date.now(), last + 1100);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  const c = new AbortController(), t = setTimeout(() => c.abort(), 5000);
  try {
    const r = await fetch('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&addressdetails=1&accept-language=uz&lat=' + lat.toFixed(5) + '&lon=' + lng.toFixed(5), { signal: c.signal, referrerPolicy: 'strict-origin-when-cross-origin' });
    if (!r.ok) return null;
    const a = ((await r.json()) as { address?: Record<string, string> }).address || {};
    const out = { street: clean(a.road || a.pedestrian || a.residential).slice(0, 120), house: clean(a.house_number).slice(0, 10), places: [a.neighbourhood, a.quarter, a.suburb, a.village, a.hamlet, a.residential].filter(Boolean).map(clean),
      cities: [a.city, a.town].filter(Boolean), areas: [a.city_district, a.county, a.district, a.municipality].filter(Boolean) };
    seen.set(key, out);
    return out;
  } catch { return null; } finally { clearTimeout(t); }
}

export type GeoFail = 'yopiq' | 'topilmadi' | 'yoq';
/** Telefonning o'zi aniqlagan joy. 8 soniya ichida aniqlashib boradi, eng aniq javob olinadi */
export function whereAmI(): Promise<{ lat: number; lng: number; accuracy: number }> {
  return new Promise((res, rej) => {
    if (!('geolocation' in navigator)) { rej('yoq' as GeoFail); return; }
    let best: GeolocationPosition | null = null, id = 0, done = false;
    const end = (why?: GeoFail) => {
      if (done) return;
      done = true; clearTimeout(t); navigator.geolocation.clearWatch(id);
      if (best) res({ lat: best.coords.latitude, lng: best.coords.longitude, accuracy: Math.max(1, Math.round(best.coords.accuracy)) }); else rej(why || 'topilmadi');
    };
    const t = setTimeout(() => end(), 20000);
    let soon = 0;
    id = navigator.geolocation.watchPosition((p) => {
      if (!best || p.coords.accuracy < best.coords.accuracy) best = p;
      if (p.coords.accuracy <= 15) end(); else if (!soon) soon = window.setTimeout(() => end(), 6000);
    }, (e) => { if (e.code === e.PERMISSION_DENIED) end('yopiq'); else if (!best && e.code === e.POSITION_UNAVAILABLE) end('topilmadi'); }, { enableHighAccuracy: true, maximumAge: 0, timeout: 18000 });
  });
}

/** Nuqta tuman markazi emas, odam o'zi belgilagan (bazadagi 056 qoida bilan bir xil) */
export const isPinned = (lat: number, lng: number, d?: Pick<District, 'lat' | 'lng'> | null) => !!d && !(near(lat, d.lat) && near(lng, d.lng)) && !(near(lat, 40.3842) && near(lng, 71.7843));
const near = (a: number, b: number) => Math.abs(a - b) < 0.00001;

/** Kuryer yo'li: aynan nuqtaga. Telefonda Yandex Xarita ilovasi bo'lsa, o'sha ochiladi */
export const routeTo = (lat: number, lng: number) => 'https://yandex.uz/maps/?rtext=~' + lat.toFixed(6) + ',' + lng.toFixed(6) + '&rtt=auto';
/** Xaritada nuqtaning o'zi */
export const pointOn = (lat: number, lng: number) => 'https://yandex.uz/maps/?pt=' + lng.toFixed(6) + ',' + lat.toFixed(6) + '&z=17&l=map';

/** Nuqta belgilangan: yozilmagan joylar o'zi to'ladi, kuryer baribir aniq nuqtaga boradi */
export function fillPinned<T extends { address: string; landmark: string; mfy?: string }>(l: T): T {
  const h = splitHouse(l.address);
  if (h.street.length < 3) h.street = 'Ko‘chasi yozilmagan';
  if (!h.house) h.noHouse = true;
  return { ...l, mfy: (l.mfy || '').trim().length < 2 ? 'Xaritadagi nuqta' : l.mfy, address: joinHouse(h), landmark: h.noHouse && l.landmark.trim().length < MIN_LANDMARK ? [l.landmark.trim(), 'Kuryer xaritadagi nuqtaga boradi'].filter(Boolean).join('. ') : l.landmark };
}
