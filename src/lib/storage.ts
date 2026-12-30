import type {
  AmbienceGroupTag,
  CafeReview,
  FavouriteRecord,
  NoiseLevel,
  PersonalTag,
  RadiusKm,
  RouteTravelMode,
  TasteCompany,
  TasteOrder,
  TasteProfile,
  TasteVibe,
  UserPreferences,
  VibeTag,
  VisitStatus,
} from './types';
import {sanitizePersonalTags} from './moodTags';

const PREFS_KEY = 'cafe_finder_preferences';
const FAVS_KEY = 'cafe_finder_favourites';
const COLLECTIONS_KEY = 'cafe_finder_collections';
const THEME_KEY = 'cafe_finder_theme';
const TASTE_PROFILE_KEY = 'cafe_finder_taste_profile_v1';
const TASTE_QUIZ_DISMISSED_KEY = 'cafe_finder_taste_quiz_dismissed_v1';

export type AppTheme = 'light' | 'dark';

export const DEFAULT_COLLECTIONS: string[] = [
  'Study Spots',
  'Rainy Day Cafes',
  'Budget Hangouts',
  'Aesthetic Photos',
];

const VALID_VIBES: VibeTag[] = [
  'quiet',
  'work friendly',
  'outdoor seating',
  'pet friendly',
  'dessert',
  'budget friendly',
  'late night',
];
const VALID_TRAVEL_MODES: RouteTravelMode[] = ['WALKING', 'BICYCLING', 'DRIVING'];
const VALID_AMBIENCE_TAGS: AmbienceGroupTag[] = [
  'couple_friendly',
  'solo',
  'friends',
  'family_friendly',
];
const VALID_NOISE: NoiseLevel[] = ['', 'quiet', 'moderate', 'lively'];
const VALID_VISIT_STATUS: VisitStatus[] = ['', 'want_to_go', 'visited'];

function sanitizeAmbienceTags(value: unknown): AmbienceGroupTag[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<AmbienceGroupTag>();
  const out: AmbienceGroupTag[] = [];
  for (const item of value) {
    if (VALID_AMBIENCE_TAGS.includes(item as AmbienceGroupTag)) {
      const tag = item as AmbienceGroupTag;
      if (!seen.has(tag)) {
        seen.add(tag);
        out.push(tag);
      }
    }
  }
  return out;
}

function sanitizeRating(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= 1 && rounded <= 5 ? rounded : null;
}

function sanitizeStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  return out;
}

function sanitizeIsoDate(value: unknown): string {
  if (typeof value !== 'string') return '';
  return /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
}

function sanitizeTopRank(value: unknown): 1 | 2 | 3 | null {
  return value === 1 || value === 2 || value === 3 ? value : null;
}

function deduplicateTopRanks(records: FavouriteRecord[]): FavouriteRecord[] {
  const used = new Set<1 | 2 | 3>();
  return records.map((rec) => {
    const rank = sanitizeTopRank(rec.topRank);
    if (rank !== null && !used.has(rank)) {
      used.add(rank);
      return {...rec, topRank: rank};
    }
    return {...rec, topRank: null};
  });
}

export const DEFAULT_PREFERENCES: UserPreferences = {
  budget: 2,
  maxKm: 3,
  minRating: 4.0,
  tags: [],
  defaultTravelMode: 'WALKING',
};

