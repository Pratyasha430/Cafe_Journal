import {isAbortError, isTransientHttpStatus, retryWithBackoff} from './asyncBatch';
import {saveCafeIntel} from './cafeIntel';
import type {CafeReview, PhotoCredit} from './types';

export interface ServerPlacePhoto {
  photoName: string;
  url: string;
  streamUrl?: string;
  attribution: PhotoCredit | null;
}

export interface ServerPlaceExtraMeta {
  isOpenNow?: boolean | null;
  weekdayDescriptions?: string[];
  rating?: number | null;
  userRatingCount?: number;
  reviews?: CafeReview[];
}

export interface ServerPlacePhotoBundle {
  photos: ServerPlacePhoto[];
  meta?: ServerPlaceExtraMeta;
}

const photoMetaCache = new Map<string, ServerPlaceExtraMeta>();

export function getCachedServerPlaceMeta(placeId: string): ServerPlaceExtraMeta | null {
  return photoMetaCache.get(placeId) ?? null;
}

export interface ServerPlacePhotoContext {
  name?: string;
  address?: string;
  websiteUri?: string;
  lat?: number;
  lng?: number;
}

interface CachedPhotoEntry {
  limit: number;
  maxWidthPx: number;
  placesOnly?: boolean;
  ts: number;
  photos: ServerPlacePhoto[];
  meta?: ServerPlaceExtraMeta;
}

export interface ServerPlacePhotoOptions {
  placesOnly?: boolean;
}

const PHOTO_STORAGE_KEY = 'cafe_finder_place_photos_v3';
const WORKING_PHOTO_STORAGE_KEY = 'cafe_finder_loaded_photo_urls_v3';
const LEGACY_WORKING_PHOTO_STORAGE_KEY = 'cafe_finder_loaded_photo_urls_v1';
const PHOTO_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const PHOTO_EMPTY_TTL_MS = 2 * 60 * 1000;
const MAX_CACHE_ENTRIES = 160;
const MAX_WORKING_CACHE_ENTRIES = 220;

const photoCache = new Map<string, CachedPhotoEntry>();
const workingPhotoByPlaceId = new Map<string, {url: string; ts: number}>();
const failedPhotoUrls = new Set<string>();
const manualPhotoRequestedIds = new Set<string>();
const loadedPlacesMediaUrls = new Set<string>();
const inflightRequests = new Map<string, Promise<ServerPlacePhoto[]>>();
const preloadedUrls = new Set<string>();
let storageHydrated = false;
let workingStorageHydrated = false;
let photoEndpointQuotaBlockedUntil = 0;

const MAX_CONCURRENT = 4;
let activeCount = 0;
const waitQueue: Array<() => void> = [];

export function isBlockedPhotoUrl(url: string | null | undefined): boolean {
  if (typeof url !== 'string' || !url.trim()) return true;
  return /\/?image-proxy/i.test(url);
}

function isSafeStorageUrl(url: string | undefined): boolean {
  if (typeof url !== 'string' || !url.trim()) return false;
  if (isBlockedPhotoUrl(url)) return false;
  if (/[?&](key|api_key)=/i.test(url)) return false;
  return url.startsWith('https://') || url.startsWith('/api/');
}

