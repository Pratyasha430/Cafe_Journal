import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Check,
  ChevronDown,
  Coffee,
  CupSoda,
  Loader2,
  LocateFixed,
  LogIn,
  LogOut,
  MailCheck,
  MapPin,
  Moon,
  Music,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Sparkles,
  Star,
  Sun,
  Sunset,
  Wallet,
  WifiOff,
  X,
} from 'lucide-react';
import {BotanicalAccents} from './components/BotanicalAccents';
import {CafeCard} from './components/CafeCard';
import {CafeDetailDrawer} from './components/CafeDetailDrawer';
import {CafeMap} from './components/CafeMap';
import {CoffeeEmptyIllustration} from './components/CoffeeEmptyIllustration';
import {CravingFinderBar} from './components/CravingFinderBar';
import {DishRecommendationCard} from './components/DishRecommendationCard';
import {ErrorBoundary} from './components/ErrorBoundary';
import {FavouritesView, type FavouritesSpinCandidate} from './components/FavouritesView';
import {AuthProvider, useAppAuth} from './components/AuthProvider';
import {PreferencesView} from './components/PreferencesView';
import {PWAInstallButton} from './components/PWAInstallButton';
import {QuotaBanner} from './components/QuotaBanner';
import {RouteSummaryBar} from './components/RouteSummaryBar';
import {SpinTheCupModal, type SpinCupCandidate} from './components/SpinTheCupModal';
import {TasteProfileQuizModal} from './components/TasteProfileQuizModal';
import {TopMatchesBanner} from './components/TopMatchesBanner';
import {useAmbientLofi} from './hooks/useAmbientLofi';
import {AMBIENCE_GROUP_OPTIONS, matchesAmbienceFilter} from './lib/ambience';
import {isAbortError} from './lib/asyncBatch';
import {fetchCafeOwnerData, fetchOwnerCoversForPlaces} from './lib/cafeMedia';
import {
  loadCachedUserFoodPreferences,
  loadGuestFoodPreferences,
  loadUserFoodPreferences,
  normalizeFoodList,
  saveCachedUserFoodPreferences,
  saveGuestFoodPreferences,
  saveUserFoodPreferences,
} from './lib/cravingPreferences';
import {
  createDishPriceLog,
  deleteDishPriceLog,
  fetchPriceLogsForPlaces,
  pickBestValuePlaceId,
} from './lib/dishPrices';
import {isOfflineFirestoreError, isQuotaExceededError} from './lib/supabase';
import {computeIsOpenNowFromWeekdays, fetchCafeIntelBatch} from './lib/cafeIntel';
import {openLandingLogin} from './lib/landingAuth';
import {
  getTimeOfDayGreeting,
  matches300To700,
  matchesCozyAesthetic,
  matchesQuietStudy,
  matchesTreatYourself,
  matchesUnder300,
  snapshotToLiveCafes,
} from './lib/cafeFilters';
import {hasPersonalTag} from './lib/moodTags';
import {preloadImageUrls, requestManualPhotoLoad} from './lib/placePhotos';
import {
  budgetFilterLabel,
  fetchCafeDetailsBatch,
  fetchCafeExtras,
  fetchCafeFullDetails,
  filterCafesLocallyByPreference,
  geocodeArea,
  getAllCachedSessionCafes,
  getCachedCravingResults,
  hydrateMissingCafePhotos,
  reverseGeocodeArea,
  searchCafesByCraving,
  searchNearbyCafes,
} from './lib/places';
import {fetchCafeWebMenu, loadCachedMenusRecord, resolveCachedCafeMenu} from './lib/menu';
import {rankCafes} from './lib/ranking';
import {ALL_TRAVEL_MODES, buildEstimatedRoute, computeCafeRoute} from './lib/routes';
import {copyToClipboard, formatShareableCafeSummary} from './lib/share';
import {
  clearTasteProfile,
  loadCachedCafeSnapshot,
  loadCachedOwnerCovers,
  loadCachedUserFavourites,
  loadPreferences,
  loadTasteProfile,
  loadTasteQuizDismissed,
  loadTheme,
  saveCachedCafeSnapshot,
  saveCachedOwnerCovers,
  saveCachedUserFavourites,
  savePreferences,
  saveTasteProfile,
  saveTasteQuizDismissed,
  saveTheme,
  todayIsoDate,
  type AppTheme,
  type CachedCafeSnapshot,
} from './lib/storage';
import {
  deleteUserFavouriteDoc,
  saveUserFavouriteDoc,
  subscribeUserFavourites,
} from './lib/userFavourites';
import {matchesTasteProfile, summarizeTasteProfile} from './lib/tasteProfile';
import type {
  AmbienceGroupTag,
  AppView,
  CafeMenuState,
  CafeOwnerData,
  CafeRouteMap,
  DishPriceLog,
  FavouriteRecord,
  FoodPricePlatform,
  LiveCafe,
  NoiseLevel,
  PersonalTag,
  RadiusKm,
  RouteTravelMode,
  SearchArea,
  SearchFilters,
  SortOption,
  TasteProfile,
  UserFoodPreferences,
  UserPreferences,
} from './lib/types';

const OSM_READY = true;

type LocationStatus = 'idle' | 'locating' | 'granted' | 'denied' | 'error';
type BudgetFilter = 'all' | 'under_300' | '300_700' | 'treat_yourself';
type QuickVibeFilter = 'all' | 'cozy_aesthetic' | 'top_rated' | 'quiet_study';

