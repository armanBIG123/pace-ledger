// PaceLedger notifications in browsers (see src/push.js). Shows what the
// server sends, and opens PaceLedger where it points when clicked. It does
// nothing else: no caching, no offline copies.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

self.addEventListener('push', e => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { body: e.data ? e.data.text() : '' }; }
  const title = m.title || 'PaceLedger';
  e.waitUntil(self.registration.showNotification(title, {
    body: m.body || '',
    icon: '/app-icon-1024.png',
    badge: '/push-badge.png',
    tag: m.tag || undefined,
    renotify: !!m.tag,
    data: { url: m.url || '/' },
  }));
});

self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || '/', self.location.origin);
  if (url.origin !== self.location.origin) return;
  e.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = open.find(c => new URL(c.url).origin === self.location.origin);
    if (tab) {
      await tab.focus();
      tab.postMessage({ type: 'pl-push-open', url: url.pathname + url.search + url.hash });
      return;
    }
    await self.clients.openWindow(url.href);
  })());
});