function isValidDirectPhotoUrl(url: string | undefined): boolean {
  if (typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (!trimmed || trimmed.length > 1600 || isBlockedPhotoUrl(trimmed)) return false;
  return trimmed.startsWith('https://');
}

function hydrateWorkingPhotoCache(): void {
  if (workingStorageHydrated || typeof window === 'undefined') return;
  workingStorageHydrated = true;
  try {
    window.localStorage.removeItem(LEGACY_WORKING_PHOTO_STORAGE_KEY);
    const raw = window.localStorage.getItem(WORKING_PHOTO_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, {url?: string; ts?: number}>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [placeId, entry] of Object.entries(parsed)) {
      if (
        !entry ||
        typeof entry.ts !== 'number' ||
        now - entry.ts > PHOTO_CACHE_TTL_MS ||
        !isValidDirectPhotoUrl(entry.url)
      ) {
        continue;
      }
      workingPhotoByPlaceId.set(placeId, {url: entry.url!, ts: entry.ts});
    }
  } catch {
    // Ignore storage parse errors
  }
}

function persistWorkingPhotoCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const out: Record<string, {url: string; ts: number}> = {};
    const fresh = Array.from(workingPhotoByPlaceId.entries())
      .filter(([, e]) => now - e.ts <= PHOTO_CACHE_TTL_MS && isValidDirectPhotoUrl(e.url))
      .sort((a, b) => b[1].ts - a[1].ts)
      .slice(0, MAX_WORKING_CACHE_ENTRIES);
    for (const [placeId, entry] of fresh) {
      out[placeId] = entry;
    }
    window.localStorage.setItem(WORKING_PHOTO_STORAGE_KEY, JSON.stringify(out));
  } catch {
    // Ignore storage quota errors
  }
}

export function getCachedWorkingPhotoUrl(placeId: string | null | undefined): string | null {
  if (!placeId) return null;
  hydrateWorkingPhotoCache();
  const entry = workingPhotoByPlaceId.get(placeId);
  if (!entry) return null;
  if (Date.now() - entry.ts > PHOTO_CACHE_TTL_MS || failedPhotoUrls.has(entry.url) || isBlockedPhotoUrl(entry.url)) {
    workingPhotoByPlaceId.delete(placeId);
    return null;
  }
  return entry.url;
}

export function markPlacePhotoLoadedForId(
  placeId: string | null | undefined,
  url: string | null | undefined,
): void {
  if (!url) return;
  markPlacesPhotoLoaded(url);
  if (!placeId || !isValidDirectPhotoUrl(url)) return;
  hydrateWorkingPhotoCache();
  if (workingPhotoByPlaceId.size >= MAX_WORKING_CACHE_ENTRIES) {
    const oldest = workingPhotoByPlaceId.keys().next().value;
    if (oldest) workingPhotoByPlaceId.delete(oldest);
  }
  workingPhotoByPlaceId.set(placeId, {url, ts: Date.now()});
  persistWorkingPhotoCache();
  if (!manualPhotoRequestedIds.has(placeId)) {
    manualPhotoRequestedIds.add(placeId);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cafe-manual-photo-unlock', {detail: placeId}));
    }
  }
}

export function isPlacePhotoFailed(url: string | null | undefined): boolean {
  if (!url) return false;
  return isBlockedPhotoUrl(url) || failedPhotoUrls.has(url);
}

export function markPlacePhotoFailed(
  placeId: string | null | undefined,
  url: string | null | undefined,
): void {
  if (url) {
    if (failedPhotoUrls.size >= 500) {
      const first = failedPhotoUrls.values().next().value;
      if (first) failedPhotoUrls.delete(first);
    }
    failedPhotoUrls.add(url);
    loadedPlacesMediaUrls.delete(url);
  }
  if (placeId) {
    hydrateWorkingPhotoCache();
    const existing = workingPhotoByPlaceId.get(placeId);
    if (!url || existing?.url === url) {
      workingPhotoByPlaceId.delete(placeId);
      persistWorkingPhotoCache();
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('cafe-photo-failed', {detail: {placeId, url}}));
    }
  }
}

export function isManualPhotoRequested(placeId: string | null | undefined): boolean {
  return Boolean(placeId && manualPhotoRequestedIds.has(placeId));
}

export function requestManualPhotoLoad(placeId: string | null | undefined): void {
  if (!placeId) return;
  manualPhotoRequestedIds.add(placeId);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cafe-manual-photo-unlock', {detail: placeId}));
  }
}

