import type {AppUser} from './authTypes';
import {
  handleDatabaseError,
  isOfflineError,
  isQuotaExceededError,
  isSupabaseConfigured,
  OperationType,
  supabase,
} from './supabase';
import type {UserFoodPreferences} from './types';

export const CRAVING_PRESET_ITEMS: string[] = [
  'Cold Brew',
  'Cheesecake',
  'Pasta',
  'Momos',
  'Biryani',
  'Sourdough',
  'Vegan',
  'Dessert',
];

export const DIETARY_TAG_OPTIONS: string[] = [
  'Vegetarian',
  'Vegan',
  'Eggless',
  'Gluten-Free',
  'Dairy-Free',
  'Jain',
];

const GUEST_CRAVINGS_KEY = 'cafe_journal_guest_cravings_v1';
const USER_CRAVINGS_KEY_PREFIX = 'cafe_journal_user_cravings_v1_';
const SAFE_UID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export function normalizeFoodList(
  items: string[],
  maxItems: number,
  maxItemLen: number,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const clean = raw.trim().slice(0, maxItemLen);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeFoodPrefs(raw: Partial<UserFoodPreferences>): UserFoodPreferences {
  return {
    cravings: Array.isArray(raw.cravings)
      ? normalizeFoodList(
          raw.cravings.filter((x): x is string => typeof x === 'string'),
          20,
          50,
        )
      : [],
    dietaryTags: Array.isArray(raw.dietaryTags)
      ? normalizeFoodList(
          raw.dietaryTags.filter((x): x is string => typeof x === 'string'),
          12,
          40,
        )
      : [],
    activeCraving:
      typeof raw.activeCraving === 'string'
        ? raw.activeCraving.trim().slice(0, 50)
        : '',
  };
}

export function loadGuestFoodPreferences(): UserFoodPreferences {
  try {
    const raw = localStorage.getItem(GUEST_CRAVINGS_KEY);
    if (!raw) return {cravings: [], dietaryTags: [], activeCraving: ''};
    return sanitizeFoodPrefs(JSON.parse(raw) as Partial<UserFoodPreferences>);
  } catch {
    return {cravings: [], dietaryTags: [], activeCraving: ''};
  }
}

export function saveGuestFoodPreferences(prefs: UserFoodPreferences): void {
  try {
    const sanitized = sanitizeFoodPrefs(prefs);
    localStorage.setItem(GUEST_CRAVINGS_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadCachedUserFoodPreferences(uid: string): UserFoodPreferences | null {
  if (!SAFE_UID_PATTERN.test(uid)) return null;
  try {
    const raw = localStorage.getItem(`${USER_CRAVINGS_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    return sanitizeFoodPrefs(JSON.parse(raw) as Partial<UserFoodPreferences>);
  } catch {
    return null;
  }
}

export function saveCachedUserFoodPreferences(uid: string, prefs: UserFoodPreferences): void {
  if (!SAFE_UID_PATTERN.test(uid)) return;
  try {
    const sanitized = sanitizeFoodPrefs(prefs);
    localStorage.setItem(`${USER_CRAVINGS_KEY_PREFIX}${uid}`, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadUserFoodPreferences(
  uid: string,
): Promise<{prefs: UserFoodPreferences; existsInCloud: boolean}> {
  if (!SAFE_UID_PATTERN.test(uid)) {
    return {prefs: {cravings: [], dietaryTags: [], activeCraving: ''}, existsInCloud: false};
  }

  const cached = loadCachedUserFoodPreferences(uid);
  const offlineNow = typeof navigator !== 'undefined' && !navigator.onLine;
  if (!isSupabaseConfigured || !supabase || offlineNow) {
    return {
      prefs: cached ?? {cravings: [], dietaryTags: [], activeCraving: ''},
      existsInCloud: Boolean(cached),
    };
  }

  try {
    const {data, error} = await supabase
      .from('user_food_profiles')
      .select('cravings, dietary_tags, active_craving')
      .eq('user_id', uid)
      .maybeSingle();

    if (error) {
      if (isQuotaExceededError(error)) throw error;
      if (isOfflineError(error)) {
        return {
          prefs: cached ?? {cravings: [], dietaryTags: [], activeCraving: ''},
          existsInCloud: Boolean(cached),
        };
      }
      if (cached) return {prefs: cached, existsInCloud: false};
      handleDatabaseError(error, OperationType.GET, `user_food_profiles/${uid}`);
    }

    if (!data) {
      return {
        prefs: cached ?? {cravings: [], dietaryTags: [], activeCraving: ''},
        existsInCloud: false,
      };
    }

    const prefs = sanitizeFoodPrefs({
      cravings: Array.isArray(data.cravings) ? (data.cravings as string[]) : [],
      dietaryTags: Array.isArray(data.dietary_tags) ? (data.dietary_tags as string[]) : [],
      activeCraving: typeof data.active_craving === 'string' ? data.active_craving : '',
    });
    saveCachedUserFoodPreferences(uid, prefs);
    return {prefs, existsInCloud: true};
  } catch (error) {
    if (isQuotaExceededError(error)) throw error;
    if (cached) return {prefs: cached, existsInCloud: false};
    return {prefs: {cravings: [], dietaryTags: [], activeCraving: ''}, existsInCloud: false};
  }
}

export async function saveUserFoodPreferences(
  user: AppUser,
  prefs: UserFoodPreferences,
): Promise<void> {
  if (!SAFE_UID_PATTERN.test(user.uid)) {
    throw new Error('Invalid user account identifier.');
  }

  const sanitized = sanitizeFoodPrefs(prefs);
  saveCachedUserFoodPreferences(user.uid, sanitized);

  const offlineNow = typeof navigator !== 'undefined' && !navigator.onLine;
  if (!isSupabaseConfigured || !supabase || offlineNow) {
    return;
  }

  const {error} = await supabase.from('user_food_profiles').upsert(
    {
      user_id: user.uid,
      cravings: sanitized.cravings,
      dietary_tags: sanitized.dietaryTags,
      active_craving: sanitized.activeCraving,
      updated_at: new Date().toISOString(),
    },
    {onConflict: 'user_id'},
  );

  if (error) {
    if (isQuotaExceededError(error)) throw error;
    if (isOfflineError(error)) return;
    handleDatabaseError(error, OperationType.WRITE, `user_food_profiles/${user.uid}`);
  }
}
