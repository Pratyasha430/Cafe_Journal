import {useEffect, useMemo, useRef, useState} from 'react';
import {
  Bike,
  Bookmark,
  Calendar,
  Camera,
  Car,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Coffee,
  Copy,
  ExternalLink,
  Footprints,
  Globe,
  ImageDown,
  IndianRupee,
  Loader2,
  MapPin,
  MessageSquareQuote,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Star,
  Trash2,
  Users,
  UtensilsCrossed,
  Volume1,
  Volume2,
  VolumeX,
  Wallet,
  Wifi,
  X,
} from 'lucide-react';
import {
  AMBIENCE_GROUP_OPTIONS,
  AMBIENCE_META_BY_ID,
  getEffectiveAmbienceTags,
} from '../lib/ambience';
import {
  buildSwiggySearchUrl,
  buildZomatoSearchUrl,
  extractCityLocalityHint,
} from '../lib/dishPrices';
import {formatPersonalTagLabel, hasPersonalTag} from '../lib/moodTags';
import {
  acquirePlacesPhotoSlot,
  getCachedWorkingPhotoUrl,
  isBlockedPhotoUrl,
  isGooglePlacesMediaUrl,
  isPlacePhotoFailed,
  isPlacesPhotoAlreadyLoaded,
  markPlacePhotoFailed,
  markPlacePhotoLoadedForId,
  notifyPlacesPhotoLoadError,
} from '../lib/placePhotos';
import {buildDirectionsUrl, fetchServerPlaceReviews} from '../lib/places';
import {
  addCafeUserReview,
  buildUniformWeekdayDescriptions,
  computeIsOpenNowFromWeekdays,
  deleteCafeUserReview,
  fetchCafeIntel,
  fetchCafeUserReviews,
  formatRelativeTime,
  saveCafeIntel,
  type CafeIntelRecord,
  type CafeUserReviewRecord,
} from '../lib/cafeIntel';
import {useAppAuth} from './AuthProvider';
import {formatDistance} from '../lib/ranking';
import {
  ALL_TRAVEL_MODES,
  TRAVEL_MODE_META,
  formatRouteDistance,
  formatRouteDuration,
} from '../lib/routes';
import {copyToClipboard, formatShareableCafeSummary} from '../lib/share';
import {downloadJournalSnapshotPng} from '../lib/snapshotCard';
import {todayIsoDate} from '../lib/storage';
import type {
  AmbienceGroupTag,
  CafeMenuState,
  CafeOwnerData,
  CafeReview,
  CafeRouteMap,
  FavouriteRecord,
  LiveCafe,
  MenuGalleryPhoto,
  MenuItem,
  NoiseLevel,
  OwnerMenuItemDoc,
  PersonalTag,
  RankedCafe,
  RouteTravelMode,
  VisitStatus,
} from '../lib/types';
import {CafeImage} from './CafeImage';
import {OwnerMediaManager} from './OwnerMediaManager';

interface CafeDetailDrawerProps {
  ranked: RankedCafe | null;
  favourite?: FavouriteRecord;
  routeMap?: CafeRouteMap;
  menuState?: CafeMenuState;
  ownerData: CafeOwnerData;
  activeTravelMode: RouteTravelMode;
  isRouteActive: boolean;
  loadingExtras: boolean;
  activeCraving?: string;
  isOffline?: boolean;
  onClose: () => void;
  onShowRoute: (cafeId: string, mode: RouteTravelMode) => void;
  onRetryMenu: (cafeId: string) => void;
  onRetryDetails: (cafeId: string) => void;
  onOwnerDataUpdated: (placeId: string, next: CafeOwnerData) => void;
  onCafeHoursUpdated?: (
    placeId: string,
    weekdayDescriptions: string[],
    isOpenNow: boolean | null,
  ) => void;
  onSaveFavourite: (
    placeId: string,
    draft: {
      note: string;
      tags: PersonalTag[];
      ambienceTags?: AmbienceGroupTag[];
      noise: NoiseLevel;
      visitStatus?: VisitStatus;
      personalRating?: number | null;
      visitedDate?: string;
    },
  ) => void;
  onRemoveFavourite: (placeId: string) => void;
  onShareToast?: (message: string) => void;
  isSignedIn?: boolean;
  onRequireAuth?: () => void;
}

interface GalleryEntry {
  key: string;
  url: string;
  fallbackUrl?: string;
  label: string;
  caption?: string;
}

interface WeekHourRow {
  day: string;
  shortDay: string;
  hours: string;
  normHours: string;
  isToday: boolean;
}

function estimatePerPersonInr(priceLevel: number | null): {
  perPerson: number;
  tierLabel: string;
} {
  switch (priceLevel) {
    case 0:
      return {perPerson: 0, tierLabel: 'Free'};
    case 1:
      return {perPerson: 200, tierLabel: 'Budget · ₹200/person'};
    case 2:
      return {perPerson: 450, tierLabel: 'Moderate · ₹450/person'};
    case 3:
      return {perPerson: 800, tierLabel: 'Upscale · ₹800/person'};
    case 4:
      return {perPerson: 1200, tierLabel: 'Luxury · ₹1,200/person'};
    default:
      return {perPerson: 350, tierLabel: 'Typical cafe avg'};
  }
}

interface GroupedHourRow {
  label: string;
  hours: string;
  includesToday: boolean;
}

const DAY_SHORT: Record<string, string> = {
  monday: 'Mon',
  tuesday: 'Tue',
  wednesday: 'Wed',
  thursday: 'Thu',
  friday: 'Fri',
  saturday: 'Sat',
  sunday: 'Sun',
};

const KNOWN_COUNTRIES = new Set([
  'india',
  'usa',
  'us',
  'united states',
  'united states of america',
  'uk',
  'united kingdom',
  'england',
  'scotland',
  'wales',
  'canada',
  'australia',
  'singapore',
  'uae',
  'united arab emirates',
  'germany',
  'france',
  'italy',
  'spain',
  'japan',
]);

function normalizeWhitespace(value: string): string {
  return value.replace(/[\u00a0\u2009\u202f\u2007]+/g, ' ').replace(/\s+/g, ' ').trim();
}

function formatHoursDisplay(hours: string): string {
  return normalizeWhitespace(hours)
    .replace(/\s*[–—-]\s*/g, ' – ')
    .replace(/\bAM\b/g, 'am')
    .replace(/\bPM\b/g, 'pm');
}

function groupOpeningHours(weekdayDescriptions: string[]): {
  grouped: GroupedHourRow[];
  fullWeek: WeekHourRow[];
} {
  const todayName = new Date().toLocaleDateString('en-US', {weekday: 'long'}).toLowerCase();

  const fullWeek: WeekHourRow[] = [];
  for (const raw of weekdayDescriptions) {
    const cleaned = normalizeWhitespace(raw);
    const colonIdx = cleaned.indexOf(':');
    if (colonIdx <= 0) {
      fullWeek.push({
        day: cleaned,
        shortDay: cleaned,
        hours: '',
        normHours: cleaned.toLowerCase(),
        isToday: false,
      });
      continue;
    }
    const day = cleaned.slice(0, colonIdx).trim();
    const rawHours = cleaned.slice(colonIdx + 1).trim();
    const displayHours = formatHoursDisplay(rawHours);
    const lowerDay = day.toLowerCase();
    fullWeek.push({
      day,
      shortDay: DAY_SHORT[lowerDay] ?? (lowerDay === 'daily' ? 'Mon – Sun' : day.slice(0, 3)),
      hours: displayHours,
      normHours: displayHours.toLowerCase(),
      isToday: lowerDay === todayName,
    });
  }

  const grouped: GroupedHourRow[] = [];
  let i = 0;
  while (i < fullWeek.length) {
    const start = fullWeek[i];
    let j = i;
    let includesToday = start.isToday;
    while (j + 1 < fullWeek.length && fullWeek[j + 1].normHours === start.normHours) {
      j += 1;
      if (fullWeek[j].isToday) includesToday = true;
    }
    const end = fullWeek[j];
    const label = start.hours
      ? i === j
        ? start.shortDay
        : `${start.shortDay} – ${end.shortDay}`
      : start.day;
    grouped.push({
      label,
      hours: start.hours,
      includesToday,
    });
    i = j + 1;
  }

  return {grouped, fullWeek};
}

function extractCityFromAddress(formattedAddress?: string): string {
  if (!formattedAddress) return '';
  const parts = formattedAddress
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  // Drop trailing country name if present
  while (parts.length > 0 && KNOWN_COUNTRIES.has(parts[parts.length - 1].toLowerCase())) {
    parts.pop();
  }
  if (parts.length === 0) return '';

  const isPostcode = (val: string) =>
    /^\d{4,6}(-\d{4})?$/.test(val) ||
    /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i.test(val) ||
    /^[A-Z]\d[A-Z]\s*\d[A-Z]\d$/i.test(val);

  // Drop trailing pure postcode
  while (parts.length > 0 && isPostcode(parts[parts.length - 1])) {
    parts.pop();
  }
  if (parts.length === 0) return '';

  // Usually "<city>, <state> <postcode>" -> take second-to-last segment if last segment looks like a state/province with postcode
  if (parts.length >= 2) {
    const last = parts[parts.length - 1];
    if (/\d{4,6}|^[A-Z]{2}$/i.test(last)) {
      const candidate = parts[parts.length - 2].replace(/\b\d{4,6}\b/g, '').trim();
      if (candidate) return candidate;
    }
  }

  const lastClean = parts[parts.length - 1].replace(/\b\d{4,6}\b/g, '').trim();
  return lastClean || parts[0];
}

const CARD_CLASS =
  'bg-[#FFFCF8] dark:bg-[#2B1E17] border border-[#DFD3C3] dark:border-[#4A372B] rounded-2xl p-4 sm:p-5 journal-card-shadow';

function parseTimeTo24Hour(raw: string): number | null {
  const match = normalizeWhitespace(raw)
    .toLowerCase()
    .match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
  if (!match) return null;
  let hour = Number(match[1]);
  const minutes = Number(match[2] ?? '0');
  const period = match[3];
  if (period === 'pm' && hour < 12) hour += 12;
  if (period === 'am' && hour === 12) hour = 0;
  return hour + minutes / 60;
}

function getEstimatedSpend(cafe: LiveCafe): {value: string; detail: string} {
  if (cafe.priceLevel === 1) {
    return {value: 'Budget-friendly', detail: '~₹200–₹400 for two'};
  }
  if (cafe.priceLevel === 2) {
    return {value: 'Moderate', detail: '~₹400–₹800 for two'};
  }
  if (cafe.priceLevel !== null && cafe.priceLevel >= 3) {
    return {value: 'Upscale', detail: '₹800+ for two'};
  }
  if (cafe.priceRangeText) {
    return {value: cafe.priceRangeText, detail: 'Reported spend'};
  }
  return {value: 'Check menu', detail: 'Prices vary by order'};
}

function getCrowdAndBuzz(userRatingCount: number): {value: string; detail: string} {
  const formatted = userRatingCount.toLocaleString();
  if (userRatingCount >= 5000) {
    return {value: 'Local Icon', detail: `${formatted} reviews`};
  }
  if (userRatingCount >= 500) {
    return {value: 'Popular Spot', detail: `${formatted} reviews`};
  }
  if (userRatingCount >= 100) {
    return {value: 'Well-reviewed', detail: `${formatted} reviews`};
  }
  return {
    value: 'Hidden Gem',
    detail: userRatingCount > 0 ? `${formatted} reviews` : 'Quiet local find',
  };
}

function getBestFor(cafe: LiveCafe): {value: string; detail: string} {
  const typeText = `${cafe.primaryType ?? ''} ${cafe.displayName}`.toLowerCase();
  const isDessertOrBakery =
    /bakery|dessert|ice_cream|ice cream|pastry|sweet|cake|tea_house|tea studio|chai|confectionery/.test(
      typeText,
    ) ||
    (cafe.servesDessert === true && !/restaurant|pizza|diner/.test(typeText));

  // Parse today's or first weekday schedule for open/close hours
  let openHour: number | null = null;
  let closeHour: number | null = null;
  let is24Hours = false;

  if (cafe.weekdayDescriptions.length > 0) {
    const todayName = new Date().toLocaleDateString('en-US', {weekday: 'long'}).toLowerCase();
    const matchLine =
      cafe.weekdayDescriptions.find((l) => l.toLowerCase().startsWith(`${todayName}:`)) ??
      cafe.weekdayDescriptions[0];
    const colonIdx = matchLine.indexOf(':');
    const hoursPart = colonIdx >= 0 ? normalizeWhitespace(matchLine.slice(colonIdx + 1)) : '';
    if (/24\s*hours/i.test(hoursPart)) {
      is24Hours = true;
    } else {
      const segments = hoursPart.split(/[–—-]/).map((s) => s.trim());
      if (segments.length >= 2) {
        openHour = parseTimeTo24Hour(segments[0]);
        closeHour = parseTimeTo24Hour(segments[1]);
      }
    }
  }

  if (is24Hours) {
    return {value: 'Late-night Spot', detail: 'Open 24 hours'};
  }
  if (closeHour !== null && (closeHour >= 22.5 || closeHour <= 3)) {
    return {value: 'Late-night Spot', detail: 'Open late into the evening'};
  }
  if (isDessertOrBakery) {
    return {value: 'Dessert & Tea', detail: 'Sweet treats & light bites'};
  }
  if (openHour !== null && openHour <= 9.5) {
    return {value: 'Morning Coffee', detail: 'Great for early visits'};
  }
  if (openHour !== null && closeHour !== null && closeHour - openHour >= 10) {
    return {value: 'All-day Hangout', detail: 'Long, flexible hours'};
  }
  if (/restaurant|diner|pizza|fast_food|bistro/.test(typeText)) {
    return {value: 'All-day Hangout', detail: 'Casual meals & catch-ups'};
  }
  return {value: 'All-day Hangout', detail: 'Easygoing cafe vibe'};
}