function hydratePhotoCache(): void {
  if (storageHydrated || typeof window === 'undefined') return;
  storageHydrated = true;
  try {
    const raw =
      window.sessionStorage.getItem(PHOTO_STORAGE_KEY) ||
      window.localStorage.getItem(PHOTO_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, Partial<CachedPhotoEntry>>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [placeId, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry.ts !== 'number' || !Array.isArray(entry.photos)) continue;
      const ttl = entry.photos.length > 0 ? PHOTO_CACHE_TTL_MS : PHOTO_EMPTY_TTL_MS;
      if (now - entry.ts > ttl) continue;
      const safePhotos = entry.photos.filter(
        (p): p is ServerPlacePhoto => Boolean(p && isSafeStorageUrl(p.url)),
      );
      if (entry.meta && typeof entry.meta === 'object') {
        photoMetaCache.set(placeId, entry.meta);
      }
      photoCache.set(placeId, {
        limit: typeof entry.limit === 'number' ? entry.limit : 3,
        maxWidthPx: typeof entry.maxWidthPx === 'number' ? entry.maxWidthPx : 600,
        placesOnly: Boolean(entry.placesOnly),
        ts: entry.ts,
        photos: safePhotos,
        ...(entry.meta && typeof entry.meta === 'object' ? {meta: entry.meta} : {}),
      });
    }
  } catch {
    // Ignore storage parse errors
  }
}

function persistPhotoCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const out: Record<string, CachedPhotoEntry> = {};
    let count = 0;
    for (const [placeId, entry] of photoCache.entries()) {
      const ttl = entry.photos.length > 0 ? PHOTO_CACHE_TTL_MS : PHOTO_EMPTY_TTL_MS;
      if (now - entry.ts > ttl) continue;
      const safePhotos = entry.photos
        .filter((p) => isSafeStorageUrl(p.url))
        .map((p) => ({
          photoName: p.photoName,
          url: p.url,
          ...(isSafeStorageUrl(p.streamUrl) ? {streamUrl: p.streamUrl} : {}),
          attribution: p.attribution ?? null,
        }));
      out[placeId] = {
        limit: entry.limit,
        maxWidthPx: entry.maxWidthPx,
        placesOnly: Boolean(entry.placesOnly),
        ts: entry.ts,
        photos: safePhotos,
        ...(entry.meta ? {meta: entry.meta} : {}),
      };
      count += 1;
      if (count >= 120) break;
    }
    const serialized = JSON.stringify(out);
    window.sessionStorage.setItem(PHOTO_STORAGE_KEY, serialized);
    window.localStorage.setItem(PHOTO_STORAGE_KEY, serialized);
  } catch {
    // Ignore quota errors
  }
}

function acquireSlot(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }
  if (activeCount < MAX_CONCURRENT) {
    activeCount += 1;
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const idx = waitQueue.indexOf(grant);
      if (idx >= 0) waitQueue.splice(idx, 1);
      reject(new DOMException('Aborted', 'AbortError'));
    };
    const grant = () => {
      signal?.removeEventListener('abort', onAbort);
      activeCount += 1;
      resolve();
    };
    signal?.addEventListener('abort', onAbort, {once: true});
    waitQueue.push(grant);
  });
}

function releaseSlot(): void {
  activeCount = Math.max(0, activeCount - 1);
  const next = waitQueue.shift();
  if (next) next();
}

export function getCachedServerPlacePhotos(
  placeId: string,
  minLimit = 1,
  options?: ServerPlacePhotoOptions,
): ServerPlacePhoto[] | null {
  hydratePhotoCache();
  const entry = photoCache.get(placeId);
  if (!entry) return null;
  const ttl = entry.photos.length > 0 ? PHOTO_CACHE_TTL_MS : PHOTO_EMPTY_TTL_MS;
  if (Date.now() - entry.ts > ttl) {
    photoCache.delete(placeId);
    return null;
  }
  if (entry.limit < minLimit) return null;
  if (options?.placesOnly && !entry.placesOnly) return null;
  return entry.photos;
}

