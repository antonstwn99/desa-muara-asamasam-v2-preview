/* Service Worker Ringan & Aman - Portal Desa Muara Asam-Asam V2 */
const STATIC_CACHE = 'desa-maa-static-v2-f2';
const MEDIA_CACHE = 'desa-maa-media-v2-f2';
const MAX_MEDIA_ENTRIES = 60;

function getBasePath() {
  try {
    const scopeUrl = new URL(self.registration.scope);
    return scopeUrl.pathname.endsWith('/') ? scopeUrl.pathname : scopeUrl.pathname + '/';
  } catch {
    return '/';
  }
}

function getRelPath(pathname, basePath) {
  if (pathname.startsWith(basePath)) {
    return pathname.slice(basePath.length);
  }
  return pathname.replace(/^\/+/, '');
}

function shouldBypass(request, url, relPath) {
  if (request.method !== 'GET') return true;
  if (url.origin !== self.location.origin) return true;
  if (
    relPath === 'api' ||
    relPath.startsWith('api/') ||
    relPath === 'admin' ||
    relPath.startsWith('admin/') ||
    url.pathname.includes('/api/') ||
    url.pathname.includes('/admin') ||
    relPath === 'sw.js' ||
    relPath === 'preview-data.json'
  ) {
    return true;
  }
  return false;
}

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  const excess = keys.length - maxEntries;
  for (let i = 0; i < excess; i += 1) {
    await cache.delete(keys[i]);
  }
}

self.addEventListener('install', (event) => {
  const basePath = getBasePath();
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) =>
        cache.addAll([
          basePath + 'offline.html',
          basePath + 'logo-tanah-laut.svg',
          basePath + 'favicon.png',
          basePath + 'icons/icon-192.png',
        ])
      )
      .catch(() => undefined)
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((n) => n !== STATIC_CACHE && n !== MEDIA_CACHE)
            .map((n) => caches.delete(n))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const basePath = getBasePath();
  const relPath = getRelPath(url.pathname, basePath);

  if (shouldBypass(request, url, relPath)) {
    return;
  }

  // 1. Navigasi HTML: Network-First dengan fallback halaman offline ramah
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(async () => {
        const offline = await caches.match(basePath + 'offline.html');
        return offline || new Response('Sedang offline.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
      })
    );
    return;
  }

  // 2. Aset statis ber-hash (/assets/*), ikon PWA, dan emblem: Cache-First
  if (
    relPath.startsWith('assets/') ||
    relPath.startsWith('icons/') ||
    relPath === 'logo-tanah-laut.svg' ||
    relPath === 'favicon.png' ||
    relPath === 'favicon.ico'
  ) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response && response.ok && response.type === 'basic') {
          cache.put(request, response.clone());
        }
        return response;
      })
    );
    return;
  }

  // 3. Gambar publik (/uploads/*): Stale-While-Revalidate ringan
  if (relPath.startsWith('uploads/') && request.destination === 'image') {
    event.respondWith(
      caches.open(MEDIA_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((response) => {
            if (response && response.ok && response.type === 'basic') {
              cache.put(request, response.clone()).then(() => trimCache(MEDIA_CACHE, MAX_MEDIA_ENTRIES));
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
  }
});