function getAccessibility(
  distanceKm: number,
  routeMap?: CafeRouteMap,
): {value: string; detail: string} {
  const walkEstimate = routeMap?.WALKING;
  const effectiveKm =
    walkEstimate?.status === 'ok' && typeof walkEstimate.distanceMeters === 'number'
      ? walkEstimate.distanceMeters / 1000
      : distanceKm;
  const distLabel = formatDistance(effectiveKm);

  if (effectiveKm < 1.5) {
    return {value: 'Easy Walk', detail: `${distLabel} away`};
  }
  if (effectiveKm < 4) {
    return {value: 'Short Drive', detail: `${distLabel} away`};
  }
  return {value: 'Worth the Trip', detail: `${distLabel} away`};
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back to execCommand below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

interface DrawerPhotoItem {
  key: string;
  src: string;
  fallbackSrc?: string;
  href: string;
  alt: string;
  attributionName?: string;
  ownerLabel?: string;
}

function DrawerPhotoTile({
  placeId,
  photo,
  eager,
  isSingleHero,
  onRemove,
}: {
  placeId?: string;
  photo: DrawerPhotoItem;
  eager: boolean;
  isSingleHero: boolean;
  onRemove: (key: string) => void;
}) {
  const slotReleaseRef = useRef<(() => void) | null>(null);
  const [tryingFallback, setTryingFallback] = useState(false);
  const [queuedSrc, setQueuedSrc] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  const rawFallback =
    photo.fallbackSrc && !isBlockedPhotoUrl(photo.fallbackSrc) && !isPlacePhotoFailed(photo.fallbackSrc)
      ? photo.fallbackSrc
      : undefined;
  const activeSrc = tryingFallback && rawFallback ? rawFallback : photo.src;

  useEffect(() => {
    setTryingFallback(false);
  }, [photo.src]);

  useEffect(() => {
    if (slotReleaseRef.current) {
      slotReleaseRef.current();
      slotReleaseRef.current = null;
    }
    setLoaded(false);

    if (!activeSrc || isBlockedPhotoUrl(activeSrc) || isPlacePhotoFailed(activeSrc)) {
      setQueuedSrc(null);
      return;
    }
    if (!isGooglePlacesMediaUrl(activeSrc) || isPlacesPhotoAlreadyLoaded(activeSrc)) {
      setQueuedSrc(activeSrc);
      return;
    }

    const controller = new AbortController();
    setQueuedSrc(null);
    void acquirePlacesPhotoSlot(activeSrc, eager ? 0 : 2, controller.signal)
      .then((release) => {
        if (controller.signal.aborted) {
          release();
          return;
        }
        slotReleaseRef.current = release;
        setQueuedSrc(activeSrc);
      })
      .catch(() => {
        // Ignore aborted slot requests
      });

    return () => {
      controller.abort();
      if (slotReleaseRef.current) {
        slotReleaseRef.current();
        slotReleaseRef.current = null;
      }
    };
  }, [activeSrc, eager]);

  return (
    <a
      href={photo.href}
      target="_blank"
      rel="noopener noreferrer"
      className={`relative rounded-xl overflow-hidden border border-[#DFD3C3] dark:border-[#4A372B] bg-[#F2E9DB] dark:bg-[#221812] block group ${
        isSingleHero ? 'w-full aspect-[16/9]' : 'aspect-[4/3]'
      }`}
    >
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-r from-[#F3E9DA] via-[#E6D8C3] to-[#F3E9DA] dark:from-[#2B1E17] dark:via-[#3A2920] dark:to-[#2B1E17] animate-pulse"
        />
      )}
      {queuedSrc && (
        <img
          key={queuedSrc}
          src={queuedSrc}
          alt={photo.alt}
          width={600}
          height={isSingleHero ? 338 : 450}
          loading={eager ? 'eager' : 'lazy'}
          fetchPriority={eager ? 'high' : 'auto'}
          decoding={eager ? 'sync' : 'async'}
          onLoad={() => {
            markPlacePhotoLoadedForId(placeId, activeSrc);
            if (slotReleaseRef.current) {
              slotReleaseRef.current();
              slotReleaseRef.current = null;
            }
            setLoaded(true);
          }}
          onError={() => {
            if (slotReleaseRef.current) {
              slotReleaseRef.current();
              slotReleaseRef.current = null;
            }
            if (isGooglePlacesMediaUrl(activeSrc)) {
              notifyPlacesPhotoLoadError();
            }
            markPlacePhotoFailed(placeId, activeSrc);
            if (!tryingFallback && rawFallback && rawFallback !== photo.src) {
              setTryingFallback(true);
              return;
            }
            onRemove(photo.key);
          }}
          className={`w-full h-full object-cover transition-all duration-300 ease-out group-hover:scale-105 ${
            loaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}
      {photo.ownerLabel ? (
        <div className="bg-[#3B2A20]/80 text-[#FFFCF6] text-[10px] leading-tight px-2 py-1 absolute bottom-0 left-0 right-0 truncate">
          {photo.ownerLabel}
        </div>
      ) : photo.attributionName ? (
        <div className="bg-[#3B2A20]/70 text-[#FFFCF6]/95 text-[9px] leading-tight px-2 py-0.5 absolute bottom-0 left-0 right-0 truncate">
          Photo: {photo.attributionName}
        </div>
      ) : null}
    </a>
  );
}

export function CafeDetailDrawer({
  ranked,
  favourite,
  routeMap,
  menuState,
  ownerData,
  activeTravelMode,
  isRouteActive,
  loadingExtras,
  activeCraving = '',
  isOffline = false,
  onClose,
  onShowRoute,
  onRetryMenu,
  onRetryDetails,
  onOwnerDataUpdated,
  onCafeHoursUpdated,
  onSaveFavourite,
  onRemoveFavourite,
  onShareToast,
  isSignedIn = true,
  onRequireAuth,
}: CafeDetailDrawerProps) {
  const {user: currentUser} = useAppAuth();
  const [note, setNote] = useState('');
  const [tags, setTags] = useState<PersonalTag[]>([]);
  const [ambienceTags, setAmbienceTags] = useState<AmbienceGroupTag[]>([]);
  const [noise, setNoise] = useState<NoiseLevel>('');
  const [visitStatus, setVisitStatus] = useState<VisitStatus>('');
  const [personalRating, setPersonalRating] = useState<number | null>(null);
  const [visitedDate, setVisitedDate] = useState('');
  const [customTagInput, setCustomTagInput] = useState('');
  const [ownerPanelOpen, setOwnerPanelOpen] = useState(false);
  const [hoursExpanded, setHoursExpanded] = useState(false);
  const [friendsCount, setFriendsCount] = useState<number>(2);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [addressCopied, setAddressCopied] = useState(false);
  const [shareFeedback, setShareFeedback] = useState<'' | 'copied' | 'shared'>('');
  const [snapshotExporting, setSnapshotExporting] = useState(false);
  const [snapshotSaved, setSnapshotSaved] = useState(false);
  const [failedPhotoKeys, setFailedPhotoKeys] = useState<string[]>([]);
  const [unlockedPhotoCount, setUnlockedPhotoCount] = useState(1);
  const [serverReviews, setServerReviews] = useState<CafeReview[]>([]);
  const [loadingServerReviews, setLoadingServerReviews] = useState(false);
  const [checkedServerReviewsForId, setCheckedServerReviewsForId] = useState('');
  const [cachedIntel, setCachedIntel] = useState<CafeIntelRecord | null>(null);
  const [userReviews, setUserReviews] = useState<CafeUserReviewRecord[]>([]);
  const [loadingCommunityData, setLoadingCommunityData] = useState(false);
  const [reviewFormOpen, setReviewFormOpen] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState('');
  const [hoursEditorOpen, setHoursEditorOpen] = useState(false);
  const [hoursOpenInput, setHoursOpenInput] = useState('10:00');
  const [hoursCloseInput, setHoursCloseInput] = useState('22:00');
  const [hoursSaving, setHoursSaving] = useState(false);
  const [hoursError, setHoursError] = useState('');
  const [localWeekdays, setLocalWeekdays] = useState<string[] | null>(null);

  const noteTimerRef = useRef<number | null>(null);
  const savedFadeTimerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const shareTimerRef = useRef<number | null>(null);

  const cafeId = ranked?.cafe.id ?? '';

  useEffect(() => {
    if (noteTimerRef.current !== null) {
      window.clearTimeout(noteTimerRef.current);
      noteTimerRef.current = null;
    }
    if (savedFadeTimerRef.current !== null) {
      window.clearTimeout(savedFadeTimerRef.current);
      savedFadeTimerRef.current = null;
    }
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    if (shareTimerRef.current !== null) {
      window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = null;
    }
    setNote(favourite?.note ?? '');
    setTags(favourite?.tags ?? []);
    setAmbienceTags(favourite?.ambienceTags ?? []);
    setNoise(favourite?.noise ?? '');
    setVisitStatus(favourite?.visitStatus ?? '');
    setPersonalRating(favourite?.personalRating ?? null);
    setVisitedDate(favourite?.visitedDate ?? '');
    setCustomTagInput('');
    setOwnerPanelOpen(false);
    setHoursExpanded(false);
    setFriendsCount(2);
    setSaveStatus('idle');
    setAddressCopied(false);
    setShareFeedback('');
    setSnapshotExporting(false);
    setSnapshotSaved(false);
    setFailedPhotoKeys([]);
    setUnlockedPhotoCount(1);
    setServerReviews([]);
    setLoadingServerReviews(false);
    setCheckedServerReviewsForId('');
    setCachedIntel(null);
    setUserReviews([]);
    setLoadingCommunityData(false);
    setReviewFormOpen(false);
    setReviewRating(5);
    setReviewText('');
    setReviewSaving(false);
    setReviewError('');
    setHoursEditorOpen(false);
    setHoursOpenInput('10:00');
    setHoursCloseInput('22:00');
    setHoursSaving(false);
    setHoursError('');
    setLocalWeekdays(null);
    // Reset local draft only when switching to a different cafe
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cafeId]);

  useEffect(() => {
    return () => {
      if (noteTimerRef.current !== null) window.clearTimeout(noteTimerRef.current);
      if (savedFadeTimerRef.current !== null) window.clearTimeout(savedFadeTimerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!ranked) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ranked, onClose]);

  const rawGoogleVenuePhotos = useMemo(() => {
    if (!ranked) return [];
    const candidates =
      (ranked.cafe.photosList?.length ?? 0) > 0
        ? ranked.cafe.photosList!
        : (ranked.cafe.photoCandidates ?? []);
    return candidates.filter(
      (p) => !isBlockedPhotoUrl(p.thumbUrl) && !isPlacePhotoFailed(p.thumbUrl),
    );
  }, [ranked]);

  const ownerSpacePhotos: GalleryEntry[] = useMemo(
    () =>
      ownerData.photos
        .filter(
          (p) =>
            (p.category === 'cover' || p.category === 'interior' || p.category === 'exterior') &&
            !isBlockedPhotoUrl(p.url) &&
            !isPlacePhotoFailed(p.url),
        )
        .map((p) => ({
          key: `os_${p.photoId}`,
          url: p.url,
          label: `Owner photo · ${p.category}`,
          caption: p.caption,
        })),
    [ownerData.photos],
  );

  const galleryPhotos: DrawerPhotoItem[] = useMemo(() => {
    if (!ranked) return [];
    const cafeName = ranked.cafe.displayName;
    const items: DrawerPhotoItem[] = [];
    const seenKeys = new Set<string>();
    const seenUrls = new Set<string>();

    const pushPhoto = (item: DrawerPhotoItem) => {
      if (items.length >= 10) return;
      if (failedPhotoKeys.includes(item.key)) return;
      if (isBlockedPhotoUrl(item.src) || isPlacePhotoFailed(item.src)) return;
      if (seenKeys.has(item.key) || seenUrls.has(item.src)) return;
      seenKeys.add(item.key);
      seenUrls.add(item.src);
      items.push(item);
    };

    for (const entry of ownerSpacePhotos.slice(0, 3)) {
      pushPhoto({
        key: entry.key,
        src: entry.url,
        href: entry.url,
        alt: entry.caption || entry.label,
        ownerLabel: entry.label,
      });
    }

    rawGoogleVenuePhotos.forEach((photoItem, idx) => {
      const key = `gp_${idx}_${photoItem.thumbUrl.slice(-24)}`;
      pushPhoto({
        key,
        src: photoItem.thumbUrl,
        href: photoItem.largeUrl || photoItem.thumbUrl,
        alt: `${cafeName} venue photo ${items.length + 1}`,
        attributionName: photoItem.attribution?.displayName,
      });
    });

    if (items.length === 0) {
      const cachedWorking = getCachedWorkingPhotoUrl(cafeId);
      if (cachedWorking) {
        pushPhoto({
          key: `cw_${cafeId}`,
          src: cachedWorking,
          href: cachedWorking,
          alt: `${cafeName} venue photo`,
        });
      }
    }

    if (items.length === 0 && menuState?.venuePhotos && menuState.venuePhotos.length > 0) {
      menuState.venuePhotos.forEach((photoItem, idx) => {
        const key = `mv_${idx}_${photoItem.thumbUrl.slice(-20)}`;
        pushPhoto({
          key,
          src: photoItem.thumbUrl,
          fallbackSrc:
            photoItem.largeUrl !== photoItem.thumbUrl && !isBlockedPhotoUrl(photoItem.largeUrl)
              ? photoItem.largeUrl
              : undefined,
          href: photoItem.largeUrl || photoItem.thumbUrl,
          alt: `${cafeName} venue photo ${items.length + 1}`,
          attributionName: photoItem.attribution?.displayName,
        });
      });
    }

    return items;
  }, [
    ranked,
    cafeId,
    ownerSpacePhotos,
    rawGoogleVenuePhotos,
    menuState,
    failedPhotoKeys,
  ]);

  // Stagger loading of remaining gallery photos (2 at a time) after the 1st eager hero photo
  useEffect(() => {
    if (unlockedPhotoCount >= galleryPhotos.length) return;
    const timer = window.setTimeout(() => {
      setUnlockedPhotoCount((prev) => Math.min(galleryPhotos.length, prev + 2));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [unlockedPhotoCount, galleryPhotos.length]);

  const existingCafeReviewsCount = ranked?.cafe.reviews?.length ?? 0;
  const userRatingCountForReviews = ranked?.cafe.userRatingCount ?? 0;

  useEffect(() => {
    if (!cafeId || !ranked || isOffline) return;
    if (existingCafeReviewsCount > 0) return;
    if (loadingExtras) return;
    if (checkedServerReviewsForId === cafeId) return;

    const controller = new AbortController();
    setCheckedServerReviewsForId(cafeId);
    setLoadingServerReviews(true);

    void fetchServerPlaceReviews(cafeId, controller.signal, {
      name: ranked.cafe.displayName,
      address: ranked.cafe.formattedAddress,
      lat: ranked.cafe.location.lat,
      lng: ranked.cafe.location.lng,
    })
      .then((reviews) => {
        if (!controller.signal.aborted && reviews.length > 0) {
          setServerReviews(reviews);
          void saveCafeIntel({
            placeId: cafeId,
            cafeName: ranked.cafe.displayName,
            reviews,
            rating: ranked.cafe.rating,
            userRatingCount: ranked.cafe.userRatingCount,
            weekdayDescriptions: ranked.cafe.weekdayDescriptions,
            sourceLabel: 'zomato',
          });
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setLoadingServerReviews(false);
        }
      });

    return () => {
      controller.abort();
    };
  }, [
    cafeId,
    ranked,
    isOffline,
    existingCafeReviewsCount,
    loadingExtras,
    userRatingCountForReviews,
    checkedServerReviewsForId,
  ]);

  const groupedWebMenu = useMemo(() => {
    if (!menuState || !menuState.items || menuState.items.length === 0) return [];
    const groups: Record<string, MenuItem[]> = {};
    const order: string[] = [];
    for (const item of menuState.items) {
      const key = item.category || 'Menu';
      if (!groups[key]) {
        groups[key] = [];
        order.push(key);
      }
      groups[key].push(item);
    }
    return order.map((category) => ({category, items: groups[category]}));
  }, [menuState]);

  const groupedOwnerMenu = useMemo(() => {
    if (!ownerData.menuItems || ownerData.menuItems.length === 0) return [];
    const groups: Record<string, OwnerMenuItemDoc[]> = {};
    const order: string[] = [];
    for (const item of ownerData.menuItems) {
      const key = item.category || 'Menu';
      if (!groups[key]) {
        groups[key] = [];
        order.push(key);
      }
      groups[key].push(item);
    }
    return order.map((category) => ({category, items: groups[category]}));
  }, [ownerData.menuItems]);

  useEffect(() => {
    if (!cafeId || isOffline) return;
    let active = true;
    setLoadingCommunityData(true);
    void Promise.all([fetchCafeIntel(cafeId), fetchCafeUserReviews(cafeId)])
      .then(([intel, uReviews]) => {
        if (!active) return;
        if (intel) setCachedIntel(intel);
        setUserReviews(uReviews);
      })
      .catch(() => {
        // Keep drawer responsive if optional Supabase read fails
      })
      .finally(() => {
        if (active) setLoadingCommunityData(false);
      });
    return () => {
      active = false;
    };
  }, [cafeId, isOffline]);

  const weekdayDescriptions = useMemo(() => {
    if (localWeekdays && localWeekdays.length > 0) return localWeekdays;
    const live = ranked?.cafe.weekdayDescriptions ?? [];
    if (live.length > 0) return live;
    return cachedIntel?.weekdayDescriptions ?? [];
  }, [localWeekdays, ranked?.cafe.weekdayDescriptions, cachedIntel?.weekdayDescriptions]);
  const parsedHours = useMemo(
    () => groupOpeningHours(weekdayDescriptions),
    [weekdayDescriptions],
  );
  const liveComputedOpen = useMemo(
    () =>
      weekdayDescriptions.length > 0
        ? computeIsOpenNowFromWeekdays(weekdayDescriptions)
        : null,
    [weekdayDescriptions],
  );

  if (!ranked) return null;

  const {cafe, distanceKm, breakdown} = ranked;

  const markSaved = () => {
    if (savedFadeTimerRef.current !== null) {
      window.clearTimeout(savedFadeTimerRef.current);
    }
    setSaveStatus('saved');
    savedFadeTimerRef.current = window.setTimeout(() => {
      setSaveStatus('idle');
    }, 2600);
  };

  const commitDraft = (next: {
    note: string;
    tags: PersonalTag[];
    ambienceTags: AmbienceGroupTag[];
    noise: NoiseLevel;
    visitStatus: VisitStatus;
    personalRating: number | null;
    visitedDate?: string;
  }) => {
    if (!isSignedIn) {
      onRequireAuth?.();
      return;
    }
    onSaveFavourite(cafe.id, {
      ...next,
      visitedDate: next.visitedDate !== undefined ? next.visitedDate : visitedDate,
    });
    markSaved();
  };

  // Owner-uploaded photos (shown first if the cafe owner uploaded real photos via Firebase Storage),
  // followed by live verified menu board and dish photos resolved for this cafe.
  const webMenuBoardPhotos: GalleryEntry[] = (menuState?.menuBoardPhotos ?? [])
    .filter((p: MenuGalleryPhoto) => !isBlockedPhotoUrl(p.url) && !isPlacePhotoFailed(p.url))
    .map((p: MenuGalleryPhoto, idx: number) => ({
      key: `wm_${idx}_${p.url.slice(-16)}`,
      url: p.url,
      label: p.label || `Menu page ${idx + 1}`,
      caption: p.caption,
    }));

  const ownerMenuBoardPhotos: GalleryEntry[] = [
    ...ownerData.photos
      .filter((p) => p.category === 'menu' && !isBlockedPhotoUrl(p.url) && !isPlacePhotoFailed(p.url))
      .map((p) => ({
        key: `o_${p.photoId}`,
        url: p.url,
        label: 'Owner photo · Menu board',
        caption: p.caption,
      })),
    ...webMenuBoardPhotos,
  ];

  const webFoodPhotos: GalleryEntry[] = (menuState?.foodPhotos ?? [])
    .filter((p: MenuGalleryPhoto) => !isBlockedPhotoUrl(p.url) && !isPlacePhotoFailed(p.url))
    .map((p: MenuGalleryPhoto, idx: number) => ({
      key: `wf_${idx}_${p.url.slice(-16)}`,
      url: p.url,
      label: p.label || p.caption || 'Food & drink photo',
      caption: p.caption,
    }));

  const ownerFoodPhotos: GalleryEntry[] = [
    ...ownerData.photos
      .filter((p) => p.category === 'food' && !isBlockedPhotoUrl(p.url) && !isPlacePhotoFailed(p.url))
      .map((p) => ({
        key: `o_${p.photoId}`,
        url: p.url,
        label: 'Owner photo · Food',
        caption: p.caption,
      })),
    ...ownerData.menuItems
      .filter((m) => Boolean(m.photoUrl) && !isBlockedPhotoUrl(m.photoUrl) && !isPlacePhotoFailed(m.photoUrl))
      .map((m) => ({
        key: `m_${m.itemId}`,
        url: m.photoUrl,
        label: `${m.name} · ${m.price}`,
        caption: m.description,
      })),
    ...webFoodPhotos,
  ];

  const mapsQuery = encodeURIComponent(`${cafe.displayName} ${cafe.formattedAddress}`.trim());
  const mapsEmbedUrl = `https://maps.google.com/maps?q=${mapsQuery}&t=&z=16&ie=UTF8&iwloc=&output=embed`;
  const city = extractCityFromAddress(cafe.formattedAddress);
  const areaHint = extractCityLocalityHint(cafe.formattedAddress) || city;
  const selectedDish = activeCraving.trim();
  const primaryMenuSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(
    `"${cafe.displayName}" ${areaHint} ${selectedDish} menu prices Zomato Swiggy`
      .replace(/\s+/g, ' ')
      .trim(),
  )}`;
  const zomatoDirectSearchUrl = buildZomatoSearchUrl(
    cafe.displayName,
    selectedDish,
    cafe.formattedAddress,
  );
  const swiggyDirectSearchUrl = buildSwiggySearchUrl(
    cafe.displayName,
    selectedDish,
    cafe.formattedAddress,
  );
  const googleDirectSearchUrl = `https://www.google.com/search?q=${encodeURIComponent(
    `"${cafe.displayName}" ${areaHint} ${selectedDish} menu prices`
      .replace(/\s+/g, ' ')
      .trim(),
  )}`;

  const handleRemoveFailedPhoto = (photoKey: string) => {
    setFailedPhotoKeys((prev) => (prev.includes(photoKey) ? prev : [...prev, photoKey]));
  };

  const hasSavedContent = (
    nextNote: string,
    nextTags: PersonalTag[],
    nextAmbience: AmbienceGroupTag[],
    nextNoise: NoiseLevel,
    nextVisit: VisitStatus,
    nextRating: number | null,
    nextVisitedDate = visitedDate,
  ) =>
    Boolean(
      favourite ||
        nextTags.length > 0 ||
        nextAmbience.length > 0 ||
        nextNoise ||
        nextNote.trim() ||
        nextVisit ||
        nextRating ||
        nextVisitedDate,
    );

  const toggleAmbienceTag = (tag: AmbienceGroupTag) => {
    const nextAmbience = ambienceTags.includes(tag)
      ? ambienceTags.filter((item) => item !== tag)
      : [...ambienceTags, tag];
    setAmbienceTags(nextAmbience);
    commitDraft({
      note,
      tags,
      ambienceTags: nextAmbience,
      noise,
      visitStatus,
      personalRating,
      visitedDate,
    });
  };

  const toggleTag = (tag: PersonalTag) => {
    const isPresent = hasPersonalTag(tags, tag);
    const nextTags = isPresent
      ? tags.filter((item) => !hasPersonalTag([item], tag) && item.toLowerCase() !== tag.toLowerCase())
      : [...tags, tag];
    setTags(nextTags);
    if (hasSavedContent(note, nextTags, ambienceTags, noise, visitStatus, personalRating)) {
      commitDraft({note, tags: nextTags, ambienceTags, noise, visitStatus, personalRating, visitedDate});
    }
  };

  const handleAddCustomTag = () => {
    const trimmed = customTagInput.trim().slice(0, 40);
    if (!trimmed) return;
    if (tags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setCustomTagInput('');
      return;
    }
    const nextTags = [...tags, trimmed].slice(0, 15);
    setTags(nextTags);
    setCustomTagInput('');
    commitDraft({note, tags: nextTags, ambienceTags, noise, visitStatus, personalRating, visitedDate});
  };

  const handleSelectNoise = (nextNoise: NoiseLevel) => {
    setNoise(nextNoise);
    if (hasSavedContent(note, tags, ambienceTags, nextNoise, visitStatus, personalRating)) {
      commitDraft({note, tags, ambienceTags, noise: nextNoise, visitStatus, personalRating, visitedDate});
    }
  };

  const handleSelectVisitStatus = (target: 'want_to_go' | 'visited') => {
    const nextVisit: VisitStatus = visitStatus === target ? '' : target;
    const nextRating = nextVisit === 'visited' ? personalRating : null;
    const nextDate = nextVisit === 'visited' && !visitedDate ? todayIsoDate() : visitedDate;
    setVisitStatus(nextVisit);
    setPersonalRating(nextRating);
    if (nextDate !== visitedDate) setVisitedDate(nextDate);
    if (hasSavedContent(note, tags, ambienceTags, noise, nextVisit, nextRating, nextDate)) {
      commitDraft({
        note,
        tags,
        ambienceTags,
        noise,
        visitStatus: nextVisit,
        personalRating: nextRating,
        visitedDate: nextDate,
      });
    }
  };

  const handleSelectPersonalRating = (star: number) => {
    const nextRating = personalRating === star ? null : star;
    setPersonalRating(nextRating);
    commitDraft({
      note,
      tags,
      ambienceTags,
      noise,
      visitStatus: 'visited',
      personalRating: nextRating,
      visitedDate: visitedDate || todayIsoDate(),
    });
  };

  const handleNoteChange = (nextNote: string) => {
    setNote(nextNote);
    if (noteTimerRef.current !== null) {
      window.clearTimeout(noteTimerRef.current);
    }
    if (hasSavedContent(nextNote, tags, ambienceTags, noise, visitStatus, personalRating)) {
      setSaveStatus('saving');
      noteTimerRef.current = window.setTimeout(() => {
        noteTimerRef.current = null;
        commitDraft({note: nextNote, tags, ambienceTags, noise, visitStatus, personalRating, visitedDate});
      }, 1000);
    } else {
      setSaveStatus('idle');
    }
  };

  const handleCopyAddress = async () => {
    const ok = await copyToClipboard(
      `${cafe.displayName}\n${cafe.formattedAddress}`.trim(),
    );
    if (ok) {
      setAddressCopied(true);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = window.setTimeout(() => setAddressCopied(false), 2200);
    }
  };

  const handleShareSpot = async () => {
    const shareText = formatShareableCafeSummary(cafe, favourite);
    const ok = await copyToClipboard(shareText);
    if (ok) {
      setShareFeedback('copied');
      onShareToast?.('Copied! Ready to paste in WhatsApp.');
      if (shareTimerRef.current !== null) window.clearTimeout(shareTimerRef.current);
      shareTimerRef.current = window.setTimeout(() => setShareFeedback(''), 2400);
    }
  };

  const handleSaveSnapshotCard = async () => {
    if (snapshotExporting) return;
    setSnapshotExporting(true);
    try {
      const effectiveAmbience = getEffectiveAmbienceTags(cafe, {
        ...(favourite ?? {placeId: cafe.id, note, tags, noise, savedOn: todayIsoDate()}),
        ambienceTags,
      });
      const ambienceLabels = effectiveAmbience.tags.map((id) => AMBIENCE_META_BY_ID[id].label);
      const ok = await downloadJournalSnapshotPng({
        cafeName: cafe.displayName,
        address: cafe.formattedAddress,
        rating: personalRating ?? favourite?.personalRating ?? null,
        visitDate: favourite?.visitedDate || todayIsoDate(),
        ambienceLabels,
        personalNote: favourite?.visitMemory?.trim() || note.trim(),
      });
      if (ok) {
        setSnapshotSaved(true);
        onShareToast?.('Polaroid snapshot saved!');
        window.setTimeout(() => setSnapshotSaved(false), 2500);
      }
    } finally {
      setSnapshotExporting(false);
    }
  };

  const servedLabels = [
    cafe.servesCoffee === true ? 'Coffee' : '',
    cafe.servesBreakfast === true ? 'Breakfast' : '',
    cafe.servesBrunch === true ? 'Brunch' : '',
    cafe.servesLunch === true ? 'Lunch' : '',
    cafe.servesDinner === true ? 'Dinner' : '',
    cafe.servesDessert === true ? 'Dessert' : '',
    cafe.servesVegetarianFood === true ? 'Vegetarian options' : '',
  ].filter(Boolean);

  // Always display all 3 travel modes (Bike falls back to a realistic road-distance estimate)
  const visibleTravelModes = ALL_TRAVEL_MODES;
  const hasEstimatedRoute = ALL_TRAVEL_MODES.some((mode) => routeMap?.[mode]?.isEstimated);

  // "At a Glance" 2x2 summary tiles derived purely from existing cafe data
  const estimatedSpend = getEstimatedSpend(cafe);
  const crowdAndBuzz = getCrowdAndBuzz(cafe.userRatingCount);
  const bestFor = getBestFor(cafe);
  const accessibility = getAccessibility(distanceKm, routeMap);

  const atAGlanceTiles = [
    {
      key: 'spend',
      label: 'Estimated Spend',
      value: estimatedSpend.value,
      detail: estimatedSpend.detail,
      Icon: IndianRupee,
    },
    {
      key: 'crowd',
      label: 'Crowd & Buzz',
      value: crowdAndBuzz.value,
      detail: crowdAndBuzz.detail,
      Icon: Users,
    },
    {
      key: 'best-for',
      label: 'Best For',
      value: bestFor.value,
      detail: bestFor.detail,
      Icon: Clock,
    },
    {
      key: 'accessibility',
      label: 'Accessibility',
      value: accessibility.value,
      detail: accessibility.detail,
      Icon: Footprints,
    },
  ];

  const overallScore = Math.round(breakdown.score * 100);
  const rankingBars = [
    {
      key: 'rating',
      label: 'Rating',
      weight: '40%',
      pct: Math.max(0, Math.min(100, Math.round(breakdown.ratingScore * 100))),
      barColor: 'bg-[#A85538] dark:bg-[#C86D4D]',
    },
    {
      key: 'distance',
      label: 'Distance',
      weight: '25%',
      pct: Math.max(0, Math.min(100, Math.round(breakdown.closeness * 100))),
      barColor: 'bg-[#332118] dark:bg-[#D8B49A]',
    },
    {
      key: 'match',
      label: 'Match',
      weight: '20%',
      pct: Math.max(0, Math.min(100, Math.round(breakdown.preferenceMatch * 100))),
      barColor: 'bg-[#8C5B3E] dark:bg-[#A67456]',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#332118]/35 dark:bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`${cafe.displayName} details`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#FAF5ED] dark:bg-[#1E1510] text-[#332118] dark:text-[#F2E9DB] h-full overflow-y-auto border-l border-[#DFD3C3] dark:border-[#4A372B] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Sticky header */}
        <div className="sticky top-0 z-10 bg-[#FAF5ED]/95 dark:bg-[#1E1510]/95 backdrop-blur-md border-b border-[#DFD3C3] dark:border-[#4A372B] px-5 py-4 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-xl font-semibold text-[#332118] dark:text-[#F2E9DB] truncate">
              {cafe.displayName}
            </h2>
            <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] truncate mt-0.5 tabular-nums">
              {cafe.rating !== null
                ? `${cafe.rating.toFixed(1)} (${cafe.userRatingCount.toLocaleString()})`
                : 'No rating yet'}
              {' · '}
              {formatDistance(distanceKm)}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close cafe details"
            className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] text-[#332118] dark:text-[#F2E9DB] hover:bg-[#F2E9DB] dark:hover:bg-[#3A2A20] cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 p-4 sm:p-5 space-y-4">
          {/* Card 1: Embedded Map Location & Real Venue Photos */}
          <section className={`${CARD_CLASS} space-y-3`}>
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB]">
                Location &amp; Real Photos
              </h3>
              {(cafe.detailsError ||
                (galleryPhotos.length === 0 &&
                  !loadingExtras &&
                  !isOffline)) && (
                <button
                  type="button"
                  onClick={() => {
                    setFailedPhotoKeys([]);
                    onRetryDetails(cafe.id);
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[#A85538] dark:text-[#E08E6D] hover:underline cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" aria-hidden="true" />
                  {cafe.detailsError ? 'Retry details' : 'Reload photos'}
                </button>
              )}
            </div>
            {galleryPhotos.length > 0 ? (
              galleryPhotos.length === 1 ? (
                <DrawerPhotoTile
                  placeId={cafe.id}
                  photo={galleryPhotos[0]}
                  eager
                  isSingleHero
                  onRemove={handleRemoveFailedPhoto}
                />
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {galleryPhotos.slice(0, unlockedPhotoCount).map((photoItem, idx) => (
                    <DrawerPhotoTile
                      key={photoItem.key}
                      placeId={cafe.id}
                      photo={photoItem}
                      eager={idx === 0}
                      isSingleHero={false}
                      onRemove={handleRemoveFailedPhoto}
                    />
                  ))}
                </div>
              )
            ) : loadingExtras ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2" aria-label="Loading venue photos">
                {[0, 1, 2].map((slot) => (
                  <div
                    key={slot}
                    className="rounded-xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#EFE3D1] dark:bg-[#221812] aspect-[4/3] animate-pulse"
                  />
                ))}
              </div>
            ) : null}
            <div className="rounded-xl overflow-hidden border border-[#DFD3C3] dark:border-[#4A372B] bg-[#F2E9DB] dark:bg-[#221812] aspect-[16/10] w-full">
              <iframe
                title={`OpenStreetMap location for ${cafe.displayName}`}
                src={mapsEmbedUrl}
                className="w-full h-full border-0"
                loading="lazy"
                referrerPolicy="no-referrer-when-downgrade"
                allowFullScreen
              />
            </div>
          </section>

          {/* Card 2: Core summary & quick links */}
          <section className={`${CARD_CLASS} space-y-3`}>
            <div className="flex flex-wrap items-center gap-2 text-sm text-[#6E5B4F] dark:text-[#C8B6A4] tabular-nums">
              {cafe.isOpenNow !== null && cafe.isOpenNow !== undefined && (
                <span
                  className={`inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-0.5 rounded-full ${
                    cafe.isOpenNow
                      ? 'bg-[#4F6F52] text-white'
                      : 'bg-[#DFD3C3] dark:bg-[#3D2C22] text-[#332118] dark:text-[#E5D7C6]'
                  }`}
                >
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      cafe.isOpenNow ? 'bg-white' : 'bg-[#6E5B4F] dark:bg-[#C8B6A4]'
                    }`}
                    aria-hidden="true"
                  />
                  {cafe.isOpenNow ? 'Open now' : 'Closed now'}
                </span>
              )}
              <span className="font-medium text-[#332118] dark:text-[#F2E9DB]">
                {cafe.rating !== null
                  ? `${cafe.rating.toFixed(1)} (${cafe.userRatingCount.toLocaleString()} ratings)`
                  : 'No rating yet'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatDistance(distanceKm)}</span>
            </div>

            {cafe.editorialSummary && (
              <p className="text-sm text-[#332118] dark:text-[#E5D7C6] leading-relaxed">
                {cafe.editorialSummary}
              </p>
            )}

            <div className="flex items-start gap-2 text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
              <MapPin className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
              <span>{cafe.formattedAddress}</span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <a
                href={buildDirectionsUrl(cafe)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-sm font-medium rounded-full bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] hover:bg-[#241610] dark:hover:bg-[#B25C3E] transition-colors"
              >
                Open in OpenStreetMap
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>

              <button
                type="button"
                onClick={handleShareSpot}
                className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-sm font-medium rounded-full border border-[#E2D5C5] dark:border-[#4A372B] bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
              >
                {shareFeedback ? (
                  <>
                    <Check className="w-4 h-4 text-[#4F6F52] dark:text-[#86B08A]" aria-hidden="true" />
                    <span className="text-[#4F6F52] dark:text-[#86B08A]">Copied</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                    <span>Share spot</span>
                  </>
                )}
              </button>

              {cafe.websiteURI && (
                <a
                  href={cafe.websiteURI}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-sm font-medium rounded-full border border-[#E2D5C5] dark:border-[#4A372B] bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] hover:border-[#332118] dark:hover:border-[#C86D4D] transition-colors"
                >
                  <Globe className="w-4 h-4" aria-hidden="true" />
                  Official website
                </a>
              )}
            </div>
          </section>

          {/* People's real reviews (Cafe Journal community reviews + cached/live reviews) */}
          {(() => {
            const externalReviews =
              cafe.reviews && cafe.reviews.length > 0
                ? cafe.reviews
                : serverReviews.length > 0
                  ? serverReviews
                  : cachedIntel?.reviews ?? [];
            const totalReviewsCount = userReviews.length + externalReviews.length;
            const isLoadingReviews =
              (loadingExtras || loadingServerReviews || loadingCommunityData) &&
              totalReviewsCount === 0;

            const handleSubmitReview = async (e: React.FormEvent) => {
              e.preventDefault();
              if (!isSignedIn || !currentUser) {
                onRequireAuth?.();
                return;
              }
              setReviewError('');
              setReviewSaving(true);
              try {
                const created = await addCafeUserReview({
                  placeId: cafe.id,
                  authorName:
                    currentUser.displayName ||
                    (currentUser.email ? currentUser.email.split('@')[0] : 'Journal member'),
                  rating: reviewRating,
                  text: reviewText,
                });
                setUserReviews((prev) => [created, ...prev]);
                setReviewText('');
                setReviewRating(5);
                setReviewFormOpen(false);
                onShareToast?.('Review saved to Cafe Journal!');
              } catch (err) {
                setReviewError(err instanceof Error ? err.message : 'Could not post review.');
              } finally {
                setReviewSaving(false);
              }
            };

            const handleDeleteReview = async (reviewId: string) => {
              try {
                await deleteCafeUserReview(reviewId);
                setUserReviews((prev) => prev.filter((r) => r.reviewId !== reviewId));
                onShareToast?.('Review deleted.');
              } catch (err) {
                onShareToast?.(err instanceof Error ? err.message : 'Could not delete review.');
              }
            };

            return (
              <section className={`${CARD_CLASS} space-y-3`} aria-label="People's real reviews">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <MessageSquareQuote
                      className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D] shrink-0"
                      aria-hidden="true"
                    />
                    <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB]">
                      People&apos;s real reviews
                    </h3>
                  </div>
                  <div className="flex items-center gap-2">
                    {(cafe.userRatingCount > 0 || (cachedIntel?.userRatingCount ?? 0) > 0) && (
                      <span className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#F4ECE1] dark:bg-[#221812] border border-[#E2D5C5] dark:border-[#4A372B] text-[#6E5B4F] dark:text-[#C8B6A4] tabular-nums">
                        {Math.max(cafe.userRatingCount, cachedIntel?.userRatingCount ?? 0).toLocaleString()} ratings
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!isSignedIn) {
                          onRequireAuth?.();
                          return;
                        }
                        setReviewError('');
                        setReviewFormOpen((open) => !open);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] text-[11px] font-medium hover:bg-[#241610] dark:hover:bg-[#B25C3E] transition-colors cursor-pointer"
                    >
                      <Plus className="w-3 h-3" aria-hidden="true" />
                      {reviewFormOpen ? 'Cancel' : 'Write review'}
                    </button>
                  </div>
                </div>

                {reviewFormOpen && (
                  <form
                    onSubmit={(e) => void handleSubmitReview(e)}
                    className="rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-[#332118] dark:text-[#F2E9DB]">
                        Your rating
                      </span>
                      <div className="flex items-center gap-1" role="radiogroup" aria-label="Review star rating">
                        {[1, 2, 3, 4, 5].map((star) => (
                          <button
                            key={star}
                            type="button"
                            onClick={() => setReviewRating(star)}
                            aria-label={`${star} star${star > 1 ? 's' : ''}`}
                            className="p-0.5 cursor-pointer text-[#A85538] dark:text-[#E08E6D]"
                          >
                            <Star
                              className={`w-4 h-4 ${star <= reviewRating ? 'fill-current' : 'opacity-30'}`}
                              aria-hidden="true"
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      value={reviewText}
                      onChange={(e) => setReviewText(e.target.value)}
                      rows={3}
                      maxLength={1000}
                      placeholder="How was the coffee, food, seating, or vibe?"
                      className="w-full rounded-xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] px-3 py-2 text-xs text-[#332118] dark:text-[#F2E9DB] placeholder:text-[#9A8474] focus:outline-none focus:ring-2 focus:ring-[#A85538]/40 resize-none"
                    />
                    {reviewError && (
                      <p className="text-[11px] text-[#9E3A20] dark:text-[#F2A08A]">{reviewError}</p>
                    )}
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={reviewSaving || reviewText.trim().length < 2}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-[#FFFCF8] text-xs font-medium disabled:opacity-50 cursor-pointer"
                      >
                        {reviewSaving && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                        Post review
                      </button>
                    </div>
                  </form>
                )}

                {isLoadingReviews ? (
                  <div className="space-y-2.5" aria-label="Loading visitor reviews">
                    {[0, 1].map((slot) => (
                      <div
                        key={slot}
                        className="rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] p-3 space-y-2 animate-pulse"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="h-3.5 w-28 rounded bg-[#E7DAC8] dark:bg-[#3A291F]" />
                          <div className="h-3 w-20 rounded bg-[#E7DAC8] dark:bg-[#3A291F]" />
                        </div>
                        <div className="h-3 w-full rounded bg-[#EFE3D1] dark:bg-[#32241C]" />
                        <div className="h-3 w-4/5 rounded bg-[#EFE3D1] dark:bg-[#32241C]" />
                      </div>
                    ))}
                  </div>
                ) : totalReviewsCount > 0 ? (
                  <>
                    <ul className="space-y-2.5">
                      {userReviews.map((rev) => (
                        <li
                          key={rev.reviewId}
                          className="rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#D8C7B2] dark:border-[#5D4334] p-3.5 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-semibold text-[#332118] dark:text-[#F2E9DB] truncate">
                                {rev.authorName}
                              </span>
                              <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-[#4F6F52]/15 text-[#4F6F52] dark:text-[#98C49C] shrink-0">
                                Journal
                              </span>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className="inline-flex items-center gap-0.5 text-[#A85538] dark:text-[#E08E6D]"
                                aria-label={`Rated ${rev.rating} out of 5`}
                              >
                                {[1, 2, 3, 4, 5].map((starIndex) => (
                                  <Star
                                    key={starIndex}
                                    className={`w-3 h-3 ${
                                      starIndex <= Math.round(rev.rating) ? 'fill-current' : 'opacity-30'
                                    }`}
                                    aria-hidden="true"
                                  />
                                ))}
                              </span>
                              <span className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] tabular-nums">
                                {formatRelativeTime(rev.createdAt)}
                              </span>
                              {currentUser?.uid === rev.userId && (
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteReview(rev.reviewId)}
                                  aria-label="Delete your review"
                                  className="text-[#9E3A20]/80 hover:text-[#9E3A20] cursor-pointer p-0.5"
                                >
                                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                                </button>
                              )}
                            </div>
                          </div>
                          <p className="text-xs sm:text-[13px] text-[#332118] dark:text-[#E5D7C6] leading-relaxed">
                            {rev.text}
                          </p>
                        </li>
                      ))}

                      {externalReviews.map((rev, idx) => (
                        <li
                          key={`${rev.authorName}-${idx}`}
                          className="rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] p-3.5 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            {rev.authorUri ? (
                              <a
                                href={rev.authorUri}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="font-semibold text-[#332118] dark:text-[#F2E9DB] hover:underline truncate"
                              >
                                {rev.authorName}
                              </a>
                            ) : (
                              <span className="font-semibold text-[#332118] dark:text-[#F2E9DB] truncate">
                                {rev.authorName}
                              </span>
                            )}
                            <div className="flex items-center gap-2 shrink-0">
                              {rev.rating !== null && (
                                <span
                                  className="inline-flex items-center gap-0.5 text-[#A85538] dark:text-[#E08E6D]"
                                  aria-label={`Rated ${rev.rating} out of 5`}
                                >
                                  {[1, 2, 3, 4, 5].map((starIndex) => (
                                    <Star
                                      key={starIndex}
                                      className={`w-3 h-3 ${
                                        starIndex <= Math.round(rev.rating ?? 0)
                                          ? 'fill-current'
                                          : 'opacity-30'
                                      }`}
                                      aria-hidden="true"
                                    />
                                  ))}
                                </span>
                              )}
                              {rev.relativeTime && (
                                <span className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] tabular-nums">
                                  {rev.relativeTime}
                                </span>
                              )}
                            </div>
                          </div>
                          {rev.text ? (
                            <p className="text-xs sm:text-[13px] text-[#332118] dark:text-[#E5D7C6] leading-relaxed">
                              {rev.text}
                            </p>
                          ) : rev.rating !== null ? (
                            <p className="text-xs italic text-[#6E5B4F] dark:text-[#C8B6A4]">
                              Rated {rev.rating}/5 without a written comment.
                            </p>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    <div className="flex items-center justify-end gap-3 pt-0.5">
                      <a
                        href={`https://www.google.com/search?q=${encodeURIComponent(`"${cafe.displayName}" ${extractCityLocalityHint(cafe.formattedAddress)} reviews zomato google`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#A85538] dark:text-[#E08E6D] hover:underline"
                      >
                        Read more reviews online
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  </>
                ) : (
                  <div className="rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] p-3.5 flex flex-wrap items-center justify-between gap-2.5 text-xs">
                    <p className="text-[#6E5B4F] dark:text-[#C8B6A4]">
                      {isOffline
                        ? 'Reviews need an internet connection to load.'
                        : 'No written reviews saved yet — be the first to share your experience!'}
                    </p>
                    <div className="flex items-center gap-2 shrink-0">
                      <a
                        href={`https://www.google.com/search?q=${encodeURIComponent(`"${cafe.displayName}" ${extractCityLocalityHint(cafe.formattedAddress)} reviews zomato google`)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-medium text-[#A85538] dark:text-[#E08E6D] hover:underline"
                      >
                        Search reviews
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </div>
                  </div>
                )}
              </section>
            );
          })()}

          {/* Card 3: Distance and travel time (always shows Walk, Bike, Car with realistic cycling estimate) */}
          <section className={`${CARD_CLASS} space-y-3`}>
            <div>
              <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB]">
                Distance and travel time
              </h3>
              <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
                Select a mode to draw the route on the map.
              </p>
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              {visibleTravelModes.map((mode) => {
                const meta = TRAVEL_MODE_META[mode];
                const estimate = routeMap?.[mode];
                const selected = isRouteActive && activeTravelMode === mode;

                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => onShowRoute(cafe.id, mode)}
                    className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                      selected
                        ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] border-[#332118] dark:border-[#C86D4D] shadow-xs'
                        : 'bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#E2D5C5] dark:border-[#4A372B] hover:border-[#A85538]/60 dark:hover:border-[#C86D4D] hover:bg-[#F2E9DB] dark:hover:bg-[#32241C]'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-medium">
                      {mode === 'WALKING' && <Footprints className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      {mode === 'BICYCLING' && <Bike className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      {mode === 'DRIVING' && <Car className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                      <span>{meta.label}</span>
                    </div>
                    <div className="mt-1.5 text-xs tabular-nums">
                      {estimate?.status === 'loading' ? (
                        <span className="inline-flex items-center gap-1 opacity-80">
                          <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
                          Checking
                        </span>
                      ) : estimate?.status === 'ok' &&
                        typeof estimate.distanceMeters === 'number' &&
                        typeof estimate.durationMillis === 'number' ? (
                        <>
                          <div className="font-semibold text-sm">
                            {estimate.isEstimated ? '~' : ''}
                            {formatRouteDuration(estimate.durationMillis)}
                          </div>
                          <div
                            className={
                              selected
                                ? 'text-[#FAF5ED]/85 text-[11px]'
                                : 'text-[#6E5B4F] dark:text-[#C8B6A4] text-[11px]'
                            }
                          >
                            {formatRouteDistance(estimate.distanceMeters)}
                            {estimate.isEstimated ? ' · est.' : ''}
                          </div>
                        </>
                      ) : (
                        <span
                          className={
                            selected
                              ? 'text-[#FAF5ED]/85 text-[11px]'
                              : 'text-[#A85538] dark:text-[#E08E6D] text-[11px] font-medium'
                          }
                        >
                          Show route
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
            {hasEstimatedRoute && (
              <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4]">
                Cycling time is estimated from the road distance at ~15 km/h.
              </p>
            )}
          </section>

          {/* Card 4: How it ranked with visual progress bars */}
          <section className={`${CARD_CLASS} space-y-4`}>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB]">
                  How it ranked
                </h3>
                <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
                  Weighted score based on ratings, distance, and your preferences.
                </p>
              </div>
              <div
                className="shrink-0 flex flex-col items-center justify-center px-3.5 py-2 rounded-full bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] tabular-nums"
                aria-label={`Overall score ${overallScore} out of 100`}
              >
                <span className="text-sm font-semibold leading-none">
                  {overallScore} <span className="text-[#FAF5ED]/75 font-normal">/ 100</span>
                </span>
              </div>
            </div>

            <div className="space-y-3">
              {rankingBars.map((row) => (
                <div key={row.key} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs tabular-nums">
                    <span className="font-medium text-[#332118] dark:text-[#F2E9DB]">
                      {row.label}{' '}
                      <span className="text-[#6E5B4F] dark:text-[#C8B6A4] font-normal">({row.weight})</span>
                    </span>
                    <span className="font-semibold text-[#332118] dark:text-[#F2E9DB]">{row.pct}%</span>
                  </div>
                  <div
                    className="h-2 w-full rounded-full bg-[#DFD3C3]/80 dark:bg-[#3D2C22] overflow-hidden"
                    role="progressbar"
                    aria-label={row.label}
                    aria-valuenow={row.pct}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${row.barColor}`}
                      style={{width: `${row.pct}%`}}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Card 5: At a Glance 2x2 Summary Card */}
          <section className={`${CARD_CLASS} space-y-3`}>
            <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB]">
              At a Glance
            </h3>
            <div className="grid grid-cols-2 gap-2.5">
              {atAGlanceTiles.map((tile) => {
                const TileIcon = tile.Icon;
                return (
                  <div
                    key={tile.key}
                    className="rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] p-3 flex flex-col gap-1"
                  >
                    <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4]">
                      <TileIcon className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D] shrink-0" aria-hidden="true" />
                      <span>{tile.label}</span>
                    </div>
                    <p className="text-sm font-semibold text-[#332118] dark:text-[#F2E9DB] leading-snug">
                      {tile.value}
                    </p>
                    <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] tabular-nums leading-snug">
                      {tile.detail}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Card 6: Smart Opening hours (grouped consecutive identical days + expandable full week + community editor) */}
          {(() => {
            const effectiveOpenNow = liveComputedOpen ?? cafe.isOpenNow;
            const handleSaveHours = async (e: React.FormEvent) => {
              e.preventDefault();
              if (!isSignedIn || !currentUser) {
                onRequireAuth?.();
                return;
              }
              if (!hoursOpenInput || !hoursCloseInput) {
                setHoursError('Choose both opening and closing times.');
                return;
              }
              setHoursError('');
              setHoursSaving(true);
              try {
                const nextWeekdays = buildUniformWeekdayDescriptions(hoursOpenInput, hoursCloseInput);
                const saved = await saveCafeIntel({
                  placeId: cafe.id,
                  cafeName: cafe.displayName,
                  weekdayDescriptions: nextWeekdays,
                  rating: cafe.rating,
                  userRatingCount: cafe.userRatingCount,
                  sourceLabel: 'community',
                  forceOverwriteHours: true,
                });
                if (!saved) {
                  setHoursError('Could not save opening hours right now. Please try again.');
                  return;
                }
                const nextOpen = computeIsOpenNowFromWeekdays(nextWeekdays);
                setLocalWeekdays(nextWeekdays);
                setCachedIntel((prev) => ({
                  placeId: cafe.id,
                  cafeName: cafe.displayName,
                  weekdayDescriptions: nextWeekdays,
                  rating: prev?.rating ?? cafe.rating,
                  userRatingCount: prev?.userRatingCount ?? cafe.userRatingCount,
                  reviews: prev?.reviews ?? [],
                  sourceLabel: 'community',
                }));
                onCafeHoursUpdated?.(cafe.id, nextWeekdays, nextOpen);
                setHoursEditorOpen(false);
                onShareToast?.('Opening hours saved for everyone!');
              } catch {
                setHoursError('Could not save opening hours right now.');
              } finally {
                setHoursSaving(false);
              }
            };

            return (
              <section className={`${CARD_CLASS} space-y-3`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB] flex items-center gap-1.5">
                      <Clock className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                      Opening hours
                    </h3>
                    {effectiveOpenNow !== null && effectiveOpenNow !== undefined && (
                      <span
                        className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${
                          effectiveOpenNow
                            ? 'bg-[#4F6F52]/15 dark:bg-[#4F6F52]/30 text-[#4F6F52] dark:text-[#98C49C]'
                            : 'bg-[#DFD3C3] dark:bg-[#3D2C22] text-[#6E5B4F] dark:text-[#C8B6A4]'
                        }`}
                      >
                        {effectiveOpenNow ? 'Open now' : 'Closed'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {parsedHours.fullWeek.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setHoursExpanded((open) => !open)}
                        className="inline-flex items-center gap-1 text-xs font-medium text-[#A85538] dark:text-[#E08E6D] hover:underline cursor-pointer"
                      >
                        {hoursExpanded ? 'Hide week' : 'Full week'}
                        {hoursExpanded ? (
                          <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (!isSignedIn) {
                          onRequireAuth?.();
                          return;
                        }
                        setHoursError('');
                        setHoursEditorOpen((open) => !open);
                      }}
                      className="text-xs font-medium px-2.5 py-1 rounded-full border border-[#E2D5C5] dark:border-[#4A372B] bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
                    >
                      {hoursEditorOpen ? 'Cancel' : parsedHours.grouped.length > 0 ? 'Edit hours' : 'Add hours'}
                    </button>
                  </div>
                </div>

                {hoursEditorOpen && (
                  <form
                    onSubmit={(e) => void handleSaveHours(e)}
                    className="rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] p-3.5 space-y-2.5 text-xs"
                  >
                    <p className="text-[#6E5B4F] dark:text-[#C8B6A4]">
                      Set daily opening hours — saved in Supabase so everyone sees them on the live site.
                    </p>
                    <div className="grid grid-cols-2 gap-2.5">
                      <label className="space-y-1">
                        <span className="text-[11px] font-medium text-[#332118] dark:text-[#F2E9DB]">Opens</span>
                        <input
                          type="time"
                          value={hoursOpenInput}
                          onChange={(e) => setHoursOpenInput(e.target.value)}
                          className="w-full rounded-lg border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] px-2.5 py-1.5 text-xs text-[#332118] dark:text-[#F2E9DB]"
                        />
                      </label>
                      <label className="space-y-1">
                        <span className="text-[11px] font-medium text-[#332118] dark:text-[#F2E9DB]">Closes</span>
                        <input
                          type="time"
                          value={hoursCloseInput}
                          onChange={(e) => setHoursCloseInput(e.target.value)}
                          className="w-full rounded-lg border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] px-2.5 py-1.5 text-xs text-[#332118] dark:text-[#F2E9DB]"
                        />
                      </label>
                    </div>
                    {hoursError && (
                      <p className="text-[11px] text-[#9E3A20] dark:text-[#F2A08A]">{hoursError}</p>
                    )}
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={hoursSaving}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-[#FFFCF8] text-xs font-medium disabled:opacity-50 cursor-pointer"
                      >
                        {hoursSaving && <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />}
                        Save hours
                      </button>
                    </div>
                  </form>
                )}

                {parsedHours.grouped.length === 0 ? (
                  <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] px-3 py-2.5">
                    Opening hours aren&apos;t listed yet for this spot. Tap <strong className="font-medium text-[#332118] dark:text-[#F2E9DB]">Add hours</strong> if you know them!
                  </p>
                ) : !hoursExpanded ? (
                  <ul className="space-y-1.5 text-sm tabular-nums">
                    {parsedHours.grouped.map((row) => (
                      <li
                        key={`${row.label}-${row.hours}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] px-3 py-2"
                      >
                        <span className="font-medium text-[#332118] dark:text-[#F2E9DB]">
                          {row.label}
                          {row.hours && (
                            <span className="text-[#6E5B4F] dark:text-[#C8B6A4] font-normal"> · {row.hours}</span>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <ul className="space-y-1 text-xs tabular-nums">
                    {parsedHours.fullWeek.map((row) => (
                      <li
                        key={row.day}
                        className={`flex items-center justify-between gap-3 rounded-[7px] px-3 py-1.5 ${
                          row.isToday
                            ? 'bg-[#F2E9DB] dark:bg-[#3A291F] border border-[#D8C7B2] dark:border-[#634838] text-[#332118] dark:text-[#F2E9DB] font-semibold'
                            : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span>{row.day}</span>
                          {row.isToday && (
                            <span className="text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-[#A85538] dark:bg-[#C86D4D] text-white font-medium">
                              Today
                            </span>
                          )}
                        </span>
                        <span>{row.hours || ''}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })()}

          {/* Split Bill / Budget Estimator */}
          {(() => {
            const {perPerson, tierLabel} = estimatePerPersonInr(cafe.priceLevel);
            const totalBill = perPerson * friendsCount;
            const isFivePlus = friendsCount >= 5;
            return (
              <section className={`${CARD_CLASS} space-y-3`}>
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB] flex items-center gap-1.5">
                      <IndianRupee className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                      Split bill estimator
                    </h3>
                    <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
                      Estimated cafe spend ({tierLabel})
                    </p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-[#6E5B4F] dark:text-[#C8B6A4] tabular-nums shrink-0">
                    <Users className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                    {isFivePlus ? `${friendsCount}+` : friendsCount}{' '}
                    {friendsCount === 1 ? 'person' : 'friends'}
                  </span>
                </div>

                {/* Pill selector (1, 2, 3, 4, 5+) + quick stepper */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5" role="group" aria-label="Number of friends">
                    {[1, 2, 3, 4, 5].map((count) => {
                      const active = count === 5 ? friendsCount >= 5 : friendsCount === count;
                      return (
                        <button
                          key={count}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setFriendsCount(count)}
                          className={`min-w-[40px] min-h-[36px] px-3 py-1.5 rounded-full border text-xs font-semibold tabular-nums transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] border-[#332118] dark:border-[#C86D4D]'
                              : 'bg-[#F2E9DB] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
                          }`}
                        >
                          {count === 5 ? '5+' : count}
                        </button>
                      );
                    })}
                  </div>

                  {friendsCount >= 5 && (
                    <div className="inline-flex items-center gap-1 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] px-1.5 py-0.5">
                      <button
                        type="button"
                        onClick={() => setFriendsCount((n) => Math.max(1, n - 1))}
                        aria-label="Decrease group size"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] hover:bg-[#F2E9DB] dark:hover:bg-[#3A2A20] cursor-pointer"
                      >
                        −
                      </button>
                      <span className="text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] px-1.5 tabular-nums">
                        {friendsCount}
                      </span>
                      <button
                        type="button"
                        onClick={() => setFriendsCount((n) => Math.min(20, n + 1))}
                        aria-label="Increase group size"
                        className="w-7 h-7 rounded-full flex items-center justify-center text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] hover:bg-[#F2E9DB] dark:hover:bg-[#3A2A20] cursor-pointer"
                      >
                        +
                      </button>
                    </div>
                  )}
                </div>

                {/* Output summary */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="rounded-xl bg-[#F2E9DB] dark:bg-[#33241C] border border-[#DFD3C3] dark:border-[#4A372B] px-3.5 py-2.5">
                    <span className="block text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4]">
                      Est. total table bill
                    </span>
                    <span className="block text-base font-bold text-[#332118] dark:text-[#F2E9DB] tabular-nums mt-0.5">
                      ~₹{totalBill.toLocaleString('en-IN')}
                      {friendsCount === 5 ? '+' : ''}
                    </span>
                  </div>
                  <div className="rounded-xl bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] px-3.5 py-2.5">
                    <span className="block text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4]">
                      Per-person spend
                    </span>
                    <span className="block text-base font-bold text-[#A85538] dark:text-[#E08E6D] tabular-nums mt-0.5">
                      ~₹{perPerson.toLocaleString('en-IN')}
                    </span>
                  </div>
                </div>
              </section>
            );
          })()}

          {/* Card 7: Menu and prices with Quick Actions */}
          <section className={`${CARD_CLASS} space-y-4`}>
            <div>
              <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB] flex items-center gap-1.5">
                <UtensilsCrossed className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                Menu and prices
              </h3>
              <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
                Check dishes, prices, or share this spot with friends.
              </p>
            </div>

            {servedLabels.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {servedLabels.map((label) => (
                  <span
                    key={label}
                    className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#FAF5ED] dark:bg-[#221812] border border-[#DFD3C3] dark:border-[#4A372B] text-[#332118] dark:text-[#E5D7C6]"
                  >
                    {label}
                  </span>
                ))}
              </div>
            )}

            {/* Menu board images (owner-uploaded + verified menu card pages) */}
            {ownerMenuBoardPhotos.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[#332118] dark:text-[#F2E9DB]">
                  Menu photos ({ownerMenuBoardPhotos.length})
                </h4>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {ownerMenuBoardPhotos.slice(0, 6).map((entry) => (
                    <a
                      key={entry.key}
                      href={entry.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="relative rounded-xl overflow-hidden border border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D] bg-[#F2E9DB] dark:bg-[#221812] aspect-[3/4] block group"
                    >
                      <CafeImage
                        primaryUrl={isGooglePlacesMediaUrl(entry.url) ? undefined : entry.url}
                        placesPhotoUrl={isGooglePlacesMediaUrl(entry.url) ? entry.url : undefined}
                        cafeName={cafe.displayName}
                        primaryType={cafe.primaryType}
                        autoLoad={true}
                        thumbMaxWidth={400}
                        alt={entry.caption || `Menu page for ${cafe.displayName}`}
                      />
                      {entry.caption && (
                        <div className="bg-[#3B2A20]/75 text-[#FFFCF6] text-[10px] leading-tight px-2 py-1 absolute bottom-0 left-0 right-0 truncate">
                          {entry.caption}
                        </div>
                      )}
                    </a>
                  ))}
                </div>
              </div>
            )}

            {/* Owner-managed menu items with dish photos and prices */}
            {groupedOwnerMenu.length > 0 && (
              <div className="space-y-3 rounded-xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED]/80 dark:bg-[#221812] p-3.5">
                <p className="text-[11px] font-medium text-[#4F6F52] dark:text-[#86B08A]">
                  Owner menu with prices
                </p>
                {groupedOwnerMenu.map((group) => (
                  <div key={group.category} className="space-y-2">
                    <h4 className="text-xs font-semibold text-[#A85538] dark:text-[#E08E6D] border-b border-[#DFD3C3] dark:border-[#4A372B] pb-1">
                      {group.category}
                    </h4>
                    <ul className="divide-y divide-[#DFD3C3]/70 dark:divide-[#4A372B]">
                      {group.items.map((item) => (
                        <li key={item.itemId} className="py-2.5 flex items-start gap-3">
                          {item.photoUrl && (
                            <div className="w-16 h-16 shrink-0 rounded-[6px] overflow-hidden border border-[#DFD3C3] dark:border-[#4A372B] bg-[#F2E9DB] dark:bg-[#1E1510]">
                              <CafeImage
                                primaryUrl={item.photoUrl}
                                cafeName={item.name}
                                primaryType={cafe.primaryType}
                                autoLoad={true}
                                alt={item.name}
                              />
                            </div>
                          )}
                          <div className="flex-1 min-w-0 flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#332118] dark:text-[#F2E9DB]">{item.name}</p>
                              {item.description && (
                                <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">{item.description}</p>
                              )}
                            </div>
                            <span className="text-sm font-medium text-[#332118] dark:text-[#F2E9DB] tabular-nums whitespace-nowrap shrink-0">
                              {item.price}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}

            {/* Food & Drink Photo Strip (owner uploads + verified dish photos) */}
            {ownerFoodPhotos.length > 0 && (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[#332118] dark:text-[#F2E9DB]">
                  Food &amp; drink photos ({ownerFoodPhotos.length})
                </h4>
                <div className="grid grid-cols-3 gap-2">
                  {ownerFoodPhotos.slice(0, 9).map((entry) => (
                    <a
                      key={entry.key}
                      href={entry.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`View ${entry.label}`}
                      className="relative rounded-[8px] overflow-hidden border border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D] bg-[#F2E9DB] dark:bg-[#221812] aspect-square block group"
                    >
                      <CafeImage
                        primaryUrl={isGooglePlacesMediaUrl(entry.url) ? undefined : entry.url}
                        placesPhotoUrl={isGooglePlacesMediaUrl(entry.url) ? entry.url : undefined}
                        cafeName={cafe.displayName}
                        primaryType={cafe.primaryType}
                        autoLoad={true}
                        thumbMaxWidth={320}
                        alt={entry.label}
                      />
                      {entry.label && (
                        <div className="bg-[#3B2A20]/75 text-[#FFFCF6] text-[10px] leading-tight px-1.5 py-1 absolute bottom-0 left-0 right-0 truncate">
                          {entry.label}
                        </div>
                      )}
                    </a>
                  ))}
                </div>
              </div>
            )}

            {menuState?.status === 'loading' && (
              <div className="rounded-xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] px-3.5 py-3 flex items-center gap-2.5 text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
                <Loader2 className="w-4 h-4 animate-spin text-[#A85538] dark:text-[#C86D4D] shrink-0" aria-hidden="true" />
                <span>Checking published menu, food &amp; menu photos…</span>
              </div>
            )}

            {(!menuState || menuState.status === 'idle') &&
              groupedOwnerMenu.length === 0 &&
              ownerMenuBoardPhotos.length === 0 && (
                <div className="rounded-xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] min-w-0 flex-1">
                    <p className="font-medium text-[#332118] dark:text-[#F2E9DB]">
                      Check dishes &amp; latest prices directly below
                    </p>
                    <p className="mt-0.5 text-[11px]">
                      Or load an inline preview on demand (cached for 7 days).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isOffline}
                    onClick={() => onRetryMenu(cafe.id)}
                    title={isOffline ? 'Reconnect to load a live menu preview' : undefined}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-[#A85538] dark:text-[#E08E6D]" aria-hidden="true" />
                    Load live preview
                  </button>
                </div>
              )}

            {menuState?.status === 'error' && (
              <div className="rounded-xl border border-[#E5C5B5] dark:border-[#5C3A2E] bg-[#FDF5EF] dark:bg-[#2A1C16] px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5">
                <div className="text-xs text-[#6E5B4F] dark:text-[#D8C5B4] min-w-0 flex-1">
                  <p className="font-medium text-[#332118] dark:text-[#F2E9DB]">
                    Live preview is taking a quick break—tap below to check the latest menu &amp; prices directly on Zomato, Swiggy, or Google.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={isOffline}
                  onClick={() => onRetryMenu(cafe.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#221812] text-xs font-medium text-[#A85538] dark:text-[#E08E6D] hover:border-[#A85538] dark:hover:border-[#C86D4D] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  Retry preview
                </button>
              </div>
            )}

            {menuState?.status === 'loaded' &&
              !menuState.found &&
              groupedOwnerMenu.length === 0 &&
              ownerMenuBoardPhotos.length === 0 && (
                <div className="rounded-xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] px-3.5 py-3 flex flex-wrap items-center justify-between gap-2.5">
                  <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] min-w-0 flex-1">
                    No published menu items were found online for this spot yet. Use Search Menu &amp; Prices below or open Zomato, Swiggy, or Google directly.
                  </p>
                  <button
                    type="button"
                    disabled={isOffline}
                    onClick={() => onRetryMenu(cafe.id)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] disabled:opacity-50 disabled:cursor-not-allowed transition-colors cursor-pointer shrink-0"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-[#A85538] dark:text-[#E08E6D]" aria-hidden="true" />
                    Check again
                  </button>
                </div>
              )}

            {menuState?.status === 'loaded' && menuState.found && (
              <div className="space-y-4">
                {groupedOwnerMenu.length > 0 && (
                  <p className="text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4]">
                    Additional prices found online
                  </p>
                )}
                {menuState.summary && (
                  <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">{menuState.summary}</p>
                )}

                {groupedWebMenu.map((group) => (
                  <div key={group.category} className="space-y-2">
                    <h4 className="text-xs font-semibold text-[#A85538] dark:text-[#E08E6D] border-b border-[#DFD3C3] dark:border-[#4A372B] pb-1">
                      {group.category}
                    </h4>
                    <ul className="divide-y divide-[#DFD3C3]/70 dark:divide-[#4A372B]">
                      {group.items.map((item, idx) => (
                        <li
                          key={`${group.category}-${item.name}-${idx}`}
                          className="py-2.5 flex items-start gap-3"
                        >
                          {item.photoUrl &&
                            !isBlockedPhotoUrl(item.photoUrl) &&
                            !isPlacePhotoFailed(item.photoUrl) && (
                            <div className="w-14 h-14 shrink-0 rounded-[6px] overflow-hidden border border-[#DFD3C3] dark:border-[#4A372B] bg-[#F2E9DB] dark:bg-[#1E1510]">
                              <CafeImage
                                primaryUrl={isGooglePlacesMediaUrl(item.photoUrl) ? undefined : item.photoUrl}
                                placesPhotoUrl={isGooglePlacesMediaUrl(item.photoUrl) ? item.photoUrl : undefined}
                                cafeName={item.name}
                                primaryType={cafe.primaryType}
                                autoLoad={true}
                                thumbMaxWidth={120}
                                alt={item.name}
                              />
                            </div>
                          )}
                          <div className="flex-1 min-w-0 flex items-start justify-between gap-4">
                            <div className="min-w-0">
                              <p className="text-sm font-medium text-[#332118] dark:text-[#F2E9DB]">{item.name}</p>
                              {item.description && (
                                <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5 line-clamp-2">{item.description}</p>
                              )}
                            </div>
                            <span className="text-sm font-medium text-[#332118] dark:text-[#F2E9DB] tabular-nums whitespace-nowrap shrink-0">
                              {item.price}
                            </span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}

                {menuState.sources.length > 0 && (
                  <div className="pt-2 border-t border-[#DFD3C3] dark:border-[#4A372B] text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] space-y-1">
                    <p className="font-medium text-[#332118] dark:text-[#F2E9DB]">Menu sources:</p>
                    <ul className="space-y-0.5">
                      {menuState.sources.slice(0, 5).map((source) => (
                        <li key={source.url} className="truncate">
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[#A85538] dark:text-[#E08E6D] hover:underline"
                          >
                            {source.title || source.url}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4]">
                  Prices from web search may vary in store. Check Google Maps or Zomato below for the latest branch menu.
                </p>
              </div>
            )}

            {/* Quick Actions 3-button row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-0.5">
              <a
                href={primaryMenuSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] text-xs font-semibold rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white hover:bg-[#8F442B] dark:hover:bg-[#B25C3E] transition-colors shadow-xs text-center"
              >
                <Search className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Search Menu &amp; Prices</span>
              </a>
              <button
                type="button"
                onClick={handleCopyAddress}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] text-xs font-medium rounded-full border border-[#E2D5C5] dark:border-[#4A372B] bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] hover:border-[#332118] dark:hover:border-[#C86D4D] hover:bg-[#F2E9DB] dark:hover:bg-[#32241C] transition-colors cursor-pointer"
              >
                {addressCopied ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0 text-[#4F6F52] dark:text-[#86B08A]" aria-hidden="true" />
                    <span className="text-[#4F6F52] dark:text-[#86B08A]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 shrink-0 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                    <span>Copy Address</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleShareSpot}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 min-h-[42px] text-xs font-medium rounded-full border border-[#E2D5C5] dark:border-[#4A372B] bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] hover:border-[#332118] dark:hover:border-[#C86D4D] hover:bg-[#F2E9DB] dark:hover:bg-[#32241C] transition-colors cursor-pointer"
              >
                {shareFeedback ? (
                  <>
                    <Check className="w-3.5 h-3.5 shrink-0 text-[#4F6F52] dark:text-[#86B08A]" aria-hidden="true" />
                    <span className="text-[#4F6F52] dark:text-[#86B08A]">Copied</span>
                  </>
                ) : (
                  <>
                    <Share2 className="w-3.5 h-3.5 shrink-0 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                    <span>Share spot</span>
                  </>
                )}
              </button>
            </div>

            {/* Direct zero-quota platform links */}
            <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px]">
              <span className="text-[#6E5B4F] dark:text-[#C8B6A4] font-medium">
                Direct search{selectedDish ? ` for ${selectedDish}` : ''}:
              </span>
              <a
                href={zomatoDirectSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] font-medium hover:border-[#A85538] dark:hover:border-[#C86D4D] hover:text-[#A85538] dark:hover:text-[#E08E6D] transition-colors"
              >
                Zomato
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={swiggyDirectSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] font-medium hover:border-[#A85538] dark:hover:border-[#C86D4D] hover:text-[#A85538] dark:hover:text-[#E08E6D] transition-colors"
              >
                Swiggy
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
              <a
                href={googleDirectSearchUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] font-medium hover:border-[#A85538] dark:hover:border-[#C86D4D] hover:text-[#A85538] dark:hover:text-[#E08E6D] transition-colors"
              >
                Google
                <ExternalLink className="w-3 h-3" aria-hidden="true" />
              </a>
            </div>
          </section>

          {/* Card 9: Personal notes & tags */}
          <section className={`${CARD_CLASS} space-y-4`}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB]">
                  Your notes and tags
                </h3>
                <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
                  {isSignedIn
                    ? 'Build your personal cafe guide—synced privately to your journal.'
                    : 'Exploring as a guest—sign in to save personal notes, tags, and visit logs.'}
                </p>
              </div>
              {!isSignedIn && onRequireAuth && (
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="px-3 py-1.5 rounded-full bg-[#A85538] text-white dark:bg-[#C86D4D] dark:text-[#1E1510] text-xs font-semibold hover:bg-[#8F442B] transition-colors cursor-pointer shrink-0"
                >
                  Sign in to save
                </button>
              )}
            </div>

            <div className="space-y-4">
              {/* Visit Status toggle + Personal Rating (1–5 stars when Visited) */}
              <div className="space-y-3 pb-3 border-b border-[#DFD3C3]/80 dark:border-[#4A372B]">
                <div>
                  <span className="block text-xs font-medium text-[#332118] dark:text-[#F2E9DB] mb-2">
                    Visit status
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {([
                      {id: 'want_to_go', label: 'Want to go', Icon: Bookmark},
                      {id: 'visited', label: 'Visited', Icon: CheckCircle2},
                    ] as const).map((opt) => {
                      const active = visitStatus === opt.id;
                      const StatusIcon = opt.Icon;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectVisitStatus(opt.id)}
                          aria-pressed={active}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[38px] text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] border-[#332118] dark:border-[#C86D4D]'
                              : 'bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#E2D5C5] dark:border-[#4A372B] hover:border-[#332118] dark:hover:border-[#C86D4D]'
                          }`}
                        >
                          <StatusIcon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              active ? 'text-[#FAF5ED]' : 'text-[#A85538] dark:text-[#C86D4D]'
                            }`}
                            aria-hidden="true"
                          />
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {visitStatus === 'visited' && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-end justify-between gap-3">
                      <div>
                        <span className="block text-xs font-medium text-[#332118] dark:text-[#F2E9DB] mb-2">
                          Personal rating
                        </span>
                        <div className="flex items-center gap-1.5" role="group" aria-label="Personal rating">
                          {[1, 2, 3, 4, 5].map((star) => {
                            const filled = personalRating !== null && star <= personalRating;
                            return (
                              <button
                                key={star}
                                type="button"
                                onClick={() => handleSelectPersonalRating(star)}
                                aria-label={`Rate ${star} out of 5 stars`}
                                aria-pressed={personalRating === star}
                                className="p-1.5 rounded-full border border-[#E2D5C5] dark:border-[#4A372B] bg-[#F4ECE1] dark:bg-[#221812] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
                              >
                                <Star
                                  className={`w-4 h-4 transition-colors ${
                                    filled
                                      ? 'text-[#A85538] fill-[#A85538] dark:text-[#C86D4D] dark:fill-[#C86D4D]'
                                      : 'text-[#8A7463]/60 dark:text-[#9E8875]'
                                  }`}
                                  aria-hidden="true"
                                />
                              </button>
                            );
                          })}
                          {personalRating !== null && (
                            <span className="text-xs font-medium text-[#6E5B4F] dark:text-[#C8B6A4] ml-1.5 tabular-nums">
                              {personalRating} / 5
                            </span>
                          )}
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => void handleSaveSnapshotCard()}
                        disabled={snapshotExporting}
                        title="Download a Polaroid-style PNG snapshot of this visit"
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[36px] rounded-full border border-[#D4B59E] dark:border-[#6E4D3B] bg-[#F2E9DB] dark:bg-[#38271E] text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] hover:text-[#A85538] dark:hover:text-[#E08E6D] disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
                      >
                        {snapshotSaved ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-[#4F6F52] dark:text-[#8FC093]" aria-hidden="true" />
                            <span>Card saved</span>
                          </>
                        ) : (
                          <>
                            <ImageDown className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                            <span>Save Card</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}

                <div>
                  <label
                    htmlFor={`drawer-visit-date-${cafe.id}`}
                    className="block text-xs font-medium text-[#332118] dark:text-[#F2E9DB] mb-1.5"
                  >
                    Visit date
                  </label>
                  <div className="relative inline-flex items-center">
                    <Calendar
                      className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D] absolute left-3 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id={`drawer-visit-date-${cafe.id}`}
                      type="date"
                      value={visitedDate}
                      max={todayIsoDate()}
                      onChange={(e) => {
                        const val = e.target.value;
                        setVisitedDate(val);
                        if (hasSavedContent(note, tags, ambienceTags, noise, visitStatus, personalRating, val)) {
                          commitDraft({note, tags, ambienceTags, noise, visitStatus, personalRating, visitedDate: val});
                        }
                      }}
                      className="min-h-[36px] pl-8 pr-3 py-1 rounded-xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] tabular-nums focus:outline-none focus:border-[#A85538] focus:ring-2 focus:ring-[#A85538]/25 dark:focus:border-[#C86D4D]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#332118] dark:text-[#F2E9DB] mb-2">
                  Best for
                </span>
                <div className="flex flex-wrap gap-2">
                  {AMBIENCE_GROUP_OPTIONS.map((item) => {
                    const active = ambienceTags.includes(item.id);
                    const AmbIcon = item.Icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => toggleAmbienceTag(item.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] border-[#332118] dark:border-[#C86D4D]'
                            : 'bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#E2D5C5] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
                        }`}
                      >
                        <AmbIcon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            active ? 'text-[#FAF5ED]' : 'text-[#A85538] dark:text-[#C86D4D]'
                          }`}
                          aria-hidden="true"
                        />
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2.5">
                <span className="block text-xs font-medium text-[#332118] dark:text-[#F2E9DB]">
                  Mood &amp; work tags
                </span>
                <div className="flex flex-wrap gap-2">
                  {([
                    {id: 'quiet corner', label: 'Quiet corner', Icon: Sparkles},
                    {id: 'window seat', label: 'Window seat', Icon: Sparkles},
                    {id: 'great_coffee', label: 'Good coffee', Icon: Coffee},
                    {id: 'wifi', label: 'Good WiFi', Icon: Wifi},
                    {id: 'sockets', label: 'Power sockets', Icon: Plug},
                    {id: 'aesthetic', label: 'Aesthetic', Icon: Sparkles},
                    {id: 'budget', label: 'Budget-friendly', Icon: Wallet},
                  ] as const).map((item) => {
                    const active = hasPersonalTag(tags, item.id);
                    const TagIcon = item.Icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => toggleTag(item.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] border-[#332118] dark:border-[#C86D4D]'
                            : 'bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#E2D5C5] dark:border-[#4A372B] hover:border-[#332118] dark:hover:border-[#C86D4D]'
                        }`}
                      >
                        <TagIcon
                          className={`w-3.5 h-3.5 shrink-0 ${
                            active ? 'text-[#FAF5ED]' : 'text-[#A85538] dark:text-[#C86D4D]'
                          }`}
                          aria-hidden="true"
                        />
                        {item.label}
                      </button>
                    );
                  })}

                  {tags
                    .filter(
                      (t) =>
                        ![
                          'quiet corner',
                          'window seat',
                          'great_coffee',
                          'good coffee',
                          'great coffee',
                          'wifi',
                          'good wifi',
                          'sockets',
                          'power sockets',
                          'aesthetic',
                          'budget',
                          'budget friendly',
                          'budget-friendly',
                        ].includes(t.trim().toLowerCase()),
                    )
                    .map((customTag) => (
                      <span
                        key={customTag}
                        className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 min-h-[38px] rounded-full bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] text-xs font-medium"
                      >
                        <span>{formatPersonalTagLabel(customTag)}</span>
                        <button
                          type="button"
                          onClick={() => toggleTag(customTag)}
                          aria-label={`Remove ${customTag} tag`}
                          className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-white/15 cursor-pointer"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor={`drawer-custom-tag-${cafe.id}`} className="sr-only">
                    Add a custom mood tag
                  </label>
                  <input
                    id={`drawer-custom-tag-${cafe.id}`}
                    type="text"
                    maxLength={40}
                    value={customTagInput}
                    onChange={(e) => setCustomTagInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddCustomTag();
                      }
                    }}
                    placeholder="Add mood tag (e.g., sunny patio, matcha bar)"
                    className="flex-1 min-h-[36px] rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] px-3.5 py-1 text-xs text-[#332118] dark:text-[#F2E9DB] placeholder:text-[#8A7463]/80 focus:outline-none focus:border-[#A85538] dark:focus:border-[#C86D4D]"
                  />
                  <button
                    type="button"
                    onClick={handleAddCustomTag}
                    disabled={!customTagInput.trim()}
                    className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#F4ECE1] dark:bg-[#35251D] text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    Add tag
                  </button>
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#332118] dark:text-[#F2E9DB] mb-2">
                  Noise level
                </span>
                <div className="flex flex-wrap gap-2">
                  {([
                    {id: '', label: 'Not set', Icon: null},
                    {id: 'quiet', label: 'Quiet', Icon: VolumeX},
                    {id: 'moderate', label: 'Moderate', Icon: Volume1},
                    {id: 'lively', label: 'Lively', Icon: Volume2},
                  ] as const).map((opt) => {
                    const active = noise === opt.id;
                    const NoiseIcon = opt.Icon;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() => handleSelectNoise(opt.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] border-[#332118] dark:border-[#C86D4D]'
                            : 'bg-[#F4ECE1] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#E2D5C5] dark:border-[#4A372B] hover:border-[#332118] dark:hover:border-[#C86D4D]'
                        }`}
                      >
                        {NoiseIcon && (
                          <NoiseIcon
                            className={`w-3.5 h-3.5 shrink-0 ${
                              active ? 'text-[#FAF5ED]' : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
                            }`}
                            aria-hidden="true"
                          />
                        )}
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="cafe-personal-note"
                  className="block text-xs font-medium text-[#332118] dark:text-[#F2E9DB] mb-1.5"
                >
                  Personal note
                </label>
                <textarea
                  id="cafe-personal-note"
                  rows={3}
                  value={note}
                  onChange={(e) => handleNoteChange(e.target.value)}
                  placeholder="Good corner table by the window, strong pour-over..."
                  className="w-full rounded-xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] px-3.5 py-2.5 text-sm text-[#332118] dark:text-[#F2E9DB] placeholder:text-[#8A7463]/80 dark:placeholder:text-[#9E8875] transition-shadow focus:outline-none focus:border-[#A85538] dark:focus:border-[#C86D4D] focus:ring-2 focus:ring-[#A85538]/30 dark:focus:ring-[#C86D4D]/30"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    if (noteTimerRef.current !== null) {
                      window.clearTimeout(noteTimerRef.current);
                      noteTimerRef.current = null;
                    }
                    commitDraft({note, tags, ambienceTags, noise, visitStatus, personalRating, visitedDate});
                  }}
                  className="inline-flex items-center gap-1.5 px-5 py-2 min-h-[40px] text-sm font-medium rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white hover:bg-[#8F442B] dark:hover:bg-[#B25C3E] transition-colors cursor-pointer"
                >
                  <Bookmark
                    className="w-4 h-4"
                    fill={favourite ? 'currentColor' : 'none'}
                    aria-hidden="true"
                  />
                  {favourite ? 'Update saved notes' : 'Save to favourites'}
                </button>
                {favourite && (
                  <button
                    type="button"
                    onClick={() => {
                      if (noteTimerRef.current !== null) {
                        window.clearTimeout(noteTimerRef.current);
                        noteTimerRef.current = null;
                      }
                      setNote('');
                      setTags([]);
                      setAmbienceTags([]);
                      setNoise('');
                      setVisitStatus('');
                      setPersonalRating(null);
                      setVisitedDate('');
                      setCustomTagInput('');
                      setSaveStatus('idle');
                      onRemoveFavourite(cafe.id);
                    }}
                    className="px-4 py-2 min-h-[40px] text-sm font-medium rounded-full border border-[#DFD3C3] dark:border-[#4A372B] text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] hover:border-[#332118] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
                  >
                    Remove
                  </button>
                )}
                <span
                  aria-live="polite"
                  className={`inline-flex items-center gap-1 text-xs font-medium transition-opacity duration-300 ${
                    saveStatus === 'saving'
                      ? 'text-[#8A7463] dark:text-[#C8B6A4] opacity-100'
                      : saveStatus === 'saved'
                        ? 'text-[#4F6F52] dark:text-[#86B08A] opacity-100'
                        : 'opacity-0 pointer-events-none'
                  }`}
                >
                  {saveStatus === 'saving' ? (
                    'Saving…'
                  ) : (
                    <>
                      <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Saved
                    </>
                  )}
                </span>
              </div>
              {favourite?.savedOn && (
                <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4]">
                  Saved on {favourite.savedOn}
                </p>
              )}
            </div>
          </section>

          {/* Card 10 (bottom, collapsed by default): Cafe owner photos and menu */}
          <section className={`${CARD_CLASS} space-y-3`}>
            <button
              type="button"
              onClick={() => setOwnerPanelOpen((open) => !open)}
              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer"
              aria-expanded={ownerPanelOpen}
            >
              <div>
                <h3 className="font-display text-base font-semibold text-[#332118] dark:text-[#F2E9DB] flex items-center gap-1.5">
                  <Camera className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D] shrink-0" aria-hidden="true" />
                  Cafe owner photos and menu
                </h3>
                <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5">
                  Upload, edit, or delete real cover, space, food, and menu images.
                </p>
              </div>
              {ownerPanelOpen ? (
                <ChevronUp className="w-4 h-4 text-[#6E5B4F] dark:text-[#C8B6A4] shrink-0" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#6E5B4F] dark:text-[#C8B6A4] shrink-0" aria-hidden="true" />
              )}
            </button>

            {ownerPanelOpen && (
              <OwnerMediaManager
                placeId={cafe.id}
                displayName={cafe.displayName}
                ownerData={ownerData}
                onOwnerDataUpdated={onOwnerDataUpdated}
              />
            )}
          </section>

          <p className="text-center text-[11px] text-[#8A7463]/75 dark:text-[#9E8875]/75 pt-1 pb-2">
            Press{' '}
            <kbd className="px-1.5 py-0.5 rounded bg-[#EFE5D6] dark:bg-[#2B1E17] border border-[#DFD3C3] dark:border-[#4A372B] font-mono text-[10px]">
              Esc
            </kbd>{' '}
            to close
          </p>
        </div>
      </div>
    </div>
  );
}