export function isGooglePlacesMediaUrl(url: string | null | undefined): boolean {
  return (
    typeof url === 'string' &&
    url.includes('places.googleapis.com/') &&
    url.includes('/media')
  );
}

const PLACES_IMG_MAX_CONCURRENT = 1;
const PLACES_IMG_REQUEST_DELAY_MS = 600;
let placesImgActiveCount = 0;
let placesImgLastEndedTs = 0;
let placesImgDispatchTimer: number | null = null;
const placesImgWaitQueue: Array<{
  url: string;
  priority: number;
  seq: number;
  grant: () => void;
  grantCached: () => void;
  cancel: () => void;
}> = [];
let placesImgSeq = 0;

function schedulePlacesImgDispatch(): void {
  if (typeof window === 'undefined') return;
  if (placesImgDispatchTimer !== null) return;
  if (placesImgWaitQueue.length === 0) return;
  if (placesImgActiveCount >= PLACES_IMG_MAX_CONCURRENT) return;

  // Flush any queued entries whose URL was already loaded or marked failed while waiting in queue
  placesImgWaitQueue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
  while (placesImgWaitQueue.length > 0) {
    const head = placesImgWaitQueue[0];
    if (isPlacePhotoFailed(head.url)) {
      placesImgWaitQueue.shift();
      head.cancel();
      continue;
    }
    if (isPlacesPhotoAlreadyLoaded(head.url)) {
      placesImgWaitQueue.shift();
      head.grantCached();
      continue;
    }
    break;
  }
  if (placesImgWaitQueue.length === 0) return;

  const delay =
    placesImgLastEndedTs > 0
      ? Math.max(0, placesImgLastEndedTs + PLACES_IMG_REQUEST_DELAY_MS - Date.now())
      : 0;

  placesImgDispatchTimer = window.setTimeout(() => {
    placesImgDispatchTimer = null;
    if (placesImgActiveCount >= PLACES_IMG_MAX_CONCURRENT || placesImgWaitQueue.length === 0) {
      return;
    }
    placesImgWaitQueue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
    while (placesImgWaitQueue.length > 0) {
      const head = placesImgWaitQueue[0];
      if (isPlacePhotoFailed(head.url)) {
        placesImgWaitQueue.shift();
        head.cancel();
        continue;
      }
      if (isPlacesPhotoAlreadyLoaded(head.url)) {
        placesImgWaitQueue.shift();
        head.grantCached();
        continue;
      }
      break;
    }
    if (placesImgWaitQueue.length === 0) return;
    if (
      placesImgLastEndedTs > 0 &&
      Date.now() < placesImgLastEndedTs + PLACES_IMG_REQUEST_DELAY_MS
    ) {
      schedulePlacesImgDispatch();
      return;
    }
    const next = placesImgWaitQueue.shift();
    if (next) {
      next.grant();
    }
    if (placesImgWaitQueue.length > 0 && placesImgActiveCount < PLACES_IMG_MAX_CONCURRENT) {
      schedulePlacesImgDispatch();
    }
  }, delay);
}

export function isPlacesPhotoAlreadyLoaded(url: string | null | undefined): boolean {
  return Boolean(url && loadedPlacesMediaUrls.has(url) && !failedPhotoUrls.has(url));
}

export function markPlacesPhotoLoaded(url: string | null | undefined): void {
  if (!url || isBlockedPhotoUrl(url) || failedPhotoUrls.has(url)) return;
  if (loadedPlacesMediaUrls.size >= 400) {
    const first = loadedPlacesMediaUrls.values().next().value;
    if (first) loadedPlacesMediaUrls.delete(first);
  }
  loadedPlacesMediaUrls.add(url);
}

