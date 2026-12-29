import {
  isAbortError,
  isTransientHttpStatus,
  retryWithBackoff,
  runWithConcurrency,
} from './asyncBatch';
import {
  getCurrentAppUser,
  isSupabaseConfigured,
  supabase,
} from './supabase';
import type {CafeMenuState, CafePhoto, LiveCafe, MenuGalleryPhoto, MenuItem} from './types';

const MENU_STORAGE_KEY = 'cafe_finder_menu_cache_v1';
const MENU_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_MENU_CACHE_ENTRIES = 120;
const PLACE_ID_PATTERN = /^[a-zA-Z0-9_\-]{1,128}$/;

export const FRIENDLY_MENU_FALLBACK_MESSAGE =
  'Live preview is taking a quick break—tap below to check the latest menu & prices directly on Zomato, Swiggy, or OpenStreetMap.';

interface CachedMenuEntry {
  ts: number;
  state: CafeMenuState;
}

const menuCacheMap = new Map<string, CachedMenuEntry>();
const inflightMenuRequests = new Map<string, Promise<CafeMenuState>>();
let menuStorageHydrated = false;

function hasApiKeyParam(url: string): boolean {
  return /[?&](key|api_key)=/i.test(url);
}

function isBrokenOrProxyImageUrl(url: string): boolean {
  return /\/?image-proxy/i.test(url);
}

function isSafeHttpsWebUrl(url: unknown): url is string {
  return (
    typeof url === 'string' &&
    url.length >= 9 &&
    url.length <= 1000 &&
    url.startsWith('https://') &&
    !hasApiKeyParam(url) &&
    !isBrokenOrProxyImageUrl(url)
  );
}

function sanitizeGalleryList(list: unknown): MenuGalleryPhoto[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is MenuGalleryPhoto => {
      if (!item || typeof item !== 'object') return false;
      const url = (item as MenuGalleryPhoto).url;
      return typeof url === 'string' && url.length > 0 && !hasApiKeyParam(url) && !isBrokenOrProxyImageUrl(url);
    })
    .map(({proxyUrl: _proxy, ...rest}) => rest)
    .slice(0, 12);
}

function sanitizeVenuePhotosList(list: unknown): CafePhoto[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is CafePhoto => {
      if (!item || typeof item !== 'object') return false;
      const thumb = (item as CafePhoto).thumbUrl;
      return typeof thumb === 'string' && thumb.length > 0 && !hasApiKeyParam(thumb) && !isBrokenOrProxyImageUrl(thumb);
    })
    .slice(0, 8);
}

function sanitizeMenuItemsList(list: unknown): MenuItem[] {
  if (!Array.isArray(list)) return [];
  return list
    .filter((item): item is MenuItem => Boolean(item && typeof item === 'object'))
    .map((item) => ({
      ...item,
      photoUrl:
        typeof item.photoUrl === 'string' && !isBrokenOrProxyImageUrl(item.photoUrl)
          ? item.photoUrl
          : undefined,
    }));
}

function hydrateMenuCache(): void {
  if (menuStorageHydrated || typeof window === 'undefined') return;
  menuStorageHydrated = true;
  try {
    const raw =
      window.localStorage.getItem(MENU_STORAGE_KEY) ||
      window.sessionStorage.getItem(MENU_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, Partial<CachedMenuEntry>>;
    if (!parsed || typeof parsed !== 'object') return;
    const now = Date.now();
    for (const [placeId, entry] of Object.entries(parsed)) {
      if (!entry || typeof entry.ts !== 'number' || !entry.state) continue;
      if (now - entry.ts > MENU_CACHE_TTL_MS) continue;
      if (entry.state.status !== 'loaded') continue;
      menuCacheMap.set(placeId, {
        ts: entry.ts,
        state: {
          status: 'loaded',
          found: Boolean(entry.state.found),
          currency: typeof entry.state.currency === 'string' ? entry.state.currency : '',
          summary: typeof entry.state.summary === 'string' ? entry.state.summary : '',
          items: sanitizeMenuItemsList(entry.state.items),
          sources: Array.isArray(entry.state.sources) ? entry.state.sources : [],
          menuBoardPhotos: sanitizeGalleryList(entry.state.menuBoardPhotos),
          foodPhotos: sanitizeGalleryList(entry.state.foodPhotos),
          venuePhotos: sanitizeVenuePhotosList(entry.state.venuePhotos),
        },
      });
    }
  } catch {
    // Ignore storage errors
  }
}

function persistMenuCache(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const freshEntries = Array.from(menuCacheMap.entries())
      .filter(([, entry]) => now - entry.ts <= MENU_CACHE_TTL_MS && entry.state.status === 'loaded')
      .sort((a, b) => b[1].ts - a[1].ts)
      .slice(0, MAX_MENU_CACHE_ENTRIES);

    const out: Record<string, CachedMenuEntry> = {};
    for (const [placeId, entry] of freshEntries) {
      out[placeId] = {
        ts: entry.ts,
        state: {
          ...entry.state,
          items: sanitizeMenuItemsList(entry.state.items),
          menuBoardPhotos: sanitizeGalleryList(entry.state.menuBoardPhotos),
          foodPhotos: sanitizeGalleryList(entry.state.foodPhotos),
          venuePhotos: sanitizeVenuePhotosList(entry.state.venuePhotos),
        },
      };
    }
    const serialized = JSON.stringify(out);
    window.localStorage.setItem(MENU_STORAGE_KEY, serialized);
    window.sessionStorage.setItem(MENU_STORAGE_KEY, serialized);
  } catch {
    // Ignore quota errors
  }
}

