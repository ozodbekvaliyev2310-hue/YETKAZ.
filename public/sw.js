// YETKAZ — bildirishnoma va o'rnatilgan ilova uchun service worker.
// Sayt keshlanmaydi (har doim yangi versiya ochiladi), faqat "Internet yo'q" sahifasi saqlanadi
const OFF = 'yetkaz-oflayn-1', PAGE = '/oflayn.html';
self.addEventListener('install', (e) => { self.skipWaiting(); e.waitUntil(caches.open(OFF).then((c) => c.addAll([PAGE, '/icon-192.png'])).catch(() => undefined)); });
self.addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== OFF) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('fetch', (e) => {
  const r = e.request, u = new URL(r.url);
  if (r.mode === 'navigate') e.respondWith(fetch(r).catch(async () => (await caches.match(PAGE)) || Response.error()));
  else if (u.origin === self.location.origin && u.pathname === '/icon-192.png') e.respondWith(fetch(r).catch(async () => (await caches.match('/icon-192.png')) || Response.error()));
});

// Serverdan kelgan xabar: sayt yopiq bo'lsa ham telefon ekraniga chiqadi
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (_) { /* */ }
  const tag = m.tag || 'yetkaz';
  e.waitUntil((async () => {
    // takroriy qo'ng'iroq: oldingisi yopiladi, shunda telefon har safar yangidan ovoz chiqaradi
    try { for (const n of await self.registration.getNotifications({ tag })) n.close(); } catch (_) { /* */ }
    await self.registration.showNotification(m.title || 'YETKAZ', {
      body: m.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag, renotify: true, silent: false,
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
