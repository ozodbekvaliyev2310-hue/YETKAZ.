/**
 * O'zbek lotin → kirill (1995 yilgi lotin imlosidan). Lug'at (kir.ts) shu qoida bilan yig'iladi: npm run til:yig
 * Saytda esa faqat tuman, viloyat, mahalla nomi va "12-uy" kabi manzil bo'laklari uchun ishlaydi.
 */

/** Lotin yozuvida qoladi: brend, texnik belgi. Qo'shimcha apostrof bilan: Telegram'da */
const KEEP = ['YETKAZ', 'Telegram', 'Click', 'Payme', 'Uzcard', 'iPhone', 'Android', 'Safari', 'Chrome', 'Google', 'Yandex', 'Instagram', 'QR', 'PNG', 'JPG', 'JPEG', 'SVG', 'CSV', 'Excel', 'GPS', 'SMS', 'PIN', 'PRO', 'Pro', 'VIP', 'Supabase', 'Vercel', 'Capacitor', 'Wi', 'Fi', 'Coca', 'Cola', 'IP', 'ID', 'BotFather', 'Start', 'WEBP', 'WebP'];
/** O'zlashma so'zlar: boshi shunday bo'lsa (qo'shimchasi bilan ham) */
const ROOT: [string, string][] = [['aksiya', 'акция'], ['porsiya', 'порция'], ['portsiya', 'порция'], ['moderatsiya', 'модерация'], ['litsenziya', 'лицензия'], ['komissiya', 'комиссия'], ['pitsa', 'пицца'], ['kuryer', 'курьер'], ['kompyuter', 'компьютер'], ['obyekt', 'объект'], ['olivye', 'оливье'], ['filtr', 'фильтр'], ['albom', 'альбом'], ['hosting', 'хостинг'], ['mayonez', 'майонез'], ['rayon', 'район'], ['seleksiya', 'селекция'], ['payariq', 'пайариқ'], ['iyun', 'июн'], ['iyul', 'июл']];
/** Yumshatish belgisi faqat qo'shimchasiz turganda yoziladi: пароль, лекин паролни; сентябрь, лекин сентябрда */
const SOFT: [string, string][] = [['parol', 'пароль'], ['profil', 'профиль'], ['rol', 'роль'], ['piksel', 'пиксель'], ['yanvar', 'январь'], ['fevral', 'февраль'], ['aprel', 'апрель'], ['iyun', 'июнь'], ['iyul', 'июль'], ['sentabr', 'сентябрь'], ['oktabr', 'октябрь'], ['noyabr', 'ноябрь'], ['dekabr', 'декабрь'], ['sezar', 'цезарь']];
for (const [l, k] of SOFT) if (!ROOT.some((r) => r[0] === l) && l !== 'rol') ROOT.push([l, k.slice(0, -1)]);
/** Aynan shu so'z */
const WORD: Record<string, string> = { ...Object.fromEntries(SOFT), hot: 'хот', ges: 'гэс', email: 'email', dpi: 'dpi', kb: 'кб', mb: 'мб' };
const MONTH = 'yil|yanvar|fevral|mart|aprel|may|iyun|iyul|avgust|sentabr|oktabr|noyabr|dekabr';

const ONE: Record<string, string> = { a: 'а', b: 'б', d: 'д', e: 'е', f: 'ф', g: 'г', h: 'ҳ', i: 'и', j: 'ж', k: 'к', l: 'л', m: 'м', n: 'н', o: 'о', p: 'п', q: 'қ', r: 'р', s: 'с', t: 'т', u: 'у', v: 'в', x: 'х', y: 'й', z: 'з', c: 'с', w: 'в' };
const TWO: Record<string, string> = { sh: 'ш', ch: 'ч', 'o‘': 'ў', 'g‘': 'ғ', ya: 'я', yu: 'ю', yo: 'ё', ye: 'е' };

const plain = (w: string): string => {
  let o = '';
  for (let i = 0; i < w.length; i++) {
    const two = w.slice(i, i + 2);
    if (w.slice(i, i + 5) === 'tsiya') { o += 'ция'; i += 4; continue; } // Konstitutsiya → Конституция
    if (w.slice(i, i + 3) === 'yo‘') { o += 'йў'; i += 2; continue; }
    if (TWO[two]) { o += TWO[two]; i++; continue; }
    if (w[i] === '’') { if (!/[sc]/.test(w[i - 1] || '') || w[i + 1] !== 'h') o += 'ъ'; continue; } // Is’hoq → Исҳоқ
    if (w[i] === 'e' && (i === 0 || /[aeiou]|o‘$/.test(w.slice(Math.max(0, i - 2), i).replace(/^[aeiou](?=[^‘])/, '')))) { o += 'э'; continue; }
    o += ONE[w[i]] ?? w[i];
  }
  return o;
};
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const word = (w: string): string => {
  const abbr = /^([A-Z]{2,})([a-z]+)$/.exec(w); if (abbr) return word(abbr[1]) + plain(abbr[2]); // MFYlar → МФЙлар
  const up = w.length > 1 && w === w.toUpperCase(), first = w[0] !== w[0].toLowerCase(), l = w.toLowerCase();
  let r = WORD[l];
  if (r === undefined) { const h = ROOT.find(([a]) => l.startsWith(a)); r = h ? h[1] + plain('b' + l.slice(h[0].length)).slice(1) : plain(l); }
  return up ? r.toUpperCase() : first ? cap(r) : r;
};
const SKIP = /Uzcard \/ Humo|Add to Home Screen|App Store|Play Market|NEXT_PUBLIC_\w+|\.env(?:\.\w+)?|HH:MM|[A-Z]{3,}\d+|X{3,}|https?:\/\/\S+|[\w.-]+@[\w.-]+|@\w+|(?<![\w‘’])\/[a-z]+(?![\w‘’])|\b[\w-]+\.(?:uz|com|app|me|ru)\b(?:\/\S*)?|\{\d\}|&\w+;/.source;
const TOKEN = new RegExp('(' + SKIP + ')|[A-Za-z‘’]+', 'g');
const KEEPS = new Map(KEEP.map((k) => [k, k]));

export function kirill(s: string): string {
  return s.replace(new RegExp('(\\d|\\})-(?=(' + MONTH + '))', 'g'), '$1 ').replace(/([oOgG])[ʻʼ`']/g, '$1‘').replace(/([A-Za-z])[ʻʼ`'](?=[A-Za-z])/g, '$1’')
    .replace(/([a-fh-np-zA-FH-NP-Z])‘(?=[a-z])/g, '$1’').replace(TOKEN, (t: string, skip: string | undefined) => {
    if (skip !== undefined || !/[A-Za-z]/.test(t)) return t;
    const tail = /[‘’]+$/.exec(t)?.[0] ?? '', w = tail && !/[oOgG]‘$|[Jj]ome’$/.test(t) ? t.slice(0, -tail.length) : t, end = w === t ? '' : tail;
    if (KEEPS.has(w)) return t;
    const k = KEEP.find((x) => x.length > 1 && w.startsWith(x) && /^(’?(ni|ning|ga|da|dan|dagi|gacha|si|i|lar|siz|cha))+$/.test(w.slice(x.length)));
    return (k ? k + '’' + plain('b' + w.slice(k.length).replace(/^’/, '')).slice(1) : word(w)) + end;
  });
}
