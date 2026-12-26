// Keeps the app working offline. Change SHELL's number with every release.
const SHELL = 'shell-1';
const READER = 'reader-1';        // large and rarely changed, so app updates don't download it again
const SHELL_FILES = ['./', 'app.css', 'manifest.webmanifest', 'js/app.js', 'js/ui.js', 'js/capture.js', 'js/parser.js', 'js/store.js',
  'js/backup.js', 'js/images.js', 'js/reader.js', 'icons/icon-180.png', 'icons/icon-192.png', 'icons/icon-512.png'];
const READER_FILES = ['ocr/worker.js', 'ocr/core-simd.js', 'ocr/eng.traineddata'];

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    await (await caches.open(SHELL)).addAll(SHELL_FILES.map((f) => new Request(f, { cache: 'reload' })));
    const reader = await caches.open(READER);
    // If this part fails the app still installs; the files are kept the first time they are used instead.
    await Promise.allSettled(READER_FILES.map(async (f) => (await reader.match(f)) || reader.add(f)));
  })());
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== SHELL && k !== READER) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'update') self.skipWaiting(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith((async () => {
    const hit = await caches.match(e.request, { ignoreSearch: true });
    if (hit) return hit;
    const res = await fetch(e.request);
    if (res.ok && url.pathname.includes('/ocr/')) await (await caches.open(READER)).put(e.request, res.clone());
    return res;
  })());
});
