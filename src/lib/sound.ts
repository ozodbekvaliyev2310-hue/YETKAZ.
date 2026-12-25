/**
 * Ovozlar: fayl yuklanmaydi, telefonning o'zi chaladi (internet sekin bo'lsa ham darhol).
 * iPhone va Chrome faqat ekranga bir marta tegilgandan keyin ovoz chiqarishga ruxsat beradi: birinchi tegishda
 * bitta audio ochiladi va keyin hamma signal o'shanda chalinadi. Ungacha kelgan signal navbatda turadi va birinchi tegishda chalinadi.
 */
export type Tune = 'order' | 'ready' | 'ok' | 'soft';
type AC = AudioContext;
/** [boshlanishi (s), nota (Hz), balandligi, davomi] — marimba tovushi */
const SCORE: Record<Tune, [number, number, number, number][]> = {
  // yangi buyurtma: yorqin, ko'tariluvchi, ikki marta
  order: [0, 1.25].flatMap((s): [number, number, number, number][] => [[s, 523.25, 0.55, 1.1], [s, 783.99, 0.75, 0.8], [s + 0.15, 1046.5, 0.8, 0.8], [s + 0.3, 1318.5, 0.85, 0.9], [s + 0.48, 1567.98, 0.95, 1.4]]),
  // kuryerga tayyor buyurtma: boshqacha ohang, chalkashmaydi
  ready: [[0, 880, 0.85, 0.7], [0.16, 1174.66, 0.9, 0.7], [0.42, 880, 0.75, 0.7], [0.58, 1174.66, 0.9, 0.7], [0.76, 1479.98, 0.95, 1.4]],
  ok: [[0, 783.99, 0.55, 0.6], [0.11, 987.77, 0.6, 0.6], [0.22, 1318.5, 0.7, 1.1]],
  soft: [[0, 987.77, 0.5, 0.6], [0.14, 1318.5, 0.55, 1]],
};

let ctx: AC | null = null;
let out: AudioNode | null = null;
let pending: { tune: Tune; at: number } | null = null;
let armed = false, loud = false;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());

export const soundReady = () => ctx?.state === 'running';
export const onSound = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

function session() {
  // Xodimda ovozsiz rejimda ham eshitilsin; mijozda telefonining musiqasi to'xtab qolmasin
  try { const s = (navigator as unknown as { audioSession?: { type: string } }).audioSession; if (s) s.type = loud ? 'playback' : 'ambient'; } catch { /* */ }
}

function open(): AC | null {
  if (ctx && ctx.state !== 'closed') return ctx;
  const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const C = W.AudioContext || W.webkitAudioContext;
  if (!C) return null;
  session();
  const c = new C();
  const vol = c.createGain(); vol.gain.value = 0.5;
  const lim = c.createDynamicsCompressor(); // ustma-ust notalar xirillamasin
  vol.connect(lim); lim.connect(c.destination);
  ctx = c; out = vol;
  c.onstatechange = () => { if (c.state === 'running') flush(); tell(); };
  return c;
}

function ring(tune: Tune) {
  const c = ctx, o = out;
  if (!c || !o) return;
  const t0 = c.currentTime + 0.03;
  for (const [at, hz, v, len] of SCORE[tune]) {
    // asosiy ton + marimbaga xos qisqa yuqori tonlar
    for (const [mul, amp, dur] of [[1, 0.42, len], [2, 0.09, len * 0.6], [4, 0.08, 0.14]] as const) {
      const osc = c.createOscillator(), g = c.createGain(), t = t0 + at;
      osc.type = 'sine'; osc.frequency.value = hz * mul;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(v * amp, t + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      osc.connect(g); g.connect(o);
      osc.start(t); osc.stop(t + dur + 0.02);
    }
  }
}

function flush() {
  const p = pending; pending = null;
  if (p && Date.now() - p.at < 10 * 60000) ring(p.tune);
}

/** Ekranga tegilganda: audioni ochadi (yoki telefon to'xtatib qo'ygan bo'lsa — qayta yoqadi) */
function unlock() {
  try {
    const c = open();
    if (!c || c.state === 'running') return;
    c.resume().then(() => { if (c.state === 'running') { flush(); tell(); } }).catch(() => undefined);
  } catch { /* ovoz yo'q qurilma */ }
}

/** Ovoz kerak bo'ladigan sahifalarda bir marta chaqiriladi. staff — ovozsiz rejimda ham eshitilsin */
export function armSound(staff = false) {
  if (typeof window === 'undefined') return;
  if (staff && !loud) { loud = true; if (ctx) session(); }
  if (armed) return;
  armed = true;
  for (const e of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(e, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && ctx && ctx.state !== 'running') ctx.resume().catch(() => undefined); });
}

export function playTune(tune: Tune) {
  try {
    if (tune === 'order' || tune === 'ready') navigator.vibrate?.([180, 90, 180]);
  } catch { /* */ }
  if (soundReady()) { ring(tune); return; }
  pending = { tune, at: Date.now() };
  if (ctx) ctx.resume().catch(() => undefined);
}
