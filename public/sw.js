// YETKAZGO — bildirishnoma va o'rnatilgan ilova uchun service worker.
// Internet umuman bo'lmasa avvalgidek "Internet yo'q" sahifasi chiqadi (aloqa tiklansa o'zi ochiladi).
// 078: kod fayllari (/_next/static, nomi har yangilanishda o'zgaradi) telefonda turadi — ikkinchi kirishda internet kutilmaydi.
// Sahifa har doim tarmoqdan olinadi; tarmoq 1,5 soniyada javob bermasa oxirgi ochilgan nusxasi chiqadi, yangisi orqada saqlanadi.
// Narx, zakaz va boshqa ma'lumot hech qachon saqlanmaydi: u to'g'ridan bazadan keladi.
const FAYL = 'yetkaz-fayl-1', SAHIFA = 'yetkaz-sahifa-1', MAX_FAYL = 160, MAX_SAHIFA = 25;
const OFF = 'yetkaz-oflayn-2';
// Sahifa shu faylning ichida: alohida .html faylni hosting topolmay qolishi mumkin
const PAGE = "<!doctype html><html lang=\"uz\"><head><meta charset=\"utf-8\"><meta name=\"color-scheme\" content=\"only light\"><meta name=\"darkreader-lock\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\"><meta name=\"theme-color\" content=\"#FFFFFF\"><title>YETKAZGO — internet yo‘q<\/title>\n<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,sans-serif;background:#F5F8F6;color:#12241A;text-align:center}main{max-width:340px}img{width:84px;height:84px;border-radius:20px}h1{font-size:22px;margin:18px 0 8px}p{margin:0 0 20px;line-height:1.5;color:#4C5F54}button{width:100%;min-height:52px;border:0;border-radius:14px;background:#119B55;color:#fff;font:700 17px inherit;font-family:inherit}<\/style><\/head>\n<body><main><img src=\"/belgi-192.png\" alt=\"YETKAZGO\"><h1>Internet yo‘q<\/h1><p>Wi-Fi yoki mobil internetni yoqing. Aloqa tiklansa, sahifa o‘zi ochiladi.<\/p><button onclick=\"location.reload()\">Qayta urinish<\/button><\/main>\n<script>addEventListener('online',function(){location.reload()});setInterval(function(){fetch('/belgi.svg?'+Date.now(),{cache:'no-store'}).then(function(r){if(r.ok)location.reload()}).catch(function(){})},7000)<\/script><\/body><\/html>";
const offline = () => new Response(PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(OFF).then((c) => c.addAll(['/belgi-192.png'])).catch(() => undefined)); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (![OFF, FAYL, SAHIFA].includes(k)) await caches.delete(k);
  if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => undefined);
  await self.clients.claim();
})()));
const trim = async (name, max) => { const c = await caches.open(name), l = await c.keys(); for (let i = 0; i < l.length - max; i++) await c.delete(l[i]); };
const save = async (name, key, res, max) => { try { const c = await caches.open(name); await c.delete(key); await c.put(key, res); await trim(name, max); } catch (_) { /* joy yo'q: saqlanmaydi */ } };
const kind = (r, re) => r.ok && !r.redirected && re.test(r.headers.get('content-type') || '');
async function file(e, r) {
  // Buzuq fayl qayta olinayotganda (reload) xotiraga qaralmaydi
  if (r.cache !== 'reload' && r.cache !== 'no-store') { const old = await caches.match(r.url, { cacheName: FAYL }).catch(() => undefined); if (old) return old; }
  const res = await fetch(r);
  if (res.status === 200 && kind(res, /javascript|css|font|image|octet/)) { const copy = res.clone(); e.waitUntil(save(FAYL, r.url, copy, MAX_FAYL)); }
  return res;
}
async function page(e, r, u) {
  const key = u.origin + u.pathname + (u.pathname === '/store/' ? '?slug=' + (u.searchParams.get('slug') || '') : '');
  const net = (async () => {
    const res = (await e.preloadResponse) || (await fetch(r));
    if (res.status === 200 && kind(res, /html/)) await save(SAHIFA, key, res.clone(), MAX_SAHIFA);
    return res;
  })();
  e.waitUntil(net.catch(() => undefined));
  const old = () => caches.match(key, { cacheName: SAHIFA }).catch(() => undefined);
  // "Yangilash" bosilgan: faqat yangisi
  const first = r.cache === 'default' && await Promise.race([net.then(() => 0, () => 0), new Promise((f) => setTimeout(f, 1500, 1))]);
  if (first) { const o = await old(); if (o) return o; }
  try { return await net; } catch (_) { return offline(); }
}
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.mode === 'navigate') { if (r.method === 'GET' && u.origin === self.location.origin) e.respondWith(page(e, r, u)); else e.respondWith(fetch(r).catch(offline)); }
  else if (r.method === 'GET' && u.origin === self.location.origin && u.pathname.startsWith('/_next/static/')) e.respondWith(file(e, r));
  else if (u.origin === self.location.origin && u.pathname === '/belgi-192.png') e.respondWith(fetch(r).catch(async () => (await caches.match('/belgi-192.png')) || Response.error()));
});

// Serverdan kelgan xabar: sayt yopiq bo'lsa ham telefon ekraniga chiqadi
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (_) { /* */ }
  const tag = m.tag || 'yetkaz';
  e.waitUntil((async () => {
    // takroriy qo'ng'iroq: oldingisi yopiladi, shunda telefon har safar yangidan ovoz chiqaradi
    try { for (const n of await self.registration.getNotifications({ tag })) n.close(); } catch (_) { /* */ }
    await self.registration.showNotification(m.title || 'YETKAZGO', {
      body: m.body || '', icon: '/belgi-192.png', badge: '/belgi-xabar.png', tag, renotify: true, silent: false,
      requireInteraction: !!m.urgent, vibrate: m.urgent ? [900, 250, 900, 250, 900, 250, 900, 250, 900] : [200], data: { url: m.url || '/' },
    });
  })());
});

// Bildirishnomani bosganda panel ochiladi (ochiq bo'lsa — o'sha oynaga o'tadi)
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const c of all) {
      if (new URL(c.url).origin === self.location.origin) { await c.focus(); if ('navigate' in c) { try { await c.navigate(url); } catch (_) { /* */ } } return; }
    }
    await self.clients.openWindow(url);
  })());
});
