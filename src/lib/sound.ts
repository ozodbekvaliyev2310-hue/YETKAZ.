/**
 * Ovozlar: fayl yuklanmaydi, telefonning o'zi chaladi (internet sekin bo'lsa ham darhol).
 * iPhone va Chrome faqat ekranga bir marta tegilgandan keyin ovoz chiqarishga ruxsat beradi: birinchi tegishda
 * bitta audio ochiladi va keyin hamma signal o'shanda chalinadi. Ungacha kelgan signal navbatda turadi va birinchi tegishda chalinadi.
 */
import { report } from './report';

export type Tune = 'order' | 'ready' | 'ok' | 'soft' | 'welcome';
type AC = AudioContext;
/** [boshlanishi (s), nota (Hz), balandligi, davomi] — marimba tovushi */
const SCORE: Record<Tune, [number, number, number, number][]> = {
  // yangi buyurtma: yumshoq kuy, 10 soniya (egasi tanlagan "A", 31.12.2026)
  order: [0, 2, 4, 6, 8].flatMap((s): [number, number, number, number][] => [[s, 784, 0.9, 0.7], [s + 0.16, 987.8, 0.9, 0.7], [s + 0.32, 1174.7, 0.95, 0.7], [s + 0.48, 1568, 1, 1.1], [s + 0.84, 1174.7, 0.9, 0.7], [s + 1, 1568, 1, 1]]),
  // kuryerga tayyor buyurtma: boshqacha ohang, chalkashmaydi
  ready: [0, 2, 4, 6, 8].flatMap((s): [number, number, number, number][] => [[s, 1568, 0.95, 0.7], [s + 0.2, 1174.7, 0.95, 0.7], [s + 0.4, 1318.5, 1, 1], [s + 0.9, 1568, 0.95, 0.7], [s + 1.1, 1318.5, 1, 0.9]]),
  // saytga kirganda: iliq, sekin ochiladigan akkord (Do-major 9)
  welcome: [[0, 261.63, 0.5, 2.6], [0, 392, 0.35, 2.4], [0.1, 523.25, 0.55, 2], [0.24, 659.25, 0.55, 2], [0.38, 783.99, 0.6, 2], [0.54, 987.77, 0.55, 2], [0.74, 1174.66, 0.6, 2.4], [1, 1567.98, 0.4, 2.4]],
  ok: [[0, 783.99, 0.55, 0.6], [0.11, 987.77, 0.6, 0.6], [0.22, 1318.5, 0.7, 1.1]],
  soft: [[0, 987.77, 0.5, 0.6], [0.14, 1318.5, 0.55, 1]],
};

/** Qo'ng'iroq tovushi: [necha barobar yuqori, kuchi, davomi]. Yumshoq, lekin telefon karnayida aniq eshitiladi */
const BELL: [number, number, number][] = [[1, 0.75, 1], [2, 0.28, 0.6], [4, 0.2, 0.25]];

let ctx: AC | null = null;
let out: AudioNode | null = null;
let horn: AudioNode | null = null; // qo'ng'iroq yo'li: baland, aks-sadosiz
let ringing: OscillatorNode[] = [];
type Wait = { tune: Tune; at: number } | null;
let pending: Wait = null;
let armed = false, loud = false;
const subs = new Set<() => void>();
const tell = () => subs.forEach((f) => f());

/**
 * iPhone (057): ovoz <audio> orqali chalinadi. Google, Instagram, Telegram ichidagi brauzerda va yon tugma "ovozsiz"da Web Audio jim qoladi, <audio> esa chaladi.
 * Ohang telefonning o'zida yasaladi (internet sarflanmaydi). Birinchi tegishda shu tegishning o'zida chalinadi. Ishlamasa — eski yo'l.
 */