export function loadPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    const budget =
      parsed.budget === 1 || parsed.budget === 2 || parsed.budget === 3 || parsed.budget === 4
        ? parsed.budget
        : DEFAULT_PREFERENCES.budget;
    const maxKm: RadiusKm =
      parsed.maxKm === 1 || parsed.maxKm === 3 || parsed.maxKm === 5
        ? parsed.maxKm
        : DEFAULT_PREFERENCES.maxKm;
    const minRating =
      typeof parsed.minRating === 'number' && parsed.minRating >= 0 && parsed.minRating <= 5
        ? parsed.minRating
        : DEFAULT_PREFERENCES.minRating;
    const tags = Array.isArray(parsed.tags)
      ? parsed.tags.filter((t): t is VibeTag => VALID_VIBES.includes(t as VibeTag))
      : [];
    const defaultTravelMode: RouteTravelMode =
      parsed.defaultTravelMode && VALID_TRAVEL_MODES.includes(parsed.defaultTravelMode)
        ? parsed.defaultTravelMode
        : DEFAULT_PREFERENCES.defaultTravelMode!;
    return {budget, maxKm, minRating, tags, defaultTravelMode};
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: UserPreferences): void {
  try {
    const clean: UserPreferences = {
      budget: prefs.budget,
      maxKm: prefs.maxKm,
      minRating: prefs.minRating,
      tags: prefs.tags.filter((t) => VALID_VIBES.includes(t)),
      defaultTravelMode:
        prefs.defaultTravelMode && VALID_TRAVEL_MODES.includes(prefs.defaultTravelMode)
          ? prefs.defaultTravelMode
          : 'WALKING',
    };
    window.localStorage.setItem(PREFS_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadCollections(): string[] {
  try {
    const raw = window.localStorage.getItem(COLLECTIONS_KEY);
    if (!raw) return [...DEFAULT_COLLECTIONS];
    const parsed = JSON.parse(raw);
    const custom = sanitizeStringList(parsed);
    const merged = [...DEFAULT_COLLECTIONS];
    const seen = new Set(merged.map((c) => c.toLowerCase()));
    for (const name of custom) {
      if (!seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        merged.push(name);
      }
    }
    return merged;
  } catch {
    return [...DEFAULT_COLLECTIONS];
  }
}

export function saveCollections(collections: string[]): void {
  try {
    const clean = sanitizeStringList(collections);
    window.localStorage.setItem(COLLECTIONS_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadFavourites(): FavouriteRecord[] {
  try {
    const raw = window.localStorage.getItem(FAVS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return deduplicateTopRanks(
      parsed
        .filter(
          (item): item is Record<string, unknown> =>
            typeof item === 'object' &&
            item !== null &&
            typeof (item as Record<string, unknown>).placeId === 'string' &&
            Boolean((item as Record<string, unknown>).placeId),
        )
        .map((item) => {
          const isVisited = item.visitStatus === 'visited' || item.visited === true;
          const rating = sanitizeRating(item.cupRating ?? item.personalRating);
          const vDate = sanitizeIsoDate(
            (typeof item.visitDate === 'string' && item.visitDate) || item.visitedDate,
          );
          return {
            placeId: String(item.placeId),
            note: typeof item.note === 'string' ? item.note : '',
            tags: sanitizePersonalTags(item.tags),
            ambienceTags: sanitizeAmbienceTags(item.ambienceTags),
            noise: VALID_NOISE.includes(item.noise as NoiseLevel) ? (item.noise as NoiseLevel) : '',
            visited: isVisited,
            orderedDish: typeof item.orderedDish === 'string' ? item.orderedDish.slice(0, 160) : '',
            cupRating: rating,
            visitDate: vDate,
            visitStatus: (isVisited
              ? 'visited'
              : VALID_VISIT_STATUS.includes(item.visitStatus as VisitStatus)
                ? (item.visitStatus as VisitStatus)
                : '') as VisitStatus,
            personalRating: rating,
            visitedDate: vDate,
            visitMemory: typeof item.visitMemory === 'string' ? item.visitMemory : '',
            collections: sanitizeStringList(item.collections),
            mustTryItems: sanitizeStringList(item.mustTryItems),
            topRank: sanitizeTopRank(item.topRank),
            savedOn: typeof item.savedOn === 'string' ? item.savedOn : todayIsoDate(),
          };
        }),
    );
  } catch {
    return [];
  }
}

export function saveFavourites(favourites: FavouriteRecord[]): void {
  try {
    // Enforce Google Places Terms: store ONLY placeId + user-created metadata
    const sanitized: FavouriteRecord[] = deduplicateTopRanks(
      favourites.map((fav) => {
        const isVisited = fav.visitStatus === 'visited' || Boolean(fav.visited);
        const rating = sanitizeRating(fav.cupRating ?? fav.personalRating);
        const vDate = sanitizeIsoDate(fav.visitDate || fav.visitedDate);
        return {
          placeId: fav.placeId,
          note: fav.note,
          tags: sanitizePersonalTags(fav.tags),
          ambienceTags: sanitizeAmbienceTags(fav.ambienceTags),
          noise: VALID_NOISE.includes(fav.noise) ? fav.noise : '',
          visited: isVisited,
          orderedDish: typeof fav.orderedDish === 'string' ? fav.orderedDish.slice(0, 160) : '',
          cupRating: rating,
          visitDate: vDate,
          visitStatus: isVisited
            ? 'visited'
            : VALID_VISIT_STATUS.includes(fav.visitStatus ?? '')
              ? (fav.visitStatus ?? '')
              : '',
          personalRating: rating,
          visitedDate: vDate,
          visitMemory: typeof fav.visitMemory === 'string' ? fav.visitMemory : '',
          collections: sanitizeStringList(fav.collections),
          mustTryItems: sanitizeStringList(fav.mustTryItems),
          topRank: sanitizeTopRank(fav.topRank),
          savedOn: fav.savedOn || todayIsoDate(),
        };
      }),
    );
    window.localStorage.setItem(FAVS_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadTheme(): AppTheme {
  try {
    return window.localStorage.getItem(THEME_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function saveTheme(theme: AppTheme): void {
  try {
    window.localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore storage quota errors gracefully
  }
}

const VALID_TASTE_ORDERS: TasteOrder[] = ['iced_coffee', 'hot_espresso', 'chai_snacks', 'desserts'];
const VALID_TASTE_VIBES: TasteVibe[] = ['quiet_minimal', 'cozy_warm', 'lively_aesthetic'];
const VALID_TASTE_COMPANIES: TasteCompany[] = ['solo', 'partner', 'friends', 'family'];

function sanitizeTasteProfile(value: unknown): TasteProfile | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (
    !VALID_TASTE_ORDERS.includes(raw.order as TasteOrder) ||
    !VALID_TASTE_VIBES.includes(raw.vibe as TasteVibe) ||
    !VALID_TASTE_COMPANIES.includes(raw.company as TasteCompany)
  ) {
    return null;
  }
  return {
    order: raw.order as TasteOrder,
    vibe: raw.vibe as TasteVibe,
    company: raw.company as TasteCompany,
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : todayIsoDate(),
  };
}

export function loadTasteProfile(): TasteProfile | null {
  try {
    const raw = window.localStorage.getItem(TASTE_PROFILE_KEY);
    if (!raw) return null;
    return sanitizeTasteProfile(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function saveTasteProfile(profile: TasteProfile): void {
  try {
    const clean = sanitizeTasteProfile(profile);
    if (!clean) return;
    window.localStorage.setItem(TASTE_PROFILE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearTasteProfile(): void {
  try {
    window.localStorage.removeItem(TASTE_PROFILE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function loadTasteQuizDismissed(): boolean {
  try {
    return window.localStorage.getItem(TASTE_QUIZ_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveTasteQuizDismissed(dismissed: boolean): void {
  try {
    if (dismissed) {
      window.localStorage.setItem(TASTE_QUIZ_DISMISSED_KEY, '1');
    } else {
      window.localStorage.removeItem(TASTE_QUIZ_DISMISSED_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export interface JournalBackupPayload {
  version: 1;
  exportedAt: string;
  preferences: UserPreferences;
  collections: string[];
  favourites: FavouriteRecord[];
  tasteProfile?: TasteProfile | null;
}

function sanitizeFavouritesArray(parsed: unknown): FavouriteRecord[] {
  if (!Array.isArray(parsed)) return [];
  return deduplicateTopRanks(
    parsed
      .filter(
        (item): item is Record<string, unknown> =>
          typeof item === 'object' &&
          item !== null &&
          typeof (item as Record<string, unknown>).placeId === 'string' &&
          Boolean((item as Record<string, unknown>).placeId),
      )
      .map((item) => {
        const isVisited = item.visitStatus === 'visited' || item.visited === true;
        const rating = sanitizeRating(item.cupRating ?? item.personalRating);
        const vDate = sanitizeIsoDate(
          (typeof item.visitDate === 'string' && item.visitDate) || item.visitedDate,
        );
        return {
          placeId: String(item.placeId),
          note: typeof item.note === 'string' ? item.note : '',
          tags: sanitizePersonalTags(item.tags),
          ambienceTags: sanitizeAmbienceTags(item.ambienceTags),
          noise: VALID_NOISE.includes(item.noise as NoiseLevel) ? (item.noise as NoiseLevel) : '',
          visited: isVisited,
          orderedDish: typeof item.orderedDish === 'string' ? item.orderedDish.slice(0, 160) : '',
          cupRating: rating,
          visitDate: vDate,
          visitStatus: (isVisited
            ? 'visited'
            : VALID_VISIT_STATUS.includes(item.visitStatus as VisitStatus)
              ? (item.visitStatus as VisitStatus)
              : '') as VisitStatus,
          personalRating: rating,
          visitedDate: vDate,
          visitMemory: typeof item.visitMemory === 'string' ? item.visitMemory : '',
          collections: sanitizeStringList(item.collections),
          mustTryItems: sanitizeStringList(item.mustTryItems),
          topRank: sanitizeTopRank(item.topRank),
          savedOn: typeof item.savedOn === 'string' ? item.savedOn : todayIsoDate(),
        };
      }),
  );
}

export function buildJournalBackup(
  favourites: FavouriteRecord[],
  collections: string[],
  preferences: UserPreferences,
): JournalBackupPayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    preferences,
    collections: sanitizeStringList(collections),
    favourites,
    tasteProfile: loadTasteProfile(),
  };
}

export function restoreJournalBackupFromJson(rawJson: string): {
  favourites: FavouriteRecord[];
  collections: string[];
  preferences?: UserPreferences;
  tasteProfile?: TasteProfile | null;
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Invalid backup format. Expected a Cafe Journal JSON backup.');
  }

  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.favourites) && !Array.isArray(record.collections)) {
    throw new Error('Backup file does not contain saved cafes or collections.');
  }

  const nextFavourites = Array.isArray(record.favourites)
    ? sanitizeFavouritesArray(record.favourites)
    : loadFavourites();

  const importedCollections = sanitizeStringList(record.collections);
  const mergedCollections = [...DEFAULT_COLLECTIONS];
  const seen = new Set(mergedCollections.map((c) => c.toLowerCase()));
  for (const name of importedCollections) {
    if (!seen.has(name.toLowerCase())) {
      seen.add(name.toLowerCase());
      mergedCollections.push(name);
    }
  }
  for (const fav of nextFavourites) {
    for (const board of fav.collections ?? []) {
      if (!seen.has(board.toLowerCase())) {
        seen.add(board.toLowerCase());
        mergedCollections.push(board);
      }
    }
  }

  saveFavourites(nextFavourites);
  saveCollections(mergedCollections);

  let nextPreferences: UserPreferences | undefined;
  if (typeof record.preferences === 'object' && record.preferences !== null) {
    const rawPrefs = record.preferences as Partial<UserPreferences>;
    const budget =
      rawPrefs.budget === 1 || rawPrefs.budget === 2 || rawPrefs.budget === 3 || rawPrefs.budget === 4
        ? rawPrefs.budget
        : DEFAULT_PREFERENCES.budget;
    const maxKm: RadiusKm =
      rawPrefs.maxKm === 1 || rawPrefs.maxKm === 3 || rawPrefs.maxKm === 5
        ? rawPrefs.maxKm
        : DEFAULT_PREFERENCES.maxKm;
    const minRating =
      typeof rawPrefs.minRating === 'number' && rawPrefs.minRating >= 0 && rawPrefs.minRating <= 5
        ? rawPrefs.minRating
        : DEFAULT_PREFERENCES.minRating;
    const tags = Array.isArray(rawPrefs.tags)
      ? rawPrefs.tags.filter((t): t is VibeTag => VALID_VIBES.includes(t as VibeTag))
      : [];
    const defaultTravelMode: RouteTravelMode =
      rawPrefs.defaultTravelMode && VALID_TRAVEL_MODES.includes(rawPrefs.defaultTravelMode)
        ? rawPrefs.defaultTravelMode
        : DEFAULT_PREFERENCES.defaultTravelMode!;
    nextPreferences = {budget, maxKm, minRating, tags, defaultTravelMode};
    savePreferences(nextPreferences);
  }

  let nextTasteProfile: TasteProfile | null | undefined;
  if ('tasteProfile' in record) {
    if (record.tasteProfile === null) {
      nextTasteProfile = null;
      clearTasteProfile();
    } else {
      const sanitizedProfile = sanitizeTasteProfile(record.tasteProfile);
      if (sanitizedProfile) {
        nextTasteProfile = sanitizedProfile;
        saveTasteProfile(sanitizedProfile);
      }
    }
  }

  return {
    favourites: nextFavourites,
    collections: mergedCollections,
    preferences: nextPreferences,
    tasteProfile: nextTasteProfile,
  };
}

const CACHED_CAFES_KEY = 'cafe_finder_cached_cafes_v1';
const CACHED_FAV_SPOTS_KEY = 'cafe_finder_cached_fav_spots_v1';
const CACHED_OWNER_COVERS_KEY = 'cafe_finder_cached_owner_covers_v1';
const USER_FAVS_CACHE_PREFIX = 'cafe_finder_user_favs_v1_';
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const SAFE_UID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Strips any URL containing an API key parameter before saving to localStorage.
 * Allows keyless CDN image URLs (Swiggy, Zomato, Supabase cafe-media, googleusercontent,
 * or /api/place-photo-bytes) so previously viewed cafe images cached by the service worker
 * remain resolvable offline.
 */
export function sanitizeCacheableImageUrl(url: string | null | undefined): string | null {
  if (typeof url !== 'string') return null;
  const trimmed = url.trim();
  if (!trimmed) return null;
  if (/[?&](key|api_key)=/i.test(trimmed)) return null;
  if (
    trimmed.startsWith('/api/place-photo-bytes') ||
    trimmed.startsWith('https://media-assets.swiggy.com/') ||
    trimmed.startsWith('https://b.zmtcdn.com/') ||
    trimmed.startsWith('https://lh3.googleusercontent.com/') ||
    trimmed.startsWith('https://firebasestorage.googleapis.com/')
  ) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.protocol === 'https:' &&
      (parsed.hostname.endsWith('.zmtcdn.com') ||
        (parsed.hostname.endsWith('.supabase.co') &&
          parsed.pathname.includes('/storage/v1/object/public/cafe-media/')))
    ) {
      return trimmed;
    }
  } catch {
    return null;
  }
  return null;
}

export interface CachedCafeSummary {
  id: string;
  displayName: string;
  location: {lat: number; lng: number};
  formattedAddress: string;
  rating: number | null;
  userRatingCount: number;
  priceLevel: number | null;
  priceLevelLabel: string;
  priceRangeText?: string;
  isOpenNow: boolean | null;
  weekdayDescriptions: string[];
  businessStatus: string;
  primaryType?: string;
  googleMapsURI: string;
  photoUrl?: string | null;
  editorialSummary?: string;
  reviews?: CafeReview[];
}

export interface CachedCafeSnapshot {
  savedAt: number;
  area: {
    lat: number;
    lng: number;
    label: string;
    source: 'gps' | 'typed';
  };
  cafes: CachedCafeSummary[];
}

export function loadCachedUserFavourites(uid: string): FavouriteRecord[] {
  if (!SAFE_UID_RE.test(uid)) return [];
  try {
    const raw = window.localStorage.getItem(`${USER_FAVS_CACHE_PREFIX}${uid}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return sanitizeFavouritesArray(parsed);
  } catch {
    return [];
  }
}

export function saveCachedUserFavourites(uid: string, favourites: FavouriteRecord[]): void {
  if (!SAFE_UID_RE.test(uid)) return;
  try {
    const sanitized = sanitizeFavouritesArray(favourites);
    window.localStorage.setItem(`${USER_FAVS_CACHE_PREFIX}${uid}`, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

function toCachedSummary(cafe: {
  id: string;
  displayName: string;
  location: {lat: number; lng: number};
  formattedAddress: string;
  rating: number | null;
  userRatingCount: number;
  priceLevel: number | null;
  priceLevelLabel: string;
  priceRangeText?: string;
  isOpenNow: boolean | null;
  weekdayDescriptions: string[];
  businessStatus: string;
  primaryType?: string;
  googleMapsURI: string;
  photoUrl?: string | null;
  editorialSummary?: string;
  reviews?: CafeReview[];
}): CachedCafeSummary {
  return {
    id: cafe.id,
    displayName: cafe.displayName,
    location: {lat: cafe.location.lat, lng: cafe.location.lng},
    formattedAddress: cafe.formattedAddress,
    rating: cafe.rating,
    userRatingCount: cafe.userRatingCount,
    priceLevel: cafe.priceLevel,
    priceLevelLabel: cafe.priceLevelLabel,
    ...(cafe.priceRangeText ? {priceRangeText: cafe.priceRangeText} : {}),
    isOpenNow: cafe.isOpenNow,
    weekdayDescriptions: Array.isArray(cafe.weekdayDescriptions)
      ? cafe.weekdayDescriptions.slice(0, 7)
      : [],
    businessStatus: cafe.businessStatus,
    primaryType: cafe.primaryType,
    googleMapsURI: cafe.googleMapsURI,
    photoUrl: sanitizeCacheableImageUrl(cafe.photoUrl),
    ...(cafe.editorialSummary ? {editorialSummary: cafe.editorialSummary.slice(0, 280)} : {}),
    ...(Array.isArray(cafe.reviews) && cafe.reviews.length > 0
      ? {
          reviews: cafe.reviews.slice(0, 5).map((r) => ({
            authorName: r.authorName,
            authorUri: r.authorUri ?? null,
            rating: r.rating,
            relativeTime: r.relativeTime,
            text: (r.text || '').slice(0, 500),
          })),
        }
      : {}),
  };
}

export function saveCachedCafeSnapshot(
  area: CachedCafeSnapshot['area'],
  cafes: CachedCafeSummary[],
): void {
  try {
    const cleanCafes = cafes.slice(0, 40).map((cafe) => toCachedSummary(cafe));
    const payload: CachedCafeSnapshot = {
      savedAt: Date.now(),
      area: {
        lat: area.lat,
        lng: area.lng,
        label: area.label,
        source: area.source,
      },
      cafes: cleanCafes,
    };
    window.localStorage.setItem(CACHED_CAFES_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadCachedCafeSnapshot(options?: {allowStale?: boolean}): CachedCafeSnapshot | null {
  try {
    const raw = window.localStorage.getItem(CACHED_CAFES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedCafeSnapshot>;
    if (
      typeof parsed.savedAt !== 'number' ||
      (!options?.allowStale && Date.now() - parsed.savedAt > CACHE_TTL_MS) ||
      !parsed.area ||
      typeof parsed.area.lat !== 'number' ||
      typeof parsed.area.lng !== 'number' ||
      !Array.isArray(parsed.cafes) ||
      parsed.cafes.length === 0
    ) {
      return null;
    }
    return parsed as CachedCafeSnapshot;
  } catch {
    return null;
  }
}

export function saveCachedFavouriteSpots(cafes: CachedCafeSummary[]): void {
  if (cafes.length === 0) return;
  try {
    const existing = loadCachedFavouriteSpots();
    const byId = new Map<string, CachedCafeSummary>();
    for (const item of existing) {
      byId.set(item.id, item);
    }
    for (const cafe of cafes) {
      const prev = byId.get(cafe.id);
      const next = toCachedSummary(cafe);
      if (!next.photoUrl && prev?.photoUrl) {
        next.photoUrl = prev.photoUrl;
      }
      byId.set(cafe.id, next);
    }
    const merged = Array.from(byId.values()).slice(0, 100);
    window.localStorage.setItem(
      CACHED_FAV_SPOTS_KEY,
      JSON.stringify({savedAt: Date.now(), cafes: merged}),
    );
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function loadCachedFavouriteSpots(): CachedCafeSummary[] {
  try {
    const raw = window.localStorage.getItem(CACHED_FAV_SPOTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as {savedAt?: number; cafes?: unknown};
    if (
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > CACHE_TTL_MS ||
      !Array.isArray(parsed.cafes)
    ) {
      return [];
    }
    return parsed.cafes.filter(
      (item): item is CachedCafeSummary =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as CachedCafeSummary).id === 'string' &&
        typeof (item as CachedCafeSummary).displayName === 'string',
    );
  } catch {
    return [];
  }
}

export function saveCachedOwnerCovers(covers: Record<string, string>): void {
  const entries = Object.entries(covers).filter(
    ([id, url]) => SAFE_UID_RE.test(id) && sanitizeCacheableImageUrl(url) !== null,
  );
  if (entries.length === 0) return;
  try {
    const existing = loadCachedOwnerCovers();
    const merged: Record<string, string> = {...existing};
    for (const [id, url] of entries) {
      const safe = sanitizeCacheableImageUrl(url);
      if (safe) merged[id] = safe;
    }
    window.localStorage.setItem(
      CACHED_OWNER_COVERS_KEY,
      JSON.stringify({savedAt: Date.now(), covers: merged}),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedOwnerCovers(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(CACHED_OWNER_COVERS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as {savedAt?: number; covers?: unknown};
    if (
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > CACHE_TTL_MS ||
      typeof parsed.covers !== 'object' ||
      parsed.covers === null
    ) {
      return {};
    }
    const out: Record<string, string> = {};
    for (const [id, url] of Object.entries(parsed.covers as Record<string, unknown>)) {
      if (typeof url === 'string') {
        const safe = sanitizeCacheableImageUrl(url);
        if (safe) out[id] = safe;
      }
    }
    return out;
  } catch {
    return {};
  }
}
