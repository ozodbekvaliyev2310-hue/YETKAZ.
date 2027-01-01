import { getLang } from './i18n';

/* Yandex xarita (JavaScript API 2.1): faqat xarita ko'rsatiladi. Manzil qidirish (geocoder) ulanmaydi va chaqirilmaydi */
export interface YMap { destroy(): void; container: { fitToViewport(): void }; geoObjects: { add(o: YPin): void }; setCenter(c: number[], zoom?: number): void; getZoom(): number; events: { add(n: string, f: (e: { get(k: string): number[] }) => void): void } }
export interface YPin { geometry: { getCoordinates(): number[]; setCoordinates(c: number[]): void }; events: { add(n: string, f: () => void): void } }
interface YMaps { ready(ok: () => void, fail?: () => void): void; Map: new (el: HTMLElement, state: object, options?: object) => YMap; Placemark: new (c: number[], props: object, options?: object) => YPin }
declare global { interface Window { ymaps?: YMaps } }

let job: { key: string; p: Promise<YMaps> } | null = null;
/** 15 soniyada yuklanmasa — xato: chaqirgan joy manzilni qo'lda yozishga qoladi */
export function loadYandex(key: string): Promise<YMaps> {
  if (job?.key === key) return job.p;
  const p = new Promise<YMaps>((res, rej) => {
    const t = setTimeout(() => rej(new Error('vaqt')), 15000);
    const ok = () => { const y = window.ymaps; if (!y) { clearTimeout(t); rej(new Error('ymaps')); return; } y.ready(() => { clearTimeout(t); res(y); }, () => { clearTimeout(t); rej(new Error('tayyor emas')); }); };
    const s = document.createElement('script');
    // lotin yozuvida o'qiydiganga xaritadagi nomlar ham lotinda
    s.src = 'https://api-maps.yandex.ru/2.1/?apikey=' + encodeURIComponent(key) + '&lang=' + (getLang() === 'uz' ? 'en_US' : 'ru_RU') + '&load=Map,Placemark,control.ZoomControl';
    s.async = true; s.onload = ok; s.onerror = () => { clearTimeout(t); rej(new Error('yuklanmadi')); };
    document.head.appendChild(s);
  }).catch((e) => { job = null; throw e; });
  job = { key, p };
  return p;
}
