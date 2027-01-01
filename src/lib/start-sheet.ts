import { drawMark, drawWord } from './brand';
import { tf } from './i18n';

/** Matn sig'maguncha yozuv biroz kichrayadi (ruscha va uzun nomli do'kon): hech narsa kesilmaydi */
export async function startSheet(...a: [store: { name: string }, link: string, font: string, qr: (c: HTMLCanvasElement, w: number) => Promise<unknown>]): Promise<Blob> {
  for (const k of [1, 0.95, 0.9, 0.85, 0.8]) { const b = await draw(k, ...a); if (b) return b; }
  throw new Error('overflow');
}

/** Do'kon jamoasi uchun 1 betlik boshlash varag'i: A4, 300 dpi. Oq fon — printer bo'yog'i kam ketadi. Parol yozilmaydi */
async function draw(k: number, store: { name: string }, link: string, font: string, qr: (c: HTMLCanvasElement, w: number) => Promise<unknown>): Promise<Blob | null> {
  const PW = 2480, PH = 3508, W = PW / k, H = PH / k, L = 170, R = W - 170;
  const GREEN = '#0B6B3A', INK = '#17211C', SOFT = '#E7F6EE', MUTED = '#4A5A52';
  const c = document.createElement('canvas'); c.width = PW; c.height = PH;
  const x = c.getContext('2d'); if (!x) throw new Error('canvas');
  try { await document.fonts?.ready; } catch { /* shrift kutilmasa ham chiziladi */ }
  x.scale(k, k); x.fillStyle = '#FFFFFF'; x.fillRect(0, 0, W, H); x.textBaseline = 'alphabetic';
  const set = (w: number, s: number, col = INK) => { x.font = `${w} ${s}px ${font}`; x.fillStyle = col; };
  const wrap = (t: string, max: number) => {
    const out: string[] = [];
    for (const w of t.split(/\s+/)) { const last = out[out.length - 1]; if (last !== undefined && x.measureText(last + ' ' + w).width <= max) out[out.length - 1] = last + ' ' + w; else out.push(w); }
    return out;
  };
  const box = (l: number, t: number, w: number, h: number, r: number) => { x.beginPath(); x.moveTo(l + r, t); x.arcTo(l + w, t, l + w, t + h, r); x.arcTo(l + w, t + h, l, t + h, r); x.arcTo(l, t + h, l, t, r); x.arcTo(l, t, l + w, t, r); x.closePath(); };

  // Tepa: sarlavha, do'kon nomi, QR
  const Q = 480, qx = R - Q, qy = 150;
  drawMark(x, L, 88, 92); drawWord(x, L + 114, 104, 72);
  set(800, 112); x.fillText(tf('Boshlash varag‘i'), L, 320);
  let size = 78; set(700, size, GREEN);
  while (size > 44 && wrap(store.name, qx - L - 80).length > 2) { size -= 4; set(700, size, GREEN); }
  let y = 320 + size * 1.45;
  for (const ln of wrap(store.name, qx - L - 80).slice(0, 3)) { x.fillText(ln, L, y); y += size * 1.15; }
  const q = document.createElement('canvas'); await qr(q, Q); x.drawImage(q, qx, qy, Q, Q);
  set(600, 34, MUTED); x.textAlign = 'center'; x.fillText(tf('Do‘kon sahifasi'), qx + Q / 2, qy + Q + 48); x.textAlign = 'left';

  // Kirish
  y = 760; x.fillStyle = SOFT; box(L, y, R - L, 250, 36); x.fill();
  set(800, 52, GREEN); x.fillText(tf('Panelga kirish'), L + 50, y + 84);
  set(500, 42); let ty = y + 150;
  for (const ln of wrap(tf('QR ni skanerlang → sahifadagi “Panel” tugmasi → kimligingiz → o‘z raqamingiz va parolingiz. Parolni do‘kon egasi beradi, varaqqa yozmang.'), R - L - 100)) { x.fillText(ln, L + 50, ty); ty += 58; }

  // Uchta panel: sotuvchi va kuryer yonma-yon, egasi pastda enli
  const parts: [string, string[]][] = [
    [tf('Sotuvchi'), [tf('Mahsulotni birma-bir joylang: rasm, nom, joyi, narx'), tf('Panel ochiq tursin: zakaz kelsa 10 soniya ovoz chaladi'), tf('Zakazni ko‘rib tayyorlang: uni kuryer qabul qiladi'), tf('Mahsulot tugasa, “Tugadi” deb belgilang')]],
    [tf('Kuryer'), [tf('Yangi mijozga avval qo‘ng‘iroq qiling, keyin “Qabul qilish”ni bosing'), tf('Manzil va telefon shu yerda chiqadi'), tf('Olganda “Oldim — yo‘ldaman”, topshirganda “Yetkazildi”ni bosing'), tf('Naqd pulni mijozdan oling')]],
    [tf('Egasi'), [tf('Ish vaqti va yetkazish narxini to‘g‘ri qo‘ying'), tf('QR kodlarni eshik, kassa va stollarga qo‘ying'), tf('Har zakazga 1 ta vizitka soling'), tf('Ishchi ketsa, “Jamoa”dan darhol o‘chiring'), tf('Kunlik tushumni kuzating'), tf('Pul tushadigan kartani kiriting')]],
  ];
  const cw = (R - L - 60) / 2, rows = [0, 0];
  const height = (list: string[], cw: number) => { set(500, 40); return 130 + list.reduce((n, t) => n + wrap(t, cw - 150).length * 54 + 22, 0) + 30; };
  rows[0] = Math.max(height(parts[0][1], cw), height(parts[1][1], cw)); rows[1] = height(parts[2][1], R - L);
  const top = 1070;
  parts.forEach(([title, list], i) => {
    const cwi = i > 1 ? R - L : cw, l = L + (i % 2) * (cw + 60), t = top + (i > 1 ? rows[0] + 50 : 0);
    x.strokeStyle = '#BFD9CB'; x.lineWidth = 5; box(l, t, cwi, rows[i > 1 ? 1 : 0], 36); x.stroke();
    set(800, 56, GREEN); x.fillText(title, l + 50, t + 88);
    let ly = t + 168;
    list.forEach((line, n) => {
      set(800, 40, GREEN); x.fillText(String(n + 1), l + 50, ly); set(500, 40);
      for (const ln of wrap(line, cwi - 150)) { x.fillText(ln, l + 100, ly); ly += 54; }
      ly += 22;
    });
  });

  // Har kuni ochishdan oldin
  y = top + rows[0] + rows[1] + 50 + 110; set(800, 56, GREEN); x.fillText(tf('Har kuni ochishdan oldin'), L, y); y += 40;
  const daily = [tf('Telefon ovozi baland, zaryadi bor'), tf('Internet ishlayapti'), tf('Sotuvchi va kuryer paneli ochiq, ovozi eshitib ko‘rildi'), tf('Telegram ulangan: sayt yopiq bo‘lsa ham xabar keladi'), tf('Bugun yo‘q mahsulotlar “Tugadi” qilingan'), tf('Kuryer ishda, telefoni yoniq')];
  let hy = y; const col = [y, y];
  daily.forEach((t, i) => {
    const k = i % 2, l = L + k * (cw + 60); hy = col[k];
    x.strokeStyle = INK; x.lineWidth = 5; box(l, hy + 14, 50, 50, 8); x.stroke();
    set(500, 40); let ly = hy + 54; for (const ln of wrap(t, cw - 90)) { x.fillText(ln, l + 80, ly); ly += 52; }
    col[k] = ly + 14;
  });

  // Muammo bo'lsa
  y = Math.max(...col) + 40; set(800, 56, GREEN); x.fillText(tf('Muammo bo‘lsa'), L, y); y += 72;
  for (const [a, b] of [[tf('Ovoz chiqmayapti'), tf('telefon ovozini ko‘taring, ekranga bir marta bosing')], [tf('Sahifa ochilmayapti'), tf('internetni tekshiring, sahifani yangilang')], [tf('Vaqtincha yopilasiz'), tf('Sotuvchi panelida “Vaqtincha yopish”ni bosing')]] as const) {
    set(700, 40); const w = x.measureText(a + ' — ').width; x.fillText(a + ' — ', L, y); set(500, 40);
    const ls = wrap(b, R - L - w); ls.forEach((ln, i) => x.fillText(ln, L + w, y + i * 52)); y += ls.length * 52 + 16;
  }
  if (y > H - 130) { c.width = 0; return null; }
  set(500, 32, MUTED); x.fillText(link, L, H - 90);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('png'))), 'image/png'));
}
