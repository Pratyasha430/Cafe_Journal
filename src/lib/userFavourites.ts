import type {AppUser} from './authTypes';
import {
  handleDatabaseError,
  isOfflineError,
  isSupabaseConfigured,
  OperationType,
  supabase,
} from './supabase';
import {loadCachedUserFavourites, saveCachedUserFavourites, todayIsoDate} from './storage';
import {sanitizePersonalTags} from './moodTags';
import type {
  AmbienceGroupTag,
  FavouriteRecord,
  NoiseLevel,
  VisitStatus,
} from './types';

type Unsubscribe = () => void;

const VALID_AMBIENCE_TAGS: AmbienceGroupTag[] = [
  'couple_friendly',
  'solo',
  'friends',
  'family_friendly',
];
const VALID_NOISE: NoiseLevel[] = ['', 'quiet', 'moderate', 'lively'];

function sanitizeStringList(value: unknown, maxItems = 20, maxLen = 80): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim().slice(0, maxLen);
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeIsoDate(value: unknown, fallback = ''): string {
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return value;
  }
  return fallback;
}

function sanitizeAmbienceTags(value: unknown): AmbienceGroupTag[] {
  if (!Array.isArray(value)) return [];
  const out: AmbienceGroupTag[] = [];
  for (const t of value) {
    if (VALID_AMBIENCE_TAGS.includes(t as AmbienceGroupTag) && !out.includes(t as AmbienceGroupTag)) {
      out.push(t as AmbienceGroupTag);
      if (out.length >= 4) break;
    }
  }
  return out;
}

function sanitizeRating(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded >= 1 && rounded <= 5 ? rounded : null;
}

function sanitizeTopRank(value: unknown): 1 | 2 | 3 | null {
  return value === 1 || value === 2 || value === 3 ? value : null;
}

function mapRowToFavourite(row: Record<string, unknown>): FavouriteRecord {
  const isVisited = row.visit_status === 'visited' || row.visited === true;
  const resolvedVisitStatus: VisitStatus = isVisited
    ? 'visited'
    : row.visit_status === 'want_to_go'
      ? 'want_to_go'
      : '';
  const resolvedRating = sanitizeRating(row.cup_rating ?? row.personal_rating);
  const resolvedVisitDate = sanitizeIsoDate(
    (typeof row.visit_date === 'string' && row.visit_date) || row.visited_date,
    '',
  );
  const resolvedOrderedDish =
    typeof row.ordered_dish === 'string' ? row.ordered_dish.slice(0, 160) : '';

  return {
    placeId: typeof row.place_id === 'string' ? row.place_id : '',
    note: typeof row.note === 'string' ? row.note : '',
    tags: sanitizePersonalTags(row.tags),
    ambienceTags: sanitizeAmbienceTags(row.ambience_tags),
    noise: VALID_NOISE.includes(row.noise as NoiseLevel) ? (row.noise as NoiseLevel) : '',
    visited: isVisited,
    orderedDish: resolvedOrderedDish,
    cupRating: resolvedRating,
    visitDate: resolvedVisitDate,
    visitStatus: resolvedVisitStatus,
    personalRating: resolvedRating,
    visitedDate: resolvedVisitDate,
    visitMemory: typeof row.visit_memory === 'string' ? row.visit_memory : '',
    collections: sanitizeStringList(row.collections, 20, 60),
    mustTryItems: sanitizeStringList(row.must_try_items, 20, 80),
    topRank: sanitizeTopRank(row.top_rank),
    savedOn: sanitizeIsoDate(row.saved_on, todayIsoDate()),
  };
}

function toDbPayload(userId: string, record: FavouriteRecord) {
  const isVisited = record.visitStatus === 'visited' || Boolean(record.visited);
  const resolvedVisitStatus: VisitStatus = isVisited
    ? 'visited'
    : record.visitStatus === 'want_to_go'
      ? 'want_to_go'
      : '';
  const resolvedRating = sanitizeRating(record.cupRating ?? record.personalRating);
  const resolvedVisitDate = sanitizeIsoDate(record.visitDate || record.visitedDate, '');
  const resolvedOrderedDish =
    typeof record.orderedDish === 'string' ? record.orderedDish.trim().slice(0, 160) : '';

  return {
    user_id: userId,
    place_id: record.placeId,
    note: typeof record.note === 'string' ? record.note.slice(0, 1000) : '',
    tags: sanitizePersonalTags(record.tags),
    ambience_tags: sanitizeAmbienceTags(record.ambienceTags),
    noise: VALID_NOISE.includes(record.noise) ? record.noise : '',
    visited: isVisited,
    ordered_dish: resolvedOrderedDish,
    cup_rating: resolvedRating,
    visit_date: resolvedVisitDate,
    visit_status: resolvedVisitStatus,
    personal_rating: resolvedRating,
    visited_date: resolvedVisitDate,
    visit_memory: typeof record.visitMemory === 'string' ? record.visitMemory.slice(0, 1000) : '',
    collections: sanitizeStringList(record.collections, 20, 60),
    must_try_items: sanitizeStringList(record.mustTryItems, 20, 80),
    top_rank: sanitizeTopRank(record.topRank),
    saved_on: sanitizeIsoDate(record.savedOn, todayIsoDate()),
    updated_at: new Date().toISOString(),
  };
}

export function subscribeUserFavourites(
  uid: string,
  onData: (records: FavouriteRecord[]) => void,
  onError: (message: string) => void,
): Unsubscribe {
  if (!isSupabaseConfigured || !supabase) {
    onData(loadCachedUserFavourites(uid));
    return () => {};
  }

  let active = true;

  const fetchAll = async () => {
    if (!supabase || !active) return;
    try {
      const {data, error} = await supabase
        .from('user_favourites')
        .select('*')
        .eq('user_id', uid)
        .order('saved_on', {ascending: false})
        .limit(200);

      if (error) {
        if ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineError(error)) {
          return;
        }
        onError(error.message || 'Could not load your saved favourites.');
        return;
      }

      if (!active) return;
      const list = (data ?? []).map((row) => mapRowToFavourite(row as Record<string, unknown>));
      saveCachedUserFavourites(uid, list);
      onData(list);
    } catch (err) {
      if ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineError(err)) {
        return;
      }
      onError(err instanceof Error ? err.message : 'Could not load your saved favourites.');
    }
  };

  void fetchAll();

  const channel = supabase
    .channel(`user_favourites_${uid}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'user_favourites',
        filter: `user_id=eq.${uid}`,
      },
      () => {
        void fetchAll();
      },
    )
    .subscribe();

  return () => {
    active = false;
    void supabase?.removeChannel(channel);
  };
}

export async function saveUserFavouriteDoc(
  user: AppUser,
  record: FavouriteRecord,
  _isExisting: boolean,
): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to sync favourites.');
  }
  const path = `user_favourites/${user.uid}/${record.placeId}`;
  const payload = toDbPayload(user.uid, record);
  const {error} = await supabase
    .from('user_favourites')
    .upsert(payload, {onConflict: 'user_id,place_id'});
  if (error) {
    if (isOfflineError(error) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      throw error;
    }
    handleDatabaseError(error, OperationType.WRITE, path);
  }
}

export async function deleteUserFavouriteDoc(user: AppUser, placeId: string): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to sync favourites.');
  }
  const path = `user_favourites/${user.uid}/${placeId}`;
  const {error} = await supabase
    .from('user_favourites')
    .delete()
    .eq('user_id', user.uid)
    .eq('place_id', placeId);
  if (error) {
    if (isOfflineError(error) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      throw error;
    }
    handleDatabaseError(error, OperationType.DELETE, path);
  }
}
