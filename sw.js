const prefix = 'politics-flashcards-';
const version = prefix + 'v13';
const scope = new URL(self.registration.scope);
const index = new URL('index.html', scope).href;
const assets = [
  'style.css?v=13',
  'app.js?v=13',
  'cards.js?v=13',
  'memory.js?v=5',
  'predictions.js?v=8',
  'last-battle.js?v=13',
  'manifest.webmanifest',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/apple-touch-icon.png',
].map((path) => new URL(path, scope).href);

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(version);
    await cache.addAll([index, ...assets].map((url) => new Request(url, { cache: 'reload' })));
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names
      .filter((name) => name.startsWith(prefix) && name !== version)
      .map((name) => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate' && url.origin === scope.origin &&
      (url.pathname === scope.pathname || url.pathname === new URL(index).pathname)) {
    event.respondWith(fetch(request).catch(async () => {
      const cache = await caches.open(version);
      return (await cache.match(index)) || Response.error();
    }));
  } else if (assets.includes(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(version);
      return (await cache.match(request)) || fetch(request);
    })());
  }
});
