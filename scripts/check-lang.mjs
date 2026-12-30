// Saytdagi har bir o'zbekcha matnning kirillcha va ruschasi bormi? Ishga tushirish: npm run til
import ts from 'typescript'; import fs from 'fs'; import {execSync} from 'child_process';
const R=new URL('../',import.meta.url).pathname;
const files=execSync("find src -name '*.tsx' -o -name '*.ts'",{cwd:R}).toString().trim().split('\n').filter(f=>!/icons-data|photo-credits|-script\.ts|lib\/early|lib\/i18n|lib\/jx|lib\/lang|store-cache/.test(f));
const parse=f=>ts.createSourceFile(f,fs.readFileSync(R+f,'utf8'),ts.ScriptTarget.Latest,true,f.endsWith('x')?ts.ScriptKind.TSX:ts.ScriptKind.TS);
const word=/[A-Za-zА-Яа-я]{2,}/;
// JSX matn bo'shliqlari: React qoidasi
function jsxText(t){const L=t.split(/\r?\n/);let last=0;L.forEach((l,i)=>{if(/[^ \t]/.test(l))last=i});let o='';L.forEach((l,i)=>{let x=l.replace(/\t/g,' ');if(i!==0)x=x.replace(/^ +/,'');if(i!==L.length-1)x=x.replace(/ +$/,'');if(x){if(i!==last)x+=' ';o+=x}});return o.replace(/&nbsp;/g,'\u00a0').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"')}
const NOATTR=/^(className|href|style|id|htmlFor|src|key|type|name|role|rel|target|autoComplete|inputMode|d|viewBox|fill|stroke|transform|pattern|data-.*)$/;
function skipCtx(n){let p=n.parent,c=n;while(p){
  if(ts.isJsxAttribute(p)&&NOATTR.test(p.name.getText())&&p.name.getText()!=='data-l')return true;
  if(ts.isCallExpression(p)&&c!==p.expression){const e=p.expression.getText();if(/\.(select|from|rpc|eq|neq|in|or|order|not|is|querySelector(All)?|getElementById|channel|storage|test|match|split|includes|join|getItem|setItem|addEventListener|createElement|setAttribute|matchMedia|localeCompare|startsWith|endsWith|replace|closest)$|^(encodeURIComponent|readLS|writeLS|writeDraft|takeDraft|clearDraft|readDraft|playTune|fastRpc|RegExp|URL|fetch|import|router\.\w+)$/.test(e))return true}
  if(ts.isTaggedTemplateExpression(p)||ts.isTypeNode(p)||ts.isImportDeclaration(p)||ts.isExportDeclaration(p))return true;
  if(ts.isArrowFunction(p)||ts.isFunctionLike(p)||ts.isBlock(p)||ts.isJsxElement(p))break;c=p;p=p.parent}return false}
const isPlus=n=>ts.isBinaryExpression(n)&&n.operatorToken.kind===ts.SyntaxKind.PlusToken;
const isLit=n=>ts.isStringLiteral(n)||ts.isNoSubstitutionTemplateLiteral(n);
const unp=n=>{while(ts.isParenthesizedExpression(n)&&isPlus(n.expression)&&hasLit(n.expression))n=n.expression;return n};
const hasLit=n=>isLit(n)||ts.isTemplateExpression(n)||(isPlus(n)&&(hasLit(n.left)||hasLit(n.right)));
function flat(n){ // + zanjiri yoki shablon -> [{t}|{e}]
  const ops=[];const go=m=>{if(isPlus(m)&&hasLit(m)){go(m.left);let r=m.right;const u=unp(r);if(u!==r)go(u);else go(r)}else ops.push(m)};go(n);
  const out=[];for(const o of ops){if(isLit(o))out.push({t:o.text});else if(ts.isTemplateExpression(o)){out.push({t:o.head.text});for(const s of o.templateSpans){out.push({e:s.expression});out.push({t:s.literal.text})}}else out.push({e:o})}
  return out.filter(x=>x.e||x.t!=='')}
function visit(f,cb){const src=parse(f);const v=n=>{
  if(ts.isImportDeclaration(n)||ts.isTypeNode(n))return;
  if((ts.isJsxElement(n)||ts.isJsxFragment(n))){
    const ch=n.children.filter(c=>!(ts.isJsxText(c)&&jsxText(c.text)===''));
    if(ch.length>1&&ch.some(c=>ts.isJsxText(c)&&word.test(c.text))){cb('jsx',n,ch,src)}
    else if(ch.length===1&&ts.isJsxText(ch[0])&&word.test(ch[0].text))cb('text',n,jsxText(ch[0].text),src)}
  if((isPlus(n)&&hasLit(n)||ts.isTemplateExpression(n))&&!(n.parent&&ts.isTaggedTemplateExpression(n.parent))){
    const p=flat(n);const lits=p.filter(x=>x.t!==undefined);if(lits.some(x=>word.test(x.t)&&x.t)&&p.some(x=>x.e)){cb('cat',n,p,src,skipCtx(n))}
    else if(!p.some(x=>x.e))cb('lit',n,p.map(x=>x.t).join(''),src,skipCtx(n));
    p.filter(x=>x.e).forEach(x=>v(x.e));return}
  if(isLit(n)&&word.test(n.text))cb('lit',n,n.text,src,skipCtx(n)||ts.isPropertyAssignment(n.parent)&&n.parent.name===n||ts.isElementAccessExpression(n.parent)||ts.isLiteralTypeNode(n.parent)||(ts.isBinaryExpression(n.parent)&&/^[=!]==?$/.test(n.parent.operatorToken.getText()))||ts.isCaseClause(n.parent));
  ts.forEachChild(n,v)};v(src);return src}
const keyOf=p=>{let i=0;return p.map(x=>x.e?`{${i++}}`:x.t).join('')};

const K=new Map(),low=new Map();const add=(k,f)=>{k=k.trim();if(!k||!word.test(k.replace(/\{\d\}/g,'')))return;(K.get(k)||K.set(k,new Set()).get(k)).add(f.split('/').slice(-2).join('/'))};
const BADL=/^(https?:|\/|data:|#|--|\.|@)|[{};]|^[A-Z_0-9]+$|^[a-z]+[A-Z]\w*$|\(display|var\(|^M\d|^[a-z0-9_.:\/-]+$|=eq\.|^[a-z-]+( [a-z0-9-]+)*: |image\/|application\/|,\w+(,\w+)+|\*, |Mozilla|^\w+Error$/;
for(const f of files){visit(f,(k,n,x,src,skip)=>{
  if(k==='text')add(x,f);
  if(k==='lit'){const p=n.parent;if(ts.isCallExpression(p)&&/^(tf|tj)$/.test(p.expression.getText())&&p.arguments[0]===n){add(x,f);return}
   if(skip)return; if(!/[a-zа-я]/.test(x)&&!/^[A-Z]{2,}$/.test(x))return;
   if(BADL.test(x)&&!/[‘’]/.test(x)){return}
   if(/[‘’А-я]/.test(x)||/^[“«"(]?[A-Z0-9]/.test(x.trim())||ts.isJsxAttribute(p)&&/^(title|label|sub|placeholder|alt|aria-label|text|q|unit|hint|ok)$/.test(p.name.getText()))add(x,f);else low.set(x,f)}});
 // JSX aralash ichidagi matnlar tf/tj bilan ketgan; {tj()} chaqiruvi lit sifatida keladi
}

// Atayin tarjima qilinmaydi: brend, texnik so'z, joy nomlari, mijozga chop etiladigan QR kartadagi yozuv
const OK = new Set(['Проверка','300px 0px','1000px 0px','YETKAZGO','store_id=eq.{0}','Skanerlang','Taom tanlang','Eshikkacha','Menyuni ko‘ring','Buyurtma bering','Keyingi zakazni telefon qilmasdan bering','PNG','SVG','Til / Тил / Язык','{0} MFY','Capacitor','QR','Click','Payme','Yangi hayot MFY\nMustaqillik MFY','/ovoz','YETKAZGO qo‘ng‘iroq','Coca-Cola','Safari','@ozodbekvaliyevv','Telegram:','{0} — YETKAZGO','Pro Admin','Super Admin','Asia/Tashkent','Mon','Tue','Wed','Thu','Fri','Sat','Sun','{0}?text=','Ozodbek Valiyev','Notification','Invalid login credentials']);
const read = (l) => JSON.parse(fs.readFileSync(R + 'src/lib/lang/' + l + '.ts', 'utf8').replace(/^[\s\S]*?= \{/, '{').replace(/;\s*export default d;\s*$/, ''));
const ru = read('ru'), kir = read('kir'); let bad = 0;
for (const [k, f] of K) if (!OK.has(k) && !/ shahri$/.test(k) && (!(k in ru) || !(k in kir))) { bad++; console.log('TARJIMASIZ:', k, '<-', [...f].join(', ')); }
const slots = (s) => [...new Set([...s.matchAll(/\{(\d)\}|\[(\d):/g)].map((m) => m[1] ?? m[2]))].sort().join();
for (const k of Object.keys(ru)) if (slots(k) !== slots(ru[k]) || slots(k) !== slots(kir[k] || '')) { bad++; console.log('O‘ZGARUVCHI MOS EMAS:', k); }
for (const k of Object.keys(kir)) if (!(k in ru) && !OK.has(k)) { bad++; console.log('ORTIQCHA (npm run til:yig):', k); }
console.log(bad ? bad + ' ta kamchilik' : 'Hammasi tarjima qilingan: ' + Object.keys(ru).length + ' ta matn, kirill va ruscha');
process.exit(bad ? 1 : 0);