function saveMenuToLocalMemoryAndStorage(placeId: string, state: CafeMenuState): void {
  if (state.status !== 'loaded') return;
  menuCacheMap.set(placeId, {ts: Date.now(), state});
  if (menuCacheMap.size > MAX_MENU_CACHE_ENTRIES) {
    let oldestKey: string | null = null;
    let oldestTs = Infinity;
    for (const [key, entry] of menuCacheMap.entries()) {
      if (entry.ts < oldestTs) {
        oldestTs = entry.ts;
        oldestKey = key;
      }
    }
    if (oldestKey) menuCacheMap.delete(oldestKey);
  }
  persistMenuCache();
}

export function getCachedCafeMenu(placeId: string): CafeMenuState | null {
  hydrateMenuCache();
  const entry = menuCacheMap.get(placeId);
  if (!entry) return null;
  if (Date.now() - entry.ts > MENU_CACHE_TTL_MS) {
    menuCacheMap.delete(placeId);
    return null;
  }
  return entry.state;
}

export function loadCachedMenusRecord(): Record<string, CafeMenuState> {
  hydrateMenuCache();
  const now = Date.now();
  const record: Record<string, CafeMenuState> = {};
  for (const [placeId, entry] of menuCacheMap.entries()) {
    if (now - entry.ts <= MENU_CACHE_TTL_MS) {
      record[placeId] = entry.state;
    }
  }
  return record;
}

function hasMeaningfulMenuData(state: CafeMenuState): boolean {
  return (
    state.status === 'loaded' &&
    ((state.found && state.items.length > 0) ||
      (state.menuBoardPhotos?.length ?? 0) > 0 ||
      (state.foodPhotos?.length ?? 0) > 0)
  );
}

/**
 * Checks Supabase `menu_cache` table for a non-expired (< 7 days) cached menu.
 */
export async function readMenuFromSupabaseCache(placeId: string): Promise<CafeMenuState | null> {
  if (!PLACE_ID_PATTERN.test(placeId)) return null;
  const local = getCachedCafeMenu(placeId);
  if (local) return local;
  if (!isSupabaseConfigured || !supabase) return null;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return null;

  try {
    const {data, error} = await supabase
      .from('menu_cache')
      .select('*')
      .eq('place_id', placeId)
      .maybeSingle();

    if (error || !data) return null;
    if (typeof data.expires_at_ms !== 'number' || data.expires_at_ms <= Date.now()) {
      return null;
    }

    const items = Array.isArray(data.items) ? (data.items as MenuItem[]) : [];
    const menuBoardPhotos: MenuGalleryPhoto[] = Array.isArray(data.menu_board_photos)
      ? (data.menu_board_photos as Array<{url: string; label?: string; caption?: string}>)
          .filter((p) => isSafeHttpsWebUrl(p?.url))
          .map((p) => ({
            url: p.url,
            label: typeof p.label === 'string' ? p.label : '',
            caption: typeof p.caption === 'string' ? p.caption : '',
          }))
      : [];
    const foodPhotos: MenuGalleryPhoto[] = Array.isArray(data.food_photos)
      ? (data.food_photos as Array<{url: string; label?: string; caption?: string}>)
          .filter((p) => isSafeHttpsWebUrl(p?.url))
          .map((p) => ({
            url: p.url,
            label: typeof p.label === 'string' ? p.label : '',
            caption: typeof p.caption === 'string' ? p.caption : '',
          }))
      : [];

    const restored: CafeMenuState = {
      status: 'loaded',
      found: Boolean(data.found) && items.length > 0,
      currency: typeof data.currency === 'string' ? data.currency : '',
      summary: typeof data.summary === 'string' ? data.summary : '',
      items,
      sources: Array.isArray(data.sources) ? (data.sources as Array<{url: string; title: string}>) : [],
      menuBoardPhotos,
      foodPhotos,
      venuePhotos: [],
    };

    if (hasMeaningfulMenuData(restored)) {
      saveMenuToLocalMemoryAndStorage(placeId, restored);
      return restored;
    }
    return null;
  } catch {
    return null;
  }
}

