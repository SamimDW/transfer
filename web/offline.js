// Precache only this app's static files. No recordings, trips or other
// requests enter Cache Storage. Each release installs as a complete set.
const files = [
  './',
  'ready.mjs',
  'mark.svg',
  'manifest.json',
  'icons.svg',
  'app-192.png',
  'app-512.png',
  'app.mjs',
  'commute.mjs',
  'map.mjs',
  'player.mjs',
  'router.mjs',
  'stops.mjs',
  'timeline.mjs',
  'transfer.css',
  'lines.bin',
  'streets.bin',
  'schedule.bin',
  'roboto.woff2',
];
const scope = self.registration.scope;
const prefix = 'transfer:' + scope + ':';
const cacheName = prefix + '321673d8d1f20e3d';
const urls = new Set(files.map((file) => new URL(file, scope).href));

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(cacheName);
      await cache.addAll([...urls].map((url) => new Request(url, { cache: 'reload' })));
      await self.skipWaiting();
    })(),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((k) => k.startsWith(prefix) && k !== cacheName).map((k) => caches.delete(k)),
      );
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('Range')) return;
  const url = new URL(request.url);
  url.hash = '';
  if (request.mode === 'navigate') {
    url.search = '';
    if (url.href === scope + 'index.html') url.href = scope;
  }
  if (!urls.has(url.href)) return;
  event.respondWith(
    (async () => {
      // Prefer the current release online, including updated timetables.
      let response;
      try {
        response = await fetch(request);
        if (response.status < 500) return response;
      } catch {}
      const offline = await caches.match(url.href, { cacheName });
      return offline || response || Response.error();
    })(),
  );
});