export function notifyPlacesPhotoLoadError(): void {
  placesImgLastEndedTs = Math.max(placesImgLastEndedTs, Date.now() + PLACES_IMG_REQUEST_DELAY_MS);
  schedulePlacesImgDispatch();
}

/**
 * Acquires a strictly sequential slot for loading a Google Places media URL:
 * loads 1 photo at a time with a 600ms delay between each request.
 */
export function acquirePlacesPhotoSlot(
  url: string,
  priority = 3,
  signal?: AbortSignal,
): Promise<() => void> {
  if (
    typeof window === 'undefined' ||
    !isGooglePlacesMediaUrl(url) ||
    isPlacesPhotoAlreadyLoaded(url)
  ) {
    return Promise.resolve(() => {});
  }
  if (signal?.aborted) {
    return Promise.reject(new DOMException('Aborted', 'AbortError'));
  }

  return new Promise((resolve, reject) => {
    let released = false;
    let granted = false;
    let safetyTimer: number | null = null;

    const release = () => {
      if (released) return;
      released = true;
      if (safetyTimer !== null) {
        window.clearTimeout(safetyTimer);
        safetyTimer = null;
      }
      if (granted) {
        placesImgActiveCount = Math.max(0, placesImgActiveCount - 1);
        placesImgLastEndedTs = Math.max(placesImgLastEndedTs, Date.now());
        schedulePlacesImgDispatch();
      }
    };

    const entry = {
      url,
      priority,
      seq: ++placesImgSeq,
      grant: () => {
        signal?.removeEventListener('abort', onAbort);
        granted = true;
        placesImgActiveCount += 1;
        safetyTimer = window.setTimeout(release, 6000);
        resolve(release);
      },
      grantCached: () => {
        signal?.removeEventListener('abort', onAbort);
        resolve(() => {});
      },
      cancel: () => {
        const idx = placesImgWaitQueue.indexOf(entry);
        if (idx >= 0) placesImgWaitQueue.splice(idx, 1);
        reject(new DOMException('Aborted', 'AbortError'));
      },
    };

    const onAbort = () => entry.cancel();
    signal?.addEventListener('abort', onAbort, {once: true});
    placesImgWaitQueue.push(entry);
    schedulePlacesImgDispatch();
  });
}

/**
 * Warms the browser image cache for non-Places cover photos (owner Firebase covers).
 * Skips Google Places /media URLs so they strictly flow through the throttled batch queue.
 */
