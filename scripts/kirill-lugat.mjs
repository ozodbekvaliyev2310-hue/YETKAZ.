// ru.ts dagi har bir o'zbekcha matndan kirillcha lug'at (src/lib/lang/kir.ts) yig'adi. Yangi matn ru.ts ga qo'shilgach: npm run til:yig
import ts from 'typescript'; import fs from 'fs';
const D = new URL('../src/lib/lang/', import.meta.url).pathname;
const js = ts.transpileModule(fs.readFileSync(D + 'kirill.ts', 'utf8'), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;
const { kirill } = await import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
const ru = JSON.parse(fs.readFileSync(D + 'ru.ts', 'utf8').replace(/^[\s\S]*?= \{/, '{').replace(/;\s*export default d;\s*$/, ''));
// Qoidaga tushmaydiganlar: hafta kunlari qisqasi, sana (kirillda chiziqchasiz), Telegram ilovasidagi tugma nomlari
const OWN = { Ch: 'Чор', Pa: 'Пай', Ju: 'Жум', Sh: 'Шан', Ya: 'Якш', Du: 'Душ', Se: 'Сеш', 'Fast food': 'Фаст-фуд', '{0}-{1} soat {2}': '{0} {1} соат {2}', '{0}-{1}gacha': '{0} {1} кунигача', '1 porsiya / 0.5 L / 1 dona': '1 порция / 0,5 л / 1 дона', '{0}-{1} {2}, {3}': '{0} {1} {2}, {3}',
  Mute: 'Mute', Sound: 'Sound', Customize: 'Customize', 'Save for Notifications': 'Save for Notifications', 'Pro Admin paneli': 'PRO админ панели', 'Pro Admin': 'PRO админ', Sezar: 'Цезарь' };
// Ruscha saytda ham lotincha qoladigan, lekin kirillda o'giriladigan yozuvlar
const MORE = ['Super Admin', 'Yangi hayot MFY\nMustaqillik MFY'];
const out = Object.fromEntries([...Object.keys(ru), ...MORE].map((k) => [k, OWN[k] ?? kirill(k)]));
fs.writeFileSync(D + 'kir.ts', '// Avtomatik yig‘ilgan: scripts/kirill-lugat.mjs (npm run til:yig). Qo‘lda o‘zgartirilmaydi\nconst d: Record<string, string> = ' + JSON.stringify(out, null, 1) + ';\nexport default d;\n');
console.log('Kirillcha:', Object.keys(out).length, 'ta matn');
