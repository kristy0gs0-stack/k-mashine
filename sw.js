// Создано программой tools/build-sw.js. Руками не править.
// Хранит всю программу в телефоне, чтобы она открывалась без интернета.
const PREFIX = 'k-mashine-files-';
const CACHE = PREFIX + 'f1b4e12bf7f0';
const FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "greeting.txt",
  "css/style.css",
  "js/app.js",
  "js/compass.js",
  "js/confetti.js",
  "js/demo.js",
  "js/geo.js",
  "js/gps.js",
  "js/sensors.js",
  "js/storage.js",
  "js/view.js",
  "js/wmm-data.js",
  "js/wmm.js",
  "icons/apple-touch-icon.png",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/maskable-512.png",
  "icons/tree.svg",
  "icons/trees.svg"
];

self.addEventListener('install', event => {
  // Если хоть один файл не скачался, установка не засчитывается и прежняя версия остаётся.
  event.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))));
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(request, { ignoreSearch: true })
      ?? (request.mode === 'navigate' ? await cache.match('./') : undefined);
    return hit ?? fetch(request);
  })());
});