export async function resolveCachedCafeMenu(placeId: string): Promise<CafeMenuState | null> {
  const local = getCachedCafeMenu(placeId);
  if (local) return local;
  return readMenuFromSupabaseCache(placeId);
}

/**
 * Persists a successful menu lookup to Supabase `menu_cache` for 7 days when signed in.
 */
export async function saveMenuToSupabaseCache(
  placeId: string,
  state: CafeMenuState,
): Promise<void> {
  if (!PLACE_ID_PATTERN.test(placeId)) return;
  if (!hasMeaningfulMenuData(state)) return;
  if (!isSupabaseConfigured || !supabase) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const currentUser = getCurrentAppUser();
  if (!currentUser || !currentUser.emailVerified || !PLACE_ID_PATTERN.test(currentUser.uid)) {
    return;
  }

  const items = state.items.slice(0, 30).map((item) => ({
    category: (item.category ?? 'Menu').trim().slice(0, 60),
    name: (item.name ?? '').trim().slice(0, 140),
    price: (item.price ?? '').trim().slice(0, 40),
    description: (item.description ?? '').trim().slice(0, 300),
    photoUrl: isSafeHttpsWebUrl(item.photoUrl) ? item.photoUrl : '',
  }));
  const sources = state.sources
    .filter((s) => isSafeHttpsWebUrl(s.url))
    .slice(0, 8)
    .map((s) => ({url: s.url, title: (s.title ?? '').trim().slice(0, 200)}));
  const menuBoardPhotos = (state.menuBoardPhotos ?? [])
    .filter((p) => isSafeHttpsWebUrl(p.url))
    .slice(0, 10)
    .map((p) => ({
      url: p.url,
      label: (p.label ?? '').trim().slice(0, 120),
      caption: (p.caption ?? '').trim().slice(0, 240),
    }));
  const foodPhotos = (state.foodPhotos ?? [])
    .filter((p) => isSafeHttpsWebUrl(p.url))
    .slice(0, 12)
    .map((p) => ({
      url: p.url,
      label: (p.label ?? '').trim().slice(0, 120),
      caption: (p.caption ?? '').trim().slice(0, 240),
    }));

  try {
    await supabase.from('menu_cache').upsert(
      {
        place_id: placeId,
        created_by_uid: currentUser.uid,
        updated_by_uid: currentUser.uid,
        found: Boolean(state.found) && items.length > 0,
        currency: (state.currency ?? '').trim().slice(0, 16),
        summary: (state.summary ?? '').trim().slice(0, 600),
        items,
        sources,
        menu_board_photos: menuBoardPhotos,
        food_photos: foodPhotos,
        expires_at_ms: Date.now() + MENU_CACHE_TTL_MS,
        updated_at: new Date().toISOString(),
      },
      {onConflict: 'place_id'},
    );
  } catch {
    // Non-fatal: localStorage still caches the menu
  }
}

