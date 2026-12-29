import {Coffee, Heart, Smile, Users, type LucideIcon} from 'lucide-react';
import {hasPersonalTag} from './moodTags';
import type {AmbienceGroupTag, FavouriteRecord, LiveCafe} from './types';

export interface AmbienceGroupMeta {
  id: AmbienceGroupTag;
  label: string;
  Icon: LucideIcon;
}

export const AMBIENCE_GROUP_OPTIONS: AmbienceGroupMeta[] = [
  {id: 'couple_friendly', label: 'Couple-Friendly', Icon: Heart},
  {id: 'solo', label: 'Solo', Icon: Coffee},
  {id: 'friends', label: 'Friends', Icon: Users},
  {id: 'family_friendly', label: 'Family-Friendly', Icon: Smile},
];

export const AMBIENCE_META_BY_ID: Record<AmbienceGroupTag, AmbienceGroupMeta> = {
  couple_friendly: AMBIENCE_GROUP_OPTIONS[0],
  solo: AMBIENCE_GROUP_OPTIONS[1],
  friends: AMBIENCE_GROUP_OPTIONS[2],
  family_friendly: AMBIENCE_GROUP_OPTIONS[3],
};

/**
 * Lightly infers ambience & group tags from already-fetched cafe fields and any saved
 * personal notes/tags (zero extra Google Maps API calls). Returns empty if no clear signals match.
 */
export function inferAmbienceTags(cafe: LiveCafe, fav?: FavouriteRecord): AmbienceGroupTag[] {
  const reviewText = Array.isArray(cafe.reviews)
    ? cafe.reviews.map((r) => r.text).join(' ')
    : '';
  const text = [
    cafe.displayName,
    cafe.primaryType ?? '',
    cafe.editorialSummary ?? '',
    reviewText,
    fav?.note ?? '',
    fav?.visitMemory ?? '',
    ...(fav?.tags ?? []),
    ...(fav?.collections ?? []),
  ]
    .join(' ')
    .toLowerCase();

  const inferred: AmbienceGroupTag[] = [];

  // Couple-Friendly: cozy, date-friendly, aesthetic, romantic, patio dessert spots
  if (
    hasPersonalTag(fav?.tags, 'aesthetic') ||
    /romantic|date\s*(night|spot)|couple|cozy|cosy|intimate|candle|sunset|rooftop|garden|bistro|patisserie|aesthetic/.test(
      text,
    ) ||
    (cafe.outdoorSeating === true && cafe.servesDessert === true && (cafe.rating ?? 0) >= 4.2)
  ) {
    inferred.push('couple_friendly');
  }

  // Solo: quiet, study, work-friendly, specialty espresso bars, bookstores
  if (
    fav?.noise === 'quiet' ||
    hasPersonalTag(fav?.tags, 'wifi') ||
    hasPersonalTag(fav?.tags, 'sockets') ||
    cafe.primaryType === 'book_store' ||
    cafe.primaryType === 'library' ||
    /solo|quiet|study|work|laptop|wifi|socket|book|reading|corner|roaster|specialty\s*coffee|artisan|minimal/.test(
      text,
    )
  ) {
    inferred.push('solo');
  }

  // Friends: lively hangouts, board games, group snacks, casual/late-night vibes
  if (
    fav?.noise === 'lively' ||
    /friend|group|hangout|board\s*game|games|lively|vibe|fries|pizza|burger|shake|taproom|chill|meetup|college|late\s*night/.test(
      text,
    ) ||
    ((cafe.rating ?? 0) >= 4.1 && cafe.userRatingCount >= 400 && cafe.priceLevel !== null && cafe.priceLevel <= 2)
  ) {
    inferred.push('friends');
  }

  // Family-Friendly: bakeries, brunch/breakfast, dessert parlors, kids/family mentions
  if (
    cafe.servesBreakfast === true ||
    cafe.servesBrunch === true ||
    /family|kid|children|brunch|breakfast|bakery|ice\s*cream|waffle|pancake|dessert|spacious|all\s*ages/.test(
      text,
    )
  ) {
    inferred.push('family_friendly');
  }

  return inferred;
}

export function getEffectiveAmbienceTags(
  cafe: LiveCafe,
  fav?: FavouriteRecord,
): {tags: AmbienceGroupTag[]; isManual: boolean} {
  if (fav?.ambienceTags && fav.ambienceTags.length > 0) {
    return {tags: fav.ambienceTags, isManual: true};
  }
  return {tags: inferAmbienceTags(cafe, fav), isManual: false};
}

export function matchesAmbienceFilter(
  cafe: LiveCafe,
  fav: FavouriteRecord | undefined,
  activeAmbience: AmbienceGroupTag | null,
): boolean {
  if (!activeAmbience) return true;
  if (fav?.ambienceTags && fav.ambienceTags.length > 0) {
    return fav.ambienceTags.includes(activeAmbience);
  }
  return inferAmbienceTags(cafe, fav).includes(activeAmbience);
}
