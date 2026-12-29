const SHELL_CACHE = 'cafe-journal-shell-v2';
const FONT_CACHE = 'cafe-journal-fonts-v2';
const IMAGE_CACHE = 'cafe-journal-images-v1';
const MAX_IMAGE_ENTRIES = 80;

const PRECACHE_URLS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icon.svg',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
];

const BYPASS_HOSTS = [
  'maps.googleapis.com',
  'places.googleapis.com',
  'routes.googleapis.com',
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebase.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'firebasestorage.googleapis.com',
  'www.googleapis.com',
  'accounts.google.com',
];

function isDevOnlyPath(pathname) {
  return (
    pathname.startsWith('/@') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/')
  );
}

function isViewedCafeImageRequest(request, url) {
  if (url.origin === self.location.origin && url.pathname === '/api/place-photo-bytes') {
    return true;
  }
  if (
    url.hostname === 'lh3.googleusercontent.com' ||
    url.hostname.endsWith('.googleusercontent.com')
  ) {
    return true;
  }
  if (url.hostname === 'places.googleapis.com' && url.pathname.endsWith('/media')) {
    return true;
  }
  if (
    url.hostname === 'firebasestorage.googleapis.com' &&
    (request.destination === 'image' || url.pathname.includes('/o/cafes'))
  ) {
    return true;
  }
  return false;
}

async function trimImageCache(cache) {
  try {
    const keys = await cache.keys();
    if (keys.length > MAX_IMAGE_ENTRIES) {
      const overflow = keys.length - MAX_IMAGE_ENTRIES;
      await Promise.all(keys.slice(0, overflow).map((k) => cache.delete(k)));
    }
  } catch {
    // Ignore cache trimming errors
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(PRECACHE_URLS))
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([SHELL_CACHE, FONT_CACHE, IMAGE_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => !validCaches.has(key))
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const {request} = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.pathname.startsWith('/__aistudio_internal_control_plane/')) {
    return;
  }

  // Safe stale-while-revalidate + offline fallback cache for previously viewed cafe photos
  if (isViewedCafeImageRequest(request, url)) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request)
            .then((res) => {
              if (res && (res.ok || res.type === 'opaque')) {
                cache.put(request, res.clone()).then(() => trimImageCache(cache));
              }
              return res;
            })
            .catch(() => cached || Response.error());
          return cached || networkFetch;
        }),
      ),
    );
    return;
  }

  // Never intercept live backend JSON APIs, Firebase, Auth, or Google Maps/Places API calls
  if (
    url.pathname.startsWith('/api/') ||
    BYPASS_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)) ||
    url.hostname.endsWith('.firebaseapp.com') ||
    url.hostname.endsWith('.firebaseio.com')
  ) {
    return;
  }

  // Cache-first for Google Fonts stylesheets & font files
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.open(FONT_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request)
            .then((res) => {
              if (res && res.ok) {
                cache.put(request, res.clone());
              }
              return res;
            })
            .catch(() => Response.error());
        }),
      ),
    );
    return;
  }

  if (url.origin !== self.location.origin || isDevOnlyPath(url.pathname)) {
    return;
  }

  // HTML navigations: network-first when online, falling back to cached shell offline
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(SHELL_CACHE).then((cache) => cache.put('/index.html', copy));
          }
          return res;
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || caches.match('/index.html') || caches.match('/')),
        ),
    );
    return;
  }

  // Cache-first for core static shell files (built JS/CSS bundles, manifest, icons, SVGs)
  event.respondWith(
    caches.open(SHELL_CACHE).then((cache) =>
      cache.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request)
          .then((res) => {
            if (res && res.ok && res.type === 'basic') {
              cache.put(request, res.clone());
            }
            return res;
          })
          .catch(() => Response.error());
      }),
    ),
  );
});
