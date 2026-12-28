/* 인터넷이 없어도 열리게: 앱 파일은 폰에 두고, 인터넷이 되면 새 것으로 바꿈 */
const NAME = 'dasan-att-2';
const FILES = ['index.html', 'app.css', 'rooms.js', 'export.js', 'app.js', 'lib/qrcode.js', 'lib/jsQR.js', 'fonts/bhs.woff2', 'fonts/jua.woff2', 'icons/180.png', 'icons/192.png', 'icons/512.png', 'manifest.webmanifest', 'data/books.txt', 'data/hymns.txt', 'data/bible.txt'];
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('dasan-att-') && n !== NAME).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url), base = new URL('./', self.location).pathname;
  if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(base)) return;
  const big = /\/(data|fonts|lib|icons)\//.test(u.pathname);
  e.respondWith((async () => {
    const c = await caches.open(NAME), key = e.request.mode === 'navigate' ? 'index.html' : e.request, old = await c.match(key, { ignoreSearch: true });
    if (old && big) return old;
    try {
      const r = await Promise.race([fetch(e.request), new Promise((_, no) => { if (old) setTimeout(no, 3000); })]);
      if (r.ok) c.put(key, r.clone());
      return r.ok || !old ? r : old;
    } catch (x) { if (old) return old; throw x; }
  })());
});
