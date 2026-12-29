import {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertCircle,
  Bookmark,
  Calendar,
  Camera,
  Check,
  CheckCircle2,
  Coffee,
  CupSoda,
  Download,
  ExternalLink,
  FolderHeart,
  FolderPlus,
  Pin,
  Plus,
  Stamp,
  Trash2,
  Trophy,
  Upload,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {AMBIENCE_GROUP_OPTIONS} from '../lib/ambience';
import {runWithConcurrency} from '../lib/asyncBatch';
import {fetchOwnerCoversForPlaces} from '../lib/cafeMedia';
import {formatPersonalTagLabel, hasPersonalTag} from '../lib/moodTags';
import {buildDirectionsUrl, fetchFreshCafeById} from '../lib/places';
import {
  DEFAULT_COLLECTIONS,
  buildJournalBackup,
  loadCachedCafeSnapshot,
  loadCachedFavouriteSpots,
  loadCachedOwnerCovers,
  loadCollections,
  restoreJournalBackupFromJson,
  saveCachedFavouriteSpots,
  saveCachedOwnerCovers,
  saveCollections,
  todayIsoDate,
  type CachedCafeSummary,
} from '../lib/storage';
import type {
  AmbienceGroupTag,
  FavouriteRecord,
  LiveCafe,
  NoiseLevel,
  PersonalTag,
  SearchArea,
  UserPreferences,
  VisitStatus,
} from '../lib/types';
import {CafeImage} from './CafeImage';
import {CoffeeEmptyIllustration} from './CoffeeEmptyIllustration';
import {
  MemoryPostcardModal,
  buildPostcardSourceFromCafe,
  type PostcardSourceData,
} from './MemoryPostcardModal';

export interface FavouriteDraftUpdate {
  note: string;
  tags: PersonalTag[];
  ambienceTags?: AmbienceGroupTag[];
  noise: NoiseLevel;
  visited?: boolean;
  visitStatus?: VisitStatus;
  orderedDish?: string;
  cupRating?: number | null;
  personalRating?: number | null;
  visitDate?: string;
  visitedDate?: string;
  visitMemory?: string;
  collections?: string[];
  mustTryItems?: string[];
}

export interface FavouritesSpinCandidate {
  fav: FavouriteRecord;
  liveCafe: LiveCafe | null;
  ownerCoverUrl?: string | null;
}

interface FavouritesViewProps {
  favourites: FavouriteRecord[];
  preferences: UserPreferences;
  knownCafes?: LiveCafe[];
  searchArea?: SearchArea | null;
  onUpdateFavourite: (placeId: string, draft: FavouriteDraftUpdate) => void;
  onRemoveFavourite: (placeId: string) => void;
  onTogglePinTop3: (placeId: string) => void;
  onSpinTheCup?: (candidates: FavouritesSpinCandidate[]) => void;
  onRestoreBackup: (restored: {
    favourites: FavouriteRecord[];
    collections: string[];
    preferences?: UserPreferences;
    tasteProfile?: import('../lib/types').TasteProfile | null;
  }) => void;
  onExplore: () => void;
  isSignedIn?: boolean;
  emailVerified?: boolean;
  isOffline?: boolean;
  favouritesError?: string;
  onRequireAuth?: () => void;
}

const ALL_SAVED_TAB = '__ALL_SAVED__';

function haversineDistanceKm(
  a: {lat: number; lng: number},
  b: {lat: number; lng: number},
): number {
  const R = 6371;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function summaryToLiveCafe(item: CachedCafeSummary): LiveCafe {
  return {
    id: item.id,
    displayName: item.displayName,
    location: item.location,
    formattedAddress: item.formattedAddress,
    rating: item.rating,
    userRatingCount: item.userRatingCount,
    priceLevel: item.priceLevel,
    priceLevelLabel: item.priceLevelLabel,
    isOpenNow: item.isOpenNow,
    weekdayDescriptions: item.weekdayDescriptions,
    businessStatus: item.businessStatus,
    primaryType: item.primaryType,
    googleMapsURI: item.googleMapsURI,
    photoUrl: item.photoUrl ?? null,
    photoAttribution: null,
    extrasLoaded: false,
    detailsLoaded: false,
    detailsError: '',
    reviews: [],
  };
}

const QUICK_MOOD_TAGS: {id: string; label: string}[] = [
  {id: 'quiet corner', label: 'Quiet corner'},
  {id: 'great_coffee', label: 'Good coffee'},
  {id: 'window seat', label: 'Window seat'},
  {id: 'wifi', label: 'Good WiFi'},
  {id: 'sockets', label: 'Power sockets'},
  {id: 'aesthetic', label: 'Aesthetic'},
  {id: 'budget', label: 'Budget-friendly'},
];

function FavouriteItemCard({
  fav,
  liveCafe,
  ownerCoverUrl,
  loading,
  isOffline = false,
  priority = false,
  autoLoadPhoto = false,
  collections,
  onSave,
  onRemove,
  onTogglePinTop3,
  onCreatePostcard,
}: {
  fav: FavouriteRecord;
  liveCafe: LiveCafe | null;
  ownerCoverUrl?: string | null;
  loading: boolean;
  isOffline?: boolean;
  priority?: boolean;
  autoLoadPhoto?: boolean;
  collections: string[];
  onSave: (draft: FavouriteDraftUpdate) => void;
  onRemove: () => void;
  onTogglePinTop3: () => void;
  onCreatePostcard: () => void;
}) {
  const [note, setNote] = useState(fav.note);
  const [tags, setTags] = useState<PersonalTag[]>(fav.tags);
  const [ambienceTags, setAmbienceTags] = useState<AmbienceGroupTag[]>(fav.ambienceTags ?? []);
  const [noise, setNoise] = useState<NoiseLevel>(fav.noise);
  const [visitStatus, setVisitStatus] = useState<VisitStatus>(
    fav.visited || fav.visitStatus === 'visited' ? 'visited' : (fav.visitStatus ?? ''),
  );
  const [orderedDish, setOrderedDish] = useState(fav.orderedDish ?? '');
  const [personalRating, setPersonalRating] = useState<number | null>(
    fav.cupRating ?? fav.personalRating ?? null,
  );
  const [visitedDate, setVisitedDate] = useState(fav.visitDate || fav.visitedDate || '');
  const [visitMemory, setVisitMemory] = useState(fav.visitMemory ?? '');
  const [assignedCollections, setAssignedCollections] = useState<string[]>(fav.collections ?? []);
  const [mustTryItems, setMustTryItems] = useState<string[]>(fav.mustTryItems ?? []);
  const [newMustTry, setNewMustTry] = useState('');
  const [newMoodTag, setNewMoodTag] = useState('');
  const [justSaved, setJustSaved] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setNote(fav.note);
    setTags(fav.tags);
    setAmbienceTags(fav.ambienceTags ?? []);
    setNoise(fav.noise);
    setVisitStatus(
      fav.visited || fav.visitStatus === 'visited' ? 'visited' : (fav.visitStatus ?? ''),
    );
    setOrderedDish(fav.orderedDish ?? '');
    setPersonalRating(fav.cupRating ?? fav.personalRating ?? null);
    setVisitedDate(fav.visitDate || fav.visitedDate || '');
    setVisitMemory(fav.visitMemory ?? '');
    setAssignedCollections(fav.collections ?? []);
    setMustTryItems(fav.mustTryItems ?? []);
  }, [fav]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
    };
  }, []);

  const flashSaved = () => {
    setJustSaved(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setJustSaved(false);
    }, 2200);
  };

  const commitDraft = (overrides: Partial<FavouriteDraftUpdate> = {}) => {
    const nextStatus = overrides.visitStatus ?? visitStatus;
    const nextVisited =
      overrides.visited !== undefined ? overrides.visited : nextStatus === 'visited';
    const nextRating =
      overrides.cupRating !== undefined
        ? overrides.cupRating
        : overrides.personalRating !== undefined
          ? overrides.personalRating
          : personalRating;
    const nextDate = overrides.visitDate ?? overrides.visitedDate ?? visitedDate;

    onSave({
      note: overrides.note ?? note,
      tags: overrides.tags ?? tags,
      ambienceTags: overrides.ambienceTags ?? ambienceTags,
      noise: overrides.noise ?? noise,
      visited: nextVisited,
      visitStatus: nextVisited ? 'visited' : nextStatus === 'want_to_go' ? 'want_to_go' : nextStatus,
      orderedDish: overrides.orderedDish ?? orderedDish,
      cupRating: nextRating,
      personalRating: nextRating,
      visitDate: nextDate,
      visitedDate: nextDate,
      visitMemory: overrides.visitMemory ?? visitMemory,
      collections: overrides.collections ?? assignedCollections,
      mustTryItems: overrides.mustTryItems ?? mustTryItems,
    });
    flashSaved();
  };

  const toggleAmbienceTag = (tag: AmbienceGroupTag) => {
    const nextAmbience = ambienceTags.includes(tag)
      ? ambienceTags.filter((item) => item !== tag)
      : [...ambienceTags, tag];
    setAmbienceTags(nextAmbience);
    commitDraft({ambienceTags: nextAmbience});
  };

  const toggleTag = (tag: PersonalTag) => {
    const isPresent = hasPersonalTag(tags, tag);
    const nextTags = isPresent
      ? tags.filter((item) => !hasPersonalTag([item], tag) && item.toLowerCase() !== tag.toLowerCase())
      : [...tags, tag];
    setTags(nextTags);
    commitDraft({tags: nextTags});
  };

  const handleAddCustomMoodTag = () => {
    const trimmed = newMoodTag.trim().slice(0, 40);
    if (!trimmed) return;
    if (tags.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setNewMoodTag('');
      return;
    }
    const nextTags = [...tags, trimmed].slice(0, 15);
    setTags(nextTags);
    setNewMoodTag('');
    commitDraft({tags: nextTags});
  };

  const toggleCollection = (boardName: string) => {
    const exists = assignedCollections.some(
      (c) => c.toLowerCase() === boardName.toLowerCase(),
    );
    const nextCollections = exists
      ? assignedCollections.filter((c) => c.toLowerCase() !== boardName.toLowerCase())
      : [...assignedCollections, boardName];
    setAssignedCollections(nextCollections);
    commitDraft({collections: nextCollections});
  };

  const handleToggleVisitStatus = (nextStatus: VisitStatus) => {
    const nextDate =
      nextStatus === 'visited' && !visitedDate ? todayIsoDate() : visitedDate;
    setVisitStatus(nextStatus);
    if (nextDate !== visitedDate) {
      setVisitedDate(nextDate);
    }
    commitDraft({
      visited: nextStatus === 'visited',
      visitStatus: nextStatus,
      visitDate: nextDate,
      visitedDate: nextDate,
    });
  };

  const handleSelectCups = (cups: number) => {
    const nextRating = personalRating === cups ? null : cups;
    setPersonalRating(nextRating);
    commitDraft({cupRating: nextRating, personalRating: nextRating});
  };

  const handleAddMustTry = () => {
    const trimmed = newMustTry.trim();
    if (!trimmed) return;
    const duplicate = mustTryItems.some(
      (item) => item.toLowerCase() === trimmed.toLowerCase(),
    );
    if (duplicate) {
      setNewMustTry('');
      return;
    }
    const nextItems = [...mustTryItems, trimmed];
    setMustTryItems(nextItems);
    setNewMustTry('');
    commitDraft({mustTryItems: nextItems});
  };

  const handleRemoveMustTry = (itemToRemove: string) => {
    const nextItems = mustTryItems.filter((item) => item !== itemToRemove);
    setMustTryItems(nextItems);
    commitDraft({mustTryItems: nextItems});
  };

  const isVisited = visitStatus === 'visited';

  return (
    <article className="group box-border w-full max-w-full rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] overflow-hidden shadow-[0_8px_24px_rgba(51,33,24,0.07)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.4)] transition-shadow hover:shadow-[0_12px_30px_rgba(51,33,24,0.11)]">
      <div className="flex flex-col md:flex-row min-w-0 w-full">
        <div className="w-full aspect-[4/3] md:aspect-auto md:w-44 shrink-0 relative md:min-h-[240px]">
          <CafeImage
            placeId={fav.placeId}
            primaryUrl={ownerCoverUrl}
            placesPhotoUrl={liveCafe?.photoUrl}
            placesAttribution={liveCafe?.photoAttribution}
            cafeName={liveCafe?.displayName}
            primaryType={liveCafe?.primaryType}
            address={liveCafe?.formattedAddress}
            lat={liveCafe?.location?.lat}
            lng={liveCafe?.location?.lng}
            websiteUri={liveCafe?.websiteURI}
            priority={priority}
            autoLoad={autoLoadPhoto}
            label="Owner cover photo"
            showLabel={Boolean(ownerCoverUrl)}
            alt={liveCafe ? liveCafe.displayName : 'Saved cafe'}
          />
        </div>

        <div className="flex-1 min-w-0 box-border w-full max-w-full p-4 sm:p-6 space-y-5">
          {/* Cafe header + Visit Status toggle */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 min-w-0 w-full">
            <div className="flex-1 min-w-0">
              <h2 className="font-display text-xl sm:text-[22px] font-semibold text-[#332118] dark:text-[#F2E9DB] leading-snug">
                {loading && !liveCafe ? (
                  <span className="inline-block h-6 w-48 rounded-lg bg-[#EFE4D4] dark:bg-[#3A2920] animate-pulse align-middle" />
                ) : liveCafe ? (
                  liveCafe.displayName
                ) : (
                  'Saved cafe'
                )}
              </h2>
              {loading && !liveCafe ? (
                <div className="space-y-1.5 mt-2">
                  <div className="h-3.5 w-60 rounded-full bg-[#EFE4D4] dark:bg-[#3A2920] animate-pulse" />
                  <div className="h-3 w-44 rounded-full bg-[#F3E9DB] dark:bg-[#33241C] animate-pulse" />
                </div>
              ) : liveCafe ? (
                <>
                  <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-1 tabular-nums">
                    {liveCafe.rating !== null
                      ? `${liveCafe.rating.toFixed(1)} (${liveCafe.userRatingCount.toLocaleString()})`
                      : 'No rating'}
                    {' · '}
                    {liveCafe.isOpenNow === true ? (
                      <span className="text-[#4F6F52] dark:text-[#8FC093] font-medium">Open now</span>
                    ) : liveCafe.isOpenNow === false ? (
                      <span className="text-[#A85538] dark:text-[#E08A68] font-medium">Closed now</span>
                    ) : (
                      'Hours unknown'
                    )}
                    {' · '}
                    <span>Saved {fav.savedOn}</span>
                  </p>
                  <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5 truncate">
                    {liveCafe.formattedAddress}
                  </p>
                </>
              ) : (
                <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-1">
                  Live cafe details offline right now · Saved {fav.savedOn}
                </p>
              )}
            </div>

            {/* Passport Stamp + Mark as Visited toggle */}
            <div className="flex flex-wrap items-center gap-2.5 self-start min-w-0 max-w-full">
              {isVisited && (
                <div
                  aria-label={visitedDate ? `Visited passport stamp, ${visitedDate}` : 'Visited passport stamp'}
                  className="relative w-14 h-14 rounded-full border-2 border-[#A34A30]/80 dark:border-[#E08A68]/80 bg-[#FAF1E4]/95 dark:bg-[#342219] flex flex-col items-center justify-center text-center -rotate-6 shadow-[0_2px_8px_rgba(163,74,48,0.16)] select-none shrink-0"
                >
                  <span
                    aria-hidden="true"
                    className="absolute inset-[3px] rounded-full border border-dashed border-[#A34A30]/55 dark:border-[#E08A68]/55 pointer-events-none"
                  />
                  <Coffee className="w-3 h-3 text-[#A34A30] dark:text-[#E08A68]" aria-hidden="true" />
                  <span className="text-[8px] font-bold tracking-[0.14em] text-[#A34A30] dark:text-[#E08A68] leading-none mt-0.5">
                    VISITED
                  </span>
                  {visitedDate && (
                    <span className="text-[7px] font-semibold text-[#6E5B4F] dark:text-[#D5C3B1] tabular-nums leading-none mt-0.5">
                      {visitedDate.slice(2)}
                    </span>
                  )}
                </div>
              )}

              <div
                role="group"
                aria-label="Visit status"
                className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl sm:rounded-full border border-[#DFCCB8] bg-[#F2E9DB] dark:border-[#4A372B] dark:bg-[#221812] max-w-full"
              >
                <button
                  type="button"
                  aria-pressed={!isVisited}
                  onClick={() => handleToggleVisitStatus('want_to_go')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                    !isVisited
                      ? 'bg-[#332118] text-[#FFFCF8] dark:bg-[#F2E9DB] dark:text-[#1E1510] shadow-xs'
                      : 'text-[#5C493C] hover:text-[#332118] dark:text-[#C8B6A4] dark:hover:text-[#F2E9DB]'
                  }`}
                >
                  <Bookmark className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  Want to visit
                </button>
                <button
                  type="button"
                  aria-pressed={isVisited}
                  onClick={() => handleToggleVisitStatus(isVisited ? 'want_to_go' : 'visited')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] rounded-full text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                    isVisited
                      ? 'bg-[#A85538] text-white dark:bg-[#C86D4D] dark:text-[#1E1510] dark:font-semibold shadow-xs'
                      : 'text-[#5C493C] hover:text-[#332118] dark:text-[#C8B6A4] dark:hover:text-[#F2E9DB]'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                  {isVisited ? 'Visited' : 'Mark as Visited'}
                </button>
              </div>
            </div>
          </div>

          {/* Digital Passport Visit Log (expanded cleanly when marked Visited) */}
          {isVisited && (
            <div className="box-border w-full max-w-full min-w-0 rounded-xl border border-[#DFCCB8] bg-[#F2E9DB]/75 dark:border-[#4A372B] dark:bg-[#221812] p-4 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A34A30] dark:text-[#E08A68]">
                  <Stamp className="w-3.5 h-3.5" aria-hidden="true" />
                  Passport Visit Log
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 min-w-0">
                <div className="min-w-0">
                  <label
                    htmlFor={`ordered-dish-${fav.placeId}`}
                    className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] mb-1.5"
                  >
                    What did you order?
                  </label>
                  <input
                    id={`ordered-dish-${fav.placeId}`}
                    type="text"
                    maxLength={160}
                    value={orderedDish}
                    onChange={(e) => {
                      setJustSaved(false);
                      setOrderedDish(e.target.value);
                    }}
                    onBlur={() => {
                      if (orderedDish !== (fav.orderedDish ?? '')) {
                        commitDraft({orderedDish});
                      }
                    }}
                    placeholder="e.g., Iced Pour Over & Almond Croissant"
                    className="box-border w-full min-w-0 min-h-[38px] rounded-xl border border-[#DFCCB8] bg-[#FCF8F2] px-3.5 py-1.5 text-xs text-[#332118] placeholder:text-[#8A7463]/80 dark:border-[#4A372B] dark:bg-[#2B1E17] dark:text-[#F2E9DB] dark:placeholder:text-[#C8B6A4]/60 focus:outline-none focus:border-[#A85538] focus:ring-2 focus:ring-[#A85538]/25"
                  />
                </div>

                <div className="min-w-0">
                  <label
                    htmlFor={`visited-date-${fav.placeId}`}
                    className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] mb-1.5"
                  >
                    Visit date
                  </label>
                  <div className="relative flex items-center min-w-0">
                    <Calendar
                      className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D] absolute left-3 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id={`visited-date-${fav.placeId}`}
                      type="date"
                      value={visitedDate}
                      max={todayIsoDate()}
                      onChange={(e) => {
                        const val = e.target.value;
                        setVisitedDate(val);
                        commitDraft({visitDate: val, visitedDate: val});
                      }}
                      className="box-border w-full min-w-0 min-h-[38px] pl-8 pr-3 py-1 rounded-xl border border-[#DFCCB8] bg-[#FCF8F2] text-xs font-medium text-[#332118] dark:border-[#4A372B] dark:bg-[#2B1E17] dark:text-[#F2E9DB] tabular-nums focus:outline-none focus:border-[#A85538] focus:ring-2 focus:ring-[#A85538]/25 dark:focus:border-[#C86D4D]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] mb-1.5">
                  Cup rating (1–5)
                </span>
                <div
                  className="inline-flex items-center gap-1.5"
                  role="group"
                  aria-label="Coffee-cup rating from 1 to 5"
                >
                  {[1, 2, 3, 4, 5].map((cup) => {
                    const active = personalRating !== null && cup <= personalRating;
                    return (
                      <button
                        key={cup}
                        type="button"
                        onClick={() => handleSelectCups(cup)}
                        aria-label={`Rate ${cup} out of 5 coffee cups`}
                        aria-pressed={personalRating === cup}
                        className={`w-8 h-8 rounded-full border flex items-center justify-center transition-all cursor-pointer ${
                          active
                            ? 'bg-[#A85538] border-[#A85538] text-white dark:bg-[#C86D4D] dark:border-[#C86D4D] dark:text-[#1E1510] shadow-xs'
                            : 'bg-[#FCF8F2] border-[#DFCCB8] text-[#8C6A52] hover:border-[#A85538] hover:text-[#A85538] dark:bg-[#2B1E17] dark:border-[#4A372B] dark:text-[#C8B6A4] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68]'
                        }`}
                      >
                        <Coffee className="w-4 h-4" aria-hidden="true" />
                      </button>
                    );
                  })}
                  {personalRating !== null && (
                    <span className="text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] ml-1.5 tabular-nums">
                      {personalRating} / 5
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label
                  htmlFor={`visit-memory-${fav.placeId}`}
                  className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] mb-1.5"
                >
                  Short memory note
                </label>
                <textarea
                  id={`visit-memory-${fav.placeId}`}
                  rows={2}
                  value={visitMemory}
                  onChange={(e) => {
                    setJustSaved(false);
                    setVisitMemory(e.target.value);
                  }}
                  onBlur={() => {
                    if (visitMemory !== (fav.visitMemory ?? '')) {
                      commitDraft({visitMemory});
                    }
                  }}
                  placeholder="Great corner seat, loved the cold coffee..."
                  className="w-full rounded-xl border border-[#DFCCB8] bg-[#FCF8F2] px-3.5 py-2 text-xs text-[#332118] placeholder:text-[#8A7463]/80 dark:border-[#4A372B] dark:bg-[#2B1E17] dark:text-[#F2E9DB] dark:placeholder:text-[#C8B6A4]/60 focus:outline-none focus:border-[#A85538] focus:ring-2 focus:ring-[#A85538]/25"
                />
              </div>
            </div>
          )}

          {/* Best for (Ambience & Group Vibe) */}
          <div className="pt-3 border-t border-[#EAE0D5] dark:border-[#3D2D23] space-y-2">
            <span className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB]">
              Best for
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {AMBIENCE_GROUP_OPTIONS.map((opt) => {
                const active = ambienceTags.includes(opt.id);
                const AmbIcon = opt.Icon;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleAmbienceTag(opt.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-full border transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[#332118] text-[#FFFCF8] border-[#332118] dark:bg-[#C86D4D] dark:text-white dark:border-[#C86D4D]'
                        : 'bg-[#F2E9DB] text-[#332118] border-[#DFCCB8] hover:border-[#A85538] dark:bg-[#221812] dark:text-[#F2E9DB] dark:border-[#4A372B] dark:hover:border-[#C86D4D]'
                    }`}
                  >
                    <AmbIcon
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

          {/* Custom Vibe Collections assignment */}
          <div className="pt-3 border-t border-[#EAE0D5] dark:border-[#3D2D23] space-y-2">
            <span className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB]">
              Collections
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {collections.map((boardName) => {
                const assigned = assignedCollections.some(
                  (c) => c.toLowerCase() === boardName.toLowerCase(),
                );
                return (
                  <button
                    key={boardName}
                    type="button"
                    aria-pressed={assigned}
                    onClick={() => toggleCollection(boardName)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-full border transition-colors cursor-pointer whitespace-nowrap ${
                      assigned
                        ? 'bg-[#A85538] text-white border-[#A85538] dark:bg-[#C86D4D] dark:text-[#1E1510] dark:border-[#C86D4D] dark:font-semibold'
                        : 'bg-[#F2E9DB] text-[#332118] border-[#DFCCB8] hover:border-[#A85538] dark:bg-[#221812] dark:text-[#F2E9DB] dark:border-[#4A372B] dark:hover:border-[#C86D4D]'
                    }`}
                  >
                    {assigned && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                    {boardName}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Must-Try Drink / Dish Tags */}
          <div className="pt-3 border-t border-[#EAE0D5] dark:border-[#3D2D23] space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#332118] dark:text-[#F2E9DB]">
                <UtensilsCrossed className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                Must-try drinks &amp; dishes
              </span>
            </div>

            {mustTryItems.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {mustTryItems.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 rounded-full bg-[#F2E9DB] border border-[#DFCCB8] text-xs font-medium text-[#332118] dark:bg-[#38271E] dark:border-[#4A372B] dark:text-[#F2E9DB]"
                  >
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveMustTry(item)}
                      aria-label={`Remove ${item}`}
                      className="w-5 h-5 rounded-full flex items-center justify-center text-[#6E5B4F] hover:text-[#A85538] hover:bg-[#FCF8F2] dark:text-[#C8B6A4] dark:hover:text-[#F2E9DB] dark:hover:bg-[#2B1E17] transition-colors cursor-pointer"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="flex items-center gap-2 min-w-0 w-full">
              <label htmlFor={`must-try-input-${fav.placeId}`} className="sr-only">
                Add must-try drink or dish
              </label>
              <input
                id={`must-try-input-${fav.placeId}`}
                type="text"
                value={newMustTry}
                onChange={(e) => setNewMustTry(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddMustTry();
                  }
                }}
                placeholder="e.g., Iced Hazelnut Latte, Peri-Peri Fries"
                className="flex-1 min-w-0 w-full box-border min-h-[38px] rounded-full border border-[#DFCCB8] bg-[#FAF5ED] px-3.5 py-1.5 text-xs text-[#332118] placeholder:text-[#8A7463]/80 dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#F2E9DB] dark:placeholder:text-[#C8B6A4]/60 focus:outline-none focus:border-[#A85538] focus:ring-2 focus:ring-[#A85538]/25"
              />
              <button
                type="button"
                onClick={handleAddMustTry}
                disabled={!newMustTry.trim()}
                className="shrink-0 inline-flex items-center gap-1 px-3.5 py-1.5 min-h-[38px] rounded-full border border-[#DFCCB8] bg-[#F2E9DB] text-xs font-semibold text-[#332118] hover:border-[#A85538] hover:text-[#A85538] dark:border-[#4A372B] dark:bg-[#35251D] dark:text-[#F2E9DB] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add
              </button>
            </div>
          </div>

          {/* Mood tags, noise level & personal note */}
          <div className="pt-3 border-t border-[#EAE0D5] dark:border-[#3D2D23] space-y-3 min-w-0">
            <div className="flex flex-wrap items-end justify-between gap-3 min-w-0 w-full">
              {!isVisited && (
                <div className="min-w-0 max-w-full">
                  <label
                    htmlFor={`visited-date-${fav.placeId}`}
                    className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] mb-1.5"
                  >
                    Planned / visit date
                  </label>
                  <div className="relative flex items-center min-w-0 max-w-full">
                    <Calendar
                      className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D] absolute left-3 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id={`visited-date-${fav.placeId}`}
                      type="date"
                      value={visitedDate}
                      max={todayIsoDate()}
                      onChange={(e) => {
                        const val = e.target.value;
                        setVisitedDate(val);
                        commitDraft({visitDate: val, visitedDate: val});
                      }}
                      className="box-border w-full max-w-full min-w-0 min-h-[36px] pl-8 pr-3 py-1 rounded-xl border border-[#DFCCB8] bg-[#FAF5ED] text-xs font-medium text-[#332118] dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#F2E9DB] tabular-nums focus:outline-none focus:border-[#A85538] focus:ring-2 focus:ring-[#A85538]/25 dark:focus:border-[#C86D4D]"
                    />
                  </div>
                </div>
              )}

              <div className="min-w-0 max-w-full">
                <label
                  htmlFor={`noise-select-${fav.placeId}`}
                  className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] mb-1.5"
                >
                  Noise level
                </label>
                <select
                  id={`noise-select-${fav.placeId}`}
                  aria-label="Noise level"
                  value={noise}
                  onChange={(e) => {
                    const nextNoise = e.target.value as NoiseLevel;
                    setNoise(nextNoise);
                    commitDraft({noise: nextNoise});
                  }}
                  className="box-border max-w-full px-3 py-1.5 min-h-[36px] text-xs rounded-full border border-[#DFCCB8] bg-[#F2E9DB] text-[#332118] dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#F2E9DB] cursor-pointer"
                >
                  <option value="">Noise: not set</option>
                  <option value="quiet">Noise: quiet</option>
                  <option value="moderate">Noise: moderate</option>
                  <option value="lively">Noise: lively</option>
                </select>
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB]">
                Mood tags
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {QUICK_MOOD_TAGS.map((item) => {
                  const active = hasPersonalTag(tags, item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleTag(item.id)}
                      className={`px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#332118] text-[#FFFCF8] border-[#332118] dark:bg-[#F2E9DB] dark:text-[#1E1510] dark:border-[#F2E9DB]'
                          : 'bg-[#F2E9DB] text-[#332118] border-[#DFCCB8] hover:border-[#332118] dark:bg-[#221812] dark:text-[#F2E9DB] dark:border-[#4A372B] dark:hover:border-[#C86D4D]'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}

                {tags
                  .filter(
                    (t) =>
                      ![
                        'quiet corner',
                        'great_coffee',
                        'good coffee',
                        'great coffee',
                        'window seat',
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
                      className="inline-flex items-center gap-1 pl-3 pr-1.5 py-1 min-h-[34px] rounded-full bg-[#332118] text-[#FFFCF8] dark:bg-[#F2E9DB] dark:text-[#1E1510] text-xs font-medium"
                    >
                      <span>{formatPersonalTagLabel(customTag)}</span>
                      <button
                        type="button"
                        onClick={() => toggleTag(customTag)}
                        aria-label={`Remove mood tag ${customTag}`}
                        className="w-5 h-5 rounded-full flex items-center justify-center hover:bg-white/15 dark:hover:bg-black/10 transition-colors cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    </span>
                  ))}
              </div>

              <div className="flex items-center gap-2 min-w-0 w-full">
                <label htmlFor={`custom-mood-tag-${fav.placeId}`} className="sr-only">
                  Add custom mood tag
                </label>
                <input
                  id={`custom-mood-tag-${fav.placeId}`}
                  type="text"
                  maxLength={40}
                  value={newMoodTag}
                  onChange={(e) => setNewMoodTag(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddCustomMoodTag();
                    }
                  }}
                  placeholder="Add custom mood tag (e.g., sunny window, rainy vibe)"
                  className="flex-1 min-w-0 w-full box-border min-h-[36px] rounded-full border border-[#DFCCB8] bg-[#FAF5ED] px-3.5 py-1 text-xs text-[#332118] placeholder:text-[#8A7463]/80 dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#F2E9DB] dark:placeholder:text-[#C8B6A4]/60 focus:outline-none focus:border-[#A85538] focus:ring-2 focus:ring-[#A85538]/25"
                />
                <button
                  type="button"
                  onClick={handleAddCustomMoodTag}
                  disabled={!newMoodTag.trim()}
                  className="shrink-0 inline-flex items-center gap-1 px-3.5 py-1.5 min-h-[36px] rounded-full border border-[#DFCCB8] bg-[#F2E9DB] text-xs font-semibold text-[#332118] hover:border-[#A85538] hover:text-[#A85538] dark:border-[#4A372B] dark:bg-[#35251D] dark:text-[#F2E9DB] dark:hover:border-[#C86D4D] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  Add tag
                </button>
              </div>
            </div>

            <div>
              <label htmlFor={`cafe-note-${fav.placeId}`} className="block text-xs font-semibold text-[#332118] dark:text-[#F2E9DB] mb-1.5">
                Personal note
              </label>
              <textarea
                id={`cafe-note-${fav.placeId}`}
                rows={2}
                value={note}
                onChange={(e) => {
                  setJustSaved(false);
                  setNote(e.target.value);
                }}
                onBlur={() => {
                  if (note !== fav.note) {
                    commitDraft({note});
                  }
                }}
                placeholder="Add personal notes (corner seating, WiFi speed, best order...)"
                className="w-full rounded-xl border border-[#DFCCB8] bg-[#FAF5ED] px-3.5 py-2.5 text-xs text-[#332118] placeholder:text-[#8A7463]/80 dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#F2E9DB] dark:placeholder:text-[#C8B6A4]/60 focus:outline-none focus:border-[#A85538] focus:ring-2 focus:ring-[#A85538]/25"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 min-w-0 w-full">
              <button
                type="button"
                onClick={() => commitDraft()}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 min-h-[38px] text-xs font-medium rounded-full bg-[#A85538] text-white hover:bg-[#8F442B] dark:bg-[#C86D4D] dark:text-[#1E1510] dark:font-semibold dark:hover:bg-[#D57C5D] transition-colors cursor-pointer"
              >
                Save entry
              </button>

              {liveCafe && (
                <a
                  href={buildDirectionsUrl(liveCafe)}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-disabled={isOffline || undefined}
                  title={isOffline ? 'Needs an internet connection to open OpenStreetMap' : undefined}
                  onClick={(e) => {
                    if (isOffline) e.preventDefault();
                  }}
                  className={`inline-flex items-center gap-1 px-3.5 py-1.5 min-h-[38px] text-xs font-medium rounded-full border border-[#DFCCB8] bg-[#F2E9DB] text-[#332118] dark:border-[#4A372B] dark:bg-[#35251D] dark:text-[#F2E9DB] transition-colors ${
                    isOffline
                      ? 'opacity-50 cursor-not-allowed'
                      : 'hover:border-[#332118] dark:hover:border-[#C86D4D]'
                  }`}
                >
                  Directions
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              )}

              <button
                type="button"
                aria-pressed={fav.topRank === 1 || fav.topRank === 2 || fav.topRank === 3}
                onClick={onTogglePinTop3}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[38px] text-xs font-medium rounded-full border transition-colors cursor-pointer ${
                  fav.topRank === 1 || fav.topRank === 2 || fav.topRank === 3
                    ? 'bg-[#332118] text-[#FFFCF8] border-[#332118] dark:bg-[#F2E9DB] dark:text-[#1E1510] dark:border-[#F2E9DB]'
                    : 'border-[#DFCCB8] bg-[#F2E9DB] text-[#332118] hover:border-[#A85538] hover:text-[#A85538] dark:border-[#4A372B] dark:bg-[#35251D] dark:text-[#F2E9DB] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68]'
                }`}
              >
                <Pin className="w-3.5 h-3.5" aria-hidden="true" />
                {fav.topRank === 1 || fav.topRank === 2 || fav.topRank === 3
                  ? `Pinned #${fav.topRank}`
                  : 'Pin to Top 3'}
              </button>

              <button
                type="button"
                onClick={onCreatePostcard}
                className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[38px] text-xs font-semibold rounded-full border transition-all whitespace-nowrap cursor-pointer ${
                  isVisited
                    ? 'border-[#A34A30] bg-[#FAF0E4] text-[#A34A30] hover:bg-[#A34A30] hover:text-white dark:border-[#E08A68] dark:bg-[#3A2419] dark:text-[#F2C3AA] dark:hover:bg-[#C86D4D] dark:hover:text-[#1E1510] shadow-xs'
                    : 'border-[#DFCCB8] bg-[#FAF5ED] text-[#5C493C] hover:border-[#A85538] hover:text-[#A85538] dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#C8B6A4] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68]'
                }`}
              >
                <Camera className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                Create Postcard
              </button>

              {justSaved && (
                <span className="inline-flex items-center gap-1 text-xs font-medium text-[#4F6F52] dark:text-[#8FC093]">
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Saved
                </span>
              )}

              <button
                type="button"
                onClick={onRemove}
                className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-full text-[#6E5B4F] hover:text-[#A85538] hover:bg-[#F2E9DB] dark:text-[#C8B6A4] dark:hover:text-[#E08A68] dark:hover:bg-[#38271E] transition-colors cursor-pointer ml-auto"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                Remove
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}

export function FavouritesView({
  favourites,
  preferences,
  knownCafes = [],
  searchArea = null,
  onUpdateFavourite,
  onRemoveFavourite,
  onTogglePinTop3,
  onSpinTheCup,
  onRestoreBackup,
  onExplore,
  isSignedIn = true,
  emailVerified = true,
  isOffline = false,
  favouritesError = '',
  onRequireAuth,
}: FavouritesViewProps) {
  const placesLib = true;
  const [liveById, setLiveById] = useState<Record<string, LiveCafe | null>>(() => {
    const seeded: Record<string, LiveCafe | null> = {};
    const cachedSnap = loadCachedCafeSnapshot();
    if (cachedSnap) {
      for (const item of cachedSnap.cafes) {
        seeded[item.id] = summaryToLiveCafe(item);
      }
    }
    for (const item of loadCachedFavouriteSpots()) {
      seeded[item.id] = summaryToLiveCafe(item);
    }
    for (const c of knownCafes) {
      seeded[c.id] = c;
    }
    return seeded;
  });
  const [ownerCoverById, setOwnerCoverById] = useState<Record<string, string>>(() =>
    loadCachedOwnerCovers(),
  );
  const [loadingById, setLoadingById] = useState<Record<string, boolean>>({});
  const requestedIdsRef = useRef<Record<string, boolean>>({});
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const [collections, setCollections] = useState<string[]>(() => loadCollections());
  const [activeBoard, setActiveBoard] = useState<string>(ALL_SAVED_TAB);
  const [creatingBoard, setCreatingBoard] = useState(false);
  const [newBoardName, setNewBoardName] = useState('');
  const [boardError, setBoardError] = useState('');
  const [backupNotice, setBackupNotice] = useState<{type: 'success' | 'error'; text: string} | null>(
    null,
  );
  const [postcardSource, setPostcardSource] = useState<PostcardSourceData | null>(null);

  const idsKey = favourites.map((fav) => fav.placeId).sort().join('|');

  // Ensure any collection names present on saved records are also available in the board strip
  const allCollections = useMemo(() => {
    const merged = [...collections];
    const seen = new Set(merged.map((c) => c.toLowerCase()));
    for (const fav of favourites) {
      for (const board of fav.collections ?? []) {
        if (!seen.has(board.toLowerCase())) {
          seen.add(board.toLowerCase());
          merged.push(board);
        }
      }
    }
    return merged;
  }, [collections, favourites]);

  useEffect(() => {
    if (favourites.length === 0 || isOffline) return;
    let active = true;
    fetchOwnerCoversForPlaces(favourites.map((f) => f.placeId))
      .then((profiles) => {
        if (!active) return;
        const map: Record<string, string> = {};
        for (const [id, prof] of Object.entries(profiles)) {
          if (prof.coverPhotoUrl) map[id] = prof.coverPhotoUrl;
        }
        if (Object.keys(map).length > 0) {
          saveCachedOwnerCovers(map);
          setOwnerCoverById((prev) => ({...prev, ...map}));
        }
      })
      .catch(() => {
        // Ignore owner cover fetch errors cleanly
      });
    return () => {
      active = false;
    };
  }, [idsKey, isOffline]);

  useEffect(() => {
    if (knownCafes.length === 0) return;
    const favIdSet = new Set(favourites.map((f) => f.placeId));
    const matchedFavCafes = knownCafes.filter((c) => favIdSet.has(c.id));
    if (matchedFavCafes.length > 0) {
      saveCachedFavouriteSpots(matchedFavCafes);
    }

    setLiveById((prev) => {
      let changed = false;
      const next = {...prev};
      for (const cafe of knownCafes) {
        if (!next[cafe.id] || (!next[cafe.id]?.photoUrl && cafe.photoUrl)) {
          next[cafe.id] = cafe;
          requestedIdsRef.current[cafe.id] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [knownCafes, idsKey]);

  useEffect(() => {
    if (!placesLib || favourites.length === 0 || isOffline) return;
    let active = true;

    const knownSet = new Set(knownCafes.map((c) => c.id));
    const toFetch = favourites
      .map((f) => f.placeId)
      .filter((id) => !requestedIdsRef.current[id] && !knownSet.has(id) && !liveById[id]);

    if (toFetch.length === 0) return;

    for (const id of toFetch) {
      requestedIdsRef.current[id] = true;
    }

    setLoadingById((prev) => {
      const next = {...prev};
      for (const id of toFetch) next[id] = true;
      return next;
    });

    const controller = new AbortController();
    void runWithConcurrency(
      toFetch,
      4,
      async (id) => {
        const cafe = await fetchFreshCafeById(placesLib, id);
        return {id, cafe};
      },
      controller.signal,
    ).then((settled) => {
      if (!active || controller.signal.aborted) return;
      const resolvedPairs: Array<{id: string; cafe: LiveCafe | null}> = [];
      for (let i = 0; i < settled.length; i += 1) {
        const r = settled[i];
        if (r.status === 'fulfilled') {
          resolvedPairs.push(r.value);
        } else {
          resolvedPairs.push({id: toFetch[i], cafe: null});
        }
      }
      const fetchedCafes = resolvedPairs
        .map((r) => r.cafe)
        .filter((c): c is LiveCafe => c !== null);
      if (fetchedCafes.length > 0) {
        saveCachedFavouriteSpots(fetchedCafes);
      }
      setLiveById((prev) => {
        const next = {...prev};
        for (const {id, cafe} of resolvedPairs) {
          if (cafe) next[id] = cafe;
        }
        return next;
      });
      setLoadingById((prev) => {
        const next = {...prev};
        for (const {id} of resolvedPairs) next[id] = false;
        return next;
      });
    });

    return () => {
      active = false;
      controller.abort();
    };
  }, [placesLib, idsKey, isOffline]);

  const countForBoard = (boardName: string) =>
    favourites.filter((fav) =>
      (fav.collections ?? []).some((c) => c.toLowerCase() === boardName.toLowerCase()),
    ).length;

  const filteredFavourites = useMemo(() => {
    if (activeBoard === ALL_SAVED_TAB) return favourites;
    return favourites.filter((fav) =>
      (fav.collections ?? []).some((c) => c.toLowerCase() === activeBoard.toLowerCase()),
    );
  }, [favourites, activeBoard]);

  const visitedCount = useMemo(
    () => favourites.filter((f) => Boolean(f.visited || f.visitStatus === 'visited')).length,
    [favourites],
  );

  const averageCoffeeRating = useMemo(() => {
    const rated = favourites
      .map((f) => f.cupRating ?? f.personalRating)
      .filter((r): r is number => typeof r === 'number' && r >= 1 && r <= 5);
    if (rated.length === 0) return null;
    const sum = rated.reduce((acc, val) => acc + val, 0);
    return {
      avg: (sum / rated.length).toFixed(1),
      count: rated.length,
    };
  }, [favourites]);

  const topCollection = useMemo(() => {
    let bestName = '';
    let bestCount = 0;
    for (const board of allCollections) {
      const count = countForBoard(board);
      if (count > bestCount) {
        bestCount = count;
        bestName = board;
      }
    }
    return bestCount > 0 ? {name: bestName, count: bestCount} : null;
  }, [allCollections, favourites]);

  const top3Slots = useMemo(() => {
    return ([1, 2, 3] as const).map((rank) => {
      const record = favourites.find((f) => f.topRank === rank) ?? null;
      const cafe = record ? liveById[record.placeId] ?? null : null;
      return {rank, record, cafe};
    });
  }, [favourites, liveById]);

  const hasAnyTop3 = top3Slots.some((slot) => slot.record !== null);

  useEffect(() => {
    if (!creatingBoard) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setCreatingBoard(false);
        setNewBoardName('');
        setBoardError('');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [creatingBoard]);

  const handleExportBackup = () => {
    const payload = buildJournalBackup(favourites, allCollections, preferences);
    const json = JSON.stringify(payload, null, 2);
    const blob = new Blob([json], {type: 'application/json'});
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `my-cafe-journal-backup-${todayIsoDate()}.json`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
    setBackupNotice({
      type: 'success',
      text: `Exported ${favourites.length} saved spot${favourites.length === 1 ? '' : 's'} and ${allCollections.length} collections.`,
    });
  };

  const handleImportBackupChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const restored = restoreJournalBackupFromJson(text);
      setCollections(restored.collections);
      setActiveBoard(ALL_SAVED_TAB);
      requestedIdsRef.current = {};
      onRestoreBackup(restored);
      setBackupNotice({
        type: 'success',
        text: `Imported ${restored.favourites.length} saved spot${restored.favourites.length === 1 ? '' : 's'} and ${restored.collections.length} collections.`,
      });
    } catch (err) {
      setBackupNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not import backup file.',
      });
    }
  };

  const handleCreateBoard = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newBoardName.trim();
    if (!trimmed) {
      setBoardError('Enter a collection name.');
      return;
    }
    const existing = allCollections.find(
      (c) => c.toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) {
      setActiveBoard(existing);
      setNewBoardName('');
      setBoardError('');
      setCreatingBoard(false);
      return;
    }
    const next = [...allCollections, trimmed];
    setCollections(next);
    saveCollections(next);
    setActiveBoard(trimmed);
    setNewBoardName('');
    setBoardError('');
    setCreatingBoard(false);
  };

  const handleDeleteCustomBoard = (boardName: string) => {
    const nextCollections = allCollections.filter(
      (c) => c.toLowerCase() !== boardName.toLowerCase(),
    );
    setCollections(nextCollections);
    saveCollections(nextCollections);
    if (activeBoard.toLowerCase() === boardName.toLowerCase()) {
      setActiveBoard(ALL_SAVED_TAB);
    }
    for (const fav of favourites) {
      if ((fav.collections ?? []).some((c) => c.toLowerCase() === boardName.toLowerCase())) {
        onUpdateFavourite(fav.placeId, {
          note: fav.note,
          tags: fav.tags,
          noise: fav.noise,
          visitStatus: fav.visitStatus,
          personalRating: fav.personalRating,
          visitedDate: fav.visitedDate,
          visitMemory: fav.visitMemory,
          collections: (fav.collections ?? []).filter(
            (c) => c.toLowerCase() !== boardName.toLowerCase(),
          ),
          mustTryItems: fav.mustTryItems,
        });
      }
    }
  };

  return (
    <div className="box-border w-full max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-10 overflow-x-hidden">
      {/* Header + Digital Passport Counter + Backup Actions */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-5">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="font-display text-3xl sm:text-4xl font-semibold text-[#332118] dark:text-[#F2E9DB] tracking-tight">
              My Favourites
            </h1>
            {isSignedIn && (
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#D4B59E] dark:border-[#6E4D3B] bg-[#FAF1E4] dark:bg-[#2F2118] text-xs font-semibold text-[#A34A30] dark:text-[#E08A68] shadow-xs tabular-nums">
                <Stamp className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {visitedCount} {visitedCount === 1 ? 'Cafe' : 'Cafes'} Visited
              </span>
            )}
          </div>
          <p className="text-sm text-[#6E5B4F] dark:text-[#C8B6A4] mt-1.5 max-w-xl">
            {isSignedIn
              ? 'Personal Cafe Passport · Stamp visited spots, log what you ordered, cup ratings, mood tags, and notes.'
              : 'Sign in to save favourite cafes, personal notes, mood tags, and passport stamps to your private journal.'}
          </p>
        </div>

        {isSignedIn && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onSpinTheCup && filteredFavourites.length > 0 && (
              <button
                type="button"
                onClick={() =>
                  onSpinTheCup(
                    filteredFavourites.map((fav) => ({
                      fav,
                      liveCafe: liveById[fav.placeId] ?? null,
                      ownerCoverUrl: ownerCoverById[fav.placeId] ?? null,
                    })),
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] rounded-full bg-gradient-to-br from-[#B86748] to-[#9E5035] dark:from-[#C86D4D] dark:to-[#A85538] text-white text-xs font-semibold hover:brightness-105 hover:-translate-y-0.5 transition-all whitespace-nowrap cursor-pointer shadow-[0_3px_10px_rgba(168,85,56,0.24)]"
              >
                <CupSoda className="w-3.5 h-3.5" aria-hidden="true" />
                Spin the Cup
              </button>
            )}
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void handleImportBackupChange(e)}
              className="sr-only"
              aria-label="Import Cafe Journal backup JSON file"
            />
            <button
              type="button"
              onClick={handleExportBackup}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full border border-[#DFCCB8] bg-[#FCF8F2] text-xs font-medium text-[#332118] hover:border-[#A85538] hover:text-[#A85538] dark:border-[#4A372B] dark:bg-[#2B1E17] dark:text-[#F2E9DB] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Export Backup
            </button>
            <button
              type="button"
              onClick={() => importInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] rounded-full border border-[#DFCCB8] bg-[#FCF8F2] text-xs font-medium text-[#332118] hover:border-[#A85538] hover:text-[#A85538] dark:border-[#4A372B] dark:bg-[#2B1E17] dark:text-[#F2E9DB] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" aria-hidden="true" />
              Import Backup
            </button>
          </div>
        )}
      </div>

      {!isSignedIn ? (
        <div className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] p-8 sm:p-10 text-center flex flex-col items-center shadow-[0_8px_24px_rgba(51,33,24,0.07)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
          <CoffeeEmptyIllustration className="w-20 h-20" />
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#332118] dark:text-[#F2E9DB] mt-4">
            Sign in to unlock your Cafe Journal
          </h2>
          <p className="text-sm text-[#6E5B4F] dark:text-[#C8B6A4] mt-1.5 max-w-md">
            Guests can search nearby cafes freely, while saving favourites, notes, and tags requires an account.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {onRequireAuth && (
              <button
                type="button"
                onClick={onRequireAuth}
                className="px-5 py-2.5 min-h-[42px] rounded-full bg-[#A85538] text-white text-sm font-medium hover:bg-[#8F442B] dark:bg-[#C86D4D] dark:text-[#1E1510] dark:font-semibold dark:hover:bg-[#D57C5D] hover:-translate-y-0.5 transition-all cursor-pointer shadow-sm"
              >
                Sign in / Create account
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const sampleCafe = knownCafes[0] ?? null;
                const guestDist =
                  searchArea && sampleCafe
                    ? haversineDistanceKm({lat: searchArea.lat, lng: searchArea.lng}, sampleCafe.location)
                    : null;
                setPostcardSource({
                  placeId: sampleCafe?.id ?? 'sample-guest-cafe',
                  cafeName: sampleCafe?.displayName ?? 'The Archway Roastery',
                  address: sampleCafe?.formattedAddress,
                  primaryType: sampleCafe?.primaryType,
                  rating: sampleCafe?.rating ?? 4.8,
                  distanceKm: guestDist,
                  ownerCoverUrl: sampleCafe ? (ownerCoverById[sampleCafe.id] ?? null) : null,
                  placesPhotoUrl: sampleCafe?.photoUrl ?? null,
                  fallbackPhotoUrls: (sampleCafe?.photoCandidates ?? []).slice(1).map((p) => p.thumbUrl),
                  fav: {
                    visited: true,
                    visitDate: todayIsoDate(),
                    cupRating: 5,
                    orderedDish: 'Iced Pour Over & Almond Croissant',
                    visitMemory: 'Sunlit corner table, soft jazz, and the warmest morning pour.',
                    tags: ['quiet corner', 'window seat', 'great_coffee'],
                  },
                });
              }}
              className="inline-flex items-center gap-1.5 px-5 py-2.5 min-h-[42px] rounded-full border border-[#A34A30] bg-[#FAF0E4] text-sm font-semibold text-[#A34A30] hover:bg-[#A34A30] hover:text-white dark:border-[#E08A68] dark:bg-[#3A2419] dark:text-[#F2C3AA] dark:hover:bg-[#C86D4D] dark:hover:text-[#1E1510] transition-colors cursor-pointer"
            >
              <Camera className="w-4 h-4 shrink-0" aria-hidden="true" />
              Create Sample Postcard
            </button>
            <button
              type="button"
              onClick={onExplore}
              className="px-5 py-2.5 min-h-[42px] rounded-full border border-[#DFCCB8] bg-[#F2E9DB] text-sm font-medium text-[#332118] hover:border-[#A85538] dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#F2E9DB] transition-colors cursor-pointer"
            >
              Back to Explore
            </button>
          </div>
        </div>
      ) : (
        <>

      {favouritesError && (
        <div
          role="alert"
          className="mb-5 flex items-start gap-2.5 rounded-xl border border-[#A85538]/55 bg-[#FDF2EE] dark:border-[#C86D4D]/60 dark:bg-[#3A2018] px-4 py-3 text-xs text-[#8F3D23] dark:text-[#F5B9A4]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{favouritesError}</span>
        </div>
      )}

      {!emailVerified && (
        <div
          role="status"
          className="mb-5 rounded-xl border border-[#D4B59E] dark:border-[#6E4D3B] bg-[#FAF0E3] dark:bg-[#2F2118] px-4 py-3 text-xs font-medium text-[#332118] dark:text-[#F2E9DB]"
        >
          Please verify your email address (check the banner above) before editing or deleting saved journal entries.
        </div>
      )}

      {backupNotice && (
        <div
          role="status"
          className={`mb-5 flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            backupNotice.type === 'error'
              ? 'border-[#A85538]/50 bg-[#FDF2EE] text-[#8F3D23] dark:border-[#C86D4D]/60 dark:bg-[#3A2018] dark:text-[#F5B9A4]'
              : 'border-[#4F6F52]/40 bg-[#F1F6F1] text-[#355238] dark:border-[#6A946E]/50 dark:bg-[#1E2E20] dark:text-[#A7D3AB]'
          }`}
        >
          <span>{backupNotice.text}</span>
          <button
            type="button"
            onClick={() => setBackupNotice(null)}
            aria-label="Dismiss backup message"
            className="p-1 rounded-full hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Journal Stats Row */}
      <section
        aria-label="Journal statistics"
        className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5"
      >
        <div className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] px-4 py-3.5 shadow-[0_4px_14px_rgba(51,33,24,0.05)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.3)]">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4]">
            <Bookmark className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
            <span>Total Saved</span>
          </div>
          <p className="font-display text-2xl font-semibold text-[#332118] dark:text-[#F2E9DB] mt-1 tabular-nums">
            {favourites.length}
          </p>
        </div>

        <div className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] px-4 py-3.5 shadow-[0_4px_14px_rgba(51,33,24,0.05)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.3)]">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4]">
            <CheckCircle2 className="w-3.5 h-3.5 text-[#4F6F52] dark:text-[#8FC093]" aria-hidden="true" />
            <span>Cafes Visited</span>
          </div>
          <p className="font-display text-2xl font-semibold text-[#332118] dark:text-[#F2E9DB] mt-1 tabular-nums">
            {visitedCount}
          </p>
        </div>

        <div className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] px-4 py-3.5 shadow-[0_4px_14px_rgba(51,33,24,0.05)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.3)]">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4]">
            <Coffee className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
            <span>Avg Coffee Rating</span>
          </div>
          <p className="font-display text-2xl font-semibold text-[#332118] dark:text-[#F2E9DB] mt-1 tabular-nums">
            {averageCoffeeRating ? (
              <>
                {averageCoffeeRating.avg}
                <span className="text-sm font-sans font-normal text-[#6E5B4F] dark:text-[#C8B6A4]">
                  {' '}
                  / 5
                </span>
              </>
            ) : (
              '—'
            )}
          </p>
        </div>

        <div className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] px-4 py-3.5 shadow-[0_4px_14px_rgba(51,33,24,0.05)] dark:shadow-[0_6px_18px_rgba(0,0,0,0.3)] min-w-0">
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4]">
            <FolderHeart className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D] shrink-0" aria-hidden="true" />
            <span>Top Collection</span>
          </div>
          <p
            className="font-display text-lg font-semibold text-[#332118] dark:text-[#F2E9DB] mt-1.5 truncate"
            title={topCollection ? `${topCollection.name} (${topCollection.count})` : undefined}
          >
            {topCollection ? topCollection.name : '—'}
          </p>
        </div>
      </section>

      {/* Personal All-Time Top 3 Podium */}
      {favourites.length > 0 && (
        <section
          aria-label="All-Time Top 3 Podium"
          className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] p-4 sm:p-5 shadow-[0_6px_20px_rgba(51,33,24,0.06)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base sm:text-lg font-semibold text-[#332118] dark:text-[#F2E9DB] flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
              All-Time Top 3
            </h2>
            <span className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4]">
              {hasAnyTop3
                ? 'Your highest-honour corner spots'
                : 'Pin up to 3 favourites below'}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {top3Slots.map(({rank, record, cafe}) =>
              record ? (
                <div
                  key={rank}
                  className="rounded-xl border border-[#D4B59E] dark:border-[#6E4D3B] bg-gradient-to-br from-[#FAF5ED] to-[#F2E9DB] dark:from-[#34241B] dark:to-[#241913] p-3 flex flex-col justify-between gap-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-[11px] font-bold tabular-nums">
                      #{rank}
                    </span>
                    <button
                      type="button"
                      onClick={() => onTogglePinTop3(record.placeId)}
                      aria-label={`Unpin #${rank} from Top 3`}
                      title="Unpin from Top 3"
                      className="w-6 h-6 rounded-full flex items-center justify-center text-[#6E5B4F] hover:text-[#A85538] hover:bg-[#FCF8F2] dark:text-[#C8B6A4] dark:hover:text-[#F2E9DB] dark:hover:bg-[#2B1E17] transition-colors cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-semibold text-[#332118] dark:text-[#F2E9DB] truncate">
                      {cafe ? cafe.displayName : 'Saved cafe'}
                    </p>
                    <p className="text-[11px] text-[#6E5B4F] dark:text-[#C8B6A4] truncate mt-0.5">
                      {record.personalRating
                        ? `${record.personalRating}/5 cups`
                        : cafe?.rating !== null && cafe?.rating !== undefined
                          ? `${cafe.rating.toFixed(1)}★ on Maps`
                          : 'Pinned favourite'}
                      {record.note ? ` · "${record.note}"` : ''}
                    </p>
                  </div>
                </div>
              ) : (
                <div
                  key={rank}
                  className="rounded-xl border border-dashed border-[#DFCCB8] dark:border-[#4A372B] bg-[#FAF5ED]/60 dark:bg-[#221812]/60 p-3 flex flex-col justify-between gap-2 min-h-[78px]"
                >
                  <span className="inline-flex items-center justify-center w-fit px-2 py-0.5 rounded-full bg-[#EFE5D6] dark:bg-[#35251D] text-[#7A6555] dark:text-[#C8B6A4] text-[11px] font-semibold tabular-nums">
                    #{rank}
                  </span>
                  <p className="text-[11px] text-[#8A7463] dark:text-[#9E8875]">
                    Use &ldquo;Pin to Top 3&rdquo; on any card
                  </p>
                </div>
              ),
            )}
          </div>
        </section>
      )}

      {/* Custom Vibe Collections Bar */}
      <section
        aria-label="Vibe collections"
        className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] p-4 sm:p-5 shadow-[0_6px_20px_rgba(51,33,24,0.06)] dark:shadow-[0_8px_24px_rgba(0,0,0,0.35)] mb-6 space-y-3"
      >
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setActiveBoard(ALL_SAVED_TAB)}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-full border text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              activeBoard === ALL_SAVED_TAB
                ? 'bg-[#332118] text-[#FFFCF8] border-[#332118] dark:bg-[#F2E9DB] dark:text-[#1E1510] dark:border-[#F2E9DB] shadow-xs'
                : 'bg-[#F2E9DB] text-[#332118] border-[#DFCCB8] hover:border-[#A85538] dark:bg-[#221812] dark:text-[#F2E9DB] dark:border-[#4A372B] dark:hover:border-[#C86D4D]'
            }`}
          >
            <span>All Saved</span>
            <span
              className={`tabular-nums ${
                activeBoard === ALL_SAVED_TAB
                  ? 'text-[#E8D8C6] dark:text-[#4A372B]'
                  : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
              }`}
            >
              {favourites.length}
            </span>
          </button>

          {allCollections.map((boardName) => {
            const active = activeBoard.toLowerCase() === boardName.toLowerCase();
            const isDefault = DEFAULT_COLLECTIONS.some(
              (d) => d.toLowerCase() === boardName.toLowerCase(),
            );
            const count = countForBoard(boardName);
            return (
              <div key={boardName} className="inline-flex items-center shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveBoard(boardName)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] border text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                    isDefault ? 'rounded-full' : 'rounded-l-full border-r-0'
                  } ${
                    active
                      ? 'bg-[#332118] text-[#FFFCF8] border-[#332118] dark:bg-[#F2E9DB] dark:text-[#1E1510] dark:border-[#F2E9DB] shadow-xs'
                      : 'bg-[#F2E9DB] text-[#332118] border-[#DFCCB8] hover:border-[#A85538] dark:bg-[#221812] dark:text-[#F2E9DB] dark:border-[#4A372B] dark:hover:border-[#C86D4D]'
                  }`}
                >
                  <span>{boardName}</span>
                  <span
                    className={`tabular-nums ${
                      active
                        ? 'text-[#E8D8C6] dark:text-[#4A372B]'
                        : 'text-[#6E5B4F] dark:text-[#C8B6A4]'
                    }`}
                  >
                    {count}
                  </span>
                </button>
                {!isDefault && (
                  <button
                    type="button"
                    onClick={() => handleDeleteCustomBoard(boardName)}
                    aria-label={`Delete ${boardName} collection`}
                    title={`Delete ${boardName}`}
                    className={`inline-flex items-center justify-center pr-2.5 pl-1 py-2 min-h-[38px] rounded-r-full border border-l-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#332118] text-[#E8D8C6] hover:text-white border-[#332118] dark:bg-[#F2E9DB] dark:text-[#4A372B] dark:hover:text-[#1E1510] dark:border-[#F2E9DB]'
                        : 'bg-[#F2E9DB] text-[#6E5B4F] hover:text-[#A85538] border-[#DFCCB8] dark:bg-[#221812] dark:text-[#C8B6A4] dark:hover:text-[#E08A68] dark:border-[#4A372B]'
                    }`}
                  >
                    <X className="w-3 h-3" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })}

          {!creatingBoard && (
            <button
              type="button"
              onClick={() => {
                setCreatingBoard(true);
                setBoardError('');
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-full border border-dashed border-[#A85538]/70 bg-[#FCF8F2] text-xs font-semibold text-[#A85538] hover:bg-[#F2E9DB] dark:border-[#C86D4D]/70 dark:bg-[#221812] dark:text-[#E08A68] dark:hover:bg-[#35251D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FolderPlus className="w-3.5 h-3.5" aria-hidden="true" />
              + New Collection
            </button>
          )}
        </div>

        {creatingBoard && (
          <form
            onSubmit={handleCreateBoard}
            className="pt-2 border-t border-[#EAE0D5] dark:border-[#3D2D23] flex flex-wrap items-center gap-2"
          >
            <label htmlFor="new-collection-input" className="sr-only">
              New collection name
            </label>
            <input
              id="new-collection-input"
              type="text"
              autoFocus
              value={newBoardName}
              onChange={(e) => {
                setNewBoardName(e.target.value);
                if (boardError) setBoardError('');
              }}
              placeholder="Board name (e.g., Sunday Matcha, Quiet Corners)"
              className="flex-1 min-w-[200px] min-h-[38px] rounded-full border border-[#DFCCB8] bg-[#FAF5ED] px-4 py-1.5 text-xs text-[#332118] placeholder:text-[#8A7463]/80 dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#F2E9DB] dark:placeholder:text-[#C8B6A4]/60 focus:outline-none focus:border-[#A85538] focus:ring-2 focus:ring-[#A85538]/25"
            />
            <button
              type="submit"
              className="inline-flex items-center gap-1 px-4 py-1.5 min-h-[38px] rounded-full bg-[#A85538] text-white text-xs font-semibold hover:bg-[#8F442B] dark:bg-[#C86D4D] dark:text-[#1E1510] dark:hover:bg-[#D57C5D] transition-colors cursor-pointer whitespace-nowrap"
            >
              Create board
            </button>
            <button
              type="button"
              onClick={() => {
                setCreatingBoard(false);
                setNewBoardName('');
                setBoardError('');
              }}
              className="px-3.5 py-1.5 min-h-[38px] rounded-full border border-[#DFCCB8] bg-[#F2E9DB] text-xs font-medium text-[#332118] hover:border-[#332118] dark:border-[#4A372B] dark:bg-[#35251D] dark:text-[#F2E9DB] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
            >
              Cancel
            </button>
            {boardError && (
              <p className="w-full text-xs text-[#A85538] dark:text-[#E08A68]" role="alert">
                {boardError}
              </p>
            )}
          </form>
        )}
      </section>

      {favourites.length === 0 ? (
        <div className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] p-8 sm:p-10 text-center flex flex-col items-center shadow-[0_8px_24px_rgba(51,33,24,0.07)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
          <CoffeeEmptyIllustration className="w-16 h-16" />
          <h2 className="font-display text-xl sm:text-2xl font-semibold text-[#332118] dark:text-[#F2E9DB] mt-4">
            Your Cafe Journal is waiting
          </h2>
          <p className="text-sm text-[#6E5B4F] dark:text-[#C8B6A4] mt-1.5 max-w-md">
            No saved spots here yet—go explore your next favourite corner.
          </p>
          <button
            type="button"
            onClick={onExplore}
            className="mt-5 px-5 py-2.5 min-h-[42px] rounded-full bg-[#A85538] text-white text-sm font-medium hover:bg-[#8F442B] dark:bg-[#C86D4D] dark:text-[#1E1510] dark:font-semibold dark:hover:bg-[#D57C5D] hover:-translate-y-0.5 transition-all cursor-pointer shadow-sm"
          >
            Find nearby cafes
          </button>
        </div>
      ) : filteredFavourites.length === 0 ? (
        <div className="rounded-2xl border-[1.5px] border-[#DFCCB8] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] p-8 text-center flex flex-col items-center shadow-[0_6px_20px_rgba(51,33,24,0.06)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.4)]">
          <CoffeeEmptyIllustration className="w-14 h-14" />
          <h2 className="font-display text-lg font-semibold text-[#332118] dark:text-[#F2E9DB] mt-3">
            No spots in &ldquo;{activeBoard}&rdquo; yet
          </h2>
          <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-1 max-w-md">
            No saved spots here yet—switch to All Saved and pin a cafe to this board, or go explore your next favourite corner.
          </p>
          <button
            type="button"
            onClick={() => setActiveBoard(ALL_SAVED_TAB)}
            className="mt-4 px-4 py-2 min-h-[38px] rounded-full bg-[#332118] text-[#FFFCF8] dark:bg-[#F2E9DB] dark:text-[#1E1510] text-xs font-medium hover:bg-[#241610] transition-colors cursor-pointer"
          >
            View all saved cafes
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {filteredFavourites.map((fav, idx) => {
            const liveCafe = liveById[fav.placeId] ?? null;
            const ownerCoverUrl = ownerCoverById[fav.placeId] ?? null;
            const distanceKm =
              searchArea && liveCafe
                ? haversineDistanceKm({lat: searchArea.lat, lng: searchArea.lng}, liveCafe.location)
                : null;
            return (
              <FavouriteItemCard
                key={fav.placeId}
                fav={fav}
                liveCafe={liveCafe}
                ownerCoverUrl={ownerCoverUrl}
                loading={Boolean(loadingById[fav.placeId])}
                isOffline={isOffline}
                priority={false}
                autoLoadPhoto={false}
                collections={allCollections}
                onSave={(draft) => onUpdateFavourite(fav.placeId, draft)}
                onRemove={() => onRemoveFavourite(fav.placeId)}
                onTogglePinTop3={() => onTogglePinTop3(fav.placeId)}
                onCreatePostcard={() =>
                  setPostcardSource(
                    buildPostcardSourceFromCafe(fav, liveCafe, ownerCoverUrl, distanceKm),
                  )
                }
              />
            );
          })}
        </div>
      )}
        </>
      )}

      <MemoryPostcardModal
        open={Boolean(postcardSource)}
        source={postcardSource}
        onClose={() => setPostcardSource(null)}
      />
    </div>
  );
}