let tag: HTMLAudioElement | null = null;
let tagOk = false, tagTune = '';
const wavs: Record<string, string> = {};
let inline = false; // ba'zi ilova ichidagi brauzer blob: faylni chalmaydi — ovoz matn (data:) qilib beriladi
const isIos = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function wav(tune: Tune | 'jim', short = false): string {
  const key = tune + (short ? '-q' : '') + (inline ? '-d' : '');
  if (wavs[key]) return wavs[key];
  const rate = 22050, notes = tune === 'jim' ? [] : SCORE[tune].filter((n) => !short || n[0] <= 2.4), bell = tune === 'order' || tune === 'ready';
  const n = Math.ceil(rate * (Math.max(1, ...notes.map((x) => x[0] + x[3])) + 0.05)), mix = new Float32Array(n);
  for (const [at, hz, v, len] of notes) for (const [mul, amp, dur] of bell ? BELL.map(([m, a, d]) => [m, a, len * d]) : [[1, 0.42, len], [2, 0.09, len * 0.6], [4, 0.08, 0.14]]) {
    const a = Math.floor(at * rate), m = Math.floor(dur * rate), w = (2 * Math.PI * hz * mul) / rate, fall = Math.log(bell ? 0.002 : 0.001);
    for (let i = 0; i < m && a + i < n; i++) mix[a + i] += Math.sin(w * i) * v * amp * Math.min(1, i / 90) * Math.exp((fall * i) / m) * Math.min(1, (m - i) / 400);
  }
  const b = new DataView(new ArrayBuffer(44 + n * 2));
  const put = (at: number, t: string) => { for (let i = 0; i < t.length; i++) b.setUint8(at + i, t.charCodeAt(i)); };
  put(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); put(8, 'WAVE'); put(12, 'fmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); put(36, 'data'); b.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, Math.round(32000 * (bell ? Math.tanh(mix[i] * 1.35) : Math.max(-1, Math.min(1, mix[i] * 0.95)))), true);
  if (inline) {
    const u = new Uint8Array(b.buffer); let t = '';
    for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode(...u.subarray(i, i + 8192));
    return (wavs[key] = 'data:audio/wav;base64,' + btoa(t));
  }
  return (wavs[key] = URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' })));
}
function tagPlay(tune: Tune | 'jim', short = false): Promise<void> {
  if (!tag) {
    tag = new Audio(); tag.setAttribute('playsinline', ''); tag.preload = 'auto';
    // xodimda ohang tugagach jim fayl aylanib turadi: iPhone sahifani "ovoz chalyapti" deb uxlatmaydi
    tag.onended = () => { tagTune = ''; if (loud && tagOk) tagPlay('jim').catch(() => undefined); };
  }
  session(); tagTune = tune; tag.loop = tune === 'jim' && loud; tag.src = wav(tune, short);
  return tag.play();
}
/** Brauzer shu damda ovozga ruxsat beradimi. Surish (scroll) ham "touchend" beradi, lekin ruxsat bermaydi */
const mayPlay = () => (navigator as unknown as { userActivation?: { isActive: boolean } }).userActivation?.isActive !== false;
/**
 * 063: ovoz yo'li. Telefon "chalyapti" deb aytib, aslida jim turishi mumkin — buni faqat odam biladi. Tekshiruvda eshitilgan yo'l shu telefonda eslab qolinadi.
 * tag — <audio> fayl, data — <audio> ichki matn, web — Web Audio
 */
export type Road = 'tag' | 'data' | 'web';
const ROAD_KEY = 'yetkaz_ovoz_yoli';
let road: Road | '' = '';
export const soundRoads = (): Road[] => { const all: Road[] = isIos() ? ['tag', 'web', 'data'] : ['web', 'tag', 'data']; return road ? [road, ...all.filter((r) => r !== road)] : all; };
const viaTag = () => (road ? road !== 'web' : isIos());
export function saveRoad(r: Road) { road = r; inline = r === 'data'; try { localStorage.setItem(ROAD_KEY, r); } catch { /* */ } }
const readRoad = () => { try { const r = localStorage.getItem(ROAD_KEY); if (r === 'tag' || r === 'data' || r === 'web') { road = r; if (r === 'data') inline = true; } } catch { /* */ } };
const nap = (ms: number) => new Promise<void>((z) => setTimeout(z, ms));
/** Tugma bosilgan zahoti shu yo'lda qo'ng'iroqni chaladi va ovoz vaqti yurayotganini tekshiradi */
export async function tryRoad(tune: Tune, r: Road): Promise<{ ok: boolean; why: string }> {
  armSound(); stopTune();
  pending = null; held = null; tagBusy = 0; tagFail = 0; lastErr = ''; road = r; inline = r === 'data';
  try {
    if (r === 'web') {
      tag?.pause(); tagTune = ''; tagOk = false;
      const c = open(); if (!c) return { ok: false, why: 'no-webaudio' };
      oldPhone(); session(12);
      if (c.state !== 'running') await Promise.race([c.resume(), nap(1500)]);
      if (c.state !== 'running') return { ok: false, why: c.state };
      const at = c.currentTime; ring(tune); tell(); await nap(700);
      return { ok: c.currentTime > at, why: c.state };
    }
    tagOk = false;
    const go = await Promise.race([tagPlay(tune).then(() => ''), nap(2500).then(() => 'kutildi')]);
    if (go) return { ok: false, why: go };
    const at = tag?.currentTime || 0; tagOk = true; tell(); await nap(700);
    if (tagTune !== tune) return { ok: true, why: 'stopped' };
    const ok = !!tag && !tag.paused && tag.currentTime > at;
    if (!ok) { tagOk = false; tell(); }
    return { ok, why: ok ? 'yurdi' : 'jim qoldi' };
  } catch (e) { tagOk = false; tell(); return { ok: false, why: errName(e) || String(e).slice(0, 60) }; }
}
const errName = (e: unknown) => (e as { name?: string } | null)?.name || '';
let tagBusy = 0, tagFail = 0; // tagBusy — urinish boshlangan vaqt; osilib qolsa keyingi bosishda qaytadan ochiladi
/** Ekranga bosilgan paytda: kutib turgan ohang shu bosishning o'zida chalinadi */
function tagOpen() {
  if (tagOk || !mayPlay() || (tagBusy && Date.now() - tagBusy < 1200)) return;
  const p = pending && (pending.tune === 'welcome' || Date.now() - pending.at < 10 * 60000) ? pending : tagBusy ? held : null;
  const my = Date.now();
  pending = null; held = p; tagBusy = my;
  tagPlay(p ? p.tune : 'jim').then(() => {
    if (tagBusy !== my) return;
    tagOk = true; tagBusy = 0; tagFail = 0; held = null; tell(); if (pending) flush();
    // "chalyapti" deydi-yu, vaqti yurmaydi: keyingi bosishda boshqa yo'l bilan ochiladi
    const at = tag?.currentTime || 0;
    setTimeout(() => { if (tag && tagOk && !tag.paused && !document.hidden && (tag.currentTime || 0) === 0 && at === 0) { tagOk = false; broken('jim qoldi'); pending = pending || p; tell(); } }, 1500);
  }).catch((e) => {
    if (tagBusy !== my) return;
    tagBusy = 0; held = null; pending = pending || p;
    const n = errName(e); lastErr = n;
    if (n === 'NotAllowedError' || n === 'AbortError') return; // ruxsat bo'lmagan: keyingi bosishda yana urinadi, xato hisoblanmaydi
    broken(n + ' ' + ((e as { message?: string })?.message || ''));
    if (inline && tagFail === 1) tagOpen(); else if (ctx?.state === 'running') flush();
  });
}
let held: Wait = null;
/** Brauzer bu yo'lni ochmadi: fayl boshqacha beriladi; bo'lmasa eski yo'l (Web Audio). Sababi xatolar jurnaliga yoziladi */
function broken(why: string) {
  lastErr = why;
  tagFail++; inline = true;
  if (tagFail === 3) report('ovoz chiqmadi', why);
}

/** Sinov tugmasi uchun: ovoz haqiqatan chalinyaptimi, bo'lmasa sababi */
let lastErr = '';
export const soundProof = (): { ok: boolean; why: string } => ({ ok: tagOk ? !!tag && !tag.paused && tag.currentTime > 0 : ctx?.state === 'running', why: lastErr || (tagOk ? 'jim' : ctx?.state || 'ochilmadi') });
export const soundReady = () => tagOk || ctx?.state === 'running';
export const onSound = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

type Session = { type: string };
const phoneSession = () => (navigator as unknown as { audioSession?: Session }).audioSession;
let calm: ReturnType<typeof setTimeout> | undefined;
let hum: HTMLAudioElement | null = null; // eski iPhone: jim fayl chalinib tursa, ovoz "musiqa" hisoblanadi

/**
 * iPhone yon tugmasi "ovozsiz"da bo'lsa oddiy sayt ovozi butunlay o'chadi (046 gacha mijoz va egasi shuning uchun eshitmagan).
 * 'playback' — musiqa va video kabi: ovozsiz rejimda ham chalinadi. Ohang tugagach mijozda bo'shatiladi, xodimda doim turadi.
 */
function session(seconds = 0) {
  try {
    const s = phoneSession();
    if (s) { if (s.type !== 'playback') s.type = 'playback'; } else hum?.play().catch(() => undefined);
    clearTimeout(calm);
    if (!loud && seconds) calm = setTimeout(() => { try { if (loud) return; if (s) s.type = 'ambient'; else hum?.pause(); } catch { /* */ } }, seconds * 1000 + 400);
  } catch { /* */ }
}

/** audioSession yo'q eski iPhone (iOS 16.3 va oldingi) uchun yarim soniyalik jim WAV; faqat tegish paytida yaratiladi */
function oldPhone() {
  if (hum || phoneSession() || !(/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))) return;
  const n = 4000, b = new DataView(new ArrayBuffer(44 + n));
  const put = (at: number, t: string) => { for (let i = 0; i < t.length; i++) b.setUint8(at + i, t.charCodeAt(i)); };
  put(0, 'RIFF'); b.setUint32(4, 36 + n, true); put(8, 'WAVE'); put(12, 'fmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true);
  b.setUint32(24, 8000, true); b.setUint32(28, 8000, true); b.setUint16(32, 1, true); b.setUint16(34, 8, true); put(36, 'data'); b.setUint32(40, n, true);
  for (let i = 0; i < n; i++) b.setUint8(44 + i, 128);
  hum = new Audio(URL.createObjectURL(new Blob([b.buffer], { type: 'audio/wav' })));
  hum.loop = true; hum.setAttribute('playsinline', '');
}

function open(): AC | null {
  if (ctx && ctx.state !== 'closed') return ctx;
  const W = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const C = W.AudioContext || W.webkitAudioContext;
  if (!C) return null;
  session();
  const c = new C();
  const vol = c.createGain(); vol.gain.value = 0.85;
  const lim = c.createDynamicsCompressor(); // ustma-ust notalar xirillamasin
  vol.connect(lim); lim.connect(c.destination);
  // yengil aks-sado: ohang quruq emas, xonada chalingandek eshitiladi
  const echo = c.createDelay(0.5), back = c.createGain(), soft = c.createBiquadFilter();
  echo.delayTime.value = 0.19; back.gain.value = 0.28; soft.type = 'lowpass'; soft.frequency.value = 2200;
  vol.connect(echo); echo.connect(soft); soft.connect(back); back.connect(echo); back.connect(lim);
  // Qo'ng'iroq: tovush to'yintiriladi va chegaraga taqaladi — telefon karnayidan eng baland chiqadi
  const drive = c.createGain(), sat = c.createWaveShaper(), top = c.createGain();
  const curve = new Float32Array(1025); for (let i = 0; i < 1025; i++) curve[i] = Math.tanh(((i - 512) / 512) * 3);
  drive.gain.value = 0.55; sat.curve = curve; top.gain.value = 0.98;
  drive.connect(sat); sat.connect(top); top.connect(c.destination);
  ctx = c; out = vol; horn = drive;
  c.onstatechange = () => { if (c !== ctx) return; if (c.state === 'running') flush(); tell(); };
  return c;
}

/** Buyurtma qabul qilindi yoki ko'rildi — qo'ng'iroq darhol to'xtaydi */
export function stopTune() {
  if (pending && (pending.tune === 'order' || pending.tune === 'ready')) pending = null;
  try { navigator.vibrate?.(0); } catch { /* */ }
  if (tag && (tagTune === 'order' || tagTune === 'ready')) { tag.pause(); tagTune = ''; if (loud && tagOk) tagPlay('jim').catch(() => undefined); }
  for (const r of ringing) { try { r.stop(); } catch { /* tugagan */ } }
  ringing = [];
}

function ring(tune: Tune, short = false) {
  if (tagOk) {
    tagPlay(tune, short).catch((e) => { if (errName(e) === 'AbortError') return; tagOk = false; // boshqa ohang boshlandi yoki to'xtatildi — xato emas
      if (ctx?.state === 'running') ring(tune, short); else { pending = { tune, at: Date.now() }; tell(); } });
    return;
  }
  const c = ctx, o = out, h = horn;
  if (!c || !o || !h) return;
  session(Math.max(...SCORE[tune].map((n) => n[0] + n[3])));
  if (tune === 'order' || tune === 'ready') {
    stopTune();
    const t0 = c.currentTime + 0.03;
    for (const [at, hz, v, len] of SCORE[tune]) {
      if (short && at > 2.4) break;
      for (const [mul, amp0, dur] of BELL) {
        const amp = amp0 * 0.82, osc = c.createOscillator(), g = c.createGain(), t = t0 + at;
        osc.type = 'sine'; osc.frequency.value = hz * mul;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(v * amp, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.001, t + len * dur);
        osc.connect(g); g.connect(h);
        osc.start(t); osc.stop(t + len * dur + 0.02);
        ringing.push(osc);
      }
    }
    return;
  }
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
  if (tagBusy) return;
  const p = pending; pending = null;
  if (!p) return;
  if (p.tune === 'welcome' || Date.now() - p.at < 10 * 60000) ring(p.tune);
}

const BACK_AFTER = 5 * 60000;
let greets = false;
/**
 * Saytga HAR kirganda kutib olish ohangi. Brauzer qoidasi: sahifa ochilgach ekranga birinchi tegishda eshitiladi.
 * Boshqa ilovaga o'tib 5 daqiqadan keyin qaytsa ham "yangi kirish". Panelda ishlayotgan xodimga qaytganda chalinmaydi: zakaz ovozi bilan adashmasin.
 */
export function welcome(on: () => boolean) {
  if (greets) return;
  greets = true;
  armSound();
  if (on() && !pending) pending = { tune: 'welcome', at: Date.now() };
  // Sahifa yuklanib ulgurmasdan tegib qo'ygan bo'lsa ham o'sha tegish hisob
  if ((navigator as unknown as { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive) unlock();
  let left = 0;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { left = Date.now(); return; }
    if (!left || Date.now() - left < BACK_AFTER || loud || pending || !on()) return;
    left = 0;
    pending = { tune: 'welcome', at: Date.now() };
    if (soundReady()) flush(); // bo'lmasa — birinchi tegishda
  });
}

/** Ekranga tegilganda: audioni ochadi (yoki telefon to'xtatib qo'ygan bo'lsa — qayta yoqadi) */
function unlock() {
  try {
    if (viaTag() && tagFail < 8) { tagOpen(); return; } // ikki ovoz birga ochilmaydi: eski iPhone bittasini o'chirib qo'yadi
    oldPhone();
    const c = open();
    if (!c) return;
    if (c.state === 'running') { alive(c); return; }
    session(3);
    c.resume().then(() => { if (c.state === 'running') { flush(); tell(); } }).catch(() => undefined);
  } catch { /* ovoz yo'q qurilma */ }
}

/**
 * iPhone qulflanib yoki qo'ng'iroqdan keyin ochilganda audio "ishlayapti" deydi-yu, vaqti yurmaydi va ovoz chiqmaydi.
 * Shunday bo'lsa eskisi yopiladi: keyingi tegishda yangisi ochiladi, chalinmay qolgan zakaz ovozi navbatga qo'yiladi.
 */
let probe = 0;
function alive(c: AC) {
  if (Date.now() - probe < 2000) return;
  probe = Date.now();
  const t = c.currentTime;
  setTimeout(() => {
    if (c !== ctx || c.state !== 'running' || document.hidden || c.currentTime > t) return;
    const lost = ringing.length > 0;
    stopTune(); ctx = null; out = null; horn = null;
    c.close().catch(() => undefined);
    if (lost && !pending) pending = { tune: 'order', at: Date.now() };
    tell();
  }, 600);
}

/** Ovoz kerak bo'ladigan sahifalarda bir marta chaqiriladi. staff — ovozsiz rejimda ham eshitilsin */
export function armSound(staff = false) {
  if (typeof window === 'undefined') return;
  if (!armed) readRoad();
  if (staff && !loud) { loud = true; if (ctx) session(); }
  if (armed) return;
  armed = true;
  for (const e of ['pointerup', 'touchend', 'click', 'keydown']) window.addEventListener(e, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => { if (document.hidden || !ctx || tagOk) return; if (ctx.state !== 'running') ctx.resume().catch(() => undefined); else { probe = 0; alive(ctx); } });
}

/** short — tugmadagi namuna (2 soniya); qo'ng'iroqning o'zi 10 soniya */
export function playTune(tune: Tune, short = false) {
  try {
    if (tune === 'order' || tune === 'ready') navigator.vibrate?.(short ? [300, 100, 300] : [900, 250, 900, 250, 900, 250, 900, 250, 900, 250, 900]);
  } catch { /* */ }
  if (soundReady()) { ring(tune, short); return; }
  pending = { tune, at: Date.now() };
  if (ctx) ctx.resume().catch(() => undefined);
}
