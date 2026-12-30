/** Zakaz raqami: yetkaz2023. Saytdagi src/lib/format.ts → orderCode bilan bir xil qoida: birini o'zgartirsangiz, ikkinchisini ham */
const CODE_FROM = 100001, CODE_MUL = [3671, 37717, 377173, 3771731, 37717313], CODE_ADD = 1023;
export function orderCode(id: number): number | null {
  let k = id - CODE_FROM;
  if (!Number.isInteger(k) || k < 0) return null;
  for (let t = 0; t < CODE_MUL.length; t++) {
    const size = 9000 * 10 ** t;
    if (k < size) return size / 9 + ((k * CODE_MUL[t] + CODE_ADD) % size);
    k -= size;
  }
  return null;
}
export const no = (id: number) => { const c = orderCode(Number(id)); return c === null ? '#' + id : 'yetkaz' + c; };