export function preloadImageUrls(urls: Array<string | null | undefined>, maxCount = 2): void {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  let queued = 0;
  for (const raw of urls) {
    if (queued >= maxCount) break;
    if (typeof raw !== 'string') continue;
    const url = raw.trim();
    if (!url || isBlockedPhotoUrl(url) || isGooglePlacesMediaUrl(url) || preloadedUrls.has(url)) {
      continue;
    }
    if (preloadedUrls.size >= 300) {
      const first = preloadedUrls.values().next().value;
      if (first) preloadedUrls.delete(first);
    }
    preloadedUrls.add(url);
    queued += 1;
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}

/**
 * Fetches real venue/cafe photos for a cafe from /api/place-photo if needed.
 */
export async function fetchServerPlacePhotos(
  placeId: string,
  limit = 6,
  maxWidthPx = 600,
  context?: ServerPlacePhotoContext,
  signal?: AbortSignal,
  options?: ServerPlacePhotoOptions,
): Promise<ServerPlacePhoto[]> {
  hydratePhotoCache();
  const placesOnly = Boolean(options?.placesOnly);

  if (!placeId || (typeof navigator !== 'undefined' && !navigator.onLine) || signal?.aborted) {
    return getCachedServerPlacePhotos(placeId, 1, options) ?? [];
  }

  const exactCached = getCachedServerPlacePhotos(placeId, limit, options);
  if (exactCached !== null) {
    if (exactCached.length > 0 || placesOnly || !context?.name) {
      return exactCached.slice(0, limit);
    }
  }

  const anyCached = getCachedServerPlacePhotos(placeId);
  if (Date.now() < photoEndpointQuotaBlockedUntil) {
    return anyCached?.slice(0, limit) ?? [];
  }

  const inflightKey = `${placeId}:${limit}:${maxWidthPx}:${placesOnly ? 'p' : 'a'}`;
  const existing = inflightRequests.get(inflightKey);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<ServerPlacePhoto[]> => {
    let slotAcquired = false;
    try {
      await acquireSlot(signal);
      slotAcquired = true;

      const params = new URLSearchParams({
        placeId,
        limit: String(limit),
        maxWidthPx: String(maxWidthPx),
      });
      if (placesOnly) params.set('placesOnly', '1');
      if (context?.name) params.set('name', context.name.slice(0, 160));
      if (context?.address) params.set('address', context.address.slice(0, 240));
      if (context?.websiteUri) params.set('websiteUri', context.websiteUri.slice(0, 240));
      if (typeof context?.lat === 'number' && Number.isFinite(context.lat)) {
        params.set('lat', String(context.lat));
      }
      if (typeof context?.lng === 'number' && Number.isFinite(context.lng)) {
        params.set('lng', String(context.lng));
      }

      let fetchedMeta: ServerPlaceExtraMeta | undefined;
      const photos = await retryWithBackoff(
        async () => {
          const res = await fetch(`/api/place-photo?${params.toString()}`, {signal});
          if (res.status === 429) {
            photoEndpointQuotaBlockedUntil = Date.now() + 60_000;
            return anyCached ?? [];
          }
          if (isTransientHttpStatus(res.status)) {
            throw new Error(`HTTP_${res.status}`);
          }
          if (!res.ok) {
            return [];
          }
          const data = (await res.json()) as {photos?: ServerPlacePhoto[]; meta?: ServerPlaceExtraMeta};
          if (data.meta && typeof data.meta === 'object') {
            fetchedMeta = data.meta;
            photoMetaCache.set(placeId, data.meta);
            if (
              (Array.isArray(data.meta.weekdayDescriptions) && data.meta.weekdayDescriptions.length > 0) ||
              (Array.isArray(data.meta.reviews) && data.meta.reviews.length > 0) ||
              (typeof data.meta.rating === 'number' && data.meta.rating > 0)
            ) {
              void saveCafeIntel({
                placeId,
                cafeName: context?.name,
                weekdayDescriptions: data.meta.weekdayDescriptions,
                rating: data.meta.rating,
                userRatingCount: data.meta.userRatingCount,
                reviews: data.meta.reviews,
                sourceLabel:
                  Array.isArray(data.meta.reviews) && data.meta.reviews.length > 0
                    ? 'zomato'
                    : 'swiggy',
              });
            }
          }
          return Array.isArray(data.photos)
            ? data.photos.filter(
                (p) => typeof p?.url === 'string' && p.url.length > 0 && !isBlockedPhotoUrl(p.url),
              )
            : [];
        },
        {
          retries: 1,
          baseDelayMs: 250,
          signal,
          shouldRetry: (err) => {
            if (isAbortError(err)) return false;
            return true;
          },
        },
      );

      if (photoCache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = photoCache.keys().next().value;
        if (oldestKey) photoCache.delete(oldestKey);
      }
      const existingMeta = fetchedMeta ?? photoMetaCache.get(placeId);
      photoCache.set(placeId, {
        limit,
        maxWidthPx,
        placesOnly,
        ts: Date.now(),
        photos,
        ...(existingMeta ? {meta: existingMeta} : {}),
      });
      persistPhotoCache();
      return photos;
    } catch {
      return anyCached ?? [];
    } finally {
      if (slotAcquired) releaseSlot();
      inflightRequests.delete(inflightKey);
    }
  })();

  inflightRequests.set(inflightKey, promise);
  return promise;
}
