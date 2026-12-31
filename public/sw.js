// YETKAZGO — bildirishnoma va o'rnatilgan ilova uchun service worker.
// Sayt keshlanmaydi (har doim yangi versiya ochiladi), faqat "Internet yo'q" sahifasi saqlanadi
const OFF = 'yetkaz-oflayn-2';
// Sahifa shu faylning ichida: alohida .html faylni hosting topolmay qolishi mumkin
const PAGE = "<!doctype html><html lang=\"uz\"><head><meta charset=\"utf-8\"><meta name=\"color-scheme\" content=\"only light\"><meta name=\"darkreader-lock\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1,viewport-fit=cover\"><meta name=\"theme-color\" content=\"#FFFFFF\"><title>YETKAZGO — internet yo‘q<\/title>\n<style>*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;font-family:-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,sans-serif;background:#F5F8F6;color:#12241A;text-align:center}main{max-width:340px}img{width:84px;height:84px;border-radius:20px}h1{font-size:22px;margin:18px 0 8px}p{margin:0 0 20px;line-height:1.5;color:#4C5F54}button{width:100%;min-height:52px;border:0;border-radius:14px;background:#119B55;color:#fff;font:700 17px inherit;font-family:inherit}<\/style><\/head>\n<body><main><img src=\"/belgi-192.png\" alt=\"YETKAZGO\"><h1>Internet yo‘q<\/h1><p>Wi-Fi yoki mobil internetni yoqing. Aloqa tiklansa, sahifa o‘zi ochiladi.<\/p><button onclick=\"location.reload()\">Qayta urinish<\/button><\/main>\n<script>addEventListener('online',function(){location.reload()});setInterval(function(){fetch('/belgi.svg?'+Date.now(),{cache:'no-store'}).then(function(r){if(r.ok)location.reload()}).catch(function(){})},7000)<\/script><\/body><\/html>";
const offline = () => new Response(PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(OFF).then((c) => c.addAll(['/belgi-192.png'])).catch(() => undefined)); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== OFF) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.mode === 'navigate') e.respondWith(fetch(r).catch(offline));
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
