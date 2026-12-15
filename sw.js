/* Bewaart alleen de app zelf (geen gegevens) zodat hij snel opent. */
const VERSIE = 'bh-app-v37';
const BESTANDEN = ['./', 'index.html', 'style.css', 'app.js', 'beheer.js', 'scan.js', 'bouwtekening.js', 'uren.js', 'verlof.js', 'lib/jspdf.umd.min.js', 'icons/logo-pdf.png', 'demo.js', 'config.js', 'manifest.webmanifest', 'icons/icon.svg', 'icons/logo.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSIE).then((c) => c.addAll(BESTANDEN)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.indexOf('bh-app-') === 0 && k !== VERSIE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then((r) => { const k = r.clone(); caches.open(VERSIE).then((c) => c.put(e.request, k)); return r; })
    .catch(() => caches.match(e.request).then((m) => m || caches.match('index.html'))));
});