export async function fetchCafeWebMenu(
  cafe: LiveCafe,
  options: {force?: boolean; signal?: AbortSignal} = {},
): Promise<CafeMenuState> {
  const {force = false, signal} = options;
  hydrateMenuCache();

  if (!force) {
    const cached = await resolveCachedCafeMenu(cafe.id);
    if (cached) return cached;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    const cached = getCachedCafeMenu(cafe.id);
    if (cached) return cached;
    return {
      status: 'error',
      found: false,
      currency: '',
      summary: '',
      items: [],
      sources: [],
      menuBoardPhotos: [],
      foodPhotos: [],
      venuePhotos: [],
      errorMessage: FRIENDLY_MENU_FALLBACK_MESSAGE,
    };
  }

  const inflight = !force ? inflightMenuRequests.get(cafe.id) : undefined;
  if (inflight) {
    return inflight;
  }

  const promise = (async (): Promise<CafeMenuState> => {
    try {
      const state = await retryWithBackoff(
        async () => {
          const res = await fetch('/api/cafe-menu', {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            signal,
            body: JSON.stringify({
              name: cafe.displayName,
              address: cafe.formattedAddress,
              websiteUri: cafe.websiteURI || '',
              lat: cafe.location.lat,
              lng: cafe.location.lng,
            }),
          });

          if (isTransientHttpStatus(res.status)) {
            throw new Error(`HTTP_${res.status}`);
          }

          let data: {
            found?: boolean;
            currency?: string;
            summary?: string;
            items?: CafeMenuState['items'];
            sources?: CafeMenuState['sources'];
            menuBoardPhotos?: MenuGalleryPhoto[];
            foodPhotos?: MenuGalleryPhoto[];
            venuePhotos?: CafePhoto[];
          } = {};

          try {
            data = (await res.json()) as typeof data;
          } catch {
            data = {};
          }

          if (!res.ok) {
            return {
              status: 'error' as const,
              found: false,
              currency: '',
              summary: '',
              items: [],
              sources: [],
              menuBoardPhotos: [],
              foodPhotos: [],
              venuePhotos: [],
              errorMessage: FRIENDLY_MENU_FALLBACK_MESSAGE,
            };
          }

          const items = Array.isArray(data.items) ? data.items : [];
          return {
            status: 'loaded' as const,
            found: Boolean(data.found) && items.length > 0,
            currency: typeof data.currency === 'string' ? data.currency : '',
            summary: typeof data.summary === 'string' ? data.summary : '',
            items,
            sources: Array.isArray(data.sources) ? data.sources : [],
            menuBoardPhotos: Array.isArray(data.menuBoardPhotos) ? data.menuBoardPhotos : [],
            foodPhotos: Array.isArray(data.foodPhotos) ? data.foodPhotos : [],
            venuePhotos: Array.isArray(data.venuePhotos) ? data.venuePhotos : [],
          };
        },
        {
          retries: 1,
          baseDelayMs: 300,
          signal,
          shouldRetry: (err) => !isAbortError(err),
        },
      );

      if (state.status === 'loaded') {
        saveMenuToLocalMemoryAndStorage(cafe.id, state);
        void saveMenuToSupabaseCache(cafe.id, state);
      }
      return state;
    } catch (err) {
      if (isAbortError(err)) {
        return {
          status: 'idle',
          found: false,
          currency: '',
          summary: '',
          items: [],
          sources: [],
          menuBoardPhotos: [],
          foodPhotos: [],
          venuePhotos: [],
        };
      }
      return {
        status: 'error',
        found: false,
        currency: '',
        summary: '',
        items: [],
        sources: [],
        menuBoardPhotos: [],
        foodPhotos: [],
        venuePhotos: [],
        errorMessage: FRIENDLY_MENU_FALLBACK_MESSAGE,
      };
    } finally {
      inflightMenuRequests.delete(cafe.id);
    }
  })();

  if (!force) {
    inflightMenuRequests.set(cafe.id, promise);
  }
  return promise;
}

export async function prefetchCafeMenusBatch(
  cafes: readonly LiveCafe[],
  options: {
    concurrency?: number;
    signal?: AbortSignal;
    onItemLoaded?: (placeId: string, state: CafeMenuState) => void;
  } = {},
): Promise<Record<string, CafeMenuState>> {
  const {concurrency = 4, signal, onItemLoaded} = options;
  if (cafes.length === 0 || signal?.aborted) return {};
  if (typeof navigator !== 'undefined' && !navigator.onLine) return {};

  const out: Record<string, CafeMenuState> = {};
  const toFetch: LiveCafe[] = [];

  for (const cafe of cafes) {
    const cached = getCachedCafeMenu(cafe.id);
    if (cached) {
      out[cafe.id] = cached;
      onItemLoaded?.(cafe.id, cached);
    } else {
      toFetch.push(cafe);
    }
  }

  if (toFetch.length === 0) return out;

  const settled = await runWithConcurrency(
    toFetch,
    concurrency,
    async (cafe) => {
      const state = await fetchCafeWebMenu(cafe, {signal});
      if (state.status === 'loaded') {
        out[cafe.id] = state;
        onItemLoaded?.(cafe.id, state);
      }
      return {placeId: cafe.id, state};
    },
    signal,
  );

  for (const res of settled) {
    if (res.status === 'fulfilled' && res.value.state.status === 'loaded') {
      out[res.value.placeId] = res.value.state;
    }
  }

  return out;
}
