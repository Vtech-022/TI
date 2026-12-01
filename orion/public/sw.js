/* ORION · funciona mesmo com a internet instável: tenta a rede e guarda uma cópia. */
const CACHE = 'orion-v1';
const BASE = ['/', '/index.html', '/config.js', '/manifest.webmanifest', '/js/platform.js', '/js/conexoes.js', '/js/roster.js', '/js/orb.js', '/js/engine.js', '/js/engine3d.js', '/js/globe.js', '/js/olho.js', '/js/app.js', '/vendor/three.min.js', '/vendor/satellite.min.js', '/vendor/topojson-client.min.js', '/vendor/countries-50m.json', '/icons/orion-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).catch(() => {})); });
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname === '/auth.html') return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); } return r; }).catch(() => caches.match(e.request).then(m => m || caches.match('/index.html'))));
});
