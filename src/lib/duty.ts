/** Kuryerning shu telefondagi holati (075): dam olayotganda jiringlamaydi, "ololmayman" degan zakazi ham qayta chalinmaydi */
const REST = 'yetkaz_dam', NO = 'yetkaz_ololmayman';
export const DUTY = 'yetkaz:ish-holati';
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
export const resting = () => get(REST) === '1';
export function setResting(v: boolean) {
  if (resting() === v) return;
  try { if (v) localStorage.setItem(REST, '1'); else localStorage.removeItem(REST); } catch { /* xotira yopiq */ }
  window.dispatchEvent(new Event(DUTY));
}
export function skipped(): number[] { try { const v = JSON.parse(get(NO) || '[]'); return Array.isArray(v) ? v.map(Number) : []; } catch { return []; } }
export function setSkipped(ids: number[]) { try { localStorage.setItem(NO, JSON.stringify(ids.slice(-100))); } catch { /* xotira yopiq */ } window.dispatchEvent(new Event(DUTY)); }
