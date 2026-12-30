import type {
  CafeMenuState,
  CafeReview,
  LatLngPoint,
  LiveCafe,
  SearchArea,
} from './types';
import {runWithConcurrency} from './asyncBatch';
import {
  fetchServerPlacePhotos,
  getCachedServerPlaceMeta,
  getCachedWorkingPhotoUrl,
  isBlockedPhotoUrl,
  isPlacePhotoFailed,
} from './placePhotos';

export const USAGE_ATTRIBUTION_ID = 'openstreetmap';

export function mapPriceLevel(raw: unknown): {value: number | null; label: string} {
  if (typeof raw !== 'string') {
    return {value: null, label: 'Price unknown'};
  }
  switch (raw) {
    case 'FREE':
      return {value: 0, label: 'Free'};
    case 'INEXPENSIVE':
    case 'PRICE_LEVEL_INEXPENSIVE':
      return {value: 1, label: '$'};
    case 'MODERATE':
    case 'PRICE_LEVEL_MODERATE':
      return {value: 2, label: '$$'};
    case 'EXPENSIVE':
    case 'PRICE_LEVEL_EXPENSIVE':
      return {value: 3, label: '$$$'};
    case 'VERY_EXPENSIVE':
    case 'PRICE_LEVEL_VERY_EXPENSIVE':
      return {value: 4, label: '$$$$'};
    default:
      return {value: null, label: 'Price unknown'};
  }
}

export function budgetLabel(budget: 1 | 2 | 3 | 4): string {
  return '$'.repeat(budget);
}

export function budgetRangeText(budget: 1 | 2 | 3 | 4): string {
  switch (budget) {
    case 1:
      return '₹200–₹400';
    case 2:
      return '₹400–₹800';
    case 3:
      return '₹800–₹1,500';
    case 4:
      return '₹1,500+';
  }
}

export function budgetTierName(budget: 1 | 2 | 3 | 4): string {
  switch (budget) {
    case 1:
      return 'Budget-friendly';
    case 2:
      return 'Moderate';
    case 3:
      return 'Upscale';
    case 4:
      return 'Any budget';
  }
}

export function budgetFilterLabel(budget: 1 | 2 | 3 | 4): string {
  switch (budget) {
    case 1:
      return 'Up to ₹400';
    case 2:
      return 'Up to ₹800';
    case 3:
      return 'Up to ₹1,500';
    case 4:
      return 'Any budget';
  }
}

export function buildDirectionsUrl(cafe: LiveCafe): string {
  if (cafe.googleMapsURI && cafe.googleMapsURI.includes('openstreetmap.org')) {
    return cafe.googleMapsURI;
  }
  return `https://www.openstreetmap.org/?mlat=${cafe.location.lat}&mlon=${cafe.location.lng}#map=17/${cafe.location.lat}/${cafe.location.lng}`;
}

