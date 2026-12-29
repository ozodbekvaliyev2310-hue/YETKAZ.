/** Telefon soati noto'g'ri bo'lsa ham "do‘kon ochiq/yopiq" va "Bugun" to'g'ri chiqsin: farq serverdan olinadi */
let off = 0;
export function setServerTime(ms: unknown, asked: number) {
  const n = Number(ms), now = Date.now();
  if (!(n > 1e12) || now - asked > 10_000) return;
  const d = n - Math.round((asked + now) / 2);
  off = Math.abs(d) > 90_000 ? d : 0; // bir yarim daqiqagacha farq — tarmoq kechikishi
}
export const nowMs = () => Date.now() + off;
export const nowDate = () => new Date(nowMs());
