import {getCurrentAppUser, isSupabaseConfigured, supabase} from './supabase';
import type {CafeReview} from './types';

export interface CafeIntelRecord {
  placeId: string;
  cafeName: string;
  weekdayDescriptions: string[];
  rating: number | null;
  userRatingCount: number;
  reviews: CafeReview[];
  sourceLabel: string;
  updatedAt?: string;
}

export interface CafeUserReviewRecord {
  reviewId: string;
  placeId: string;
  userId: string;
  authorName: string;
  rating: number;
  text: string;
  createdAt: string;
}

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const MON_FIRST_ORDER = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

const INTEL_STORAGE_KEY = 'cafe_finder_intel_cache_v1';
const USER_REVIEWS_STORAGE_KEY = 'cafe_finder_user_reviews_v1';
const MAX_LOCAL_INTEL = 120;

const intelMemoryCache = new Map<string, CafeIntelRecord>();
const userReviewsMemoryCache = new Map<string, CafeUserReviewRecord[]>();
const syncedFingerprintByPlaceId = new Map<string, string>();
let localIntelHydrated = false;
let localReviewsHydrated = false;

function hydrateLocalIntel(): void {
  if (localIntelHydrated || typeof window === 'undefined') return;
  localIntelHydrated = true;
  try {
    const raw = window.localStorage.getItem(INTEL_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CafeIntelRecord>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [id, rec] of Object.entries(parsed)) {
      if (rec && typeof rec.placeId === 'string') {
        intelMemoryCache.set(id, rec);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function persistLocalIntel(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(intelMemoryCache.entries()).slice(-MAX_LOCAL_INTEL);
    window.localStorage.setItem(INTEL_STORAGE_KEY, JSON.stringify(Object.fromEntries(entries)));
  } catch {
    // Ignore quota errors
  }
}

function hydrateLocalUserReviews(): void {
  if (localReviewsHydrated || typeof window === 'undefined') return;
  localReviewsHydrated = true;
  try {
    const raw = window.localStorage.getItem(USER_REVIEWS_STORAGE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, CafeUserReviewRecord[]>;
    if (!parsed || typeof parsed !== 'object') return;
    for (const [id, list] of Object.entries(parsed)) {
      if (Array.isArray(list)) {
        userReviewsMemoryCache.set(id, list);
      }
    }
  } catch {
    // Ignore storage errors
  }
}

function persistLocalUserReviews(): void {
  if (typeof window === 'undefined') return;
  try {
    const entries = Array.from(userReviewsMemoryCache.entries()).slice(-MAX_LOCAL_INTEL);
    window.localStorage.setItem(
      USER_REVIEWS_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    // Ignore quota errors
  }
}

function parseClockMinutes(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!m) return null;
  let hours = Number(m[1]);
  const minutes = m[2] ? Number(m[2]) : 0;
  const meridiem = m[3]?.toUpperCase();
  if (!Number.isFinite(hours) || !Number.isFinite(minutes) || minutes < 0 || minutes > 59) {
    return null;
  }
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === 'PM' && hours !== 12) hours += 12;
    if (meridiem === 'AM' && hours === 12) hours = 0;
  } else if (hours < 0 || hours > 24) {
    return null;
  }
  return hours * 60 + minutes;
}

export function formatTime24To12(hhmm: string): string {
  const m = hhmm.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return hhmm.trim();
  let hours = Number(m[1]);
  const mins = m[2];
  if (!Number.isFinite(hours) || hours < 0 || hours > 23) return hhmm.trim();
  const meridiem = hours >= 12 ? 'PM' : 'AM';
  hours = hours % 12 || 12;
  return `${hours}:${mins} ${meridiem}`;
}

export function buildUniformWeekdayDescriptions(openHhmm: string, closeHhmm: string): string[] {
  const openLabel = formatTime24To12(openHhmm);
  const closeLabel = formatTime24To12(closeHhmm);
  return MON_FIRST_ORDER.map((day) => `${day}: ${openLabel} – ${closeLabel}`);
}

export function computeIsOpenNowFromWeekdays(
  weekdayDescriptions: string[] | undefined | null,
  nowDate: Date = new Date(),
): boolean | null {
  if (!Array.isArray(weekdayDescriptions) || weekdayDescriptions.length === 0) {
    return null;
  }
  const todayName = WEEKDAY_NAMES[nowDate.getDay()].toLowerCase();
  const line = weekdayDescriptions.find((l) => l.trim().toLowerCase().startsWith(`${todayName}:`));
  if (!line) return null;

  const colonIdx = line.indexOf(':');
  const spec = colonIdx >= 0 ? line.slice(colonIdx + 1).trim() : '';
  if (!spec) return null;
  if (/open\s*24\s*hours/i.test(spec)) return true;
  if (/^closed$/i.test(spec)) return false;

  const nowMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  const ranges = spec.split(',').map((s) => s.trim()).filter(Boolean);
  let parsedAny = false;

  for (const range of ranges) {
    const parts = range.split(/\s*[–—-]\s*|\s+to\s+/i);
    if (parts.length !== 2) continue;
    const startMin = parseClockMinutes(parts[0]);
    const endMin = parseClockMinutes(parts[1]);
    if (startMin === null || endMin === null) continue;
    parsedAny = true;

    if (endMin > startMin) {
      if (nowMinutes >= startMin && nowMinutes < endMin) return true;
    } else if (endMin < startMin) {
      // Overnight window, e.g., 6:00 PM – 2:00 AM
      if (nowMinutes >= startMin || nowMinutes < endMin) return true;
    } else {
      return true;
    }
  }

  return parsedAny ? false : null;
}

function normalizeReviews(raw: unknown): CafeReview[] {
  if (!Array.isArray(raw)) return [];
  const out: CafeReview[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const text = typeof obj.text === 'string' ? obj.text.trim() : '';
    const authorName = typeof obj.authorName === 'string' ? obj.authorName.trim() : 'Guest';
    const ratingRaw = typeof obj.rating === 'number' && Number.isFinite(obj.rating) ? obj.rating : null;
    if (!text && ratingRaw === null) continue;
    out.push({
      authorName: authorName || 'Guest',
      authorUri: typeof obj.authorUri === 'string' ? obj.authorUri : null,
      rating: ratingRaw,
      relativeTime: typeof obj.relativeTime === 'string' ? obj.relativeTime : '',
      text,
    });
    if (out.length >= 10) break;
  }
  return out;
}

function normalizeWeekdays(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .map((v) => v.trim())
    .slice(0, 7);
}

function mapIntelRow(row: Record<string, unknown>): CafeIntelRecord | null {
  const placeId = typeof row.place_id === 'string' ? row.place_id.trim() : '';
  if (!placeId) return null;
  const ratingVal =
    typeof row.rating === 'number'
      ? row.rating
      : typeof row.rating === 'string' && row.rating.trim()
        ? Number(row.rating)
        : null;
  return {
    placeId,
    cafeName: typeof row.cafe_name === 'string' ? row.cafe_name : '',
    weekdayDescriptions: normalizeWeekdays(row.weekday_descriptions),
    rating: ratingVal !== null && Number.isFinite(ratingVal) && ratingVal > 0 ? ratingVal : null,
    userRatingCount:
      typeof row.user_rating_count === 'number' && Number.isFinite(row.user_rating_count)
        ? Math.max(0, Math.round(row.user_rating_count))
        : 0,
    reviews: normalizeReviews(row.reviews),
    sourceLabel: typeof row.source_label === 'string' ? row.source_label : '',
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : undefined,
  };
}

export function getCachedCafeIntel(placeId: string): CafeIntelRecord | null {
  hydrateLocalIntel();
  return intelMemoryCache.get(placeId) ?? null;
}

export async function fetchCafeIntel(placeId: string): Promise<CafeIntelRecord | null> {
  hydrateLocalIntel();
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  if (!placeId || offline || !isSupabaseConfigured || !supabase) {
    return intelMemoryCache.get(placeId) ?? null;
  }
  try {
    const {data, error} = await supabase
      .from('cafe_intel_cache')
      .select(
        'place_id, cafe_name, weekday_descriptions, rating, user_rating_count, reviews, source_label, updated_at',
      )
      .eq('place_id', placeId)
      .maybeSingle();
    if (error || !data) return intelMemoryCache.get(placeId) ?? null;
    const mapped = mapIntelRow(data as Record<string, unknown>);
    if (mapped) {
      intelMemoryCache.set(placeId, mapped);
      persistLocalIntel();
    }
    return mapped;
  } catch {
    return intelMemoryCache.get(placeId) ?? null;
  }
}

export async function fetchCafeIntelBatch(
  placeIds: string[],
): Promise<Record<string, CafeIntelRecord>> {
  hydrateLocalIntel();
  const uniqueIds = Array.from(new Set(placeIds.filter((id) => typeof id === 'string' && id.trim())));
  const result: Record<string, CafeIntelRecord> = {};
  for (const id of uniqueIds) {
    const mem = intelMemoryCache.get(id);
    if (mem) result[id] = mem;
  }
  if (uniqueIds.length === 0 || !isSupabaseConfigured || !supabase) {
    return result;
  }

  const CHUNK_SIZE = 50;
  let updated = false;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    try {
      const {data, error} = await supabase
        .from('cafe_intel_cache')
        .select(
          'place_id, cafe_name, weekday_descriptions, rating, user_rating_count, reviews, source_label, updated_at',
        )
        .in('place_id', chunk);
      if (error || !Array.isArray(data)) continue;
      for (const row of data) {
        const mapped = mapIntelRow(row as Record<string, unknown>);
        if (mapped) {
          intelMemoryCache.set(mapped.placeId, mapped);
          result[mapped.placeId] = mapped;
          updated = true;
        }
      }
    } catch {
      // Keep UI responsive if Supabase batch read fails
    }
  }
  if (updated) persistLocalIntel();
  return result;
}

export async function saveCafeIntel(params: {
  placeId: string;
  cafeName?: string;
  weekdayDescriptions?: string[];
  rating?: number | null;
  userRatingCount?: number;
  reviews?: CafeReview[];
  sourceLabel?: string;
  forceOverwriteHours?: boolean;
}): Promise<boolean> {
  const user = getCurrentAppUser();
  if (!user || !params.placeId || !isSupabaseConfigured || !supabase) {
    return false;
  }

  const incomingWeekdays = normalizeWeekdays(params.weekdayDescriptions);
  const incomingReviews = normalizeReviews(params.reviews);
  const incomingRating =
    typeof params.rating === 'number' && Number.isFinite(params.rating) && params.rating > 0 && params.rating <= 5
      ? Number(params.rating.toFixed(1))
      : null;
  const incomingCount =
    typeof params.userRatingCount === 'number' && Number.isFinite(params.userRatingCount)
      ? Math.max(0, Math.round(params.userRatingCount))
      : 0;

  if (
    incomingWeekdays.length === 0 &&
    incomingReviews.length === 0 &&
    incomingRating === null &&
    incomingCount === 0
  ) {
    return false;
  }

  // Deduplicate identical background auto-syncs within this session
  const fingerprint = JSON.stringify({
    w: incomingWeekdays,
    r: incomingRating,
    c: incomingCount,
    rev: incomingReviews.length,
    f: Boolean(params.forceOverwriteHours),
  });
  if (!params.forceOverwriteHours && syncedFingerprintByPlaceId.get(params.placeId) === fingerprint) {
    return false;
  }

  try {
    const existing = intelMemoryCache.get(params.placeId) ?? (await fetchCafeIntel(params.placeId));

    const mergedWeekdays =
      params.forceOverwriteHours && incomingWeekdays.length > 0
        ? incomingWeekdays
        : incomingWeekdays.length >= (existing?.weekdayDescriptions.length ?? 0) && incomingWeekdays.length > 0
          ? incomingWeekdays
          : (existing?.weekdayDescriptions ?? []);

    const mergedReviews =
      incomingReviews.length >= (existing?.reviews.length ?? 0) && incomingReviews.length > 0
        ? incomingReviews
        : (existing?.reviews ?? []);

    const mergedRating = incomingRating ?? existing?.rating ?? null;
    const mergedCount = Math.max(incomingCount, existing?.userRatingCount ?? 0);
    const mergedSource =
      params.forceOverwriteHours
        ? params.sourceLabel || 'community'
        : params.sourceLabel || existing?.sourceLabel || '';

    const payload = {
      place_id: params.placeId,
      cafe_name: (params.cafeName || existing?.cafeName || '').slice(0, 140),
      weekday_descriptions: mergedWeekdays,
      rating: mergedRating,
      user_rating_count: mergedCount,
      reviews: mergedReviews,
      source_label: mergedSource.slice(0, 40),
      updated_by_uid: user.uid,
      updated_at: new Date().toISOString(),
    };

    const {error} = await supabase.from('cafe_intel_cache').upsert(payload, {
      onConflict: 'place_id',
    });
    if (error) return false;

    syncedFingerprintByPlaceId.set(params.placeId, fingerprint);
    intelMemoryCache.set(params.placeId, {
      placeId: params.placeId,
      cafeName: payload.cafe_name,
      weekdayDescriptions: mergedWeekdays,
      rating: mergedRating,
      userRatingCount: mergedCount,
      reviews: mergedReviews,
      sourceLabel: mergedSource,
      updatedAt: payload.updated_at,
    });
    persistLocalIntel();
    return true;
  } catch {
    return false;
  }
}

export function formatRelativeTime(isoDate: string): string {
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) return 'Recently';
  const diffSec = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.round(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.round(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.round(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  try {
    return new Date(ts).toLocaleDateString(undefined, {month: 'short', year: 'numeric'});
  } catch {
    return 'Recently';
  }
}

export async function fetchCafeUserReviews(placeId: string): Promise<CafeUserReviewRecord[]> {
  hydrateLocalUserReviews();
  const cached = userReviewsMemoryCache.get(placeId) ?? [];
  const offline = typeof navigator !== 'undefined' && !navigator.onLine;
  if (!placeId || offline || !isSupabaseConfigured || !supabase) return cached;
  try {
    const {data, error} = await supabase
      .from('cafe_user_reviews')
      .select('review_id, place_id, user_id, author_name, rating, text, created_at')
      .eq('place_id', placeId)
      .order('created_at', {ascending: false})
      .limit(30);
    if (error || !Array.isArray(data)) return cached;
    const mapped = data
      .filter((r) => r && typeof r.review_id === 'string')
      .map((r) => ({
        reviewId: String(r.review_id),
        placeId: String(r.place_id),
        userId: String(r.user_id),
        authorName: typeof r.author_name === 'string' && r.author_name.trim() ? r.author_name : 'Journal member',
        rating: Number(r.rating) || 5,
        text: typeof r.text === 'string' ? r.text : '',
        createdAt: typeof r.created_at === 'string' ? r.created_at : new Date().toISOString(),
      }));
    userReviewsMemoryCache.set(placeId, mapped);
    persistLocalUserReviews();
    return mapped;
  } catch {
    return cached;
  }
}

export async function addCafeUserReview(params: {
  placeId: string;
  authorName: string;
  rating: number;
  text: string;
}): Promise<CafeUserReviewRecord> {
  const user = getCurrentAppUser();
  if (!user || !isSupabaseConfigured || !supabase) {
    throw new Error('Please sign in to post a review.');
  }
  const cleanText = params.text.trim();
  if (cleanText.length < 2) {
    throw new Error('Please write a short review (at least 2 characters).');
  }
  const clampedRating = Math.max(1, Math.min(5, Math.round(params.rating)));
  const cleanAuthor =
    params.authorName.trim().slice(0, 80) ||
    user.displayName?.trim().slice(0, 80) ||
    (user.email ? user.email.split('@')[0].slice(0, 40) : 'Journal member');

  const reviewId = `rev_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const nowIso = new Date().toISOString();

  const {error} = await supabase.from('cafe_user_reviews').insert({
    review_id: reviewId,
    place_id: params.placeId,
    user_id: user.uid,
    author_name: cleanAuthor,
    rating: clampedRating,
    text: cleanText.slice(0, 1000),
    created_at: nowIso,
    updated_at: nowIso,
  });
  if (error) {
    throw new Error(error.message || 'Could not save your review right now.');
  }

  return {
    reviewId,
    placeId: params.placeId,
    userId: user.uid,
    authorName: cleanAuthor,
    rating: clampedRating,
    text: cleanText.slice(0, 1000),
    createdAt: nowIso,
  };
}

export async function deleteCafeUserReview(reviewId: string): Promise<void> {
  const user = getCurrentAppUser();
  if (!user || !isSupabaseConfigured || !supabase) {
    throw new Error('Please sign in to delete your review.');
  }
  const {error} = await supabase
    .from('cafe_user_reviews')
    .delete()
    .eq('review_id', reviewId)
    .eq('user_id', user.uid);
  if (error) {
    throw new Error(error.message || 'Could not delete review.');
  }
}