export function buildGoogleMapsReviewUrl(cafe: LiveCafe): string {
  const existing = (cafe.googleMapsURI || '').trim();
  if (
    existing &&
    /^https:\/\/(?:www\.)?(?:google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl)\/.+/i.test(
      existing,
    ) &&
    !/\/maps\/?$/i.test(existing)
  ) {
    return existing;
  }

  const cleanName = cafe.displayName
    .replace(/\s*\/\s*/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const rawAddr = (cafe.formattedAddress || '').trim();
  const hasRealAddress =
    rawAddr.length > 0 &&
    !/address\s+(not\s+listed|unavailable)/i.test(rawAddr);
  const coords = `${cafe.location.lat.toFixed(5)},${cafe.location.lng.toFixed(5)}`;
  const query = hasRealAddress ? `${cleanName} ${rawAddr}` : `${cleanName} ${coords}`;

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query.trim())}`;
}

const SESSION_PROFILE_KEY = 'cafe_finder_session_profiles_v1';
const SESSION_QUERY_KEY = 'cafe_finder_session_queries_v1';
const SESSION_TTL_MS = 20 * 60 * 1000;

interface CachedQueryBucket {
  ts: number;
  ids: string[];
}

const nearbySessionMap = new Map<string, {ts: number; cafes: LiveCafe[]}>();
const cravingSessionMap = new Map<string, {ts: number; cafes: LiveCafe[]}>();
const cafeProfileMap = new Map<string, {ts: number; cafe: LiveCafe}>();
const geocodeSessionCache: Record<string, SearchArea> = {};
const reverseGeocodeSessionCache: Record<string, string> = {};
let sessionCachesHydrated = false;

function hydrateSessionPlacesCaches(): void {
  if (sessionCachesHydrated || typeof window === 'undefined') return;
  sessionCachesHydrated = true;
  const now = Date.now();
  try {
    const rawProfiles = window.sessionStorage.getItem(SESSION_PROFILE_KEY);
    if (rawProfiles) {
      const parsed = JSON.parse(rawProfiles) as Record<string, {ts: number; cafe: LiveCafe}>;
      if (parsed && typeof parsed === 'object') {
        for (const [id, entry] of Object.entries(parsed)) {
          if (entry && typeof entry.ts === 'number' && now - entry.ts <= SESSION_TTL_MS && entry.cafe?.id) {
            cafeProfileMap.set(id, entry);
          }
        }
      }
    }
    const rawQueries = window.sessionStorage.getItem(SESSION_QUERY_KEY);
    if (rawQueries) {
      const parsed = JSON.parse(rawQueries) as {
        nearby?: Record<string, CachedQueryBucket>;
        craving?: Record<string, CachedQueryBucket>;
      };
      if (parsed?.nearby) {
        for (const [k, bucket] of Object.entries(parsed.nearby)) {
          if (!bucket || typeof bucket.ts !== 'number' || now - bucket.ts > SESSION_TTL_MS) continue;
          const items = (bucket.ids ?? [])
            .map((id) => cafeProfileMap.get(id)?.cafe)
            .filter((c): c is LiveCafe => Boolean(c));
          if (items.length > 0 || bucket.ids.length === 0) {
            nearbySessionMap.set(k, {ts: bucket.ts, cafes: items});
          }
        }
      }
      if (parsed?.craving) {
        for (const [k, bucket] of Object.entries(parsed.craving)) {
          if (!bucket || typeof bucket.ts !== 'number' || now - bucket.ts > SESSION_TTL_MS) continue;
          const items = (bucket.ids ?? [])
            .map((id) => cafeProfileMap.get(id)?.cafe)
            .filter((c): c is LiveCafe => Boolean(c));
          if (items.length > 0 || bucket.ids.length === 0) {
            cravingSessionMap.set(k, {ts: bucket.ts, cafes: items});
          }
        }
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function persistSessionPlacesCaches(): void {
  if (typeof window === 'undefined') return;
  try {
    const now = Date.now();
    const profileOut: Record<string, {ts: number; cafe: LiveCafe}> = {};
    let pCount = 0;
    for (const [id, entry] of cafeProfileMap.entries()) {
      if (now - entry.ts > SESSION_TTL_MS) continue;
      profileOut[id] = entry;
      pCount += 1;
      if (pCount >= 90) break;
    }

    const nearbyOut: Record<string, CachedQueryBucket> = {};
    for (const [k, entry] of nearbySessionMap.entries()) {
      if (now - entry.ts <= SESSION_TTL_MS) {
        nearbyOut[k] = {ts: entry.ts, ids: entry.cafes.map((c) => c.id)};
      }
    }
    const cravingOut: Record<string, CachedQueryBucket> = {};
    for (const [k, entry] of cravingSessionMap.entries()) {
      if (now - entry.ts <= SESSION_TTL_MS) {
        cravingOut[k] = {ts: entry.ts, ids: entry.cafes.map((c) => c.id)};
      }
    }

    window.sessionStorage.setItem(SESSION_PROFILE_KEY, JSON.stringify(profileOut));
    window.sessionStorage.setItem(
      SESSION_QUERY_KEY,
      JSON.stringify({nearby: nearbyOut, craving: cravingOut}),
    );
  } catch {
    // Ignore storage quota errors
  }
}

function upsertCachedCafe(cafe: LiveCafe): LiveCafe {
  hydrateSessionPlacesCaches();
  const existing = cafeProfileMap.get(cafe.id)?.cafe;
  const cachedWorkingUrl = getCachedWorkingPhotoUrl(cafe.id);
  const pickValidPhotoUrl = (candidate: string | null | undefined): string | null => {
    if (!candidate || isBlockedPhotoUrl(candidate) || isPlacePhotoFailed(candidate)) {
      return null;
    }
    return candidate;
  };
  const resolvedPhotoUrl =
    cachedWorkingUrl ??
    pickValidPhotoUrl(existing?.photoUrl) ??
    pickValidPhotoUrl(cafe.photoUrl);

  const merged: LiveCafe = existing
    ? {
        ...existing,
        ...cafe,
        detailsLoaded: cafe.detailsLoaded || existing.detailsLoaded,
        extrasLoaded: cafe.extrasLoaded || existing.extrasLoaded,
        reviews: (cafe.reviews?.length ?? 0) > 0 ? cafe.reviews : existing.reviews,
        websiteURI: cafe.websiteURI || existing.websiteURI,
        editorialSummary: cafe.editorialSummary || existing.editorialSummary,
        priceRangeText: cafe.priceRangeText || existing.priceRangeText,
        photosList: (cafe.photosList?.length ?? 0) > 0 ? cafe.photosList : existing.photosList,
        photoCandidates:
          (cafe.photoCandidates?.length ?? 0) > 0
            ? cafe.photoCandidates
            : existing.photoCandidates,
        photoUrl: resolvedPhotoUrl,
      }
    : {
        ...cafe,
        photoUrl: resolvedPhotoUrl,
      };
  if (cafeProfileMap.size >= 150) {
    const oldest = cafeProfileMap.keys().next().value;
    if (oldest) cafeProfileMap.delete(oldest);
  }
  cafeProfileMap.set(cafe.id, {ts: Date.now(), cafe: merged});
  return merged;
}

interface OsmApiCafe {
  id: string;
  displayName: string;
  location: LatLngPoint;
  formattedAddress: string;
  rating: number | null;
  userRatingCount: number;
  priceLevel: number | null;
  priceLevelLabel: string;
  isOpenNow: boolean | null;
  weekdayDescriptions: string[];
  businessStatus: string;
  primaryType?: string;
  googleMapsURI: string;
  websiteURI?: string;
  photoUrl?: string | null;
  editorialSummary?: string;
  outdoorSeating?: boolean | null;
  allowsDogs?: boolean | null;
  servesDessert?: boolean | null;
  servesCoffee?: boolean | null;
  servesVegetarianFood?: boolean | null;
  servesBreakfast?: boolean | null;
  servesBrunch?: boolean | null;
}

function mapApiCafeToLiveCafe(raw: OsmApiCafe): LiveCafe {
  return {
    id: raw.id,
    displayName: raw.displayName,
    location: raw.location,
    formattedAddress: raw.formattedAddress || 'Address not listed on OpenStreetMap',
    rating: raw.rating ?? null,
    userRatingCount: raw.userRatingCount ?? 0,
    priceLevel: raw.priceLevel ?? null,
    priceLevelLabel: raw.priceLevelLabel || 'Price unknown',
    isOpenNow: raw.isOpenNow ?? null,
    weekdayDescriptions: Array.isArray(raw.weekdayDescriptions) ? raw.weekdayDescriptions : [],
    businessStatus: raw.businessStatus || 'OPERATIONAL',
    primaryType: raw.primaryType,
    googleMapsURI: raw.googleMapsURI || '',
    photoUrl: getCachedWorkingPhotoUrl(raw.id) ?? raw.photoUrl ?? null,
    photoAttribution: null,
    photoCandidates: [],
    extrasLoaded: true,
    detailsLoaded: true,
    detailsError: '',
    outdoorSeating: raw.outdoorSeating ?? null,
    allowsDogs: raw.allowsDogs ?? null,
    servesDessert: raw.servesDessert ?? null,
    servesCoffee: raw.servesCoffee ?? null,
    servesBreakfast: raw.servesBreakfast ?? null,
    servesBrunch: raw.servesBrunch ?? null,
    servesVegetarianFood: raw.servesVegetarianFood ?? null,
    websiteURI: raw.websiteURI || '',
    editorialSummary: raw.editorialSummary,
    reviews: [],
  };
}

export function getCachedCafeProfile(placeId: string): LiveCafe | null {
  hydrateSessionPlacesCaches();
  const entry = cafeProfileMap.get(placeId);
  if (!entry || Date.now() - entry.ts > SESSION_TTL_MS) return null;
  return entry.cafe;
}

export function getAllCachedSessionCafes(): LiveCafe[] {
  hydrateSessionPlacesCaches();
  const now = Date.now();
  const out: LiveCafe[] = [];
  for (const entry of cafeProfileMap.values()) {
    if (now - entry.ts <= SESSION_TTL_MS) {
      out.push(entry.cafe);
    }
  }
  return out;
}

function buildCravingCacheKey(
  craving: string,
  dietaryTags: string[],
  area: SearchArea,
  radiusKm: 1 | 3 | 5,
): string {
  return `${craving.trim().toLowerCase()}|${dietaryTags
    .map((t) => t.toLowerCase())
    .sort()
    .join(',')}|${area.lat.toFixed(4)},${area.lng.toFixed(4)}:${radiusKm}`;
}

export function getCachedCravingResults(
  craving: string,
  dietaryTags: string[],
  area: SearchArea,
  radiusKm: 1 | 3 | 5,
): LiveCafe[] | null {
  hydrateSessionPlacesCaches();
  const key = buildCravingCacheKey(craving, dietaryTags, area, radiusKm);
  const entry = cravingSessionMap.get(key);
  if (!entry || Date.now() - entry.ts > SESSION_TTL_MS) return null;
  return entry.cafes.map((c) => getCachedCafeProfile(c.id) ?? c);
}

export function filterCafesLocallyByPreference(
  pool: readonly LiveCafe[],
  craving: string,
  dietaryTags: string[],
  menuByCafeId: Record<string, CafeMenuState> = {},
): LiveCafe[] {
  const cleanCraving = craving.trim().toLowerCase();
  const cravingTokens = cleanCraving
    .split(/[\s,/&+-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  const dietaryLower = dietaryTags.map((d) => d.trim().toLowerCase()).filter(Boolean);

  if (cravingTokens.length === 0 && dietaryLower.length === 0) {
    return [...pool];
  }

  const deduped = new Map<string, LiveCafe>();
  for (const c of pool) {
    if (!deduped.has(c.id)) deduped.set(c.id, getCachedCafeProfile(c.id) ?? c);
  }

  const scored: Array<{cafe: LiveCafe; score: number}> = [];
  for (const cafe of deduped.values()) {
    const menuItems = menuByCafeId[cafe.id]?.items ?? [];
    const menuText = menuItems
      .map((m) => `${m.category} ${m.name} ${m.description}`)
      .join(' ')
      .toLowerCase();
    const reviewText = (cafe.reviews ?? []).map((r) => r.text).join(' ').toLowerCase();
    const baseText = [
      cafe.displayName,
      cafe.primaryType ?? '',
      cafe.editorialSummary ?? '',
      reviewText,
      menuText,
    ]
      .join(' ')
      .toLowerCase();

    let score = 0;

    if (cleanCraving && baseText.includes(cleanCraving)) score += 14;
    for (const token of cravingTokens) {
      if (cafe.displayName.toLowerCase().includes(token)) score += 7;
      if (menuText.includes(token)) score += 6;
      if (reviewText.includes(token) || (cafe.editorialSummary ?? '').toLowerCase().includes(token)) {
        score += 4;
      }
      if ((cafe.primaryType ?? '').toLowerCase().includes(token)) score += 5;
    }

    if (/coffee|espresso|latte|cappuccino|cold brew|brew|mocha/.test(cleanCraving)) {
      if (cafe.servesCoffee || /coffee|cafe|roaster|espresso/.test(baseText)) score += 4;
    }
    if (/matcha|tea|chai|boba/.test(cleanCraving)) {
      if (/tea|chai|matcha|cafe/.test(baseText)) score += 4;
    }
    if (/cake|brownie|waffle|pastry|croissant|tiramisu|dessert|cheesecake|sweet/.test(cleanCraving)) {
      if (cafe.servesDessert || /bakery|pastry|dessert|patisserie|sweet|cake/.test(baseText)) {
        score += 4;
      }
    }
    if (/breakfast|brunch|pancake|toast|bagel|sandwich|omelette/.test(cleanCraving)) {
      if (cafe.servesBreakfast || cafe.servesBrunch) score += 4;
    }

    for (const tag of dietaryLower) {
      if (tag.includes('veg') && cafe.servesVegetarianFood) {
        score += 5;
      } else if (baseText.includes(tag)) {
        score += 4;
      }
    }

    if (score > 0) {
      scored.push({cafe, score});
    }
  }

  scored.sort((a, b) => b.score - a.score || (b.cafe.rating ?? 0) - (a.cafe.rating ?? 0));
  return scored.map((s) => s.cafe);
}

/**
 * Searches nearby cafes & restaurants using OpenStreetMap Overpass API (/api/osm-cafes).
 */
export async function searchCafesByCraving(
  _placesLib: unknown,
  craving: string,
  dietaryTags: string[],
  area: SearchArea,
  radiusKm: 1 | 3 | 5,
  signal?: AbortSignal,
): Promise<LiveCafe[]> {
  hydrateSessionPlacesCaches();
  const cleanCraving = craving.trim();
  if (!cleanCraving || signal?.aborted) return [];

  const cacheKey = buildCravingCacheKey(cleanCraving, dietaryTags, area, radiusKm);
  const cached = getCachedCravingResults(cleanCraving, dietaryTags, area, radiusKm);
  if (cached) return cached;

  const params = new URLSearchParams({
    lat: String(area.lat),
    lng: String(area.lng),
    radiusMeters: String(radiusKm * 1000),
    q: cleanCraving,
  });

  const res = await fetch(`/api/osm-cafes?${params.toString()}`, {signal});
  if (!res.ok) {
    throw new Error('Unable to search OpenStreetMap for that dish right now.');
  }
  const data = (await res.json()) as {cafes?: OsmApiCafe[]};
  const mapped = (data.cafes ?? [])
    .map(mapApiCafeToLiveCafe)
    .map((cafe) => upsertCachedCafe(cafe));

  cravingSessionMap.set(cacheKey, {ts: Date.now(), cafes: mapped});
  persistSessionPlacesCaches();
  return mapped;
}

export async function searchNearbyCafes(
  _placesLib: unknown,
  center: LatLngPoint,
  radiusKm: 1 | 3 | 5,
): Promise<LiveCafe[]> {
  hydrateSessionPlacesCaches();
  const cacheKey = `${center.lat.toFixed(4)},${center.lng.toFixed(4)}:${radiusKm}`;
  const cachedEntry = nearbySessionMap.get(cacheKey);
  if (cachedEntry && Date.now() - cachedEntry.ts <= SESSION_TTL_MS) {
    return cachedEntry.cafes.map((c) => getCachedCafeProfile(c.id) ?? c);
  }

  const params = new URLSearchParams({
    lat: String(center.lat),
    lng: String(center.lng),
    radiusMeters: String(radiusKm * 1000),
  });
  const res = await fetch(`/api/osm-cafes?${params.toString()}`);
  if (!res.ok) {
    throw new Error('Unable to load nearby cafes from OpenStreetMap right now.');
  }
  const data = (await res.json()) as {cafes?: OsmApiCafe[]};
  const mapped = (data.cafes ?? [])
    .map(mapApiCafeToLiveCafe)
    .map((cafe) => upsertCachedCafe(cafe));

  nearbySessionMap.set(cacheKey, {ts: Date.now(), cafes: mapped});
  persistSessionPlacesCaches();
  return mapped;
}

export async function fetchCafeExtras(_placesLib: unknown, cafe: LiveCafe): Promise<LiveCafe> {
  return getCachedCafeProfile(cafe.id) ?? {...cafe, extrasLoaded: true};
}

export async function fetchServerPlaceReviews(
  placeId: string,
  signal?: AbortSignal,
  context?: {name?: string; address?: string; lat?: number; lng?: number},
): Promise<CafeReview[]> {
  if (!placeId || placeId === 'sample-guest-cafe') return [];
  if (typeof navigator !== 'undefined' && !navigator.onLine) return [];
  try {
    const params = new URLSearchParams({placeId});
    if (context?.name) params.set('name', context.name.slice(0, 160));
    if (context?.address) params.set('address', context.address.slice(0, 240));
    if (typeof context?.lat === 'number' && Number.isFinite(context.lat)) {
      params.set('lat', String(context.lat));
    }
    if (typeof context?.lng === 'number' && Number.isFinite(context.lng)) {
      params.set('lng', String(context.lng));
    }
    const res = await fetch(`/api/place-reviews?${params.toString()}`, {signal});
    if (!res.ok) return [];
    const data = (await res.json()) as {reviews?: CafeReview[]};
    return Array.isArray(data.reviews)
      ? data.reviews.filter((r) => Boolean(r && (r.text?.trim() || r.rating !== null)))
      : [];
  } catch {
    return [];
  }
}

export async function fetchCafeFullDetails(_placesLib: unknown, cafe: LiveCafe): Promise<LiveCafe> {
  return getCachedCafeProfile(cafe.id) ?? {...cafe, extrasLoaded: true, detailsLoaded: true};
}

export async function fetchCafeDetailsBatch(
  _placesLib: unknown,
  cafes: readonly LiveCafe[],
  options: {
    concurrency?: number;
    signal?: AbortSignal;
    onItemEnriched?: (cafe: LiveCafe) => void;
  } = {},
): Promise<LiveCafe[]> {
  const results = cafes.map((c) => getCachedCafeProfile(c.id) ?? c);
  results.forEach((c) => options.onItemEnriched?.(c));
  return results;
}

export async function hydrateMissingCafePhotos(
  _placesLib: unknown,
  cafes: readonly LiveCafe[],
  options?: {
    concurrency?: number;
    signal?: AbortSignal;
    onItemUpdated?: (cafe: LiveCafe) => void;
  },
): Promise<void> {
  const {concurrency = 3, signal, onItemUpdated} = options ?? {};
  if (cafes.length === 0 || signal?.aborted) return;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return;

  const missing = cafes.filter(
    (c) =>
      c.id &&
      c.id !== 'sample-guest-cafe' &&
      (!c.photoUrl ||
        c.weekdayDescriptions.length === 0 ||
        c.rating === null ||
        (c.reviews?.length ?? 0) === 0),
  );
  if (missing.length === 0) return;

  await runWithConcurrency(
    missing,
    concurrency,
    async (cafe) => {
      if (signal?.aborted) return;
      const photos = await fetchServerPlacePhotos(
        cafe.id,
        4,
        600,
        {
          name: cafe.displayName,
          address: cafe.formattedAddress,
          websiteUri: cafe.websiteURI || '',
          lat: cafe.location.lat,
          lng: cafe.location.lng,
        },
        signal,
      );
      if (signal?.aborted) return;
      const meta = getCachedServerPlaceMeta(cafe.id);
      if (photos.length === 0 && !meta) return;

      const primary = photos[0];
      const mappedPhotos = photos.map((p) => ({
        thumbUrl: p.url,
        largeUrl: p.url,
        attribution: p.attribution,
      }));
      const updated = upsertCachedCafe({
        ...cafe,
        ...(primary ? {
          photoUrl: primary.url,
          photoAttribution: primary.attribution,
          photoCandidates: mappedPhotos,
          photosList: mappedPhotos,
        } : {}),
        ...(cafe.isOpenNow === null && typeof meta?.isOpenNow === 'boolean'
          ? {isOpenNow: meta.isOpenNow}
          : {}),
        ...(cafe.weekdayDescriptions.length === 0 &&
        Array.isArray(meta?.weekdayDescriptions) &&
        meta.weekdayDescriptions.length > 0
          ? {weekdayDescriptions: meta.weekdayDescriptions}
          : {}),
        ...(cafe.rating === null && typeof meta?.rating === 'number'
          ? {rating: meta.rating}
          : {}),
        ...(cafe.userRatingCount === 0 && typeof meta?.userRatingCount === 'number'
          ? {userRatingCount: meta.userRatingCount}
          : {}),
        ...((cafe.reviews?.length ?? 0) === 0 &&
        Array.isArray(meta?.reviews) &&
        meta.reviews.length > 0
          ? {reviews: meta.reviews}
          : {}),
      });
      persistSessionPlacesCaches();
      onItemUpdated?.(updated);
    },
    signal,
  );
}

export async function fetchFreshCafeById(
  _placesLib: unknown,
  placeId: string,
): Promise<LiveCafe | null> {
  return getCachedCafeProfile(placeId);
}

/**
 * Converts a typed area or city name to coordinates using OpenStreetMap Nominatim via /api/geocode.
 */
export async function geocodeArea(query: string, _placesLib: unknown = null): Promise<SearchArea> {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new Error('Please type an area, neighbourhood, or city.');
  }

  const cacheKey = trimmed.toLowerCase();
  if (geocodeSessionCache[cacheKey]) {
    return geocodeSessionCache[cacheKey];
  }

  const res = await fetch(`/api/geocode?address=${encodeURIComponent(trimmed)}`);
  if (res.ok) {
    const data = (await res.json()) as {
      lat: number;
      lng: number;
      formattedAddress: string;
    };
    const areaResult: SearchArea = {
      lat: data.lat,
      lng: data.lng,
      label: data.formattedAddress || trimmed,
      source: 'typed',
    };
    geocodeSessionCache[cacheKey] = areaResult;
    return areaResult;
  }

  if (res.status === 404) {
    throw new Error(`No location found for "${trimmed}". Try a nearby city or postal code.`);
  }
  if (res.status === 429) {
    throw new Error('OpenStreetMap geocoding is temporarily rate-limited. Please try again shortly.');
  }

  throw new Error('Could not look up that area right now. Please try again.');
}

/**
 * Resolves GPS coordinates into a concise neighbourhood/city label via OpenStreetMap Nominatim.
 */
export async function reverseGeocodeArea(lat: number, lng: number): Promise<string | null> {
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const cacheKey = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  if (reverseGeocodeSessionCache[cacheKey]) {
    return reverseGeocodeSessionCache[cacheKey];
  }

  try {
    const res = await fetch(
      `/api/geocode?lat=${encodeURIComponent(String(lat))}&lng=${encodeURIComponent(String(lng))}`,
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {formattedAddress?: string};
    const label = typeof data.formattedAddress === 'string' ? data.formattedAddress.trim() : '';
    if (!label) return null;
    reverseGeocodeSessionCache[cacheKey] = label;
    return label;
  } catch {
    return null;
  }
}
