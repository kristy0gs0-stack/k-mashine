// Собирает sw.js. Запускать после любого изменения программы или greeting.txt: npm run build
import { writeFileSync } from 'node:fs';
import { swFiles } from './sw-files.js';
const { files, version } = swFiles();
writeFileSync(new URL('../sw.js', import.meta.url), `// Создано программой tools/build-sw.js. Руками не править.
// Хранит всю программу в телефоне, чтобы она открывалась без интернета.
const PREFIX = 'k-mashine-files-';
const CACHE = PREFIX + '${version}';
const FILES = ${JSON.stringify(['./', ...files], null, 2)};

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
`);
console.log(`sw.js: версия ${version}, файлов ${files.length}`);