function CafeFinderWorkspace() {
  const placesLib = OSM_READY;
  const routesLib = OSM_READY;
  const {isPlaying: isLofiPlaying, toggle: toggleLofiAudio} = useAmbientLofi();
  const {
    user,
    emailVerified,
    authReady,
    signOut,
    resendVerificationEmail,
    refreshVerificationStatus,
  } = useAppAuth();

  const [view, setView] = useState<AppView>('explore');
  const [theme, setTheme] = useState<AppTheme>(() => loadTheme());
  const [preferences, setPreferences] = useState<UserPreferences>(() => loadPreferences());
  const [favourites, setFavourites] = useState<FavouriteRecord[]>([]);
  const [favouritesError, setFavouritesError] = useState('');
  const [signInPromptOpen, setSignInPromptOpen] = useState(false);
  const [verifyingBusy, setVerifyingBusy] = useState(false);

  const [filters, setFilters] = useState<SearchFilters>(() => {
    const initial = loadPreferences();
    return {
      openNowOnly: false,
      minRating: initial.minRating,
      maxBudget: initial.budget,
      radiusKm: initial.maxKm,
      sortBy: 'best_match',
    };
  });

  const [locationStatus, setLocationStatus] = useState<LocationStatus>('idle');
  const [locationMessage, setLocationMessage] = useState<string>('');
  const [searchArea, setSearchArea] = useState<SearchArea | null>(null);
  const [areaInput, setAreaInput] = useState('');
  const [manualAreaOpen, setManualAreaOpen] = useState(false);
  const [geocoding, setGeocoding] = useState(false);
  const [geocodeError, setGeocodeError] = useState('');

  const [cafes, setCafes] = useState<LiveCafe[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState('');
  const [usingCachedCafes, setUsingCachedCafes] = useState(false);
  const [cacheSavedAt, setCacheSavedAt] = useState<number | null>(null);
  const [isOffline, setIsOffline] = useState(
    () => typeof navigator !== 'undefined' && !navigator.onLine,
  );

  const [selectedCafeId, setSelectedCafeId] = useState<string | null>(null);
  const [infoWindowCafeId, setInfoWindowCafeId] = useState<string | null>(null);
  const [detailCafeId, setDetailCafeId] = useState<string | null>(null);
  const [loadingDetailExtras, setLoadingDetailExtras] = useState(false);

  const [showTopMatches, setShowTopMatches] = useState(false);
  const [loadingTopExtras, setLoadingTopExtras] = useState(false);
  const [showMobileFilters, setShowMobileFilters] = useState(false);
  const [budgetChip, setBudgetChip] = useState<BudgetFilter>('all');
  const [quickVibe, setQuickVibe] = useState<QuickVibeFilter>('all');
  const [ambienceFilter, setAmbienceFilter] = useState<AmbienceGroupTag | null>(null);
  const [spinCupContext, setSpinCupContext] = useState<{
    sourceLabel: string;
    candidates: SpinCupCandidate[];
    activeCraving?: string;
  } | null>(null);
  const [shareToast, setShareToast] = useState('');
  const [tasteProfile, setTasteProfile] = useState<TasteProfile | null>(() => loadTasteProfile());
  const [tasteQuizDismissed, setTasteQuizDismissed] = useState<boolean>(() =>
    loadTasteQuizDismissed(),
  );
  const [tasteQuizOpen, setTasteQuizOpen] = useState(false);

  const [quotaWarning, setQuotaWarning] = useState(
    () => Boolean((window as Window & {__gmpQuotaExceeded?: boolean}).__gmpQuotaExceeded),
  );
  const [mapQuotaFallback, setMapQuotaFallback] = useState(
    () => Boolean((window as Window & {__gmpQuotaExceeded?: boolean}).__gmpQuotaExceeded),
  );
  const [mapIdUnavailable, setMapIdUnavailable] = useState(
    () => Boolean((window as Window & {__gmpMapIdUnavailable?: boolean}).__gmpMapIdUnavailable),
  );
  const [mapsLoadError, setMapsLoadError] = useState(false);

  // Route state (in-memory only for the current session; never persisted in localStorage)
  const [activeRouteCafeId, setActiveRouteCafeId] = useState<string | null>(null);
  const [routeScrollTick, setRouteScrollTick] = useState(0);
  const [activeTravelMode, setActiveTravelMode] = useState<RouteTravelMode>(
    () => loadPreferences().defaultTravelMode ?? 'WALKING',
  );
  const [routesByKey, setRoutesByKey] = useState<Record<string, CafeRouteMap>>({});
  const fetchedRouteKeysRef = useRef<Record<string, boolean>>({});

  // Live menu lookup cache (hydrated from persistent session/local storage)
  const [menuByCafeId, setMenuByCafeId] = useState<Record<string, CafeMenuState>>(() =>
    loadCachedMenusRecord(),
  );
  const fetchedMenuIdsRef = useRef<Record<string, boolean>>({});

  // Firebase owner-uploaded cover photos & full gallery/menu cache
  const [ownerCoverById, setOwnerCoverById] = useState<Record<string, string>>(() =>
    loadCachedOwnerCovers(),
  );
  const [ownerDataById, setOwnerDataById] = useState<Record<string, CafeOwnerData>>({});

  // Craving & Dish Finder state
  const [foodPrefs, setFoodPrefs] = useState<UserFoodPreferences>(() =>
    loadGuestFoodPreferences(),
  );
  const [savingFoodPrefs, setSavingFoodPrefs] = useState(false);
  const [isCravingMode, setIsCravingMode] = useState(false);
  const [cravingResults, setCravingResults] = useState<LiveCafe[]>([]);
  const [cravingSearching, setCravingSearching] = useState(false);
  const [cravingRefreshing, setCravingRefreshing] = useState(false);
  const [cravingSearchError, setCravingSearchError] = useState('');
  const [priceLogsByPlace, setPriceLogsByPlace] = useState<Record<string, DishPriceLog[]>>({});

  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const routeCardRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const shareToastTimerRef = useRef<number | null>(null);
  const detailRequestIdRef = useRef(0);
  const pendingCravingRef = useRef<{craving: string; dietaryTags: string[]} | null>(null);
  const cravingAbortRef = useRef<AbortController | null>(null);
  const preferenceDebounceTimerRef = useRef<number | null>(null);
  const localSearchPoolRef = useRef({
    cafes,
    cravingResults,
    menuByCafeId,
    ownerCoverById,
  });
  localSearchPoolRef.current = {
    cafes,
    cravingResults,
    menuByCafeId,
    ownerCoverById,
  };

  useEffect(() => {
    const syncThemeMeta = () => {
      const onLanding = document.documentElement.classList.contains('on-landing');
      document.documentElement.classList.toggle('dark', theme === 'dark');
      document
        .getElementById('theme-color-meta')
        ?.setAttribute(
          'content',
          onLanding ? '#F3E9DA' : theme === 'dark' ? '#1E1510' : '#F2E9DB',
        );
    };
    syncThemeMeta();
    saveTheme(theme);
    const onEntered = () => {
      syncThemeMeta();
      window.requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    };
    window.addEventListener('cafe-finder-entered', onEntered);
    return () => window.removeEventListener('cafe-finder-entered', onEntered);
  }, [theme]);

  useEffect(() => {
    if (!authReady || !user) {
      setFavourites([]);
      setFavouritesError('');
      return;
    }
    const cachedFavs = loadCachedUserFavourites(user.uid);
    if (cachedFavs.length > 0) {
      setFavourites(cachedFavs);
    }
    const unsubscribe = subscribeUserFavourites(
      user.uid,
      (docs) => {
        setFavourites(docs);
        setFavouritesError('');
      },
      (err) => {
        if ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineFirestoreError(err)) {
          return;
        }
        setFavouritesError(
          isQuotaExceededError(err)
            ? 'Cloud saves reached today’s quota. Your saved cafes are safe and will sync again soon.'
            : 'Could not load your synced favourites right now. Please check your connection and try again.',
        );
      },
    );
    return unsubscribe;
  }, [authReady, user?.uid]);

  useEffect(() => {
    if (!authReady) return;
    if (!user) {
      setFoodPrefs(loadGuestFoodPreferences());
      return;
    }
    const cachedUserPrefs = loadCachedUserFoodPreferences(user.uid);
    if (cachedUserPrefs) {
      setFoodPrefs(cachedUserPrefs);
    }
    let cancelled = false;
    void loadUserFoodPreferences(user.uid)
      .then(({prefs, existsInCloud}) => {
        if (cancelled) return;
        if (existsInCloud) {
          setFoodPrefs(prefs);
        }
      })
      .catch(() => {
        // Keep current cached foodPrefs gracefully if offline or quota reached
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, user?.uid]);

  useEffect(() => {
    const onQuotaExceeded = () => {
      setQuotaWarning(true);
      setMapQuotaFallback(true);
    };
    const onMapIdUnavailable = () => {
      setMapIdUnavailable(true);
    };
    const onMapsLoadError = () => {
      setMapsLoadError(true);
    };
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    window.addEventListener('gmp-mapid-unavailable', onMapIdUnavailable);
    window.addEventListener('gmp-load-error', onMapsLoadError);
    return () => {
      window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
      window.removeEventListener('gmp-mapid-unavailable', onMapIdUnavailable);
      window.removeEventListener('gmp-load-error', onMapsLoadError);
    };
  }, []);

  const applyCachedSnapshot = useCallback((): LiveCafe[] | null => {
    const offlineNow = typeof navigator !== 'undefined' && !navigator.onLine;
    const snap = loadCachedCafeSnapshot({allowStale: offlineNow});
    if (!snap || snap.cafes.length === 0) return null;
    const restored = snapshotToLiveCafes(snap);
    setCafes(restored);
    setSearchArea((prev) => prev ?? snap.area);
    setHasSearched(true);
    setUsingCachedCafes(true);
    setCacheSavedAt(snap.savedAt);
    setSearchError('');
    return restored;
  }, []);

  // Automatically surface cached cafes when offline or under quota with no live results loaded yet
  useEffect(() => {
    if ((isOffline || quotaWarning) && !hasSearched && !searching && cafes.length === 0) {
      applyCachedSnapshot();
    }
  }, [isOffline, quotaWarning, hasSearched, searching, cafes.length, applyCachedSnapshot]);

  // Keep offline snapshot fresh after photos, ratings, hours, and reviews finish loading
  useEffect(() => {
    if (isOffline || usingCachedCafes || !hasSearched || !searchArea || cafes.length === 0) {
      return;
    }
    const timer = window.setTimeout(() => {
      saveCachedCafeSnapshot(searchArea, cafes);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [isOffline, usingCachedCafes, hasSearched, searchArea, cafes]);

  // Global keyboard shortcuts: / or Ctrl/Cmd+K focuses search; Escape closes overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditable =
        target !== null &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const isCmdOrCtrlK = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';
      const isSlash = e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditable;

      if (isCmdOrCtrlK || isSlash) {
        e.preventDefault();
        setView('explore');
        setManualAreaOpen(true);
        window.requestAnimationFrame(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        });
        return;
      }

      if (e.key === 'Escape') {
        if (signInPromptOpen) {
          setSignInPromptOpen(false);
        } else if (spinCupContext !== null) {
          setSpinCupContext(null);
        } else if (tasteQuizOpen) {
          setTasteQuizOpen(false);
        } else if (detailCafeId !== null) {
          setDetailCafeId(null);
        } else if (infoWindowCafeId !== null) {
          setInfoWindowCafeId(null);
        } else if (showMobileFilters) {
          setShowMobileFilters(false);
        } else if (manualAreaOpen) {
          setManualAreaOpen(false);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    signInPromptOpen,
    spinCupContext,
    tasteQuizOpen,
    detailCafeId,
    infoWindowCafeId,
    showMobileFilters,
    manualAreaOpen,
  ]);

  const favouritesById = useMemo(() => {
    const lookup: Record<string, FavouriteRecord> = {};
    for (const fav of favourites) {
      lookup[fav.placeId] = fav;
    }
    return lookup;
  }, [favourites]);

  const runNearbySearch = useCallback(
    async (area: SearchArea, radiusKm: RadiusKm) => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = applyCachedSnapshot();
        if (cached) return cached;
        setHasSearched(true);
        setSearchError('You appear to be offline and no cached cafes are saved yet.');
        return [];
      }

      if (!placesLib) {
        const cached = quotaWarning ? applyCachedSnapshot() : null;
        if (cached) return cached;
        setSearchError('Google Maps Places library is still loading. Please try again in a moment.');
        return [];
      }
      setSearching(true);
      setSearchError('');
      setHasSearched(true);
      setSelectedCafeId(null);
      setActiveRouteCafeId(null);
      try {
        const results = await searchNearbyCafes(placesLib, {lat: area.lat, lng: area.lng}, radiusKm);
        setCafes(results);
        setUsingCachedCafes(false);
        setCacheSavedAt(null);
        if (results.length > 0) {
          saveCachedCafeSnapshot(area, results);
          void hydrateMissingCafePhotos(placesLib, results, {
            concurrency: 3,
            onItemUpdated: (updated) => {
              setCafes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            },
          });
          void fetchOwnerCoversForPlaces(results.map((c) => c.id))
            .then((profiles) => {
              const map: Record<string, string> = {};
              for (const [id, prof] of Object.entries(profiles)) {
                if (prof.coverPhotoUrl) map[id] = prof.coverPhotoUrl;
              }
              if (Object.keys(map).length > 0) {
                saveCachedOwnerCovers(map);
                setOwnerCoverById((prev) => ({...prev, ...map}));
                preloadImageUrls(Object.values(map), 2);
              }
            })
            .catch(() => {
              // Ignore owner cover fetch errors so Places results stay usable
            });
          void fetchCafeIntelBatch(results.map((c) => c.id))
            .then((intelMap) => {
              if (Object.keys(intelMap).length === 0) return;
              setCafes((prev) =>
                prev.map((c) => {
                  const intel = intelMap[c.id];
                  if (!intel) return c;
                  const nextWeekdays =
                    c.weekdayDescriptions.length > 0 ? c.weekdayDescriptions : intel.weekdayDescriptions;
                  const liveOpen =
                    nextWeekdays.length > 0 ? computeIsOpenNowFromWeekdays(nextWeekdays) : null;
                  return {
                    ...c,
                    weekdayDescriptions: nextWeekdays,
                    isOpenNow: c.isOpenNow ?? liveOpen,
                    rating: c.rating ?? intel.rating,
                    userRatingCount: Math.max(c.userRatingCount ?? 0, intel.userRatingCount),
                    reviews:
                      c.reviews && c.reviews.length > 0 ? c.reviews : intel.reviews,
                  };
                }),
              );
            })
            .catch(() => {
              // Optional Supabase intel cache should never block search results
            });
        }
        return results;
      } catch (err) {
        const cached = applyCachedSnapshot();
        if (cached) {
          return cached;
        }
        setUsingCachedCafes(false);
        setSearchError(err instanceof Error ? err.message : 'Unable to search cafes right now.');
        setCafes([]);
        return [];
      } finally {
        setSearching(false);
      }
    },
    [placesLib, quotaWarning, applyCachedSnapshot],
  );

  const persistFoodPrefs = useCallback(
    (next: UserFoodPreferences) => {
      setFoodPrefs(next);
      saveGuestFoodPreferences(next);
      if (!user) return;
      saveCachedUserFoodPreferences(user.uid, next);
      if (!emailVerified) return;

      setSavingFoodPrefs(true);
      void saveUserFoodPreferences(user, next)
        .catch(() => {
          // Offline persistence queues Firestore writes automatically; local cache stays current
        })
        .finally(() => {
          setSavingFoodPrefs(false);
        });
    },
    [user, emailVerified],
  );

  const runCravingSearch = useCallback(
    async (
      craving: string,
      dietaryTags: string[],
      areaOverride?: SearchArea,
      radiusOverride?: 1 | 3 | 5,
      signal?: AbortSignal,
    ) => {
      const cleanCraving = craving.trim().slice(0, 50);
      if (!cleanCraving || signal?.aborted) return;

      const targetArea = areaOverride ?? searchArea;
      const targetRadius = radiusOverride ?? filters.radiusKm;

      setIsCravingMode(true);
      setShowTopMatches(false);
      setSelectedCafeId(null);
      setActiveRouteCafeId(null);

      if (!targetArea) {
        pendingCravingRef.current = {craving: cleanCraving, dietaryTags};
        setCravingResults([]);
        setCravingRefreshing(false);
        setCravingSearchError(
          `Allow location or type an area above to discover ${cleanCraving} nearby.`,
        );
        return;
      }

      const enrichMatchedResults = (targetList: LiveCafe[]) => {
        if (targetList.length === 0 || signal?.aborted) return;

        const ids = targetList.map((c) => c.id);
        void fetchOwnerCoversForPlaces(ids, signal)
          .then((profiles) => {
            if (signal?.aborted) return;
            const map: Record<string, string> = {};
            for (const [id, prof] of Object.entries(profiles)) {
              if (prof.coverPhotoUrl) map[id] = prof.coverPhotoUrl;
            }
            if (Object.keys(map).length > 0) {
              saveCachedOwnerCovers(map);
              setOwnerCoverById((prev) => ({...prev, ...map}));
              preloadImageUrls(Object.values(map), 2);
            }
          })
          .catch(() => {
            // Ignore optional owner cover errors
          });

        void fetchPriceLogsForPlaces(ids, signal)
          .then((logs) => {
            if (signal?.aborted) return;
            setPriceLogsByPlace((prev) => ({...prev, ...logs}));
          })
          .catch(() => {
            // Ignore optional community price log errors
          });

        void fetchCafeIntelBatch(ids)
          .then((intelMap) => {
            if (signal?.aborted || Object.keys(intelMap).length === 0) return;
            const applyIntel = (list: LiveCafe[]) =>
              list.map((c) => {
                const intel = intelMap[c.id];
                if (!intel) return c;
                const nextWeekdays =
                  c.weekdayDescriptions.length > 0 ? c.weekdayDescriptions : intel.weekdayDescriptions;
                const liveOpen =
                  nextWeekdays.length > 0 ? computeIsOpenNowFromWeekdays(nextWeekdays) : null;
                return {
                  ...c,
                  weekdayDescriptions: nextWeekdays,
                  isOpenNow: c.isOpenNow ?? liveOpen,
                  rating: c.rating ?? intel.rating,
                  userRatingCount: Math.max(c.userRatingCount ?? 0, intel.userRatingCount),
                  reviews:
                    c.reviews && c.reviews.length > 0 ? c.reviews : intel.reviews,
                };
              });
            setCravingResults((prev) => applyIntel(prev));
            setCafes((prev) => applyIntel(prev));
          })
          .catch(() => {
            // Ignore optional cached cafe intel errors
          });

        if (placesLib) {
          void hydrateMissingCafePhotos(placesLib, targetList, {
            concurrency: 3,
            signal,
            onItemUpdated: (updated) => {
              if (signal?.aborted) return;
              setCravingResults((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
              setCafes((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
            },
          });
          void fetchCafeDetailsBatch(placesLib, targetList.slice(0, 4), {
            concurrency: 4,
            signal,
            onItemEnriched: (enriched) => {
              if (signal?.aborted) return;
              setCravingResults((prev) => prev.map((c) => (c.id === enriched.id ? enriched : c)));
              setCafes((prev) => prev.map((c) => (c.id === enriched.id ? enriched : c)));
            },
          });
        }
      };

      const exactCached = getCachedCravingResults(
        cleanCraving,
        dietaryTags,
        targetArea,
        targetRadius,
      );
      if (exactCached) {
        pendingCravingRef.current = null;
        setCravingResults(exactCached);
        setCravingSearching(false);
        setCravingRefreshing(false);
        setCravingSearchError('');
        enrichMatchedResults(exactCached);
        return;
      }

      const poolSnapshot = localSearchPoolRef.current;
      const localMatches = filterCafesLocallyByPreference(
        [...poolSnapshot.cafes, ...poolSnapshot.cravingResults, ...getAllCachedSessionCafes()],
        cleanCraving,
        dietaryTags,
        poolSnapshot.menuByCafeId,
      );

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setCravingSearching(false);
        setCravingRefreshing(false);
        if (localMatches.length > 0) {
          setCravingResults(localMatches);
          setCravingSearchError('');
        } else {
          setCravingResults([]);
          setCravingSearchError('You appear to be offline. Reconnect to search for live dishes.');
        }
        return;
      }

      if (!placesLib) {
        setCravingSearching(false);
        setCravingRefreshing(false);
        if (localMatches.length > 0) {
          setCravingResults(localMatches);
          setCravingSearchError('');
        } else {
          setCravingSearchError(
            'Google Maps Places library is still loading. Please try again in a moment.',
          );
        }
        return;
      }

      pendingCravingRef.current = null;
      setCravingSearchError('');
      if (localMatches.length > 0) {
        setCravingResults(localMatches);
        setCravingSearching(false);
        setCravingRefreshing(true);
      } else {
        setCravingSearching(true);
        setCravingRefreshing(false);
      }

      try {
        const results = await searchCafesByCraving(
          placesLib,
          cleanCraving,
          dietaryTags,
          targetArea,
          targetRadius,
          signal,
        );
        if (signal?.aborted) return;

        if (results.length > 0) {
          setCravingResults(results);
          enrichMatchedResults(results);
        } else if (localMatches.length > 0) {
          setCravingResults(localMatches);
          enrichMatchedResults(localMatches);
        } else {
          setCravingResults([]);
        }
      } catch (err) {
        if (isAbortError(err) || signal?.aborted) return;
        if (localMatches.length > 0) {
          setCravingResults(localMatches);
          setCravingSearchError('');
        } else {
          setCravingResults([]);
          setCravingSearchError(
            err instanceof Error ? err.message : 'Unable to search for that dish right now.',
          );
        }
      } finally {
        if (!signal?.aborted) {
          setCravingSearching(false);
          setCravingRefreshing(false);
        }
      }
    },
    [searchArea, filters.radiusKm, placesLib],
  );

  const cancelPendingCravingSearch = useCallback(() => {
    if (preferenceDebounceTimerRef.current !== null) {
      window.clearTimeout(preferenceDebounceTimerRef.current);
      preferenceDebounceTimerRef.current = null;
    }
    if (cravingAbortRef.current) {
      cravingAbortRef.current.abort();
      cravingAbortRef.current = null;
    }
    setCravingRefreshing(false);
    setCravingSearching(false);
  }, []);

  const scheduleCravingPreferenceSearch = useCallback(
    (craving: string, dietaryTags: string[]) => {
      const cleanCraving = craving.trim().slice(0, 50);
      if (!cleanCraving) return;

      if (preferenceDebounceTimerRef.current !== null) {
        window.clearTimeout(preferenceDebounceTimerRef.current);
        preferenceDebounceTimerRef.current = null;
      }
      if (cravingAbortRef.current) {
        cravingAbortRef.current.abort();
        cravingAbortRef.current = null;
      }

      setIsCravingMode(true);
      setShowTopMatches(false);
      setSelectedCafeId(null);
      setActiveRouteCafeId(null);
      setCravingSearchError('');

      if (searchArea) {
        const cached = getCachedCravingResults(
          cleanCraving,
          dietaryTags,
          searchArea,
          filters.radiusKm,
        );
        if (cached) {
          setCravingResults(cached);
          setCravingSearching(false);
          setCravingRefreshing(false);
          void runCravingSearch(cleanCraving, dietaryTags);
          return;
        }

        const poolSnapshot = localSearchPoolRef.current;
        const localMatches = filterCafesLocallyByPreference(
          [...poolSnapshot.cafes, ...poolSnapshot.cravingResults, ...getAllCachedSessionCafes()],
          cleanCraving,
          dietaryTags,
          poolSnapshot.menuByCafeId,
        );
        if (localMatches.length > 0) {
          setCravingResults(localMatches);
          setCravingSearching(false);
          setCravingRefreshing(true);
          preloadImageUrls(
            localMatches
              .slice(0, 6)
              .map((c) => poolSnapshot.ownerCoverById[c.id])
              .filter(Boolean),
            6,
          );
        } else {
          setCravingSearching(true);
        }
      }

      preferenceDebounceTimerRef.current = window.setTimeout(() => {
        preferenceDebounceTimerRef.current = null;
        const controller = new AbortController();
        cravingAbortRef.current = controller;
        void runCravingSearch(
          cleanCraving,
          dietaryTags,
          undefined,
          undefined,
          controller.signal,
        );
      }, 180);
    },
    [searchArea, filters.radiusKm, runCravingSearch],
  );

  const startupLocationRequestedRef = useRef(false);
  const locateAttemptIdRef = useRef(0);
  const pendingGpsSearchAreaRef = useRef<SearchArea | null>(null);
  const triggerGpsSearchRef = useRef<(area: SearchArea) => void>(() => {});

  useEffect(() => {
    triggerGpsSearchRef.current = (area: SearchArea) => {
      setShowTopMatches(false);
      if (isCravingMode && foodPrefs.activeCraving) {
        void runCravingSearch(foodPrefs.activeCraving, foodPrefs.dietaryTags, area);
      } else {
        void runNearbySearch(area, filters.radiusKm);
      }
    };
  }, [isCravingMode, foodPrefs.activeCraving, foodPrefs.dietaryTags, filters.radiusKm, runCravingSearch, runNearbySearch]);

  useEffect(() => {
    if (placesLib && pendingGpsSearchAreaRef.current) {
      const pendingArea = pendingGpsSearchAreaRef.current;
      pendingGpsSearchAreaRef.current = null;
      triggerGpsSearchRef.current(pendingArea);
    }
  }, [placesLib]);

  const reconnectContextRef = useRef({
    user,
    placesLib,
    mapsLoadError,
    searchArea,
    usingCachedCafes,
    searchError,
    cravingSearchError,
    isCravingMode,
    activeCraving: foodPrefs.activeCraving,
    dietaryTags: foodPrefs.dietaryTags,
    radiusKm: filters.radiusKm,
    runNearbySearch,
    runCravingSearch,
  });

  useEffect(() => {
    reconnectContextRef.current = {
      user,
      placesLib,
      mapsLoadError,
      searchArea,
      usingCachedCafes,
      searchError,
      cravingSearchError,
      isCravingMode,
      activeCraving: foodPrefs.activeCraving,
      dietaryTags: foodPrefs.dietaryTags,
      radiusKm: filters.radiusKm,
      runNearbySearch,
      runCravingSearch,
    };
  }, [
    user,
    placesLib,
    mapsLoadError,
    searchArea,
    usingCachedCafes,
    searchError,
    cravingSearchError,
    isCravingMode,
    foodPrefs.activeCraving,
    foodPrefs.dietaryTags,
    filters.radiusKm,
    runNearbySearch,
    runCravingSearch,
  ]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOffline(false);
      setMapsLoadError(false);
      (window as Window & {__gmpMapIdUnavailable?: boolean}).__gmpMapIdUnavailable = false;
      setMapIdUnavailable(false);
      const ctx = reconnectContextRef.current;
      if (ctx.mapsLoadError || !ctx.placesLib) {
        window.dispatchEvent(new CustomEvent('gmp-retry-maps'));
      }
      if (ctx.user) {
        void loadUserFoodPreferences(ctx.user.uid)
          .then(({prefs, existsInCloud}) => {
            if (existsInCloud) {
              setFoodPrefs(prefs);
            }
          })
          .catch(() => {
            // Keep local cached prefs if refresh fails
          });
      }
      if (ctx.searchArea && (ctx.usingCachedCafes || ctx.searchError || ctx.cravingSearchError)) {
        if (ctx.isCravingMode && ctx.activeCraving) {
          void ctx.runCravingSearch(
            ctx.activeCraving,
            ctx.dietaryTags,
            ctx.searchArea,
            ctx.radiusKm,
          );
        } else {
          void ctx.runNearbySearch(ctx.searchArea, ctx.radiusKm);
        }
      }
    };
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    for (const [id, st] of Object.entries(loadCachedMenusRecord())) {
      if (st.status === 'loaded') {
        fetchedMenuIdsRef.current[id] = true;
      }
    }
    return () => {
      if (shareToastTimerRef.current !== null) {
        window.clearTimeout(shareToastTimerRef.current);
      }
      if (preferenceDebounceTimerRef.current !== null) {
        window.clearTimeout(preferenceDebounceTimerRef.current);
      }
      if (cravingAbortRef.current) {
        cravingAbortRef.current.abort();
      }
    };
  }, []);

  useEffect(() => {
    if (!activeRouteCafeId || routeScrollTick === 0) return;
    routeCardRef.current?.scrollIntoView({behavior: 'smooth', block: 'start'});
  }, [activeRouteCafeId, routeScrollTick]);

  // Request browser geolocation (auto-searches nearby cafes when triggered by user click)
  const requestBrowserLocation = useCallback(
    (userInitiated = false) => {
      const attemptId = ++locateAttemptIdRef.current;

      if (typeof navigator === 'undefined' || !navigator.geolocation) {
        setLocationStatus('denied');
        if (userInitiated) {
          setManualAreaOpen(true);
          window.requestAnimationFrame(() => searchInputRef.current?.focus());
        }
        setLocationMessage('Your browser does not support location. Type an area or city below.');
        return;
      }

      setLocationStatus('locating');
      setLocationMessage('');
      if (userInitiated) {
        setGeocodeError('');
        setSearchError('');
      }

      const handleSuccess = (position: GeolocationPosition) => {
        if (locateAttemptIdRef.current !== attemptId) return;
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const nextArea: SearchArea = {
          lat,
          lng,
          label: 'Your current location',
          source: 'gps',
        };
        setLocationStatus('granted');
        setLocationMessage('');
        setGeocodeError('');
        setSearchArea(nextArea);
        if (userInitiated) {
          setAreaInput('');
          setManualAreaOpen(false);
          if (placesLib) {
            pendingGpsSearchAreaRef.current = null;
            triggerGpsSearchRef.current(nextArea);
          } else {
            pendingGpsSearchAreaRef.current = nextArea;
          }
        }

        void reverseGeocodeArea(lat, lng).then((resolvedLabel) => {
          if (!resolvedLabel || locateAttemptIdRef.current !== attemptId) return;
          setSearchArea((prev) =>
            prev &&
            prev.source === 'gps' &&
            Math.abs(prev.lat - lat) < 0.0005 &&
            Math.abs(prev.lng - lng) < 0.0005
              ? {...prev, label: resolvedLabel}
              : prev,
          );
        });
      };

      const handleFinalError = (error: GeolocationPositionError) => {
        if (locateAttemptIdRef.current !== attemptId) return;
        const isDenied = error.code === error.PERMISSION_DENIED;
        setLocationStatus(isDenied ? 'denied' : 'error');
        if (userInitiated) {
          setManualAreaOpen(true);
          window.requestAnimationFrame(() => searchInputRef.current?.focus());
        }
        if (isDenied) {
          setLocationMessage(
            userInitiated
              ? 'Location access is blocked by your browser or preview window. Allow location in site settings, or type your area below.'
              : 'Location access was denied. Type an area or city below to search.',
          );
        } else {
          setLocationMessage(
            'Could not determine your device location right now. Type an area or city below to search.',
          );
        }
      };

      const primaryOptions: PositionOptions = userInitiated
        ? {enableHighAccuracy: true, timeout: 9000, maximumAge: 0}
        : {enableHighAccuracy: false, timeout: 8000, maximumAge: 60000};

      navigator.geolocation.getCurrentPosition(
        handleSuccess,
        (error) => {
          if (locateAttemptIdRef.current !== attemptId) return;
          if (userInitiated && error.code !== error.PERMISSION_DENIED) {
            // Fall back to cached/network geolocation when high-accuracy GPS times out on laptops/desktops
            navigator.geolocation.getCurrentPosition(handleSuccess, handleFinalError, {
              enableHighAccuracy: false,
              timeout: 8000,
              maximumAge: 300000,
            });
            return;
          }
          handleFinalError(error);
        },
        primaryOptions,
      );
    },
    [placesLib],
  );

  useEffect(() => {
    if (startupLocationRequestedRef.current) return;
    startupLocationRequestedRef.current = true;
    requestBrowserLocation(false);
  }, [requestBrowserLocation]);

  // Filter and rank cafes in memory
  const radiusRankedCafes = useMemo(() => {
    if (!searchArea) return [];
    return rankCafes(
      cafes,
      {lat: searchArea.lat, lng: searchArea.lng},
      filters.radiusKm,
      preferences,
      favouritesById,
    ).filter(({distanceKm}) => distanceKm <= filters.radiusKm);
  }, [cafes, searchArea, filters.radiusKm, preferences, favouritesById]);

  const rankedCafes = useMemo(() => {
    const filtered = radiusRankedCafes.filter(({cafe}) => {
      if (filters.openNowOnly && cafe.isOpenNow !== true) return false;
      if (filters.minRating > 0 && cafe.rating !== null && cafe.rating < filters.minRating) {
        return false;
      }

      if (budgetChip === 'all') {
        if (cafe.priceLevel !== null && cafe.priceLevel > filters.maxBudget) {
          return false;
        }
      } else if (budgetChip === 'under_300') {
        if (!matchesUnder300(cafe, favouritesById[cafe.id])) return false;
      } else if (budgetChip === '300_700') {
        if (!matches300To700(cafe)) return false;
      } else if (budgetChip === 'treat_yourself') {
        if (!matchesTreatYourself(cafe)) return false;
      }

      if (quickVibe === 'cozy_aesthetic' && !matchesCozyAesthetic(cafe, favouritesById[cafe.id])) {
        return false;
      }
      if (quickVibe === 'top_rated' && (cafe.rating === null || cafe.rating < 4.3)) {
        return false;
      }
      if (quickVibe === 'quiet_study' && !matchesQuietStudy(cafe, favouritesById[cafe.id])) {
        return false;
      }
      if (!matchesAmbienceFilter(cafe, favouritesById[cafe.id], ambienceFilter)) {
        return false;
      }
      return true;
    });

    if (filters.sortBy === 'rating') {
      return [...filtered].sort((a, b) => (b.cafe.rating ?? -1) - (a.cafe.rating ?? -1));
    }
    if (filters.sortBy === 'distance') {
      return [...filtered].sort((a, b) => a.distanceKm - b.distanceKm);
    }
    return filtered;
  }, [radiusRankedCafes, filters, budgetChip, quickVibe, ambienceFilter, favouritesById]);

  const cravingRankedCafes = useMemo(() => {
    if (!isCravingMode || !searchArea) return [];
    const ranked = rankCafes(
      cravingResults,
      {lat: searchArea.lat, lng: searchArea.lng},
      filters.radiusKm,
      preferences,
      favouritesById,
    ).filter(({cafe}) => {
      if (filters.openNowOnly && cafe.isOpenNow !== true) return false;
      if (filters.minRating > 0 && cafe.rating !== null && cafe.rating < filters.minRating) {
        return false;
      }
      if (budgetChip === 'under_300' && !matchesUnder300(cafe, favouritesById[cafe.id])) {
        return false;
      }
      if (budgetChip === '300_700' && !matches300To700(cafe)) {
        return false;
      }
      if (budgetChip === 'treat_yourself' && !matchesTreatYourself(cafe)) {
        return false;
      }
      return true;
    });

    if (filters.sortBy === 'rating') {
      return [...ranked].sort((a, b) => (b.cafe.rating ?? -1) - (a.cafe.rating ?? -1));
    }
    if (filters.sortBy === 'distance') {
      return [...ranked].sort((a, b) => a.distanceKm - b.distanceKm);
    }
    return ranked;
  }, [
    isCravingMode,
    cravingResults,
    searchArea,
    filters.radiusKm,
    filters.openNowOnly,
    filters.minRating,
    filters.sortBy,
    budgetChip,
    preferences,
    favouritesById,
  ]);

  const bestValuePlaceId = useMemo(
    () =>
      pickBestValuePlaceId(
        cravingRankedCafes.map((item) => item.cafe),
        priceLogsByPlace,
      ),
    [cravingRankedCafes, priceLogsByPlace],
  );

  const allSessionCafes = useMemo(() => {
    const byId = new Map<string, LiveCafe>();
    for (const c of cafes) byId.set(c.id, c);
    for (const c of cravingResults) {
      if (!byId.has(c.id) || c.detailsLoaded) {
        byId.set(c.id, c);
      }
    }
    return Array.from(byId.values());
  }, [cafes, cravingResults]);

  const handleSpinExplore = useCallback(() => {
    const sourceList = isCravingMode ? cravingRankedCafes : rankedCafes;
    if (sourceList.length === 0) return;
    const candidates: SpinCupCandidate[] = sourceList.map((item) => ({
      placeId: item.cafe.id,
      cafe: item.cafe,
      distanceKm: item.distanceKm,
      fav: favouritesById[item.cafe.id],
      ownerCoverUrl: ownerCoverById[item.cafe.id] ?? null,
      menuItems: ownerDataById[item.cafe.id]?.menuItems,
    }));
    setSpinCupContext({
      sourceLabel: isCravingMode && foodPrefs.activeCraving
        ? `${foodPrefs.activeCraving} spots`
        : 'Filtered cafes',
      candidates,
      activeCraving: isCravingMode ? foodPrefs.activeCraving : '',
    });
  }, [
    isCravingMode,
    cravingRankedCafes,
    rankedCafes,
    favouritesById,
    ownerCoverById,
    ownerDataById,
    foodPrefs.activeCraving,
  ]);

  const handleSpinFavourites = useCallback(
    (items: FavouritesSpinCandidate[]) => {
      if (items.length === 0) return;
      const candidates: SpinCupCandidate[] = items.map((item) => ({
        placeId: item.fav.placeId,
        cafe: item.liveCafe,
        fav: item.fav,
        ownerCoverUrl: item.ownerCoverUrl ?? ownerCoverById[item.fav.placeId] ?? null,
        menuItems: ownerDataById[item.fav.placeId]?.menuItems,
      }));
      setSpinCupContext({
        sourceLabel: 'My Favourites',
        candidates,
      });
    },
    [ownerCoverById, ownerDataById],
  );

  // Best-match top 3 (always ordered by score for "Find my cafe")
  const topThreeMatches = useMemo(() => {
    if (!searchArea) return [];
    const ranked = rankCafes(cafes, {lat: searchArea.lat, lng: searchArea.lng}, filters.radiusKm, preferences, favouritesById)
      .filter(({cafe, distanceKm}) => {
        if (distanceKm > filters.radiusKm) return false;
        if (filters.openNowOnly && cafe.isOpenNow !== true) return false;
        return true;
      });
    return ranked.slice(0, 3);
  }, [cafes, searchArea, filters.radiusKm, filters.openNowOnly, preferences, favouritesById]);

  const topMatchIds = useMemo(
    () => (showTopMatches ? topThreeMatches.map((item) => item.cafe.id) : []),
    [showTopMatches, topThreeMatches],
  );

  // Lazy-fetch costly extras only for top 3 candidates when user clicks "Find my cafe"
  const enrichTopThree = useCallback(
    async (candidates: LiveCafe[]) => {
      if (!placesLib || candidates.length === 0) return;
      const needFetch = candidates.filter((c) => !c.extrasLoaded).slice(0, 3);
      if (needFetch.length === 0) return;

      setLoadingTopExtras(true);
      try {
        const updatedList = await Promise.all(
          needFetch.map((cafe) => fetchCafeExtras(placesLib, cafe)),
        );
        const byId: Record<string, LiveCafe> = {};
        for (const item of updatedList) byId[item.id] = item;
        setCafes((prev) => prev.map((c) => byId[c.id] ?? c));
      } finally {
        setLoadingTopExtras(false);
      }
    },
    [placesLib],
  );

  const handleFindMyCafe = useCallback(async () => {
    setView('explore');
    const offlineNow = isOffline || (typeof navigator !== 'undefined' && !navigator.onLine);
    if (!searchArea) {
      if (offlineNow) {
        const cached = applyCachedSnapshot();
        if (cached && cached.length > 0) {
          setShowTopMatches(true);
          return;
        }
      }
      setShowTopMatches(false);
      if (locationStatus !== 'denied') {
        setLocationMessage(
          offlineNow
            ? "You're offline — reconnect to search a new area, or open My Favourites."
            : 'Allow location or type an area below first, then press Find my cafe.',
        );
      }
      return;
    }

    let currentCafes = cafes;
    if (!hasSearched || currentCafes.length === 0) {
      if (offlineNow) {
        const cached = applyCachedSnapshot();
        if (cached) currentCafes = cached;
      } else {
        const fetched = await runNearbySearch(searchArea, filters.radiusKm);
        if (fetched) currentCafes = fetched;
      }
    }

    if (currentCafes.length === 0 && offlineNow) {
      showShareToast('Reconnect to search nearby cafes, or open My Favourites.');
      return;
    }

    setShowTopMatches(true);
    const rankedNow = rankCafes(
      currentCafes,
      {lat: searchArea.lat, lng: searchArea.lng},
      filters.radiusKm,
      preferences,
      favouritesById,
    ).slice(0, 3);

    void enrichTopThree(rankedNow.map((item) => item.cafe));
  }, [
    isOffline,
    searchArea,
    locationStatus,
    cafes,
    hasSearched,
    applyCachedSnapshot,
    runNearbySearch,
    filters.radiusKm,
    preferences,
    favouritesById,
    enrichTopThree,
  ]);

  const handleAreaSearchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isOffline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
      setGeocodeError(
        "You're offline — reconnect to look up a new area, or check your saved spots in My Favourites.",
      );
      return;
    }
    const trimmed = areaInput.trim();
    if (!trimmed) {
      setGeocodeError('Type a neighbourhood, street, or city name.');
      return;
    }
    locateAttemptIdRef.current += 1;
    pendingGpsSearchAreaRef.current = null;
    setLocationMessage('');
    setGeocoding(true);
    setGeocodeError('');
    try {
      const resolved = await geocodeArea(trimmed, placesLib);
      setSearchArea(resolved);
      setLocationStatus('granted');
      setShowTopMatches(false);
      await runNearbySearch(resolved, filters.radiusKm);
    } catch (err) {
      setGeocodeError(err instanceof Error ? err.message : 'Could not find that area.');
    } finally {
      setGeocoding(false);
    }
  };

  useEffect(() => {
    if (searchArea && placesLib && pendingCravingRef.current) {
      const pending = pendingCravingRef.current;
      pendingCravingRef.current = null;
      void runCravingSearch(pending.craving, pending.dietaryTags, searchArea);
    }
  }, [searchArea, placesLib, runCravingSearch]);

  const handleWiderRadius = async (nextKm: RadiusKm) => {
    setFilters((prev) => ({...prev, radiusKm: nextKm}));
    if (searchArea) {
      if (isCravingMode && foodPrefs.activeCraving) {
        await runCravingSearch(foodPrefs.activeCraving, foodPrefs.dietaryTags, searchArea, nextKm);
      } else {
        await runNearbySearch(searchArea, nextKm);
      }
    }
  };

  const seedEstimatedRoutesForCafe = useCallback(
    (cafeId: string) => {
      if (!searchArea) return;
      const target = allSessionCafes.find((c) => c.id === cafeId);
      if (!target) return;

      const cacheKey = `${searchArea.lat.toFixed(5)},${searchArea.lng.toFixed(5)}->${cafeId}`;
      const origin = {lat: searchArea.lat, lng: searchArea.lng};
      setRoutesByKey((prev) => {
        if (prev[cacheKey]) return prev;
        return {
          ...prev,
          [cacheKey]: {
            WALKING: buildEstimatedRoute('WALKING', origin, target.location),
            BICYCLING: buildEstimatedRoute('BICYCLING', origin, target.location),
            DRIVING: buildEstimatedRoute('DRIVING', origin, target.location),
          },
        };
      });
    },
    [searchArea, allSessionCafes],
  );

  const fetchRouteForCafe = useCallback(
    async (cafeId: string, preferredMode: RouteTravelMode) => {
      if (!searchArea) return;
      const target = allSessionCafes.find((c) => c.id === cafeId);
      if (!target) return;

      seedEstimatedRoutesForCafe(cafeId);
      if (!routesLib || quotaWarning) {
        return;
      }

      const cacheKey = `${searchArea.lat.toFixed(5)},${searchArea.lng.toFixed(5)}->${cafeId}`;
      const routeRequestKey = `${cacheKey}:${preferredMode}`;
      if (fetchedRouteKeysRef.current[routeRequestKey]) return;
      fetchedRouteKeysRef.current[routeRequestKey] = true;

      const origin = {lat: searchArea.lat, lng: searchArea.lng};
      // Compute only the active travel mode (1 Routes API call instead of 3)
      // and derive the other two modes from its real road distance.
      const primaryRoute = await computeCafeRoute(routesLib, origin, target.location, preferredMode);
      if (primaryRoute.status !== 'ok' || primaryRoute.isEstimated) {
        return;
      }

      setRoutesByKey((prev) => {
        const existing = prev[cacheKey] ?? {};
        const nextMap: CafeRouteMap = {...existing, [preferredMode]: primaryRoute};
        for (const mode of ALL_TRAVEL_MODES) {
          if (mode !== preferredMode && (!nextMap[mode] || nextMap[mode]?.isEstimated)) {
            nextMap[mode] = buildEstimatedRoute(mode, origin, target.location, primaryRoute);
          }
        }
        return {...prev, [cacheKey]: nextMap};
      });
    },
    [searchArea, routesLib, cafes, quotaWarning, seedEstimatedRoutesForCafe],
  );

  const handleShowRoute = useCallback(
    (cafeId: string, preferredMode?: RouteTravelMode) => {
      const modeToUse = preferredMode ?? activeTravelMode;
      setInfoWindowCafeId(null);
      setSelectedCafeId(cafeId);
      setActiveRouteCafeId(cafeId);
      setRouteScrollTick((tick) => tick + 1);
      if (preferredMode) {
        setActiveTravelMode(preferredMode);
      }
      void fetchRouteForCafe(cafeId, modeToUse);
    },
    [activeTravelMode, fetchRouteForCafe],
  );

  const handleClearRoute = useCallback(() => {
    setActiveRouteCafeId(null);
  }, []);

  const loadCafeMenu = useCallback(async (cafe: LiveCafe, force = false) => {
    if (!force && fetchedMenuIdsRef.current[cafe.id]) return;
    fetchedMenuIdsRef.current[cafe.id] = true;

    setMenuByCafeId((prev) => ({
      ...prev,
      [cafe.id]: {
        status: 'loading',
        found: false,
        currency: '',
        summary: '',
        items: [],
        sources: [],
      },
    }));

    const result = await fetchCafeWebMenu(cafe, {force});
    if (result.status === 'error') {
      delete fetchedMenuIdsRef.current[cafe.id];
    }
    setMenuByCafeId((prev) => ({...prev, [cafe.id]: result}));
  }, []);

  const handleRetryMenu = useCallback(
    (cafeId: string) => {
      const target = allSessionCafes.find((c) => c.id === cafeId);
      if (target) {
        void loadCafeMenu(target, true);
      }
    },
    [allSessionCafes, loadCafeMenu],
  );

  const handleOwnerDataUpdated = useCallback((placeId: string, next: CafeOwnerData) => {
    setOwnerDataById((prev) => ({...prev, [placeId]: next}));
    setOwnerCoverById((prev) => {
      const updated = {...prev};
      if (next.profile?.coverPhotoUrl) {
        updated[placeId] = next.profile.coverPhotoUrl;
      } else {
        delete updated[placeId];
      }
      return updated;
    });
  }, []);

  const loadOwnerDetails = useCallback(async (cafeId: string) => {
    setOwnerDataById((prev) => ({
      ...prev,
      [cafeId]: {
        status: 'loading',
        profile: prev[cafeId]?.profile ?? null,
        photos: prev[cafeId]?.photos ?? [],
        menuItems: prev[cafeId]?.menuItems ?? [],
      },
    }));
    const data = await fetchCafeOwnerData(cafeId);
    setOwnerDataById((prev) => ({...prev, [cafeId]: data}));
    if (data.profile?.coverPhotoUrl) {
      setOwnerCoverById((prev) => ({...prev, [cafeId]: data.profile!.coverPhotoUrl}));
    }
  }, []);

  const handleRetryDetails = useCallback(
    async (cafeId: string) => {
      const target = allSessionCafes.find((c) => c.id === cafeId);
      if (!target || !placesLib) return;
      const reqId = ++detailRequestIdRef.current;
      setLoadingDetailExtras(true);
      try {
        const refreshed = await fetchCafeFullDetails(placesLib, {
          ...target,
          detailsLoaded: false,
          detailsError: '',
        });
        if (reqId !== detailRequestIdRef.current) return;
        setCafes((prev) => prev.map((c) => (c.id === refreshed.id ? refreshed : c)));
        setCravingResults((prev) => prev.map((c) => (c.id === refreshed.id ? refreshed : c)));
      } finally {
        if (reqId === detailRequestIdRef.current) {
          setLoadingDetailExtras(false);
        }
      }
    },
    [allSessionCafes, placesLib],
  );

  const handleOpenDetails = useCallback(
    async (cafeId: string) => {
      const reqId = ++detailRequestIdRef.current;
      requestManualPhotoLoad(cafeId);
      setDetailCafeId(cafeId);
      setSelectedCafeId(cafeId);
      setInfoWindowCafeId(null);
      seedEstimatedRoutesForCafe(cafeId);
      void loadOwnerDetails(cafeId);

      // Hydrate from 7-day localStorage / Firestore cache only — never auto-call live search quota
      void resolveCachedCafeMenu(cafeId).then((cachedMenu) => {
        if (cachedMenu && reqId === detailRequestIdRef.current) {
          fetchedMenuIdsRef.current[cafeId] = true;
          setMenuByCafeId((prev) => ({...prev, [cafeId]: cachedMenu}));
        }
      });

      const target = allSessionCafes.find((c) => c.id === cafeId);
      if (!target) {
        setLoadingDetailExtras(false);
        return;
      }

      if ((!target.detailsLoaded || (target.photosList?.length ?? 0) <= 1) && placesLib) {
        setLoadingDetailExtras(true);
        try {
          const enriched = await fetchCafeFullDetails(placesLib, target);
          if (reqId !== detailRequestIdRef.current) return;
          setCafes((prev) => prev.map((c) => (c.id === enriched.id ? enriched : c)));
          setCravingResults((prev) => prev.map((c) => (c.id === enriched.id ? enriched : c)));
        } finally {
          if (reqId === detailRequestIdRef.current) {
            setLoadingDetailExtras(false);
          }
        }
      } else {
        setLoadingDetailExtras(false);
      }
    },
    [allSessionCafes, placesLib, seedEstimatedRoutesForCafe, loadOwnerDetails],
  );

  const handleSelectCardOrPin = (cafeId: string | null) => {
    setSelectedCafeId(cafeId);
    setInfoWindowCafeId(cafeId);
    if (cafeId && cardRefs.current[cafeId]) {
      cardRefs.current[cafeId]?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
    }
  };

  const showShareToast = useCallback((message: string) => {
    setShareToast(message);
    if (shareToastTimerRef.current !== null) {
      window.clearTimeout(shareToastTimerRef.current);
    }
    shareToastTimerRef.current = window.setTimeout(() => {
      setShareToast('');
      shareToastTimerRef.current = null;
    }, 3000);
  }, []);

  const requireVerifiedUser = useCallback(() => {
    if (!user) {
      setSignInPromptOpen(true);
      return null;
    }
    if (!emailVerified) {
      showShareToast('Verify your email first to save favourites to your journal.');
      return null;
    }
    return user;
  }, [user, emailVerified, showShareToast]);

  const handleToggleSave = (placeId: string) => {
    const verifiedUser = requireVerifiedUser();
    if (!verifiedUser) return;

    const existing = favourites.find((f) => f.placeId === placeId);
    if (existing) {
      const previous = favourites;
      const nextList = previous.filter((f) => f.placeId !== placeId);
      setFavourites(nextList);
      saveCachedUserFavourites(verifiedUser.uid, nextList);
      void deleteUserFavouriteDoc(verifiedUser, placeId).catch((err) => {
        if ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineFirestoreError(err)) {
          showShareToast('Removed locally — will sync when back online.');
          return;
        }
        setFavourites(previous);
        saveCachedUserFavourites(verifiedUser.uid, previous);
        showShareToast(
          isQuotaExceededError(err)
            ? 'Cloud save quota reached for today.'
            : 'Could not remove favourite right now.',
        );
      });
      return;
    }

    const created: FavouriteRecord = {
      placeId,
      note: '',
      tags: [],
      ambienceTags: [],
      noise: '' as NoiseLevel,
      visitStatus: '',
      personalRating: null,
      visitedDate: '',
      visitMemory: '',
      collections: [],
      mustTryItems: [],
      topRank: null,
      savedOn: todayIsoDate(),
    };
    const previous = favourites;
    const nextList = [created, ...previous];
    setFavourites(nextList);
    saveCachedUserFavourites(verifiedUser.uid, nextList);
    void saveUserFavouriteDoc(verifiedUser, created, false).catch((err) => {
      if ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineFirestoreError(err)) {
        showShareToast('Saved locally — will sync when back online.');
        return;
      }
      setFavourites(previous);
      saveCachedUserFavourites(verifiedUser.uid, previous);
      showShareToast(
        isQuotaExceededError(err)
          ? 'Cloud save quota reached for today.'
          : 'Could not save favourite right now.',
      );
    });
  };

  const handleSaveFavouriteNotes = (
    placeId: string,
    draft: {
      note: string;
      tags: PersonalTag[];
      ambienceTags?: AmbienceGroupTag[];
      noise: NoiseLevel;
      visited?: boolean;
      visitStatus?: '' | 'want_to_go' | 'visited';
      orderedDish?: string;
      cupRating?: number | null;
      personalRating?: number | null;
      visitDate?: string;
      visitedDate?: string;
      visitMemory?: string;
      collections?: string[];
      mustTryItems?: string[];
    },
  ) => {
    const verifiedUser = requireVerifiedUser();
    if (!verifiedUser) return;

    const existing = favourites.find((f) => f.placeId === placeId);
    const nextVisitStatus =
      draft.visitStatus !== undefined
        ? draft.visitStatus
        : draft.visited !== undefined
          ? (draft.visited ? 'visited' : 'want_to_go')
          : (existing?.visitStatus ?? '');
    const nextVisited =
      draft.visited !== undefined
        ? draft.visited
        : nextVisitStatus === 'visited' || Boolean(existing?.visited);
    const nextCupRating =
      draft.cupRating !== undefined
        ? draft.cupRating
        : draft.personalRating !== undefined
          ? draft.personalRating
          : (existing?.cupRating ?? existing?.personalRating ?? null);
    const nextVisitDate =
      draft.visitDate !== undefined
        ? draft.visitDate
        : draft.visitedDate !== undefined
          ? draft.visitedDate
          : (existing?.visitDate || existing?.visitedDate || '');

    const updatedRecord: FavouriteRecord = existing
      ? {
          ...existing,
          note: draft.note,
          tags: draft.tags,
          ambienceTags:
            draft.ambienceTags !== undefined ? draft.ambienceTags : (existing.ambienceTags ?? []),
          noise: draft.noise,
          visited: nextVisited,
          visitStatus: nextVisited ? 'visited' : nextVisitStatus,
          orderedDish:
            draft.orderedDish !== undefined ? draft.orderedDish : (existing.orderedDish ?? ''),
          cupRating: nextCupRating,
          personalRating: nextCupRating,
          visitDate: nextVisitDate,
          visitedDate: nextVisitDate,
          visitMemory:
            draft.visitMemory !== undefined ? draft.visitMemory : (existing.visitMemory ?? ''),
          collections:
            draft.collections !== undefined ? draft.collections : (existing.collections ?? []),
          mustTryItems:
            draft.mustTryItems !== undefined ? draft.mustTryItems : (existing.mustTryItems ?? []),
        }
      : {
          placeId,
          note: draft.note,
          tags: draft.tags,
          ambienceTags: draft.ambienceTags ?? [],
          noise: draft.noise,
          visited: nextVisited,
          visitStatus: nextVisited ? 'visited' : nextVisitStatus,
          orderedDish: draft.orderedDish ?? '',
          cupRating: nextCupRating,
          personalRating: nextCupRating,
          visitDate: nextVisitDate,
          visitedDate: nextVisitDate,
          visitMemory: draft.visitMemory ?? '',
          collections: draft.collections ?? [],
          mustTryItems: draft.mustTryItems ?? [],
          topRank: null,
          savedOn: todayIsoDate(),
        };

    const nextList = existing
      ? favourites.map((f) => (f.placeId === placeId ? updatedRecord : f))
      : [updatedRecord, ...favourites];
    setFavourites(nextList);
    saveCachedUserFavourites(verifiedUser.uid, nextList);
    void saveUserFavouriteDoc(verifiedUser, updatedRecord, Boolean(existing)).catch((err) => {
      if ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineFirestoreError(err)) {
        showShareToast('Saved offline — will sync automatically when back online.');
        return;
      }
      showShareToast(
        isQuotaExceededError(err)
          ? 'Cloud save quota reached for today.'
          : 'Could not sync your note right now.',
      );
    });
  };

  const handleRemoveFavourite = (placeId: string) => {
    const verifiedUser = requireVerifiedUser();
    if (!verifiedUser) return;

    const previous = favourites;
    const nextList = previous.filter((f) => f.placeId !== placeId);
    setFavourites(nextList);
    saveCachedUserFavourites(verifiedUser.uid, nextList);
    void deleteUserFavouriteDoc(verifiedUser, placeId).catch((err) => {
      if ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineFirestoreError(err)) {
        showShareToast('Removed locally — will sync when back online.');
        return;
      }
      setFavourites(previous);
      saveCachedUserFavourites(verifiedUser.uid, previous);
      showShareToast(
        isQuotaExceededError(err)
          ? 'Cloud save quota reached for today.'
          : 'Could not remove favourite right now.',
      );
    });
  };

  const handleShareSpot = useCallback(
    async (cafe: LiveCafe, fav?: FavouriteRecord) => {
      const summary = formatShareableCafeSummary(cafe, fav);
      const ok = await copyToClipboard(summary);
      if (ok) {
        showShareToast('Copied! Ready to paste in WhatsApp.');
      }
    },
    [showShareToast],
  );

  const handleTogglePinTop3 = useCallback(
    (placeId: string) => {
      const verifiedUser = requireVerifiedUser();
      if (!verifiedUser) return;

      const target = favourites.find((f) => f.placeId === placeId);
      if (!target) return;

      if (target.topRank === 1 || target.topRank === 2 || target.topRank === 3) {
        const nextRecord: FavouriteRecord = {...target, topRank: null};
        const nextList = favourites.map((f) => (f.placeId === placeId ? nextRecord : f));
        setFavourites(nextList);
        saveCachedUserFavourites(verifiedUser.uid, nextList);
        void saveUserFavouriteDoc(verifiedUser, nextRecord, true).catch((err) => {
          if ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineFirestoreError(err)) {
            return;
          }
          showShareToast('Could not update Top 3 right now.');
        });
        return;
      }

      const usedRanks = new Set<1 | 2 | 3>();
      for (const item of favourites) {
        if (item.topRank === 1 || item.topRank === 2 || item.topRank === 3) {
          usedRanks.add(item.topRank);
        }
      }
      const nextSlot = ([1, 2, 3] as const).find((rank) => !usedRanks.has(rank));
      if (!nextSlot) {
        showShareToast('Top 3 podium is full — unpin one first.');
        return;
      }

      const nextRecord: FavouriteRecord = {...target, topRank: nextSlot};
      const nextList = favourites.map((f) => (f.placeId === placeId ? nextRecord : f));
      setFavourites(nextList);
      saveCachedUserFavourites(verifiedUser.uid, nextList);
      showShareToast(`Pinned to #${nextSlot} on your All-Time Top 3.`);
      void saveUserFavouriteDoc(verifiedUser, nextRecord, true).catch((err) => {
        if ((typeof navigator !== 'undefined' && !navigator.onLine) || isOfflineFirestoreError(err)) {
          return;
        }
        showShareToast('Could not update Top 3 right now.');
      });
    },
    [favourites, requireVerifiedUser, showShareToast],
  );

  const handleSavePreferences = (next: UserPreferences) => {
    setPreferences(next);
    savePreferences(next);
    if (next.defaultTravelMode) {
      setActiveTravelMode(next.defaultTravelMode);
    }
    setFilters((prev) => ({
      ...prev,
      maxBudget: next.budget,
      minRating: next.minRating,
      radiusKm: next.maxKm,
    }));
  };

  const detailRanked = useMemo(() => {
    if (!detailCafeId || !searchArea) return null;
    const found = rankCafes(
      allSessionCafes,
      {lat: searchArea.lat, lng: searchArea.lng},
      filters.radiusKm,
      preferences,
      favouritesById,
    ).find((item) => item.cafe.id === detailCafeId);
    return found ?? null;
  }, [detailCafeId, allSessionCafes, searchArea, filters.radiusKm, preferences, favouritesById]);

  const routeCacheKey = (cafeId: string) =>
    searchArea
      ? `${searchArea.lat.toFixed(5)},${searchArea.lng.toFixed(5)}->${cafeId}`
      : '';

  const activeRouteCafe = activeRouteCafeId
    ? allSessionCafes.find((c) => c.id === activeRouteCafeId) ?? null
    : null;
  const activeRouteMap: CafeRouteMap =
    activeRouteCafeId && searchArea
      ? routesByKey[routeCacheKey(activeRouteCafeId)] ?? {}
      : {};
  const activeRouteEstimate = activeRouteMap[activeTravelMode] ?? null;

  const detailRouteMap: CafeRouteMap =
    detailCafeId && searchArea
      ? routesByKey[routeCacheKey(detailCafeId)] ?? {}
      : {};

  const showTypedAreaBox =
    manualAreaOpen ||
    locationStatus === 'denied' ||
    locationStatus === 'error' ||
    searchArea === null ||
    searchArea.source === 'typed';

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-[#2E1E14] dark:text-[#F2E9DB] relative">
      <BotanicalAccents />
      <QuotaBanner visible={quotaWarning} onDismiss={() => setQuotaWarning(false)} />

      {/* Top Navigation Bar */}
      <header className="sticky top-0 z-30 bg-[#FCF8F2]/95 dark:bg-[#1E1510]/95 backdrop-blur-md border-b border-[#E6D9CB] dark:border-[#3D2C22]">
        <div className="max-w-[1100px] mx-auto px-4 sm:px-10 h-16 sm:h-[74px] flex items-center justify-between gap-3 sm:gap-6">
          <button
            type="button"
            onClick={() => setView('explore')}
            className="inline-flex items-center gap-2.5 font-display text-xl sm:text-[27px] font-semibold tracking-tight text-[#2E1E14] dark:text-[#F2E9DB] whitespace-nowrap shrink-0 cursor-pointer group"
          >
            <span>Cafe Finder</span>
            {/* Warm illustrated steaming latte cup & saucer */}
            <svg
              viewBox="0 0 40 34"
              fill="none"
              aria-hidden="true"
              className="w-8 h-7 shrink-0 transition-transform duration-200 group-hover:-translate-y-0.5"
            >
              {/* Steam wisps */}
              <path d="M16 11 C14.5 8, 17 6, 15.5 3" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" opacity="0.55" />
              <path d="M20.5 10 C19 6.5, 22 4.5, 20.5 1.5" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" opacity="0.65" />
              <path d="M25 11 C23.5 8, 26 6, 24.5 3" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" opacity="0.45" />
              {/* Saucer */}
              <ellipse cx="19.5" cy="27.5" rx="14" ry="3.4" className="fill-[#EFE0CC] dark:fill-[#3B2A20] stroke-[#7A563E] dark:stroke-[#C99B78]" strokeWidth="1.15" />
              {/* Handle */}
              <path d="M29 17.5 C34 17.5, 34 23.5, 28.2 24" className="stroke-[#7A563E] dark:stroke-[#C99B78]" strokeWidth="1.5" strokeLinecap="round" />
              {/* Cup body */}
              <path
                d="M10 15.5 H29 C29 22.8, 25.5 26.8, 19.5 26.8 C13.5 26.8, 10 22.8, 10 15.5 Z"
                className="fill-[#F7ECE0] dark:fill-[#2B1E17] stroke-[#7A563E] dark:stroke-[#C99B78]"
                strokeWidth="1.2"
              />
              {/* Coffee surface */}
              <ellipse cx="19.5" cy="15.5" rx="9.5" ry="2.6" className="fill-[#9E6D4E] dark:fill-[#C86D4D] stroke-[#7A563E] dark:stroke-[#C99B78]" strokeWidth="1.05" />
            </svg>
          </button>

          <nav aria-label="Primary navigation" className="flex items-center gap-4 sm:gap-8 text-sm sm:text-[15px] font-medium">
            <button
              type="button"
              onClick={() => setView('explore')}
              className={`whitespace-nowrap shrink-0 pb-1 transition-colors cursor-pointer ${
                view === 'explore'
                  ? 'text-[#2E1E14] dark:text-[#F2E9DB] border-b-2 border-[#A85538] dark:border-[#C86D4D]'
                  : 'text-[#6B5444] dark:text-[#C8B6A4] hover:text-[#2E1E14] dark:hover:text-[#F2E9DB]'
              }`}
            >
              Explore
            </button>
            <button
              type="button"
              onClick={() => setView('preferences')}
              className={`whitespace-nowrap shrink-0 pb-1 transition-colors cursor-pointer ${
                view === 'preferences'
                  ? 'text-[#2E1E14] dark:text-[#F2E9DB] border-b-2 border-[#A85538] dark:border-[#C86D4D]'
                  : 'text-[#6B5444] dark:text-[#C8B6A4] hover:text-[#2E1E14] dark:hover:text-[#F2E9DB]'
              }`}
            >
              Preferences
            </button>
            <button
              type="button"
              onClick={() => setView('favourites')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 pb-1 transition-colors cursor-pointer ${
                view === 'favourites'
                  ? 'text-[#2E1E14] dark:text-[#F2E9DB] border-b-2 border-[#A85538] dark:border-[#C86D4D]'
                  : 'text-[#6B5444] dark:text-[#C8B6A4] hover:text-[#2E1E14] dark:hover:text-[#F2E9DB]'
              }`}
            >
              <span>
                <span className="hidden sm:inline">My </span>Favourites
              </span>
              {favourites.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#EFE3D1] dark:bg-[#3A2920] text-[10px] font-semibold tabular-nums text-[#3B2A20] dark:text-[#F2E9DB]">
                  {favourites.length}
                </span>
              )}
            </button>
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden sm:flex items-center">
              <PWAInstallButton />
            </div>

            <button
              type="button"
              onClick={toggleLofiAudio}
              aria-pressed={isLofiPlaying}
              aria-label={isLofiPlaying ? 'Mute soft cozy cafe tune' : 'Play soft cozy cafe tune'}
              title={isLofiPlaying ? 'Soft cozy tune: On (click to mute)' : 'Soft cozy tune: Off'}
              className={`w-10 h-10 rounded-full border flex items-center justify-center transition-colors cursor-pointer shrink-0 ${
                isLofiPlaying
                  ? 'border-[#A85538] bg-[#FDF1EB] text-[#A85538] dark:border-[#C86D4D] dark:bg-[#3A2218] dark:text-[#E08A68]'
                  : 'border-[#DFD3C3] dark:border-[#4A372B] bg-[#F6EFE3] dark:bg-[#2B1E17] text-[#6B5444] dark:text-[#C8B6A4] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
              }`}
            >
              <Music className="w-4 h-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
              aria-label={theme === 'dark' ? 'Switch to Parchment light mode' : 'Switch to Espresso dark mode'}
              title={theme === 'dark' ? 'Parchment Mode' : 'Espresso Mode'}
              className="w-10 h-10 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#F6EFE3] dark:bg-[#2B1E17] text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] flex items-center justify-center transition-colors cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4 text-[#E6B88A]" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-[#6B5444]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={handleFindMyCafe}
              disabled={searching}
              className="hidden sm:inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[42px] rounded-[10px] bg-[#A85538] dark:bg-[#C86D4D] text-white text-sm font-medium hover:bg-[#8F442B] dark:hover:bg-[#B25C3E] hover:-translate-y-0.5 hover:shadow-[0_6px_18px_rgba(168,85,56,0.38)] disabled:opacity-60 disabled:hover:translate-y-0 transition-all duration-150 whitespace-nowrap shrink-0 cursor-pointer shadow-[0_4px_14px_rgba(168,85,56,0.32)]"
            >
              {searching ? (
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-4 h-4" aria-hidden="true" />
              )}
              Find my cafe
            </button>

            {user ? (
              <button
                type="button"
                onClick={() => {
                  void signOut().then(() => {
                    setView('explore');
                    openLandingLogin(true);
                  });
                }}
                title={`Signed in as ${user.email ?? 'account'} — click to log out`}
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#F6EFE3] dark:bg-[#2B1E17] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                <span className="hidden md:inline">Log out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openLandingLogin(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#F6EFE3] dark:bg-[#2B1E17] text-xs font-semibold text-[#A85538] dark:text-[#E08A68] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {user && !emailVerified && (
        <div
          role="status"
          className="relative z-20 border-b border-[#D4B59E] dark:border-[#6E4D3B] bg-[#FAF0E3] dark:bg-[#2F2118] px-4 sm:px-10 py-2.5"
        >
          <div className="max-w-[1100px] mx-auto flex flex-wrap items-center justify-between gap-2 text-xs text-[#332118] dark:text-[#F2E9DB]">
            <p className="inline-flex items-center gap-2 font-medium">
              <MailCheck className="w-4 h-4 text-[#A85538] dark:text-[#E08E6D] shrink-0" aria-hidden="true" />
              <span>
                Verify <strong>{user.email}</strong> via the link in your inbox to save favourites.
              </span>
            </p>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={verifyingBusy}
                onClick={async () => {
                  setVerifyingBusy(true);
                  const sent = await resendVerificationEmail();
                  setVerifyingBusy(false);
                  showShareToast(
                    sent
                      ? 'Verification email sent! Check your inbox.'
                      : 'Please wait a moment before resending.',
                  );
                }}
                className="px-3 py-1 rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#221812] font-medium hover:border-[#A85538] transition-colors cursor-pointer"
              >
                Resend link
              </button>
              <button
                type="button"
                disabled={verifyingBusy}
                onClick={async () => {
                  setVerifyingBusy(true);
                  const ok = await refreshVerificationStatus();
                  setVerifyingBusy(false);
                  showShareToast(
                    ok
                      ? 'Email verified! You can now save favourites.'
                      : 'Still waiting for verification — open the link in your email first.',
                  );
                }}
                className="px-3 py-1 rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] font-semibold hover:bg-[#8F442B] transition-colors cursor-pointer"
              >
                I&apos;ve verified
              </button>
            </div>
          </div>
        </div>
      )}

      {isOffline && (
        <div
          role="status"
          className="relative z-20 border-b border-[#D4B59E] dark:border-[#6E4D3B] bg-[#FAF0E3] dark:bg-[#2F2118] px-4 sm:px-10 py-2"
        >
          <div className="max-w-[1100px] mx-auto flex items-center gap-2 text-xs font-medium text-[#3B2A20] dark:text-[#F2E9DB]">
            <WifiOff className="w-3.5 h-3.5 text-[#A34A30] dark:text-[#E08A68] shrink-0" aria-hidden="true" />
            <span>You&apos;re offline — showing your saved journal &amp; cached spots.</span>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 relative z-10">
        {view === 'preferences' && (
          <PreferencesView
            preferences={preferences}
            onSave={handleSavePreferences}
            onBackToExplore={() => setView('explore')}
          />
        )}

        {view === 'favourites' && (
          <FavouritesView
            favourites={favourites}
            preferences={preferences}
            knownCafes={allSessionCafes}
            searchArea={searchArea}
            isSignedIn={Boolean(user)}
            emailVerified={emailVerified}
            isOffline={isOffline}
            favouritesError={favouritesError}
            onRequireAuth={() => openLandingLogin(true)}
            onUpdateFavourite={handleSaveFavouriteNotes}
            onRemoveFavourite={handleRemoveFavourite}
            onTogglePinTop3={handleTogglePinTop3}
            onSpinTheCup={handleSpinFavourites}
            onRestoreBackup={(restored) => {
              const verifiedUser = requireVerifiedUser();
              if (verifiedUser) {
                const existingIds = new Set(favourites.map((f) => f.placeId));
                setFavourites(restored.favourites);
                saveCachedUserFavourites(verifiedUser.uid, restored.favourites);
                for (const fav of restored.favourites) {
                  void saveUserFavouriteDoc(verifiedUser, fav, existingIds.has(fav.placeId));
                }
              }
              if (restored.preferences) {
                handleSavePreferences(restored.preferences);
              }
              if (restored.tasteProfile !== undefined) {
                if (restored.tasteProfile) {
                  setTasteProfile(restored.tasteProfile);
                  saveTasteProfile(restored.tasteProfile);
                } else {
                  setTasteProfile(null);
                  clearTasteProfile();
                }
              }
            }}
            onExplore={() => setView('explore')}
          />
        )}

        {/* Keep Explore mounted so GoogleMap never re-initializes on tab switches */}
        <div className={view === 'explore' ? 'block' : 'hidden'}>
            {/* Centered container for Search Card & Route Card with generous botanical margins */}
            <div className="max-w-[1100px] mx-auto px-4 sm:px-10 py-6 space-y-5">
            {/* Time-of-Day Greeting Banner */}
            {(() => {
              const greeting = getTimeOfDayGreeting();
              const GreetingIcon =
                greeting.period === 'morning'
                  ? Coffee
                  : greeting.period === 'afternoon'
                    ? Sun
                    : Sunset;
              return (
                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FAF5ED]/90 dark:bg-[#261B15]/95 px-4 py-3 shadow-[0_3px_12px_rgba(51,33,24,0.04)]">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-[#F2E9DB] dark:bg-[#38271E] border border-[#DFCCB8] dark:border-[#5C4537] flex items-center justify-center text-[#A85538] dark:text-[#E08E6D] shrink-0">
                      <GreetingIcon className="w-4 h-4" aria-hidden="true" />
                    </span>
                    <p className="text-xs sm:text-sm font-medium text-[#332118] dark:text-[#F2E9DB]">
                      {greeting.message}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => setTasteQuizOpen(true)}
                    title={
                      tasteProfile
                        ? `Your vibe: ${summarizeTasteProfile(tasteProfile)}`
                        : 'Take a quick 3-step vibe quiz'
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-3 h-3 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                    {tasteProfile ? 'Vibe profile' : 'Find Your Cafe Vibe'}
                  </button>
                </div>
              );
            })()}

            {/* Optional Dismissible Mini Taste Quiz Onboarding Card */}
            {!tasteProfile && !tasteQuizDismissed && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[#D4B59E] dark:border-[#6E4D3B] bg-gradient-to-r from-[#FCF8F2] to-[#F2E9DB] dark:from-[#2F211A] dark:to-[#241913] px-4 py-3.5 shadow-[0_4px_14px_rgba(168,85,56,0.08)]">
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#A85538] dark:text-[#E08E6D]">
                    <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    30-second taste check
                  </p>
                  <p className="text-xs sm:text-sm font-medium text-[#332118] dark:text-[#F2E9DB] mt-0.5">
                    Pick your go-to order, vibe, and company to highlight spots that match your style.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setTasteQuizOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[34px] rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-xs font-semibold hover:bg-[#8F442B] dark:hover:bg-[#D57C5D] transition-colors cursor-pointer whitespace-nowrap"
                  >
                    Find Your Cafe Vibe
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTasteQuizDismissed(true);
                      saveTasteQuizDismissed(true);
                    }}
                    aria-label="Dismiss taste quiz prompt"
                    className="w-8 h-8 rounded-full border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#221812] text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] flex items-center justify-center transition-colors cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {usingCachedCafes && !searching && (
              <div className="flex flex-wrap items-center gap-2">
                <span
                  role="status"
                  title={
                    cacheSavedAt
                      ? `Cached snapshot from ${new Date(cacheSavedAt).toLocaleDateString(undefined, {month: 'short', day: 'numeric'})}`
                      : undefined
                  }
                  className="inline-flex items-center gap-2 px-3 py-1 rounded-full border border-[#DFCCB8] dark:border-[#5C4537] bg-[#F6EFE3] dark:bg-[#2B1E17] text-xs font-medium text-[#5C4638] dark:text-[#E5D5C3] shadow-xs"
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-[#A85538] dark:bg-[#E08E6D] shrink-0"
                    aria-hidden="true"
                  />
                  Offline cache · Showing saved spots
                </span>
                {!isOffline && searchArea && (
                  <button
                    type="button"
                    onClick={() => void runNearbySearch(searchArea, filters.radiusKm)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#221812] text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#332118] dark:hover:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" aria-hidden="true" />
                    Retry live
                  </button>
                )}
              </div>
            )}

            {/* Search & Location Card */}
            <section
              aria-label="Location and search"
              className="rounded-2xl border-[1.5px] border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] px-5 py-5 sm:px-7 sm:py-6 shadow-[0_10px_28px_rgba(62,39,27,0.09)] dark:shadow-[0_10px_28px_rgba(0,0,0,0.38)] space-y-5"
            >
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1.5 text-xs font-medium text-[#7A6555] dark:text-[#C8B6A4]">
                    <MapPin className="w-3.5 h-3.5 text-[#8C6A52] dark:text-[#C86D4D] shrink-0" aria-hidden="true" />
                    Search area
                  </p>
                  <p className="text-lg sm:text-[21px] font-medium text-[#2E1E14] dark:text-[#F2E9DB] tracking-[-0.01em] truncate mt-1">
                    {locationStatus === 'locating'
                      ? 'Checking your location...'
                      : searchArea
                        ? searchArea.label
                        : 'No location selected yet'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setManualAreaOpen((v) => !v);
                      if (!manualAreaOpen) {
                        window.requestAnimationFrame(() => searchInputRef.current?.focus());
                      }
                    }}
                    title="Type an area or press / or Ctrl+K"
                    className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-[10px] border border-[#DDD0BF] dark:border-[#4A372B] bg-[#F6EFE3] dark:bg-[#221812] text-sm font-medium text-[#2E1E14] dark:text-[#F2E9DB] hover:border-[#8C6A52] dark:hover:border-[#C86D4D] shadow-[0_2px_6px_rgba(51,33,24,0.06)] transition-colors whitespace-nowrap cursor-pointer"
                  >
                    Type area
                  </button>

                  <button
                    type="button"
                    onClick={() => requestBrowserLocation(true)}
                    disabled={locationStatus === 'locating'}
                    className="inline-flex items-center gap-2 px-4 py-2 min-h-[42px] rounded-[10px] border border-[#DDD0BF] dark:border-[#4A372B] bg-[#F6EFE3] dark:bg-[#221812] text-sm font-medium text-[#2E1E14] dark:text-[#F2E9DB] hover:border-[#8C6A52] dark:hover:border-[#C86D4D] shadow-[0_2px_6px_rgba(51,33,24,0.06)] transition-colors whitespace-nowrap cursor-pointer disabled:opacity-65 disabled:cursor-wait"
                  >
                    {locationStatus === 'locating' ? (
                      <Loader2
                        className="w-4 h-4 animate-spin text-[#A85538] dark:text-[#C86D4D]"
                        aria-hidden="true"
                      />
                    ) : (
                      <LocateFixed className="w-4 h-4 text-[#2E1E14] dark:text-[#C86D4D]" aria-hidden="true" />
                    )}
                    {locationStatus === 'locating' ? 'Locating...' : 'Use my location'}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (isOffline) {
                        showShareToast('Reconnect to search nearby cafes.');
                        return;
                      }
                      if (searchArea) {
                        void runNearbySearch(searchArea, filters.radiusKm);
                      } else {
                        setLocationMessage('Allow location or type an area below first.');
                      }
                    }}
                    disabled={isOffline || searching || !searchArea}
                    title={isOffline ? 'Reconnect to search for live cafes' : undefined}
                    className="inline-flex items-center gap-2 px-5 py-2 min-h-[42px] rounded-[10px] bg-[#A85538] dark:bg-[#C86D4D] text-white text-sm font-medium hover:bg-[#8F442B] dark:hover:bg-[#B25C3E] hover:-translate-y-0.5 hover:shadow-md disabled:opacity-50 disabled:hover:translate-y-0 disabled:cursor-not-allowed transition-all duration-150 whitespace-nowrap cursor-pointer shadow-[0_3px_10px_rgba(168,85,56,0.28)]"
                  >
                    {searching ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Search className="w-4 h-4" aria-hidden="true" />
                    )}
                    Search cafes
                  </button>

                  <button
                    type="button"
                    onClick={handleFindMyCafe}
                    disabled={searching || (isOffline && cafes.length === 0)}
                    title={isOffline && cafes.length === 0 ? 'Reconnect to search cafes first' : undefined}
                    className="sm:hidden inline-flex items-center gap-1.5 px-4 py-2 min-h-[42px] rounded-[10px] bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] text-xs font-medium hover:bg-[#241610] dark:hover:bg-[#B25C3E] disabled:opacity-50 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    Find my cafe
                  </button>
                </div>
              </div>

              {locationMessage && (
                <p className="text-xs text-[#A85538] dark:text-[#E08E6D]">{locationMessage}</p>
              )}

              {/* Always accessible typed-area box, prominently highlighted when location is denied */}
              {(showTypedAreaBox || areaInput) && (
                <form
                  onSubmit={handleAreaSearchSubmit}
                  className="pt-4 border-t border-[#EAE0D5] dark:border-[#4A372B] flex flex-col sm:flex-row gap-2.5"
                >
                  <label htmlFor="area-search-input" className="sr-only">
                    Type an area, neighbourhood, or city
                  </label>
                  <div className="relative flex-1 flex items-center">
                    <input
                      ref={searchInputRef}
                      id="area-search-input"
                      type="text"
                      value={areaInput}
                      onChange={(e) => {
                        setAreaInput(e.target.value);
                        if (geocodeError) setGeocodeError('');
                      }}
                      placeholder="Type an area or city (e.g. Soho London, Indiranagar, Brooklyn)"
                      className="w-full min-h-[44px] pl-4 pr-11 py-2 rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#221812] text-sm text-[#332118] dark:text-[#F2E9DB] placeholder:text-[#8A7463]/80 dark:placeholder:text-[#9E8875] focus:outline-none focus:border-[#A85538] dark:focus:border-[#C86D4D] focus:ring-2 focus:ring-[#A85538]/25 dark:focus:ring-[#C86D4D]/25"
                    />
                    <kbd
                      aria-hidden="true"
                      className="hidden sm:inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 rounded-md bg-[#F2E9DB] dark:bg-[#2F2119] border border-[#DDD0BF] dark:border-[#4A372B] text-[11px] font-mono text-[#7A6555]/85 dark:text-[#C8B6A4]/85 absolute right-3 pointer-events-none"
                    >
                      /
                    </kbd>
                  </div>
                  <button
                    type="submit"
                    disabled={isOffline || geocoding}
                    title={isOffline ? 'Reconnect to look up a new area' : undefined}
                    className="inline-flex items-center justify-center gap-1.5 px-5 py-2 min-h-[44px] rounded-full bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] text-sm font-medium hover:bg-[#241610] dark:hover:bg-[#B25C3E] disabled:opacity-60 disabled:cursor-not-allowed transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {geocoding ? (
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    ) : null}
                    Set area &amp; search
                  </button>
                </form>
              )}

              {geocodeError && (
                <p className="text-xs text-[#A85538] dark:text-[#E08E6D]" role="alert">
                  {geocodeError}
                </p>
              )}

              {/* Sleek rounded-full filter pills */}
              <div className="pt-4 border-t border-[#EAE0D5] dark:border-[#4A372B]">
                <button
                  type="button"
                  onClick={() => setShowMobileFilters((v) => !v)}
                  className="md:hidden inline-flex items-center gap-1.5 text-xs font-medium text-[#2E1E14] dark:text-[#F2E9DB] py-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                  {showMobileFilters ? 'Hide filters' : 'Filters & sort'}
                </button>

                <div
                  className={`${
                    showMobileFilters ? 'flex' : 'hidden'
                  } md:flex flex-wrap items-center gap-2.5 sm:gap-3 mt-2.5 md:mt-0 text-[13px]`}
                >
                  <label className="inline-flex items-center gap-2 min-h-[40px] px-4 rounded-full bg-gradient-to-b from-[#FCF8F2] to-[#F1E6D6] dark:from-[#36261E] dark:to-[#241913] border border-[#D8C3AD] dark:border-[#4A372B] text-[#2E1E14] dark:text-[#F2E9DB] shadow-[0_2px_8px_rgba(62,39,27,0.07),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.28)] hover:border-[#B57B5D] dark:hover:border-[#C86D4D] hover:-translate-y-0.5 hover:shadow-[0_5px_14px_rgba(62,39,27,0.11)] transition-all duration-150 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={filters.openNowOnly}
                      onChange={(e) =>
                        setFilters((prev) => ({...prev, openNowOnly: e.target.checked}))
                      }
                      className="sr-only"
                    />
                    <span
                      aria-hidden="true"
                      className={`w-[18px] h-[18px] rounded-md flex items-center justify-center border transition-colors ${
                        filters.openNowOnly
                          ? 'bg-[#A85538] dark:bg-[#C86D4D] border-[#A85538] dark:border-[#C86D4D] text-white'
                          : 'bg-[#FCF8F2] dark:bg-[#221812] border-[#C7B09A] dark:border-[#5C4537] text-transparent'
                      }`}
                    >
                      <svg viewBox="0 0 12 12" fill="none" className="w-3 h-3">
                        <path
                          d="M2.3 6.2 L4.8 8.7 L9.7 3.5"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                    <span className="font-medium whitespace-nowrap">Open now</span>
                    <svg viewBox="0 0 22 18" fill="none" aria-hidden="true" className="w-4 h-4 text-[#9B6B4E] dark:text-[#C86D4D] shrink-0">
                      <path d="M5 14 C2.5 11.5, 2.5 7, 5 4.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                      <path d="M17 14 C19.5 11.5, 19.5 7, 17 4.5" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
                      <path d="M7.5 7.5 H14.5 C14.5 11.2, 13 13.2, 11 13.2 C9 13.2, 7.5 11.2, 7.5 7.5 Z" fill="currentColor" opacity="0.9" />
                      <path d="M10 5.5 C9.5 4.2, 10.5 3.4, 10 2.2" stroke="currentColor" strokeWidth="1.05" strokeLinecap="round" />
                      <path d="M12.5 5.5 C12 4.2, 13 3.4, 12.5 2.2" stroke="currentColor" strokeWidth="1.05" strokeLinecap="round" />
                    </svg>
                  </label>

                  <label className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-gradient-to-b from-[#FCF8F2] to-[#F1E6D6] dark:from-[#36261E] dark:to-[#241913] border border-[#D8C3AD] dark:border-[#4A372B] text-[#7A6555] dark:text-[#C8B6A4] shadow-[0_2px_8px_rgba(62,39,27,0.07),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.28)] hover:border-[#B57B5D] dark:hover:border-[#C86D4D] hover:-translate-y-0.5 hover:shadow-[0_5px_14px_rgba(62,39,27,0.11)] transition-all duration-150 cursor-pointer">
                    <span>Distance:</span>
                    <select
                      aria-label="Search distance"
                      value={filters.radiusKm}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          radiusKm: Number(e.target.value) as RadiusKm,
                        }))
                      }
                      className="appearance-none bg-transparent text-[#2E1E14] dark:text-[#F2E9DB] font-semibold tabular-nums focus:outline-none cursor-pointer"
                    >
                      <option value={1} className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">1 km</option>
                      <option value={3} className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">3 km</option>
                      <option value={5} className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">5 km</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-[#9E7E63] dark:text-[#C8B6A4] shrink-0 pointer-events-none" aria-hidden="true" />
                  </label>

                  <label className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-gradient-to-b from-[#FCF8F2] to-[#F1E6D6] dark:from-[#36261E] dark:to-[#241913] border border-[#D8C3AD] dark:border-[#4A372B] text-[#7A6555] dark:text-[#C8B6A4] shadow-[0_2px_8px_rgba(62,39,27,0.07),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.28)] hover:border-[#B57B5D] dark:hover:border-[#C86D4D] hover:-translate-y-0.5 hover:shadow-[0_5px_14px_rgba(62,39,27,0.11)] transition-all duration-150 cursor-pointer">
                    <span>Min rating:</span>
                    <select
                      aria-label="Minimum rating"
                      value={filters.minRating}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          minRating: Number(e.target.value),
                        }))
                      }
                      className="appearance-none bg-transparent text-[#2E1E14] dark:text-[#F2E9DB] font-semibold tabular-nums focus:outline-none cursor-pointer"
                    >
                      <option value={0} className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">Any</option>
                      <option value={3.5} className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">3.5+</option>
                      <option value={4.0} className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">4.0+</option>
                      <option value={4.3} className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">4.3+</option>
                      <option value={4.5} className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">4.5+</option>
                    </select>
                    <Star className="w-3.5 h-3.5 text-[#A85538] fill-[#A85538] dark:text-[#C86D4D] dark:fill-[#C86D4D] shrink-0" aria-hidden="true" />
                  </label>

                  <label className="inline-flex items-center gap-1.5 min-h-[40px] pl-2.5 pr-3.5 rounded-full bg-gradient-to-b from-[#FCF8F2] to-[#EFE2CE] dark:from-[#36261E] dark:to-[#241913] border border-[#D4B59E] dark:border-[#4A372B] text-[#7A6555] dark:text-[#C8B6A4] shadow-[0_2px_10px_rgba(62,39,27,0.08),inset_0_1px_0_rgba(255,255,255,0.9)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.28)] hover:border-[#A85538] dark:hover:border-[#C86D4D] hover:-translate-y-0.5 hover:shadow-[0_5px_16px_rgba(168,85,56,0.14)] focus-within:border-[#A85538] dark:focus-within:border-[#C86D4D] focus-within:ring-2 focus-within:ring-[#A85538]/20 transition-all duration-150 cursor-pointer">
                    <span
                      aria-hidden="true"
                      className="w-6 h-6 rounded-full bg-[#EBD9C4] dark:bg-[#4A3528] border border-[#D9BF9F]/80 dark:border-[#634838] flex items-center justify-center text-[#A85538] dark:text-[#E08E6D] shrink-0"
                    >
                      <Wallet className="w-3.5 h-3.5" />
                    </span>
                    <span className="text-[#7A6555] dark:text-[#C8B6A4]">Budget:</span>
                    <select
                      aria-label="Maximum budget"
                      value={filters.maxBudget}
                      onChange={(e) => {
                        setBudgetChip('all');
                        setFilters((prev) => ({
                          ...prev,
                          maxBudget: Number(e.target.value) as 1 | 2 | 3 | 4,
                        }));
                      }}
                      className="appearance-none bg-transparent text-[#2E1E14] dark:text-[#F2E9DB] font-semibold tabular-nums focus:outline-none cursor-pointer pr-0.5"
                    >
                      {([1, 2, 3, 4] as const).map((b) => (
                        <option key={b} value={b} className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">
                          {budgetFilterLabel(b)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D] shrink-0 pointer-events-none" aria-hidden="true" />
                  </label>

                  <label className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-full bg-gradient-to-b from-[#FCF8F2] to-[#F1E6D6] dark:from-[#36261E] dark:to-[#241913] border border-[#D8C3AD] dark:border-[#4A372B] text-[#7A6555] dark:text-[#C8B6A4] shadow-[0_2px_8px_rgba(62,39,27,0.07),inset_0_1px_0_rgba(255,255,255,0.85)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.28)] hover:border-[#B57B5D] dark:hover:border-[#C86D4D] hover:-translate-y-0.5 hover:shadow-[0_5px_14px_rgba(62,39,27,0.11)] transition-all duration-150 cursor-pointer md:ml-auto">
                    <span>Sort:</span>
                    <select
                      aria-label="Sort results"
                      value={filters.sortBy}
                      onChange={(e) =>
                        setFilters((prev) => ({
                          ...prev,
                          sortBy: e.target.value as SortOption,
                        }))
                      }
                      className="appearance-none bg-transparent text-[#2E1E14] dark:text-[#F2E9DB] font-semibold focus:outline-none cursor-pointer"
                    >
                      <option value="best_match" className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">Best match</option>
                      <option value="rating" className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">Highest rating</option>
                      <option value="distance" className="bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#2E1E14] dark:text-[#F2E9DB]">Closest first</option>
                    </select>
                    <ChevronDown className="w-3.5 h-3.5 text-[#9E7E63] dark:text-[#C8B6A4] shrink-0 pointer-events-none" aria-hidden="true" />
                  </label>
                </div>
              </div>
            </section>

            {/* Craving & Dish Finder Bar */}
            <CravingFinderBar
              savedCravings={foodPrefs.cravings}
              dietaryTags={foodPrefs.dietaryTags}
              activeCraving={foodPrefs.activeCraving}
              searching={cravingSearching}
              isCravingMode={isCravingMode}
              isSignedIn={Boolean(user && emailVerified)}
              savingPrefs={savingFoodPrefs}
              isOffline={isOffline}
              onSelectCraving={(craving) => {
                if (isOffline) {
                  showShareToast('Reconnect to search for live dishes.');
                  return;
                }
                const nextCravings = normalizeFoodList(
                  [craving, ...foodPrefs.cravings],
                  20,
                  50,
                );
                const nextPrefs: UserFoodPreferences = {
                  cravings: nextCravings,
                  dietaryTags: foodPrefs.dietaryTags,
                  activeCraving: craving,
                };
                persistFoodPrefs(nextPrefs);
                scheduleCravingPreferenceSearch(craving, foodPrefs.dietaryTags);
              }}
              onToggleDietaryTag={(tag) => {
                const exists = foodPrefs.dietaryTags.some(
                  (t) => t.toLowerCase() === tag.toLowerCase(),
                );
                const nextDietary = exists
                  ? foodPrefs.dietaryTags.filter((t) => t.toLowerCase() !== tag.toLowerCase())
                  : normalizeFoodList([...foodPrefs.dietaryTags, tag], 12, 40);
                const nextPrefs: UserFoodPreferences = {
                  ...foodPrefs,
                  dietaryTags: nextDietary,
                };
                persistFoodPrefs(nextPrefs);
                if (isCravingMode && foodPrefs.activeCraving && !isOffline) {
                  scheduleCravingPreferenceSearch(foodPrefs.activeCraving, nextDietary);
                }
              }}
              onRemoveSavedCraving={(craving) => {
                const nextCravings = foodPrefs.cravings.filter(
                  (item) => item.toLowerCase() !== craving.toLowerCase(),
                );
                const clearingActive =
                  foodPrefs.activeCraving.toLowerCase() === craving.toLowerCase();
                const nextPrefs: UserFoodPreferences = {
                  ...foodPrefs,
                  cravings: nextCravings,
                  activeCraving: clearingActive ? '' : foodPrefs.activeCraving,
                };
                persistFoodPrefs(nextPrefs);
                if (clearingActive && isCravingMode) {
                  cancelPendingCravingSearch();
                  setIsCravingMode(false);
                  setCravingResults([]);
                  setCravingSearchError('');
                }
              }}
              onClearCravingSearch={() => {
                cancelPendingCravingSearch();
                setIsCravingMode(false);
                setCravingSearchError('');
                setSelectedCafeId(null);
                setActiveRouteCafeId(null);
                persistFoodPrefs({
                  ...foodPrefs,
                  activeCraving: '',
                });
              }}
            />

            {/* Full-width Route to Cafe Card */}
            {activeRouteCafe && (
              <div ref={routeCardRef} className="scroll-mt-24">
                <RouteSummaryBar
                  origin={searchArea ? {lat: searchArea.lat, lng: searchArea.lng} : null}
                  cafe={activeRouteCafe}
                  activeMode={activeTravelMode}
                  routeMap={activeRouteMap}
                  onSelectMode={(mode) => setActiveTravelMode(mode)}
                  onClear={handleClearRoute}
                />
              </div>
            )}
            </div>

            {/* Wide container for Top Matches + Split Results & Map */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 pb-6 space-y-6">
            {/* Top 3 Matches Banner */}
            {showTopMatches && topThreeMatches.length > 0 && (
              <TopMatchesBanner
                matches={topThreeMatches}
                loadingExtras={loadingTopExtras}
                onSelect={(id) => handleSelectCardOrPin(id)}
                onShowRoute={(id) => handleShowRoute(id)}
                onOpenDetails={(id) => void handleOpenDetails(id)}
                onClose={() => setShowTopMatches(false)}
              />
            )}

            {/* Main Split Layout: Cards Left + Map Right */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* List Column */}
              <div className="lg:col-span-6 space-y-3 order-2 lg:order-1">
                {isCravingMode ? (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FAF5ED] dark:bg-[#261B15] px-4 py-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#A34A30] dark:text-[#E08A68]">
                          Craving &amp; Dish Finder
                        </p>
                        <p className="text-sm font-medium text-[#3B2A20] dark:text-[#F3E9DA] truncate">
                          Spots serving{' '}
                          <span className="font-display font-semibold">
                            {foodPrefs.activeCraving}
                          </span>
                          {foodPrefs.dietaryTags.length > 0
                            ? ` (${foodPrefs.dietaryTags.join(', ')})`
                            : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {cravingRefreshing && (
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#7A6555] dark:text-[#C8B6A4]">
                            <Loader2 className="w-3 h-3 animate-spin text-[#A34A30] dark:text-[#E08A68]" aria-hidden="true" />
                            Updating live…
                          </span>
                        )}
                        {!cravingSearching && cravingRankedCafes.length > 0 && (
                          <button
                            type="button"
                            onClick={handleSpinExplore}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-gradient-to-br from-[#B86748] to-[#9E5035] dark:from-[#C86D4D] dark:to-[#A85538] text-white text-xs font-semibold hover:brightness-105 hover:-translate-y-0.5 transition-all cursor-pointer shadow-[0_3px_10px_rgba(168,85,56,0.24)] whitespace-nowrap"
                          >
                            <CupSoda className="w-3.5 h-3.5" aria-hidden="true" />
                            Spin the Cup
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            cancelPendingCravingSearch();
                            setIsCravingMode(false);
                            setCravingSearchError('');
                            persistFoodPrefs({...foodPrefs, activeCraving: ''});
                          }}
                          className="px-3 py-1.5 rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#2B1E17] text-xs font-medium text-[#3B2A20] dark:text-[#F3E9DA] hover:border-[#A34A30] transition-colors whitespace-nowrap cursor-pointer"
                        >
                          Show all cafes
                        </button>
                      </div>
                    </div>

                    {cravingSearchError && (
                      <div
                        role="alert"
                        className="rounded-2xl border border-[#A34A30]/55 dark:border-[#C86D4D]/55 bg-[#FFFCF8] dark:bg-[#2B1E17] p-5 text-sm text-[#3B2A20] dark:text-[#F3E9DA] journal-card-shadow space-y-3"
                      >
                        <div className="space-y-1">
                          <p className="font-display text-lg font-semibold text-[#A34A30] dark:text-[#E08E6D]">
                            Couldn&apos;t load dish spots right now
                          </p>
                          <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] leading-relaxed">
                            {cravingSearchError}
                          </p>
                        </div>
                        {searchArea && (
                          <button
                            type="button"
                            onClick={() =>
                              void runCravingSearch(
                                foodPrefs.activeCraving,
                                foodPrefs.dietaryTags,
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-full bg-[#A34A30] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-xs font-semibold hover:bg-[#8B3D26] transition-colors cursor-pointer"
                          >
                            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                            Retry dish search
                          </button>
                        )}
                      </div>
                    )}

                    {cravingSearching && (
                      <div className="space-y-3" aria-busy="true" aria-label="Searching dish spots">
                        <div className="rounded-2xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] px-4 py-3 flex items-center gap-2.5 text-xs font-medium text-[#3B2A20] dark:text-[#F3E9DA] journal-card-shadow">
                          <Loader2 className="w-4 h-4 animate-spin text-[#A34A30] dark:text-[#C86D4D] shrink-0" aria-hidden="true" />
                          <span>
                            Finding the best {foodPrefs.activeCraving} spots &amp; reviews within{' '}
                            {filters.radiusKm} km…
                          </span>
                        </div>
                        {[0, 1, 2].map((idx) => (
                          <div
                            key={idx}
                            className="rounded-2xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] p-4 flex gap-3.5 animate-pulse journal-card-shadow"
                          >
                            <div className="w-28 h-32 rounded-xl bg-[#EAE0D2] dark:bg-[#3A2920] shrink-0" />
                            <div className="flex-1 space-y-2.5 py-0.5 min-w-0">
                              <div className="h-4 w-2/3 rounded-md bg-[#E6D9C7] dark:bg-[#412E24]" />
                              <div className="h-3 w-4/5 rounded bg-[#EFE4D5] dark:bg-[#3A2920]" />
                              <div className="h-14 w-full rounded-xl bg-[#EFE4D5] dark:bg-[#3A2920]" />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}

                    {!cravingSearching && !cravingSearchError && cravingRankedCafes.length === 0 && (
                      <div className="rounded-2xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] p-7 sm:p-8 journal-card-shadow flex flex-col items-center text-center space-y-3">
                        <CoffeeEmptyIllustration className="w-28 h-24" />
                        <h2 className="font-display text-2xl font-semibold text-[#3B2A20] dark:text-[#F3E9DA]">
                          No {foodPrefs.activeCraving} spots matched
                        </h2>
                        <p className="text-sm text-[#6E5B4F] dark:text-[#C8B6A4] max-w-md leading-relaxed">
                          Try expanding your search radius or removing a filter to discover more cafes and restaurants nearby.
                        </p>
                        <div className="flex flex-wrap justify-center gap-2 pt-1">
                          {filters.radiusKm < 5 && (
                            <button
                              type="button"
                              onClick={() =>
                                void handleWiderRadius(filters.radiusKm === 1 ? 3 : 5)
                              }
                              className="px-4 py-2 min-h-[40px] rounded-full bg-[#A34A30] dark:bg-[#C86D4D] text-white text-xs font-medium hover:bg-[#8B3D26] transition-colors cursor-pointer"
                            >
                              Search wider ({filters.radiusKm === 1 ? '3 km' : '5 km'})
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setBudgetChip('all');
                              setFilters((prev) => ({...prev, openNowOnly: false, minRating: 0}));
                            }}
                            className="px-4 py-2 min-h-[40px] rounded-full border border-[#E2D5C5] dark:border-[#4A372B] bg-[#F4ECE1] dark:bg-[#221812] text-xs font-medium text-[#3B2A20] dark:text-[#F3E9DA] hover:border-[#3B2A20] transition-colors cursor-pointer"
                          >
                            Reset filters
                          </button>
                        </div>
                      </div>
                    )}

                    {!cravingSearching && cravingRankedCafes.length > 0 && (
                      <>
                        <div className="flex items-center justify-between text-xs text-[#6E5B4F] dark:text-[#C8B6A4] px-1 tabular-nums">
                          <span>
                            Showing {cravingRankedCafes.length} matching spots for{' '}
                            {foodPrefs.activeCraving}
                          </span>
                          <span>
                            {filters.sortBy === 'rating'
                              ? 'Sorted by rating'
                              : filters.sortBy === 'distance'
                                ? 'Sorted by distance'
                                : 'Sorted by best match'}
                          </span>
                        </div>
                        <div className="space-y-3">
                          {cravingRankedCafes.map((ranked, index) => (
                            <div
                              key={ranked.cafe.id}
                              ref={(el) => {
                                cardRefs.current[ranked.cafe.id] = el;
                              }}
                            >
                              <DishRecommendationCard
                                ranked={ranked}
                                activeCraving={foodPrefs.activeCraving}
                                dietaryTags={foodPrefs.dietaryTags}
                                ownerCoverUrl={ownerCoverById[ranked.cafe.id] ?? null}
                                priceLogs={priceLogsByPlace[ranked.cafe.id] ?? []}
                                isBestValuePick={ranked.cafe.id === bestValuePlaceId}
                                isSelected={selectedCafeId === ranked.cafe.id}
                                isRouteActive={activeRouteCafeId === ranked.cafe.id}
                                routeMap={
                                  searchArea
                                    ? routesByKey[routeCacheKey(ranked.cafe.id)]
                                    : undefined
                                }
                                favourite={favouritesById[ranked.cafe.id]}
                                currentUserId={user?.uid ?? null}
                                isSignedIn={Boolean(user)}
                                emailVerified={emailVerified}
                                isOffline={isOffline}
                                priority={false}
                                autoLoadPhoto={true}
                                onSelect={() => {
                                  setSelectedCafeId(ranked.cafe.id);
                                  setInfoWindowCafeId(ranked.cafe.id);
                                }}
                                onShowRoute={() => handleShowRoute(ranked.cafe.id)}
                                onToggleSave={() => handleToggleSave(ranked.cafe.id)}
                                onShareSpot={() =>
                                  void handleShareSpot(
                                    ranked.cafe,
                                    favouritesById[ranked.cafe.id],
                                  )
                                }
                                onOpenDetails={() => void handleOpenDetails(ranked.cafe.id)}
                                onRequireAuth={() => {
                                  if (!user) {
                                    setSignInPromptOpen(true);
                                  } else {
                                    showShareToast(
                                      'Verify your email first to log community prices.',
                                    );
                                  }
                                }}
                                onLogPrice={async (input) => {
                                  const verifiedUser = requireVerifiedUser();
                                  if (!verifiedUser) return;
                                  const created = await createDishPriceLog(verifiedUser, input);
                                  setPriceLogsByPlace((prev) => {
                                    const nextForPlace = [
                                      ...(prev[input.placeId] ?? []),
                                      created,
                                    ].sort((a, b) => a.priceInr - b.priceInr);
                                    return {...prev, [input.placeId]: nextForPlace};
                                  });
                                  showShareToast(
                                    `Logged ₹${created.priceInr} for ${created.dishName}!`,
                                  );
                                }}
                                onDeletePriceLog={async (placeId, logId) => {
                                  const verifiedUser = requireVerifiedUser();
                                  if (!verifiedUser) return;
                                  await deleteDishPriceLog(logId);
                                  setPriceLogsByPlace((prev) => ({
                                    ...prev,
                                    [placeId]: (prev[placeId] ?? []).filter(
                                      (item) => item.logId !== logId,
                                    ),
                                  }));
                                  showShareToast('Price note removed.');
                                }}
                              />
                            </div>
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                ) : (
                  <>
                {searchError && (
                  <div
                    role="alert"
                    className="rounded-2xl border border-[#A85538]/55 dark:border-[#C86D4D]/55 bg-[#FFFCF8] dark:bg-[#2B1E17] p-5 sm:p-6 text-sm text-[#332118] dark:text-[#F2E9DB] journal-card-shadow space-y-3"
                  >
                    <div className="space-y-1">
                      <p className="font-display text-lg font-semibold text-[#A85538] dark:text-[#E08E6D]">
                        Couldn&apos;t load nearby cafes right now
                      </p>
                      <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] leading-relaxed">
                        {searchError}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {searchArea && (
                        <button
                          type="button"
                          onClick={() => void runNearbySearch(searchArea, filters.radiusKm)}
                          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-xs font-semibold hover:bg-[#8F442B] dark:hover:bg-[#D57C5D] transition-colors cursor-pointer"
                        >
                          <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                          Retry search
                        </button>
                      )}
                      {loadCachedCafeSnapshot({allowStale: isOffline}) && (
                        <button
                          type="button"
                          onClick={() => applyCachedSnapshot()}
                          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[38px] rounded-full border border-[#DFD3C3] dark:border-[#4A372B] bg-[#F2E9DB] dark:bg-[#221812] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
                        >
                          Load saved offline spots
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {searching && (
                  <div className="space-y-3" aria-busy="true" aria-label="Loading nearby cafes">
                    <div className="rounded-2xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] px-4 py-3 flex items-center gap-2.5 text-xs font-medium text-[#332118] dark:text-[#F2E9DB] journal-card-shadow">
                      <Loader2 className="w-4 h-4 animate-spin text-[#A85538] dark:text-[#C86D4D] shrink-0" aria-hidden="true" />
                      <span>Brewing fresh spots within {filters.radiusKm} km…</span>
                    </div>
                    {[0, 1, 2].map((idx) => (
                      <div
                        key={idx}
                        className="rounded-2xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] p-4 flex gap-3.5 animate-pulse journal-card-shadow"
                      >
                        <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl bg-[#EAE0D2] dark:bg-[#3A2920] shrink-0" />
                        <div className="flex-1 space-y-2.5 py-0.5 min-w-0">
                          <div className="flex items-center justify-between gap-2">
                            <div className="h-4 w-2/3 rounded-md bg-[#E6D9C7] dark:bg-[#412E24]" />
                            <div className="h-5 w-14 rounded-full bg-[#EFE4D5] dark:bg-[#3A2920]" />
                          </div>
                          <div className="h-3 w-4/5 rounded bg-[#EFE4D5] dark:bg-[#3A2920]" />
                          <div className="flex items-center gap-2 pt-1">
                            <div className="h-5 w-16 rounded-full bg-[#EFE4D5] dark:bg-[#3A2920]" />
                            <div className="h-5 w-20 rounded-full bg-[#EFE4D5] dark:bg-[#3A2920]" />
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            <div className="h-7 w-24 rounded-full bg-[#E6D9C7] dark:bg-[#412E24]" />
                            <div className="h-7 w-20 rounded-full bg-[#EFE4D5] dark:bg-[#3A2920]" />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {!searching && !hasSearched && (
                  <div className="rounded-2xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] p-6 sm:p-8 journal-card-shadow flex flex-col items-center text-center">
                    <CoffeeEmptyIllustration className="w-28 h-24 mb-3" />
                    <h2 className="font-display text-2xl font-semibold text-[#332118] dark:text-[#F2E9DB]">
                      Ready when you are
                    </h2>
                    <p className="text-sm text-[#6E5B4F] dark:text-[#C8B6A4] mt-2 max-w-md leading-relaxed">
                      Press <strong className="font-medium text-[#332118] dark:text-[#F2E9DB]">Search cafes</strong> or{' '}
                      <strong className="font-medium text-[#332118] dark:text-[#F2E9DB]">Find my cafe</strong> to fetch live nearby results, open status, ratings, and details.
                    </p>
                    <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-3">
                      Your defaults: {budgetFilterLabel(preferences.budget)} · {preferences.maxKm} km · {preferences.minRating.toFixed(1)}+ rating
                      {preferences.tags.length > 0 ? ` · ${preferences.tags.join(', ')}` : ''}
                    </p>
                  </div>
                )}

                {/* Quick Vibe Filter Chips + Surprise Me Roulette (client-side only) */}
                {!searching && hasSearched && cafes.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div
                        className="flex flex-wrap items-center gap-1.5"
                        role="group"
                        aria-label="Quick vibe filters"
                      >
                        <button
                          type="button"
                          aria-pressed={
                            quickVibe === 'all' &&
                            budgetChip === 'all' &&
                            !filters.openNowOnly &&
                            ambienceFilter === null
                          }
                          onClick={() => {
                            setQuickVibe('all');
                            setBudgetChip('all');
                            setAmbienceFilter(null);
                            setFilters((prev) => ({...prev, openNowOnly: false}));
                          }}
                          className={`px-3 py-1.5 min-h-[36px] rounded-full border text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                            quickVibe === 'all' &&
                            budgetChip === 'all' &&
                            !filters.openNowOnly &&
                            ambienceFilter === null
                              ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] border-[#332118] dark:border-[#C86D4D] shadow-xs'
                              : 'bg-[#F2E9DB] dark:bg-[#2B1E17] text-[#332118] dark:text-[#F2E9DB] border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
                          }`}
                        >
                          All
                        </button>

                        <button
                          type="button"
                          aria-pressed={filters.openNowOnly}
                          onClick={() =>
                            setFilters((prev) => ({...prev, openNowOnly: !prev.openNowOnly}))
                          }
                          className={`px-3 py-1.5 min-h-[36px] rounded-full border text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                            filters.openNowOnly
                              ? 'bg-[#4F6F52] text-white border-[#4F6F52] shadow-xs'
                              : 'bg-[#F2E9DB] dark:bg-[#2B1E17] text-[#332118] dark:text-[#F2E9DB] border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#4F6F52]'
                          }`}
                        >
                          Open Now
                        </button>

                        {(
                          [
                            {id: 'cozy_aesthetic', label: 'Cozy / Aesthetic'},
                            {id: 'top_rated', label: 'Top Rated (4.3+)'},
                            {id: 'quiet_study', label: 'Quiet / Study'},
                          ] as const
                        ).map((chip) => {
                          const active = quickVibe === chip.id;
                          return (
                            <button
                              key={chip.id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setQuickVibe((prev) => (prev === chip.id ? 'all' : chip.id))
                              }
                              className={`px-3 py-1.5 min-h-[36px] rounded-full border text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                                active
                                  ? 'bg-[#A85538] dark:bg-[#C86D4D] text-white border-[#A85538] dark:border-[#C86D4D] shadow-xs'
                                  : 'bg-[#F2E9DB] dark:bg-[#2B1E17] text-[#332118] dark:text-[#F2E9DB] border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
                              }`}
                            >
                              {chip.label}
                            </button>
                          );
                        })}
                      </div>

                      <button
                        type="button"
                        onClick={handleSpinExplore}
                        disabled={rankedCafes.length === 0}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 min-h-[36px] rounded-full bg-gradient-to-br from-[#B86748] to-[#9E5035] dark:from-[#C86D4D] dark:to-[#A85538] text-white text-xs font-semibold hover:brightness-105 hover:-translate-y-0.5 disabled:opacity-45 disabled:hover:translate-y-0 transition-all cursor-pointer shadow-[0_3px_10px_rgba(168,85,56,0.26)] whitespace-nowrap shrink-0"
                      >
                        <CupSoda className="w-3.5 h-3.5" aria-hidden="true" />
                        Spin the Cup
                      </button>
                    </div>

                    {/* Budget tier filter row */}
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      role="group"
                      aria-label="Budget sections"
                    >
                      <span className="text-[11px] font-medium text-[#7A6555] dark:text-[#C8B6A4] mr-1">
                        Budget:
                      </span>
                      {(
                        [
                          {id: 'all', label: 'All prices'},
                          {id: 'under_300', label: 'Under ₹300'},
                          {id: '300_700', label: '₹300–₹700'},
                          {id: 'treat_yourself', label: 'Treat yourself'},
                        ] as const
                      ).map((tier) => {
                        const active = budgetChip === tier.id;
                        return (
                          <button
                            key={tier.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setBudgetChip((prev) =>
                                prev === tier.id && tier.id !== 'all' ? 'all' : tier.id,
                              )
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[32px] rounded-full border text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                              active
                                ? 'bg-[#3B2A20] dark:bg-[#C86D4D] text-[#FFFCF8] border-[#3B2A20] dark:border-[#C86D4D] shadow-xs'
                                : 'bg-[#FAF5ED] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
                            }`}
                          >
                            <span>{tier.label}</span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Ambience & Group quick filter row */}
                    <div
                      className="flex flex-wrap items-center gap-1.5"
                      role="group"
                      aria-label="Ambience and group vibe filters"
                    >
                      <span className="text-[11px] font-medium text-[#7A6555] dark:text-[#C8B6A4] mr-1">
                        Going with:
                      </span>
                      {AMBIENCE_GROUP_OPTIONS.map((opt) => {
                        const active = ambienceFilter === opt.id;
                        const OptIcon = opt.Icon;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() =>
                              setAmbienceFilter((prev) => (prev === opt.id ? null : opt.id))
                            }
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 min-h-[32px] rounded-full border text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                              active
                                ? 'bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] border-[#332118] dark:border-[#C86D4D] shadow-xs'
                                : 'bg-[#FAF5ED] dark:bg-[#221812] text-[#332118] dark:text-[#F2E9DB] border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A85538] dark:hover:border-[#C86D4D]'
                            }`}
                          >
                            <OptIcon
                              className={`w-3 h-3 shrink-0 ${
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
                )}

                {!searching && hasSearched && !searchError && rankedCafes.length === 0 && (
                  <div className="rounded-2xl border border-[#DFD3C3] dark:border-[#4A372B] bg-[#FFFCF8] dark:bg-[#2B1E17] p-7 sm:p-8 journal-card-shadow flex flex-col items-center text-center space-y-3">
                    <CoffeeEmptyIllustration className="w-28 h-24" />
                    <h2 className="font-display text-2xl font-semibold text-[#332118] dark:text-[#F2E9DB]">
                      No cafes match right now
                    </h2>
                    <p className="text-sm text-[#6E5B4F] dark:text-[#C8B6A4] max-w-md leading-relaxed">
                      {cafes.length === 0
                        ? `No cafes showed up within ${filters.radiusKm} km—try expanding your radius for a wider sweep.`
                        : `${cafes.length} cafes were found nearby, but your current filters hid them all.`}
                    </p>
                    <div className="flex flex-wrap justify-center gap-2 pt-1">
                      {filters.radiusKm < 5 && (
                        <button
                          type="button"
                          onClick={() => void handleWiderRadius(filters.radiusKm === 1 ? 3 : 5)}
                          className="px-4 py-2 min-h-[40px] rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white text-xs font-medium hover:bg-[#8F442B] dark:hover:bg-[#B25C3E] transition-colors cursor-pointer"
                        >
                          Search wider ({filters.radiusKm === 1 ? '3 km' : '5 km'})
                        </button>
                      )}
                      {cafes.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setBudgetChip('all');
                            setQuickVibe('all');
                            setAmbienceFilter(null);
                            setFilters((prev) => ({
                              ...prev,
                              openNowOnly: false,
                              minRating: 0,
                              maxBudget: 4,
                            }));
                          }}
                          className="px-4 py-2 min-h-[40px] rounded-full border border-[#E2D5C5] dark:border-[#4A372B] bg-[#F4ECE1] dark:bg-[#221812] text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#332118] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
                        >
                          Clear filters
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {!searching && rankedCafes.length > 0 && (
                  <>
                    <div className="flex items-center justify-between text-xs text-[#6E5B4F] dark:text-[#C8B6A4] px-1 tabular-nums">
                      <span>
                        Showing {rankedCafes.length} of {cafes.length} cafes
                      </span>
                      <span>
                        {filters.sortBy === 'best_match'
                          ? 'Sorted by best match'
                          : filters.sortBy === 'rating'
                            ? 'Sorted by rating'
                            : 'Sorted by distance'}
                      </span>
                    </div>

                    <div className="space-y-3">
                      {rankedCafes.map((ranked, index) => {
                        const topIdx = topMatchIds.indexOf(ranked.cafe.id);
                        return (
                          <div
                            key={ranked.cafe.id}
                            ref={(el) => {
                              cardRefs.current[ranked.cafe.id] = el;
                            }}
                          >
                            <CafeCard
                              ranked={ranked}
                              topRank={topIdx !== -1 ? topIdx + 1 : undefined}
                              ownerCoverUrl={ownerCoverById[ranked.cafe.id] ?? null}
                              isSelected={selectedCafeId === ranked.cafe.id}
                              isRouteActive={activeRouteCafeId === ranked.cafe.id}
                              routeMap={searchArea ? routesByKey[routeCacheKey(ranked.cafe.id)] : undefined}
                              favourite={favouritesById[ranked.cafe.id]}
                              showReason={showTopMatches && topIdx !== -1}
                              isOffline={isOffline}
                              priority={false}
                              autoLoadPhoto={true}
                              matchesTaste={
                                tasteProfile
                                  ? matchesTasteProfile(
                                      ranked.cafe,
                                      favouritesById[ranked.cafe.id],
                                      tasteProfile,
                                    )
                                  : false
                              }
                              onSelect={() => {
                                setSelectedCafeId(ranked.cafe.id);
                                setInfoWindowCafeId(ranked.cafe.id);
                              }}
                              onShowRoute={() => handleShowRoute(ranked.cafe.id)}
                              onToggleSave={() => handleToggleSave(ranked.cafe.id)}
                              onShareSpot={() =>
                                void handleShareSpot(ranked.cafe, favouritesById[ranked.cafe.id])
                              }
                              onOpenDetails={() => void handleOpenDetails(ranked.cafe.id)}
                            />
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
                  </>
                )}
              </div>

              {/* Map Column */}
              <div className="lg:col-span-6 order-1 lg:order-2 lg:sticky lg:top-20 flex flex-col gap-3">
                <div className="h-[360px] lg:h-[calc(100vh-120px)]">
                  <CafeMap
                    searchArea={searchArea}
                    cafes={isCravingMode ? cravingRankedCafes : rankedCafes}
                    topMatchIds={isCravingMode ? [] : topMatchIds}
                    selectedCafeId={selectedCafeId}
                    infoWindowCafeId={infoWindowCafeId}
                    activeRoute={activeRouteEstimate}
                    activeRouteCafeId={activeRouteCafeId}
                    activeRouteDestination={activeRouteCafe ? activeRouteCafe.location : null}
                    activeTravelMode={activeTravelMode}
                    quotaExceeded={mapQuotaFallback}
                    mapIdUnavailable={mapIdUnavailable}
                    isOffline={isOffline}
                    mapsLoadError={mapsLoadError}
                    onMapIdUnavailable={() => {
                      (window as Window & {__gmpMapIdUnavailable?: boolean}).__gmpMapIdUnavailable = true;
                      setMapIdUnavailable(true);
                    }}
                    onViewFavourites={() => setView('favourites')}
                    onRetryLiveMap={() => {
                      const w = window as Window & {
                        __gmpQuotaExceeded?: boolean;
                        __gmpMapIdUnavailable?: boolean;
                      };
                      w.__gmpQuotaExceeded = false;
                      w.__gmpMapIdUnavailable = false;
                      setMapQuotaFallback(false);
                      setMapIdUnavailable(false);
                      setMapsLoadError(false);
                      window.dispatchEvent(new CustomEvent('gmp-retry-maps'));
                    }}
                    onSelectCafe={handleSelectCardOrPin}
                    onShowRoute={(id) => handleShowRoute(id)}
                    onOpenDetails={(id) => void handleOpenDetails(id)}
                  />
                </div>
              </div>
            </div>
            </div>
        </div>
      </main>

      <footer className="relative z-10 border-t border-[#DFD1C0] dark:border-[#3D2C22] bg-[#F5ECE0]/90 dark:bg-[#19110D]/95 py-6 px-4 sm:px-6 mt-10">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
          <p>
            Cafe details and maps are fetched live from OpenStreetMap. Only your saved Place IDs, personal notes, tags, and dates are stored in your Supabase account.
          </p>
          <div className="flex items-center gap-3 shrink-0">
            <PWAInstallButton />
            <p className="whitespace-nowrap shrink-0">
              Powered by OpenStreetMap
            </p>
          </div>
        </div>
      </footer>

      <CafeDetailDrawer
        ranked={detailRanked}
        favourite={detailRanked ? favouritesById[detailRanked.cafe.id] : undefined}
        routeMap={detailRouteMap}
        menuState={detailRanked ? menuByCafeId[detailRanked.cafe.id] : undefined}
        ownerData={
          detailRanked && ownerDataById[detailRanked.cafe.id]
            ? ownerDataById[detailRanked.cafe.id]
            : {status: 'idle', profile: null, photos: [], menuItems: []}
        }
        activeTravelMode={activeTravelMode}
        isRouteActive={Boolean(detailRanked && activeRouteCafeId === detailRanked.cafe.id)}
        loadingExtras={loadingDetailExtras}
        activeCraving={isCravingMode ? foodPrefs.activeCraving : ''}
        isOffline={isOffline}
        isSignedIn={Boolean(user)}
        onRequireAuth={() => {
          setDetailCafeId(null);
          openLandingLogin(true);
        }}
        onClose={() => setDetailCafeId(null)}
        onShowRoute={(id, mode) => handleShowRoute(id, mode)}
        onRetryMenu={handleRetryMenu}
        onRetryDetails={(id) => void handleRetryDetails(id)}
        onOwnerDataUpdated={handleOwnerDataUpdated}
        onCafeHoursUpdated={(placeId, weekdayDescriptions, isOpenNow) => {
          const patch = (list: LiveCafe[]) =>
            list.map((c) =>
              c.id === placeId
                ? {...c, weekdayDescriptions, isOpenNow}
                : c,
            );
          setCafes((prev) => patch(prev));
          setCravingResults((prev) => patch(prev));
        }}
        onSaveFavourite={handleSaveFavouriteNotes}
        onRemoveFavourite={handleRemoveFavourite}
        onShareToast={showShareToast}
      />

      <SpinTheCupModal
        open={spinCupContext !== null}
        candidates={spinCupContext?.candidates ?? []}
        sourceLabel={spinCupContext?.sourceLabel ?? 'Filtered cafes'}
        activeCraving={spinCupContext?.activeCraving ?? ''}
        searchArea={searchArea}
        routesByKey={routesByKey}
        onOpenDetails={(placeId) => void handleOpenDetails(placeId)}
        onClose={() => setSpinCupContext(null)}
      />

      <TasteProfileQuizModal
        open={tasteQuizOpen}
        initialProfile={tasteProfile}
        onClose={() => setTasteQuizOpen(false)}
        onSave={(nextProfile) => {
          setTasteProfile(nextProfile);
          saveTasteProfile(nextProfile);
          setTasteQuizDismissed(true);
          saveTasteQuizDismissed(true);
          showShareToast('Taste vibe saved! Matching spots are highlighted.');
        }}
        onClear={() => {
          setTasteProfile(null);
          clearTasteProfile();
          showShareToast('Taste vibe cleared.');
        }}
      />

      {signInPromptOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="signin-required-title"
          className="fixed inset-0 z-50 bg-[#1E1510]/60 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setSignInPromptOpen(false)}
        >
          <div
            className="max-w-md w-full rounded-2xl border-[1.5px] border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] p-6 shadow-[0_18px_50px_rgba(30,21,16,0.32)] space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <h2
              id="signin-required-title"
              className="font-display text-2xl font-semibold text-[#332118] dark:text-[#F2E9DB]"
            >
              Sign in to save favourites
            </h2>
            <p className="text-sm text-[#6E5B4F] dark:text-[#C8B6A4] leading-relaxed">
              Guests can search and explore nearby cafes freely. Sign in or create an account to save your favourite places, personal notes, tags, and Top 3.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setSignInPromptOpen(false);
                  openLandingLogin(true);
                }}
                className="flex-1 px-5 py-2.5 min-h-[42px] rounded-full bg-[#A85538] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-sm font-semibold hover:bg-[#8F442B] transition-colors cursor-pointer"
              >
                Sign in / Create account
              </button>
              <button
                type="button"
                onClick={() => setSignInPromptOpen(false)}
                className="flex-1 px-5 py-2.5 min-h-[42px] rounded-full border border-[#DFCCB8] dark:border-[#4A372B] bg-[#F2E9DB] dark:bg-[#221812] text-sm font-medium text-[#332118] dark:text-[#F2E9DB] hover:border-[#A85538] transition-colors cursor-pointer"
              >
                Continue as guest
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clipboard Share Toast */}
      {shareToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[60] inline-flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#332118] dark:bg-[#C86D4D] text-[#FFFCF8] text-xs sm:text-sm font-medium shadow-[0_10px_28px_rgba(30,21,16,0.35)] border border-[#A85538]/40 dark:border-[#E5B89E]/40 whitespace-nowrap"
        >
          <Check className="w-4 h-4 text-[#A9D6AD] dark:text-white shrink-0" aria-hidden="true" />
          <span>{shareToast}</span>
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <CafeFinderWorkspace />
      </AuthProvider>
    </ErrorBoundary>
  );
}
