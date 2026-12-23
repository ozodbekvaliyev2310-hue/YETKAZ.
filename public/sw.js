// YETKAZ — bildirishnomalar uchun service worker (keshlamaydi: sayt har doim yangi versiyada ochiladi)
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Serverdan kelgan xabar: sayt yopiq bo'lsa ham telefon ekraniga chiqadi
self.addEventListener('push', (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch (_) { /* */ }
  e.waitUntil(self.registration.showNotification(m.title || 'YETKAZ', {
    body: m.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: m.tag || 'yetkaz', renotify: true,
    requireInteraction: !!m.urgent, vibrate: m.urgent ? [250, 120, 250, 120, 250] : [200], data: { url: m.url || '/' },
  }));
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
