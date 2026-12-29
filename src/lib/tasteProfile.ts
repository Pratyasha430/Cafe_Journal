import {getEffectiveAmbienceTags} from './ambience';
import {hasPersonalTag} from './moodTags';
import type {
  AmbienceGroupTag,
  FavouriteRecord,
  LiveCafe,
  TasteCompany,
  TasteOrder,
  TasteProfile,
  TasteVibe,
} from './types';

export interface TasteOption<T extends string> {
  id: T;
  label: string;
  hint: string;
}

export const TASTE_ORDER_OPTIONS: TasteOption<TasteOrder>[] = [
  {id: 'iced_coffee', label: 'Iced Coffee', hint: 'Cold brew, iced lattes & crisp refreshers'},
  {id: 'hot_espresso', label: 'Hot Espresso', hint: 'Pour-overs, flat whites & specialty roasts'},
  {id: 'chai_snacks', label: 'Chai & Snacks', hint: 'Spiced chai, buns & casual bites'},
  {id: 'desserts', label: 'Desserts', hint: 'Pastries, waffles, cakes & sweet treats'},
];

export const TASTE_VIBE_OPTIONS: TasteOption<TasteVibe>[] = [
  {id: 'quiet_minimal', label: 'Quiet & Minimal', hint: 'Calm corners for reading, work or focus'},
  {id: 'cozy_warm', label: 'Cozy & Warm', hint: 'Soft lighting, comfy seats & unhurried chats'},
  {id: 'lively_aesthetic', label: 'Lively & Aesthetic', hint: 'Buzzing tables, patios & photo-worthy spots'},
];

export const TASTE_COMPANY_OPTIONS: TasteOption<TasteCompany>[] = [
  {id: 'solo', label: 'Solo', hint: 'Table for one with your thoughts or laptop'},
  {id: 'partner', label: 'Partner', hint: 'Date spots & intimate conversations'},
  {id: 'friends', label: 'Friends', hint: 'Catch-ups, snacks & group tables'},
  {id: 'family', label: 'Family', hint: 'Relaxed seating, brunch & all-ages treats'},
];

const ORDER_LABELS: Record<TasteOrder, string> = {
  iced_coffee: 'Iced Coffee',
  hot_espresso: 'Hot Espresso',
  chai_snacks: 'Chai & Snacks',
  desserts: 'Desserts',
};

const VIBE_LABELS: Record<TasteVibe, string> = {
  quiet_minimal: 'Quiet & Minimal',
  cozy_warm: 'Cozy & Warm',
  lively_aesthetic: 'Lively & Aesthetic',
};

const COMPANY_TO_AMBIENCE: Record<TasteCompany, AmbienceGroupTag> = {
  solo: 'solo',
  partner: 'couple_friendly',
  friends: 'friends',
  family: 'family_friendly',
};

export function summarizeTasteProfile(profile: TasteProfile): string {
  const companyLabel =
    TASTE_COMPANY_OPTIONS.find((c) => c.id === profile.company)?.label ?? 'Solo';
  return `${ORDER_LABELS[profile.order]} · ${VIBE_LABELS[profile.vibe]} · ${companyLabel}`;
}

/**
 * Purely client-side matching against already-fetched cafe fields + localStorage notes/tags.
 * Zero Google Maps API calls. Returns true when at least 2 of 3 profile dimensions align
 * (with company matching strongly weighted).
 */
export function matchesTasteProfile(
  cafe: LiveCafe,
  fav: FavouriteRecord | undefined,
  profile: TasteProfile | null,
): boolean {
  if (!profile) return false;

  const text = [
    cafe.displayName,
    cafe.primaryType ?? '',
    cafe.editorialSummary ?? '',
    fav?.note ?? '',
    fav?.visitMemory ?? '',
    ...(fav?.mustTryItems ?? []),
    ...(fav?.collections ?? []),
  ]
    .join(' ')
    .toLowerCase();

  let score = 0;

  // 1. Go-to order match
  if (profile.order === 'iced_coffee') {
    if (
      /iced|cold\s*brew|frappe|boba|matcha|coffee|cafe|espresso|latte|brew/.test(text) ||
      cafe.servesCoffee === true
    ) {
      score += 1;
    }
  } else if (profile.order === 'hot_espresso') {
    if (
      hasPersonalTag(fav?.tags, 'great_coffee') ||
      /roast|espresso|specialty|artisan|third\s*wave|pour|drip|coffee|cafe/.test(text) ||
      cafe.primaryType === 'coffee_shop' ||
      cafe.servesCoffee === true
    ) {
      score += 1;
    }
  } else if (profile.order === 'chai_snacks') {
    if (
      hasPersonalTag(fav?.tags, 'budget') ||
      /chai|tea|snack|sandwich|bun|toast|samosa|momo|tapri|kiosk|bistro|cafe/.test(text) ||
      cafe.primaryType === 'tea_house' ||
      (cafe.priceLevel !== null && cafe.priceLevel <= 2)
    ) {
      score += 1;
    }
  } else if (profile.order === 'desserts') {
    if (
      cafe.servesDessert === true ||
      cafe.primaryType === 'bakery' ||
      /bakery|dessert|cake|pastry|patisserie|waffle|ice\s*cream|cookie|brownie|sweet|chocolate|gelato/.test(
        text,
      )
    ) {
      score += 1;
    }
  }

  // 2. Ideal vibe match
  if (profile.vibe === 'quiet_minimal') {
    if (
      fav?.noise === 'quiet' ||
      hasPersonalTag(fav?.tags, 'wifi') ||
      hasPersonalTag(fav?.tags, 'sockets') ||
      cafe.primaryType === 'book_store' ||
      /quiet|minimal|study|book|library|work|roast|corner|artisan/.test(text) ||
      (cafe.userRatingCount > 0 && cafe.userRatingCount <= 1000 && (cafe.rating ?? 0) >= 4.1)
    ) {
      score += 1;
    }
  } else if (profile.vibe === 'cozy_warm') {
    if (
      fav?.noise === 'moderate' ||
      fav?.noise === 'quiet' ||
      /cozy|cosy|warm|garden|courtyard|patio|bistro|tea|home|bakery|vintage/.test(text) ||
      (cafe.rating ?? 0) >= 4.2
    ) {
      score += 1;
    }
  } else if (profile.vibe === 'lively_aesthetic') {
    if (
      hasPersonalTag(fav?.tags, 'aesthetic') ||
      fav?.noise === 'lively' ||
      cafe.outdoorSeating === true ||
      /aesthetic|rooftop|lively|vibe|garden|patio|bistro|social|hangout|brunch/.test(text) ||
      ((cafe.rating ?? 0) >= 4.2 && cafe.userRatingCount >= 350)
    ) {
      score += 1;
    }
  }

  // 3. Usual company match via effective ambience tags
  const {tags: ambienceTags} = getEffectiveAmbienceTags(cafe, fav);
  const targetAmbience = COMPANY_TO_AMBIENCE[profile.company];
  if (ambienceTags.includes(targetAmbience)) {
    score += 1.5;
  }

  return score >= 2;
}
