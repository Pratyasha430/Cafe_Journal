const SHELL_CACHE = 'cafe-journal-shell-v3';
const FONT_CACHE = 'cafe-journal-fonts-v3';
const IMAGE_CACHE = 'cafe-journal-images-v2';
const TILE_CACHE = 'cafe-journal-tiles-v1';
const MAX_IMAGE_ENTRIES = 100;
const MAX_TILE_ENTRIES = 140;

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

const BYPASS_HOST_SUFFIXES = [
  'clerk.accounts.dev',
  'clerk.com',
  'accounts.google.com',
  'supabase.co',
  'supabase.in',
  'nominatim.openstreetmap.org',
  'overpass-api.de',
  'router.project-osrm.org',
];

function isDevOnlyPath(pathname) {
  return (
    pathname.startsWith('/@') ||
    pathname.startsWith('/src/') ||
    pathname.startsWith('/node_modules/')
  );
}

function isSupabasePublicMediaRequest(url) {
  return (
    url.hostname.endsWith('.supabase.co') &&
    url.pathname.includes('/storage/v1/object/public/cafe-media/')
  );
}

function isViewedCafeImageRequest(request, url) {
  if (url.origin === self.location.origin && url.pathname === '/api/place-photo-bytes') {
    return true;
  }
  if (isSupabasePublicMediaRequest(url)) {
    return true;
  }
  if (
    url.hostname === 'media-assets.swiggy.com' ||
    url.hostname === 'b.zmtcdn.com' ||
    url.hostname.endsWith('.zmtcdn.com') ||
    url.hostname.endsWith('.googleusercontent.com')
  ) {
    return request.destination === 'image' || /\.(jpg|jpeg|png|webp|avif)/i.test(url.pathname);
  }
  return false;
}

function isOsmTileRequest(url) {
  return url.hostname.endsWith('tile.openstreetmap.org');
}

async function trimCache(cache, maxEntries) {
  try {
    const keys = await cache.keys();
    if (keys.length > maxEntries) {
      const overflow = keys.length - maxEntries;
      await Promise.all(keys.slice(0, overflow).map((k) => cache.delete(k)));
    }
  } catch {
    // Ignore cache trimming errors
  }
}

async function precacheShellAndAssets() {
  const cache = await caches.open(SHELL_CACHE);
  await Promise.allSettled(PRECACHE_URLS.map((u) => cache.add(u)));

  // Also grab hashed Vite JS/CSS asset URLs referenced in the active HTML
  // so the app works offline immediately after its first install.
  try {
    const res = await fetch('/index.html', {cache: 'no-store'});
    if (res && res.ok) {
      const html = await res.text();
      await cache.put('/index.html', new Response(html, {headers: {'Content-Type': 'text/html; charset=utf-8'}}));
      const assetMatches = new Set();
      const regex = /(?:src|href)=["'](\/assets\/[^"']+\.(?:js|css))["']/g;
      let match;
      while ((match = regex.exec(html)) !== null) {
        assetMatches.add(match[1]);
      }
      await Promise.allSettled(Array.from(assetMatches).map((u) => cache.add(u)));
    }
  } catch {
    // Fallback to static PRECACHE_URLS when offline during install
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    precacheShellAndAssets()
      .catch(() => undefined)
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  const validCaches = new Set([SHELL_CACHE, FONT_CACHE, IMAGE_CACHE, TILE_CACHE]);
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

  // Stale-while-revalidate + offline fallback for viewed cafe photos (Swiggy, Zomato, Supabase cafe-media)
  if (isViewedCafeImageRequest(request, url)) {
    event.respondWith(
      caches.open(IMAGE_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request)
            .then((res) => {
              if (res && (res.ok || res.type === 'opaque')) {
                cache.put(request, res.clone()).then(() => trimCache(cache, MAX_IMAGE_ENTRIES));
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

  // Cache only OpenStreetMap tiles the user has already viewed (respectful small cap for offline browsing)
  if (isOsmTileRequest(url)) {
    event.respondWith(
      caches.open(TILE_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          const networkFetch = fetch(request)
            .then((res) => {
              if (res && (res.ok || res.type === 'opaque')) {
                cache.put(request, res.clone()).then(() => trimCache(cache, MAX_TILE_ENTRIES));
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

  // Never intercept live backend APIs, Clerk auth, Supabase DB, or live map queries
  if (
    url.pathname.startsWith('/api/') ||
    BYPASS_HOST_SUFFIXES.some((suffix) => url.hostname === suffix || url.hostname.endsWith(`.${suffix}`))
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

  // Cache-first for hashed static shell bundles, icons, manifest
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
