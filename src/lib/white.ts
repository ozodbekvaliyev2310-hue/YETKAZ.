/**
 * Oq fon (067): mahsulot rasmdan ajratib olinadi va oq fonga o'rtaga qo'yiladi.
 * Hammasi telefonning o'zida bajariladi, rasm hech qayerga yuborilmaydi va pul so'ralmaydi.
 * Model: U²-Net kichik nusxasi (Apache-2.0), yurituvchi: onnxruntime-web (MIT). Fayllar faqat tugma bosilganda yuklanadi (public/oqfon).
 */
const N = 320, DIR = '/oqfon/';
interface Session { inputNames: string[]; outputNames: string[]; run(f: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>> }
interface Ort { env: { wasm: { numThreads: number; wasmPaths: string; proxy: boolean } }; Tensor: new (t: string, d: Float32Array, s: number[]) => unknown; InferenceSession: { create(m: ArrayBuffer, o: unknown): Promise<Session> } }

let ready: Promise<{ ort: Ort; s: Session }> | null = null;
function engine() {
  ready ??= (async () => {
    const w = window as unknown as { ort?: Ort };
    if (!w.ort) await new Promise<void>((ok, no) => { const e = document.createElement('script'); e.src = DIR + 'ort.wasm.min.js'; e.onload = () => ok(); e.onerror = () => { e.remove(); no(new Error('net')); }; document.head.appendChild(e); });
    const ort = w.ort as Ort;
    ort.env.wasm.numThreads = 1; ort.env.wasm.proxy = false; ort.env.wasm.wasmPaths = DIR;
    const r = await fetch(DIR + 'model.bin'); if (!r.ok) throw new Error('net');
    return { ort, s: await ort.InferenceSession.create(await r.arrayBuffer(), { executionProviders: ['wasm'] }) };
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true }); if (!g) throw new Error('Brauzer rasmni qayta ishlay olmadi');
  g.imageSmoothingQuality = 'high';
  return { c, g };
};

/** Asosiy mahsulotdan uzilgan mayda dog'lar o'chiriladi */
function clean(m: Float32Array) {
  const id = new Int32Array(N * N), size = [0], st: number[] = [];
  for (let i = 0; i < m.length; i++) {
    if (id[i] || m[i] < 0.4) continue;
    const k = size.length; let n = 0; st.push(i); id[i] = k;
    while (st.length) {
      const p = st.pop() as number, x = p % N; n++;
      for (const q of [x ? p - 1 : -1, x < N - 1 ? p + 1 : -1, p - N, p + N]) if (q >= 0 && q < m.length && !id[q] && m[q] >= 0.4) { id[q] = k; st.push(q); }
    }
    size.push(n);
  }
  const top = Math.max(...size), near = new Uint8Array(N * N);
  if (top < N * N * 0.01) return false;
  // Qolgan bo'laklar atrofidagi yumshoq chet ham saqlanadi
  for (let i = 0; i < m.length; i++) if (id[i] && size[id[i]] >= top * 0.12) { const x = i % N, y = (i / N) | 0; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < N && Y < N) near[Y * N + X] = 1; } }
  for (let i = 0; i < m.length; i++) if (!near[i]) m[i] = 0;
  return true;
}

/** Rasm → oq fonli kvadrat rasm (JPEG). Mahsulot topilmasa yoki internet uzilsa tushunarli xato beradi */
export async function whiteBack(img: HTMLImageElement): Promise<Blob> {
  let e: Awaited<ReturnType<typeof engine>>;
  try { e = await engine(); } catch { throw new Error('Oq fon yuklanmadi. Internetni tekshirib, qayta bosing'); }
  const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), W = Math.round(img.naturalWidth * k), H = Math.round(img.naturalHeight * k);
  const small = canvas(N, N); small.g.drawImage(img, 0, 0, N, N);
  const px = small.g.getImageData(0, 0, N, N).data, t = new Float32Array(3 * N * N);
  let hi = 1; for (let i = 0; i < px.length; i++) if (i % 4 !== 3 && px[i] > hi) hi = px[i];
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225];
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 3; c++) t[c * N * N + i] = (px[i * 4 + c] / hi - mean[c]) / std[c];
  const out = (await e.s.run({ [e.s.inputNames[0]]: new e.ort.Tensor('float32', t, [1, 3, N, N]) }))[e.s.outputNames[0]].data;
  let lo = Infinity, up = -Infinity; for (const v of out) { if (v < lo) lo = v; if (v > up) up = v; }
  const m = new Float32Array(N * N); for (let i = 0; i < m.length; i++) m[i] = (out[i] - lo) / (up - lo || 1);
  if (up < 0.3 || !clean(m)) throw new Error('Mahsulot ajralmadi. Uni bir xil fonda, yaqinroqdan suratga oling');
  let x0 = N, y0 = N, x1 = 0, y1 = 0;
  const mask = small.g.createImageData(N, N);
  for (let i = 0; i < m.length; i++) {
    const a = Math.min(1, Math.max(0, (m[i] - 0.2) / 0.6)); mask.data[i * 4 + 3] = Math.round(a * 255);
    if (a > 0.3) { const x = i % N, y = (i / N) | 0; x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = Math.max(y1, y + 1); }
  }
  small.g.putImageData(mask, 0, 0);
  const cut = canvas(W, H); cut.g.drawImage(img, 0, 0, W, H); cut.g.globalCompositeOperation = 'destination-in'; cut.g.drawImage(small.c, 0, 0, W, H);
  const bx = (x0 / N) * W, by = (y0 / N) * H, bw = ((x1 - x0) / N) * W, bh = ((y1 - y0) / N) * H;
  const S = Math.max(480, Math.min(1600, Math.round(Math.max(bw, bh) * 1.16))), z = S / 1.16 / Math.max(bw, bh);
  const end = canvas(S, S); end.g.fillStyle = '#FFFFFF'; end.g.fillRect(0, 0, S, S);
  end.g.drawImage(cut.c, S / 2 - (bx + bw / 2) * z, S / 2 - (by + bh / 2) * z, W * z, H * z);
  const b = await new Promise<Blob | null>((r) => end.c.toBlob(r, 'image/jpeg', 0.95));
  for (const c of [small.c, cut.c, end.c]) { c.width = 0; c.height = 0; }
  if (!b) throw new Error('Rasmni saqlab bo‘lmadi');
  return b;
}
