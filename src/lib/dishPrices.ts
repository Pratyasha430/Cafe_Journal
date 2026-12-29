import type {AppUser} from './authTypes';
import {
  handleDatabaseError,
  isOfflineError,
  isQuotaExceededError,
  isSupabaseConfigured,
  OperationType,
  supabase,
} from './supabase';
import type {
  CafeReview,
  DishPriceLog,
  FoodPricePlatform,
  LiveCafe,
  LivePriceComparisonState,
} from './types';

const ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

function generatePriceLogId(): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '')
      : `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  return `price_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128);
}

function parseDishPriceLog(row: Record<string, unknown>): DishPriceLog | null {
  const logId = typeof row.log_id === 'string' ? row.log_id : '';
  const placeId = typeof row.place_id === 'string' ? row.place_id : '';
  const userId = typeof row.user_id === 'string' ? row.user_id : '';
  const dishName = typeof row.dish_name === 'string' ? row.dish_name : '';
  const priceInr = typeof row.price_inr === 'number' ? row.price_inr : NaN;

  if (!logId || !placeId || !userId || !dishName || !Number.isFinite(priceInr)) {
    return null;
  }
  const platform: FoodPricePlatform =
    row.platform === 'swiggy' || row.platform === 'zomato' || row.platform === 'dine_in'
      ? row.platform
      : 'dine_in';

  return {
    logId,
    placeId,
    userId,
    dishName,
    platform,
    priceInr: Math.round(priceInr),
    note: typeof row.note === 'string' ? row.note : '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const priceLogsMemoryCache = new Map<string, {ts: number; logs: DishPriceLog[]}>();
const PRICE_LOGS_TTL_MS = 5 * 60 * 1000;

export async function fetchPriceLogsForPlaces(
  placeIds: string[],
  signal?: AbortSignal,
): Promise<Record<string, DishPriceLog[]>> {
  const validIds = Array.from(new Set(placeIds.filter((id) => ID_PATTERN.test(id))));
  if (validIds.length === 0 || signal?.aborted) return {};
  if (!isSupabaseConfigured || !supabase) return {};
  if (typeof navigator !== 'undefined' && !navigator.onLine) return {};

  const byPlace: Record<string, DishPriceLog[]> = {};
  const now = Date.now();
  const missingIds: string[] = [];

  for (const id of validIds) {
    const cached = priceLogsMemoryCache.get(id);
    if (cached && now - cached.ts <= PRICE_LOGS_TTL_MS) {
      if (cached.logs.length > 0) byPlace[id] = [...cached.logs];
    } else {
      missingIds.push(id);
    }
  }

  if (missingIds.length === 0) return byPlace;

  try {
    const {data, error} = await supabase
      .from('dish_price_logs')
      .select('*')
      .in('place_id', missingIds)
      .limit(200);

    if (error) {
      if (isQuotaExceededError(error)) throw error;
      return byPlace;
    }

    const chunkMap: Record<string, DishPriceLog[]> = {};
    for (const id of missingIds) chunkMap[id] = [];

    for (const row of data ?? []) {
      const parsed = parseDishPriceLog(row as Record<string, unknown>);
      if (!parsed) continue;
      if (!chunkMap[parsed.placeId]) chunkMap[parsed.placeId] = [];
      chunkMap[parsed.placeId].push(parsed);
    }

    for (const [id, list] of Object.entries(chunkMap)) {
      list.sort((a, b) => a.priceInr - b.priceInr);
      priceLogsMemoryCache.set(id, {ts: Date.now(), logs: list});
      if (list.length > 0) byPlace[id] = list;
    }
  } catch (err) {
    if (isQuotaExceededError(err)) throw err;
  }

  return byPlace;
}

export interface CreatePriceLogInput {
  placeId: string;
  dishName: string;
  platform: FoodPricePlatform;
  priceInr: number;
  note?: string;
}

export async function createDishPriceLog(
  user: AppUser,
  input: CreatePriceLogInput,
): Promise<DishPriceLog> {
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to save price logs.');
  }
  if (!ID_PATTERN.test(input.placeId)) {
    throw new Error('Invalid venue identifier.');
  }
  const cleanDish = input.dishName.trim().slice(0, 80);
  if (!cleanDish) {
    throw new Error('Please enter a dish or drink name.');
  }
  const priceInt = Math.round(Number(input.priceInr));
  if (!Number.isFinite(priceInt) || priceInt < 10 || priceInt > 50000) {
    throw new Error('Price must be between ₹10 and ₹50,000.');
  }
  const cleanNote = (input.note ?? '').trim().slice(0, 200);
  const logId = generatePriceLogId();
  const path = `dish_price_logs/${logId}`;

  const {error} = await supabase.from('dish_price_logs').insert({
    log_id: logId,
    place_id: input.placeId,
    user_id: user.uid,
    dish_name: cleanDish,
    platform: input.platform,
    price_inr: priceInt,
    note: cleanNote,
  });

  if (error) {
    if (isQuotaExceededError(error)) throw error;
    if (isOfflineError(error) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      throw new Error('You appear to be offline. Reconnect to save community price notes.');
    }
    handleDatabaseError(error, OperationType.CREATE, path);
  }

  priceLogsMemoryCache.delete(input.placeId);

  return {
    logId,
    placeId: input.placeId,
    userId: user.uid,
    dishName: cleanDish,
    platform: input.platform,
    priceInr: priceInt,
    note: cleanNote,
  };
}

export async function deleteDishPriceLog(logId: string): Promise<void> {
  if (!ID_PATTERN.test(logId)) return;
  if (!isSupabaseConfigured || !supabase) return;
  const path = `dish_price_logs/${logId}`;
  const {error} = await supabase.from('dish_price_logs').delete().eq('log_id', logId);
  if (error) {
    if (isQuotaExceededError(error)) throw error;
    if (isOfflineError(error) || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      throw new Error('You appear to be offline. Reconnect to remove community price notes.');
    }
    handleDatabaseError(error, OperationType.DELETE, path);
  }
}

export function formatPlatformLabel(platform: FoodPricePlatform): string {
  switch (platform) {
    case 'swiggy':
      return 'Swiggy';
    case 'zomato':
      return 'Zomato';
    case 'dine_in':
      return 'Dine-in';
  }
}

export function extractCityLocalityHint(formattedAddress?: string): string {
  if (!formattedAddress || /openstreetmap|address unavailable/i.test(formattedAddress)) {
    return '';
  }
  const parts = formattedAddress
    .split(',')
    .map((p) => p.replace(/\b\d{5,6}\b/g, '').trim())
    .filter((p) => p.length >= 3 && !/^(india|usa|uk|united states|united kingdom)$/i.test(p));
  if (parts.length === 0) return '';
  if (parts.length === 1) return parts[0];
  const tail = parts.slice(-3, -1);
  return tail.join(' ').trim() || parts[parts.length - 1];
}

export function buildSwiggySearchUrl(
  restaurantName: string,
  dish: string,
  formattedAddress?: string,
  directUrl?: string,
): string {
  if (directUrl && /^https:\/\/(www\.)?swiggy\.com\/(restaurants|search)\b/i.test(directUrl)) {
    return directUrl;
  }
  const area = extractCityLocalityHint(formattedAddress);
  const q = `site:swiggy.com "${restaurantName}" ${area} ${dish}`.replace(/\s+/g, ' ').trim();
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

export function buildZomatoSearchUrl(
  restaurantName: string,
  dish: string,
  formattedAddress?: string,
  directUrl?: string,
): string {
  if (directUrl && /^https:\/\/(www\.)?zomato\.com\//i.test(directUrl)) {
    return directUrl;
  }
  const area = extractCityLocalityHint(formattedAddress);
  const q = `site:zomato.com "${restaurantName}" ${area} ${dish} menu`.replace(/\s+/g, ' ').trim();
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

export function buildMagicpinSearchUrl(
  restaurantName: string,
  dish: string,
  formattedAddress?: string,
  directUrl?: string,
): string {
  if (directUrl && /^https:\/\/(www\.)?magicpin\.in\//i.test(directUrl)) {
    return directUrl;
  }
  const area = extractCityLocalityHint(formattedAddress);
  const q = `site:magicpin.in "${restaurantName}" ${area} ${dish} menu price`
    .replace(/\s+/g, ' ')
    .trim();
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

export function buildAllDeliverySearchUrl(
  restaurantName: string,
  dish: string,
  formattedAddress?: string,
): string {
  const area = extractCityLocalityHint(formattedAddress);
  const q = `"${restaurantName}" ${area} ${dish} price Swiggy Zomato Magicpin Eatsure`
    .replace(/\s+/g, ' ')
    .trim();
  return `https://www.google.com/search?q=${encodeURIComponent(q)}`;
}

const liveDishPriceSessionCache: Record<string, LivePriceComparisonState> = {};

export async function fetchLiveOnlineDishPrices(
  cafe: LiveCafe,
  dish: string,
  forceRefresh = false,
): Promise<LivePriceComparisonState> {
  const cleanDish = dish.trim();
  const cacheKey = `${cafe.id}:${cleanDish.toLowerCase()}`;
  if (!forceRefresh && liveDishPriceSessionCache[cacheKey]?.status === 'loaded') {
    return liveDishPriceSessionCache[cacheKey];
  }

  try {
    const res = await fetch('/api/compare-dish-price', {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({
        name: cafe.displayName,
        address: cafe.formattedAddress,
        dish: cleanDish,
        websiteUri: cafe.websiteURI || '',
        lat: cafe.location.lat,
        lng: cafe.location.lng,
        forceRefresh,
      }),
    });

    let data: {
      found?: boolean;
      lowestSummary?: string;
      offers?: LivePriceComparisonState['offers'];
      sources?: LivePriceComparisonState['sources'];
      message?: string;
    } = {};

    try {
      data = (await res.json()) as typeof data;
    } catch {
      data = {};
    }

    if (!res.ok) {
      const fallbackMsg =
        res.status === 429
          ? 'Live price search is temporarily busy.'
          : 'Could not check live delivery prices right now.';
      return {
        status: 'error',
        found: false,
        lowestSummary: '',
        offers: [],
        sources: [],
        errorMessage: data.message || fallbackMsg,
      };
    }

    const result: LivePriceComparisonState = {
      status: 'loaded',
      found: Boolean(data.found) && Array.isArray(data.offers) && data.offers.length > 0,
      lowestSummary: typeof data.lowestSummary === 'string' ? data.lowestSummary : '',
      offers: Array.isArray(data.offers) ? data.offers : [],
      sources: Array.isArray(data.sources) ? data.sources : [],
    };
    liveDishPriceSessionCache[cacheKey] = result;
    return result;
  } catch {
    return {
      status: 'error',
      found: false,
      lowestSummary: '',
      offers: [],
      sources: [],
      errorMessage: 'Network error while checking live online delivery prices.',
    };
  }
}

export function formatEstimatedPerPersonRange(cafe: LiveCafe): {
  dineInLabel: string;
  deliveryLabel: string;
  tierScore: number;
} {
  if (cafe.priceRangeText) {
    const nums = cafe.priceRangeText.match(/\d+/g)?.map(Number) ?? [];
    if (nums.length >= 2) {
      const min = Math.min(...nums);
      const max = Math.max(...nums);
      return {
        dineInLabel: `₹${min.toLocaleString()}–₹${max.toLocaleString()} / person`,
        deliveryLabel: `~₹${Math.round(min * 1.12).toLocaleString()}–₹${Math.round(
          max * 1.18,
        ).toLocaleString()} w/ fees`,
        tierScore: (min + max) / 2,
      };
    }
    if (nums.length === 1) {
      const v = nums[0];
      return {
        dineInLabel: `~₹${v.toLocaleString()} / person`,
        deliveryLabel: `~₹${Math.round(v * 1.15).toLocaleString()} w/ fees`,
        tierScore: v,
      };
    }
  }

  switch (cafe.priceLevel) {
    case 0:
      return {dineInLabel: 'Free / Tasting', deliveryLabel: 'Check apps', tierScore: 50};
    case 1:
      return {
        dineInLabel: '₹150–₹300 / person',
        deliveryLabel: '~₹190–₹360 delivered',
        tierScore: 225,
      };
    case 2:
      return {
        dineInLabel: '₹300–₹700 / person',
        deliveryLabel: '~₹360–₹820 delivered',
        tierScore: 500,
      };
    case 3:
      return {
        dineInLabel: '₹700–₹1,400 / person',
        deliveryLabel: '~₹820–₹1,620 delivered',
        tierScore: 1050,
      };
    case 4:
      return {
        dineInLabel: '₹1,400+ / person',
        deliveryLabel: '~₹1,600+ delivered',
        tierScore: 1600,
      };
    default:
      return {
        dineInLabel: '₹250–₹600 est. / person',
        deliveryLabel: '~₹310–₹720 delivered',
        tierScore: 475,
      };
  }
}

const QUALITY_KEYWORDS = [
  'delicious',
  'amazing',
  'fresh',
  'tasty',
  'recommend',
  'must try',
  'love',
  'loved',
  'best',
  'awesome',
  'great',
  'worth',
  'authentic',
  'creamy',
  'crispy',
  'brew',
];

export function pickDishReviewSnippet(
  cafe: LiveCafe,
  craving: string,
  dietaryTags: string[] = [],
): {review: CafeReview; matchesDishWord: boolean} | null {
  const reviews = (cafe.reviews ?? []).filter((r) => r.text && r.text.trim().length > 10);
  if (reviews.length === 0) return null;

  const cravingWords = craving
    .toLowerCase()
    .split(/[\s,/]+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 3);
  const dietaryWords = dietaryTags
    .map((t) => t.toLowerCase().trim())
    .filter((w) => w.length >= 3);

  let bestReview = reviews[0];
  let bestScore = -1;
  let bestMatchedDish = false;

  for (const rev of reviews) {
    const lower = rev.text.toLowerCase();
    let score = (rev.rating ?? 4) * 2;
    let matchedDish = false;

    for (const word of cravingWords) {
      if (lower.includes(word)) {
        score += 30;
        matchedDish = true;
      }
    }
    for (const tagWord of dietaryWords) {
      if (lower.includes(tagWord)) {
        score += 12;
      }
    }
    for (const kw of QUALITY_KEYWORDS) {
      if (lower.includes(kw)) {
        score += 4;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestReview = rev;
      bestMatchedDish = matchedDish;
    }
  }

  return {review: bestReview, matchesDishWord: bestMatchedDish};
}

export function pickBestValuePlaceId(
  cafes: LiveCafe[],
  priceLogsByPlace: Record<string, DishPriceLog[]>,
): string | null {
  if (cafes.length < 2) return cafes[0]?.id ?? null;

  let bestId: string | null = null;
  let bestScore = -Infinity;

  for (const cafe of cafes) {
    const logs = priceLogsByPlace[cafe.id] ?? [];
    const lowestLogged = logs.length > 0 ? Math.min(...logs.map((l) => l.priceInr)) : null;
    const {tierScore} = formatEstimatedPerPersonRange(cafe);
    const effectiveCost = lowestLogged ?? tierScore;

    const rating = cafe.rating ?? 3.8;
    if (rating < 3.6) continue;

    const affordabilityBonus = Math.max(0, 1500 - effectiveCost) / 250;
    const ratingBonus = rating * 2.2;
    const loggedBoost = lowestLogged !== null ? 0.6 : 0;
    const valueScore = affordabilityBonus + ratingBonus + loggedBoost;

    if (valueScore > bestScore) {
      bestScore = valueScore;
      bestId = cafe.id;
    }
  }

  return bestId;
}
