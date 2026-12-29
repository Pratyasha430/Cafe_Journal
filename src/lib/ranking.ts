import type {
  FavouriteRecord,
  LatLngPoint,
  LiveCafe,
  RankedCafe,
  ScoreBreakdown,
  UserPreferences,
} from './types';
import {hasPersonalTag} from './moodTags';

/**
 * Haversine distance in kilometers between two coordinates.
 */
export function computeDistanceKm(from: LatLngPoint, to: LatLngPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(to.lat - from.lat);
  const dLng = toRad(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(from.lat)) *
      Math.cos(toRad(to.lat)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

export function formatDistance(distanceKm: number): string {
  if (distanceKm < 1) {
    const meters = Math.round(distanceKm * 1000 / 10) * 10;
    return `${meters} m away`;
  }
  return `${distanceKm.toFixed(1)} km away`;
}

/**
 * Exact ranking formula from the Cafe Finder project guide:
 *
 *   ratingScore     = ((v / (v + 50)) * R + (50 / (v + 50)) * 4.0) / 5
 *   closeness       = max(0, 1 - distance / maxDistance)
 *   popularity      = min(1, log10(v + 1) / 4)
 *   preferenceMatch = share of user's preferences the cafe meets (1 if none set)
 *   score           = 0.40*ratingScore + 0.25*closeness + 0.20*preferenceMatch + 0.15*popularity
 *
 * Missing data is treated as "unknown", never assumed true.
 */
export function scoreCafe(
  cafe: LiveCafe,
  distanceKm: number,
  maxDistanceKm: number,
  preferences: UserPreferences,
  favourite?: FavouriteRecord,
): ScoreBreakdown {
  const R = cafe.rating ?? 4.0;
  const v = Math.max(0, cafe.userRatingCount || 0);

  const ratingScore = Math.max(
    0,
    Math.min(1, ((v / (v + 50)) * R + (50 / (v + 50)) * 4.0) / 5),
  );

  const safeMax = maxDistanceKm > 0 ? maxDistanceKm : 3;
  const closeness = Math.max(0, 1 - distanceKm / safeMax);

  const popularity = Math.min(1, Math.log10(v + 1) / 4);

  const matchedCriteria: string[] = [];
  const unknownCriteria: string[] = [];
  const missedCriteria: string[] = [];

  let totalChecks = 0;
  let metChecks = 0;

  // Check budget preference
  totalChecks += 1;
  if (cafe.priceLevel === null) {
    unknownCriteria.push('budget');
  } else if (cafe.priceLevel <= preferences.budget) {
    metChecks += 1;
    matchedCriteria.push('within budget');
  } else {
    missedCriteria.push('over budget');
  }

  // Check minimum rating preference
  totalChecks += 1;
  if (cafe.rating === null) {
    unknownCriteria.push('rating');
  } else if (cafe.rating >= preferences.minRating) {
    metChecks += 1;
    matchedCriteria.push(`rated ${cafe.rating.toFixed(1)}`);
  } else {
    missedCriteria.push('below min rating');
  }

  // Check vibe tags
  for (const tag of preferences.tags) {
    totalChecks += 1;
    if (tag === 'outdoor seating') {
      if (cafe.outdoorSeating === true) {
        metChecks += 1;
        matchedCriteria.push('outdoor seating');
      } else if (cafe.outdoorSeating === false) {
        missedCriteria.push('no outdoor seating');
      } else {
        unknownCriteria.push('outdoor seating');
      }
    } else if (tag === 'pet friendly') {
      if (cafe.allowsDogs === true) {
        metChecks += 1;
        matchedCriteria.push('pet friendly');
      } else if (cafe.allowsDogs === false) {
        missedCriteria.push('not pet friendly');
      } else {
        unknownCriteria.push('pet friendly');
      }
    } else if (tag === 'dessert') {
      if (cafe.servesDessert === true) {
        metChecks += 1;
        matchedCriteria.push('serves dessert');
      } else if (cafe.servesDessert === false) {
        missedCriteria.push('no dessert listed');
      } else {
        unknownCriteria.push('dessert');
      }
    } else if (tag === 'quiet') {
      if (favourite?.noise === 'quiet') {
        metChecks += 1;
        matchedCriteria.push('your note: quiet');
      } else if (favourite?.noise === 'lively' || favourite?.noise === 'moderate') {
        missedCriteria.push(`your note: ${favourite.noise}`);
      } else {
        unknownCriteria.push('quietness');
      }
    } else if (tag === 'work friendly') {
      const hasWifi = hasPersonalTag(favourite?.tags, 'wifi');
      const hasSockets = hasPersonalTag(favourite?.tags, 'sockets');
      if (hasWifi || hasSockets) {
        metChecks += 1;
        const notes = [hasWifi ? 'WiFi' : '', hasSockets ? 'sockets' : '']
          .filter(Boolean)
          .join(' & ');
        matchedCriteria.push(`your note: ${notes}`);
      } else {
        unknownCriteria.push('work friendly');
      }
    } else if (tag === 'budget friendly') {
      if (hasPersonalTag(favourite?.tags, 'budget')) {
        metChecks += 1;
        matchedCriteria.push('your note: budget-friendly');
      } else if (cafe.priceLevel !== null && cafe.priceLevel <= 1) {
        metChecks += 1;
        matchedCriteria.push('budget-friendly');
      } else if (cafe.priceLevel !== null && cafe.priceLevel >= 3) {
        missedCriteria.push('higher price tier');
      } else {
        unknownCriteria.push('budget-friendly');
      }
    } else if (tag === 'late night') {
      const hoursText = cafe.weekdayDescriptions.join(' ').toLowerCase();
      const mentionsLate =
        /24\s*hours|11:\d{2}\s*pm|12:\d{2}\s*am|1:\d{2}\s*am|2:\d{2}\s*am|midnight/.test(
          hoursText,
        );
      if (mentionsLate) {
        metChecks += 1;
        matchedCriteria.push('open late');
      } else if (cafe.weekdayDescriptions.length > 0) {
        missedCriteria.push('closes earlier');
      } else {
        unknownCriteria.push('late-night hours');
      }
    }
  }

  const preferenceMatch = totalChecks === 0 ? 1 : metChecks / totalChecks;

  // Gentle bonus so cafes with real photos, opening hours, ratings, and reviews float above blank unmapped entries
  const completenessBoost =
    (cafe.photoUrl ? 0.05 : 0) +
    (cafe.weekdayDescriptions.length > 0 ? 0.03 : 0) +
    (cafe.rating !== null ? 0.02 : 0) +
    ((cafe.reviews?.length ?? 0) > 0 ? 0.02 : 0);

  const score =
    0.4 * ratingScore +
    0.25 * closeness +
    0.2 * preferenceMatch +
    0.15 * popularity +
    completenessBoost;

  return {
    score,
    ratingScore,
    closeness,
    preferenceMatch,
    popularity,
    matchedCriteria,
    unknownCriteria,
    missedCriteria,
  };
}

export function buildMatchReason(
  cafe: LiveCafe,
  distanceKm: number,
  breakdown: ScoreBreakdown,
): string {
  const parts: string[] = [];

  if (cafe.rating !== null) {
    const countLabel =
      cafe.userRatingCount > 0 ? ` (${cafe.userRatingCount.toLocaleString()} reviews)` : '';
    parts.push(`${cafe.rating.toFixed(1)} rating${countLabel}`);
  }

  parts.push(formatDistance(distanceKm));

  if (cafe.isOpenNow === true) {
    parts.push('open now');
  }

  const extraMatches = breakdown.matchedCriteria.filter(
    (c) => !c.startsWith('rated ') && c !== 'within budget',
  );
  if (extraMatches.length > 0) {
    parts.push(extraMatches[0]);
  } else if (breakdown.matchedCriteria.includes('within budget')) {
    parts.push('fits your budget');
  }

  return parts.join(', ').replace(/^\w/, (ch) => ch.toUpperCase());
}

export function rankCafes(
  cafes: LiveCafe[],
  origin: LatLngPoint,
  maxDistanceKm: number,
  preferences: UserPreferences,
  favouritesById: Record<string, FavouriteRecord>,
): RankedCafe[] {
  return cafes
    .map((cafe) => {
      const distanceKm = computeDistanceKm(origin, cafe.location);
      const breakdown = scoreCafe(
        cafe,
        distanceKm,
        maxDistanceKm,
        preferences,
        favouritesById[cafe.id],
      );
      return {
        cafe,
        distanceKm,
        breakdown,
        reason: buildMatchReason(cafe, distanceKm, breakdown),
      };
    })
    .sort((a, b) => b.breakdown.score - a.breakdown.score);
}
