import {computeIsOpenNowFromWeekdays} from './cafeIntel';
import {hasPersonalTag} from './moodTags';
import type {CachedCafeSnapshot} from './storage';
import type {FavouriteRecord, LiveCafe} from './types';

export function matchesQuietStudy(cafe: LiveCafe, fav?: FavouriteRecord): boolean {
  if (fav?.noise === 'lively' || fav?.noise === 'moderate') return false;
  if (/bar|pub|night_club|fast_food/i.test(cafe.primaryType ?? '')) return false;

  if (fav?.noise === 'quiet') return true;
  if (
    hasPersonalTag(fav?.tags ?? [], 'wifi') ||
    hasPersonalTag(fav?.tags ?? [], 'sockets') ||
    hasPersonalTag(fav?.tags ?? [], 'quiet corner')
  ) {
    return true;
  }
  if (fav?.collections?.some((c) => /study|quiet/i.test(c))) return true;
  if (cafe.primaryType === 'book_store' || cafe.primaryType === 'library') return true;

  const text = `${cafe.displayName} ${cafe.editorialSummary ?? ''}`.toLowerCase();
  if (/study|book|library|quiet|roast|espresso|artisan|work|cowork|reading|corner|tea/.test(text)) {
    return true;
  }

  return (
    (cafe.primaryType === 'coffee_shop' || cafe.primaryType === 'cafe') &&
    cafe.rating !== null &&
    cafe.rating >= 4.0 &&
    cafe.userRatingCount > 0 &&
    cafe.userRatingCount <= 1200
  );
}

export function matchesUnder300(cafe: LiveCafe, fav?: FavouriteRecord): boolean {
  if (hasPersonalTag(fav?.tags ?? [], 'budget')) return true;
  if (fav?.collections?.some((c) => /budget/i.test(c))) return true;
  if (cafe.priceLevel !== null) return cafe.priceLevel <= 1;
  if (cafe.priceRangeText) {
    const nums = cafe.priceRangeText.match(/\d+/g)?.map(Number) ?? [];
    if (nums.length > 0 && Math.max(...nums) <= 350) return true;
  }
  return /chai|tapri|tea\s*stall|kiosk|bakery/i.test(
    `${cafe.displayName} ${cafe.primaryType ?? ''}`,
  );
}

export function matches300To700(cafe: LiveCafe): boolean {
  if (cafe.priceRangeText) {
    const nums = cafe.priceRangeText.match(/\d+/g)?.map(Number) ?? [];
    if (nums.length > 0) {
      const maxPrice = Math.max(...nums);
      return maxPrice > 300 && maxPrice <= 750;
    }
  }
  return cafe.priceLevel === 2;
}

export function matchesTreatYourself(cafe: LiveCafe): boolean {
  if (cafe.priceRangeText) {
    const nums = cafe.priceRangeText.match(/\d+/g)?.map(Number) ?? [];
    if (nums.length > 0 && Math.max(...nums) > 750) return true;
  }
  if (cafe.priceLevel !== null) return cafe.priceLevel >= 3;
  return /bistro|patisserie|artisan|roastery|specialty|lounge|boutique/i.test(
    `${cafe.displayName} ${cafe.editorialSummary ?? ''}`,
  );
}

export function matchesCozyAesthetic(cafe: LiveCafe, fav?: FavouriteRecord): boolean {
  if (
    hasPersonalTag(fav?.tags ?? [], 'aesthetic') ||
    hasPersonalTag(fav?.tags ?? [], 'window seat') ||
    hasPersonalTag(fav?.tags ?? [], 'quiet corner')
  ) {
    return true;
  }
  if (cafe.outdoorSeating === true || cafe.servesDessert === true) return true;
  const text = `${cafe.displayName} ${cafe.editorialSummary ?? ''}`.toLowerCase();
  if (
    /cozy|aesthetic|garden|patio|courtyard|book|vintage|artisan|boulangerie|patisserie|roast|corner|bakery|tea/.test(
      text,
    )
  ) {
    return true;
  }
  return (
    cafe.rating !== null &&
    cafe.rating >= 4.2 &&
    (cafe.primaryType === 'cafe' ||
      cafe.primaryType === 'coffee_shop' ||
      cafe.primaryType === 'bakery')
  );
}

export function snapshotToLiveCafes(snap: CachedCafeSnapshot): LiveCafe[] {
  return snap.cafes.map((item) => {
    const weekdays = Array.isArray(item.weekdayDescriptions) ? item.weekdayDescriptions : [];
    const liveOpen = weekdays.length > 0 ? computeIsOpenNowFromWeekdays(weekdays) : null;
    return {
      id: item.id,
      displayName: item.displayName,
      location: item.location,
      formattedAddress: item.formattedAddress,
      rating: item.rating,
      userRatingCount: item.userRatingCount,
      priceLevel: item.priceLevel,
      priceLevelLabel: item.priceLevelLabel,
      ...(item.priceRangeText ? {priceRangeText: item.priceRangeText} : {}),
      isOpenNow: liveOpen ?? item.isOpenNow,
      weekdayDescriptions: weekdays,
      businessStatus: item.businessStatus,
      primaryType: item.primaryType,
      googleMapsURI: item.googleMapsURI,
      photoUrl: item.photoUrl ?? null,
      photoAttribution: null,
      ...(item.editorialSummary ? {editorialSummary: item.editorialSummary} : {}),
      extrasLoaded: false,
      detailsLoaded: false,
      detailsError: '',
      reviews: Array.isArray(item.reviews) ? item.reviews : [],
    };
  });
}

export function getTimeOfDayGreeting(): {
  period: 'morning' | 'afternoon' | 'evening';
  message: string;
} {
  const hour = new Date().getHours();
  if (hour >= 6 && hour < 12) {
    return {
      period: 'morning',
      message: 'Good morning — quiet spots for your first brew',
    };
  }
  if (hour >= 12 && hour < 17) {
    return {
      period: 'afternoon',
      message: 'Midday break — cool spots to catch up or study',
    };
  }
  return {
    period: 'evening',
    message: 'Golden hour — cozy spots for coffee & conversations',
  };
}
