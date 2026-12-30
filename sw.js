// Keeps the app itself on the phone. The book and your writing live in IndexedDB, not here.
const CACHE = 'house-3', FILES = ['./', 'index.html', 'style.css', 'md.js', 'store.js', 'app.js', 'manifest.webmanifest', 'icon.svg', 'fonts/alegreya-sans-latin-400-normal.woff2', 'fonts/alegreya-sans-latin-400-italic.woff2', 'fonts/alegreya-sans-latin-700-normal.woff2', 'fonts/im-fell-english-latin-400-normal.woff2', 'fonts/im-fell-english-latin-400-italic.woff2', 'fonts/kalam-latin-400-normal.woff2'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
// other apps share this address, so only clear this app's old caches
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('house-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  // no-cache: ask the server each time, so the files of one release are never mixed with another's
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).catch(async () => await (await caches.open(CACHE)).match(e.request, { ignoreSearch: true }) || Response.error()));
});
