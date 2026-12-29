// Saves the whole app on the device, then always serves the saved copy. A new version waits until the player accepts it.
// The stamp below changes with every version. That's how installed copies notice an update, even if assets.js is still cached.
importScripts('assets.js?v=ce10ef52bd');
const CACHE = 'charts-' + self.APP.version;
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(self.APP.assets.map(u => new Request(u, { cache: 'reload' }))))));
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('charts-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));
self.addEventListener('message', e => { if (e.data === 'use-new-version') self.skipWaiting(); });
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const hit = await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true });
    return hit || fetch(e.request);
  })());
});
