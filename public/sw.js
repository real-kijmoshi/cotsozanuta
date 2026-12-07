// Minimal service worker: cache static assets for offline daily viewing.
//
// Bumped to v2 (was stuck forever on v1 — see below) and switched HTML
// navigations to network-first: a cache-first strategy that precaches '/'
// means the very first cached copy of index.html is served on every future
// visit, forever, with no revalidation — any later deploy is invisible to
// already-visited browsers until they clear storage. Static assets (JS,
// images) keep cache-first since those are versioned by browser reload
// anyway and benefit more from instant offline hits.
const CACHE_NAME = 'cotsozanuta-v30';
const PRECACHE = [
  '/utils.js',
  '/calendar.js',
  '/images/favicon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(PRECACHE)));
  e.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k.startsWith('cotsozanuta-') && k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  // Only cache GET requests for same-origin static assets
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== location.origin) return;
  // Skip API calls
  if (url.pathname.startsWith('/api/') || url.pathname==='/health' || url.pathname==='/admin' || url.pathname.startsWith('/admin/')) return;

  // HTML navigations: always try the network first so deploys show up
  // immediately; fall back to the last cached page only when offline.
  if (request.mode === 'navigate') {
    e.respondWith(
      fetch(request).then(response => {
        if (response.ok && !/no-store/i.test(response.headers.get('Cache-Control') || '')) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(c => c.put(request, clone));
        }
        return response;
      }).catch(async () => (await caches.match(request)) || (await caches.match('/')) || new Response('<!doctype html><html lang="pl"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Brak połączenia</title><body><main><h1>Brak połączenia</h1><p>Połącz się z internetem i odśwież stronę, aby zagrać.</p><a href="/">Spróbuj ponownie</a></main></body></html>',{status:503,headers:{'Content-Type':'text/html; charset=utf-8'}}))
    );
    return;
  }

  // JS and CSS must revalidate before reuse; old PWA tabs cannot keep incompatible API code forever.
  if (request.destination === 'script' || request.destination === 'style') {
    e.respondWith(fetch(request).then(response => {
      if (response.ok && !/no-store/i.test(response.headers.get('Cache-Control') || '')) {
        const clone = response.clone(); caches.open(CACHE_NAME).then(c => c.put(request, clone));
      }
      return response;
    }).catch(() => caches.match(request).then(cached => cached || Response.error())));
    return;
  }
  e.respondWith(
    caches.match(request).then(cached => {
      if (cached) return cached;
      return fetch(request).then(response => {
        if (!response.ok || /no-store/i.test(response.headers.get('Cache-Control') || '')) return response;
        const clone = response.clone();
        caches.open(CACHE_NAME).then(c => c.put(request, clone));
        return response;
      }).catch(() => Response.error());
    })
  );
});
