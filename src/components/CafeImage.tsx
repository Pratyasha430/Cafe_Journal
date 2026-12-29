import {useEffect, useMemo, useRef, useState} from 'react';
import {
  BedDouble,
  CakeSlice,
  Camera,
  Coffee,
  Croissant,
  CupSoda,
  Pizza,
  UtensilsCrossed,
} from 'lucide-react';
import {
  acquirePlacesPhotoSlot,
  getCachedWorkingPhotoUrl,
  isBlockedPhotoUrl,
  isGooglePlacesMediaUrl,
  isManualPhotoRequested,
  isPlacePhotoFailed,
  isPlacesPhotoAlreadyLoaded,
  markPlacePhotoFailed,
  markPlacePhotoLoadedForId,
  notifyPlacesPhotoLoadError,
  requestManualPhotoLoad,
} from '../lib/placePhotos';
import type {PhotoCredit} from '../lib/types';

interface CafeImageProps {
  /** Google Place ID used to cache successfully loaded photos cleanly across filters. */
  placeId?: string;
  /** Verified owner-uploaded photo URL (Firebase Storage). */
  primaryUrl?: string | null;
  /** Real venue photo URL returned live from Google Places API (New) photo.getURI(). */
  placesPhotoUrl?: string | null;
  /** Author attribution metadata returned with Google Places photos. */
  placesAttribution?: PhotoCredit | null;
  /** Optional non-proxy backup photo URLs (excluding blocked/proxy domains). */
  fallbackPhotoUrls?: string[];
  /** Cafe/restaurant name used for monogram initials and category inference */
  cafeName?: string;
  /** Google Places primaryType used to pick the matching cafe/food icon & category label */
  primaryType?: string;
  /** Optional cafe street address */
  address?: string;
  /** Optional cafe coordinates */
  lat?: number;
  lng?: number;
  /** Optional official website URL */
  websiteUri?: string;
  /** True for eager loading priority when an explicit photo load is requested */
  priority?: boolean;
  /** Whether to auto-load uncached Google Places photos; defaults to false (parchment placeholder + Load Photo button) */
  autoLoad?: boolean;
  /** Thumbnail max width (400-600px recommended for card thumbnails) */
  thumbMaxWidth?: number;
  alt: string;
  className?: string;
  label?: string;
  showLabel?: boolean;
}

function getCategoryMeta(
  primaryType?: string,
  cafeName?: string,
): {Icon: typeof Coffee; categoryLabel: string} {
  const name = (cafeName || '').toLowerCase();
  const type = (primaryType || '').toLowerCase();

  if (/\b(hotel|inn|lodge|resort|stay|guest\s*house|hostel)\b/.test(name) || type.includes('lodging') || type.includes('hotel')) {
    return {Icon: BedDouble, categoryLabel: 'HOTEL'};
  }
  if (/\b(pizza|pizzeria|domino)\b/.test(name) || type.includes('pizza')) {
    return {Icon: Pizza, categoryLabel: 'PIZZA'};
  }
  if (/\b(tea|chai|matcha|teapot|cha\b|chayer|juice|shake|smoothie|boba)\b/.test(name) || type.includes('tea')) {
    return {Icon: CupSoda, categoryLabel: 'TEA & CAFE'};
  }
  if (/\b(bakery|bakehouse|croissant|bread|bun|pastry|patisserie|mio\s*amore|monginis)\b/.test(name) || type.includes('bakery')) {
    return {Icon: Croissant, categoryLabel: 'BAKERY'};
  }
  if (/\b(cake|dessert|gelato|ice\s*cream|sweet|mithai|donut|cookie|waffle|confection|baskin)\b/.test(name) || type.includes('dessert') || type.includes('ice_cream') || type.includes('confectionery')) {
    return {Icon: CakeSlice, categoryLabel: 'DESSERT'};
  }
  if (/\b(restaurant|restro|bistro|kitchen|diner|eatery|dining|grill|biryani|curry|tandoor|dhaba|fuchka|phuchka|chaat|momo|burger|kfc|mcdonald|subway|haldiram)\b/.test(name) || type.includes('restaurant') || type.includes('meal_takeaway') || type.includes('diner') || type.includes('bistro')) {
    return {Icon: UtensilsCrossed, categoryLabel: 'DINING'};
  }
  return {Icon: Coffee, categoryLabel: 'CAFE'};
}

function getInitials(name?: string): string {
  if (!name) return 'CJ';
  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0 && !/^(the|a|an|of|and|by|at|in)$/i.test(w));
  if (words.length === 0) return name.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || 'CJ';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/**
 * Prioritizes:
 * 1. Verified owner-uploaded photo (Firebase Storage)
 * 2. Cached working URL by placeId (memory / localStorage) or live Google Places SDK photo.getURI() URL
 *    — Uncached cards show the parchment monogram placeholder + Load Photo button; requested/drawer photos load 1 at a time (600ms delay).
 * 3. Immediate hide + clean parchment illustrated cafe placeholder on 429/404 (no retry loops, no broken proxies).
 */
export function CafeImage({
  placeId,
  primaryUrl,
  placesPhotoUrl,
  placesAttribution,
  fallbackPhotoUrls,
  cafeName,
  primaryType,
  priority = false,
  autoLoad = false,
  thumbMaxWidth = 480,
  alt,
  className = 'w-full h-full object-cover',
  label,
  showLabel = false,
}: CafeImageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const slotReleaseRef = useRef<(() => void) | null>(null);
  const [inView, setInView] = useState(priority);
  const [manualRequested, setManualRequested] = useState(() => isManualPhotoRequested(placeId));
  const [ownerFailed, setOwnerFailed] = useState(false);
  const [placesFailed, setPlacesFailed] = useState(false);
  const [queuedPlacesSrc, setQueuedPlacesSrc] = useState<string | null>(null);
  const [imgLoaded, setImgLoaded] = useState(false);

  const safePrimaryUrl =
    primaryUrl && !isBlockedPhotoUrl(primaryUrl) && !isPlacePhotoFailed(primaryUrl)
      ? primaryUrl
      : null;

  const activePlacesUrl = useMemo(() => {
    const cached = getCachedWorkingPhotoUrl(placeId);
    if (cached && !isPlacePhotoFailed(cached) && !isBlockedPhotoUrl(cached)) {
      return cached;
    }
    if (placesPhotoUrl && !isPlacePhotoFailed(placesPhotoUrl) && !isBlockedPhotoUrl(placesPhotoUrl)) {
      return placesPhotoUrl;
    }
    if (Array.isArray(fallbackPhotoUrls)) {
      for (const candidate of fallbackPhotoUrls) {
        if (candidate && !isPlacePhotoFailed(candidate) && !isBlockedPhotoUrl(candidate)) {
          return candidate;
        }
      }
    }
    return null;
  }, [placeId, placesPhotoUrl, fallbackPhotoUrls]);

  useEffect(() => {
    setManualRequested(isManualPhotoRequested(placeId));
    if (!placeId || typeof window === 'undefined') return;
    const onUnlock = (event: Event) => {
      const custom = event as CustomEvent<string>;
      if (custom.detail === placeId) {
        setManualRequested(true);
      }
    };
    const onFailed = (event: Event) => {
      const custom = event as CustomEvent<{placeId?: string; url?: string}>;
      if (
        custom.detail?.placeId === placeId &&
        (!custom.detail?.url || custom.detail.url === activePlacesUrl)
      ) {
        setPlacesFailed(true);
      }
    };
    window.addEventListener('cafe-manual-photo-unlock', onUnlock);
    window.addEventListener('cafe-photo-failed', onFailed);
    return () => {
      window.removeEventListener('cafe-manual-photo-unlock', onUnlock);
      window.removeEventListener('cafe-photo-failed', onFailed);
    };
  }, [placeId, activePlacesUrl]);

  useEffect(() => {
    if (priority || manualRequested) {
      setInView(true);
      return;
    }
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      {rootMargin: '200px'},
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [priority, manualRequested, placeId]);

  useEffect(() => {
    setOwnerFailed(false);
  }, [safePrimaryUrl]);

  useEffect(() => {
    setPlacesFailed(false);
  }, [activePlacesUrl]);

  const needsOwner = Boolean(safePrimaryUrl) && !ownerFailed;
  const isCachedPlacesPhoto = Boolean(
    activePlacesUrl &&
      ((placeId && getCachedWorkingPhotoUrl(placeId) === activePlacesUrl) ||
        isPlacesPhotoAlreadyLoaded(activePlacesUrl)),
  );
  const canLoadPlacesPhoto =
    autoLoad ||
    manualRequested ||
    isCachedPlacesPhoto ||
    !isGooglePlacesMediaUrl(activePlacesUrl);

  // Acquire a strictly sequential slot (1 at a time, 600ms delay) before loading uncached Google Places /media URLs
  useEffect(() => {
    if (slotReleaseRef.current) {
      slotReleaseRef.current();
      slotReleaseRef.current = null;
    }
    if (needsOwner || !activePlacesUrl || placesFailed || !canLoadPlacesPhoto || !inView) {
      setQueuedPlacesSrc(null);
      return;
    }
    if (!isGooglePlacesMediaUrl(activePlacesUrl) || isPlacesPhotoAlreadyLoaded(activePlacesUrl)) {
      setQueuedPlacesSrc(activePlacesUrl);
      return;
    }

    const controller = new AbortController();
    setQueuedPlacesSrc(null);
    void acquirePlacesPhotoSlot(
      activePlacesUrl,
      manualRequested ? 1 : priority ? 2 : 3,
      controller.signal,
    )
      .then((release) => {
        if (controller.signal.aborted) {
          release();
          return;
        }
        slotReleaseRef.current = release;
        setQueuedPlacesSrc(activePlacesUrl);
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
  }, [needsOwner, activePlacesUrl, placesFailed, canLoadPlacesPhoto, inView, priority, manualRequested]);

  const activeImgSrc = needsOwner
    ? safePrimaryUrl
    : !placesFailed
      ? queuedPlacesSrc
      : null;

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImgLoaded(true);
    } else {
      setImgLoaded(false);
    }
  }, [activeImgSrc]);

  const imgLoadingAttr = priority ? 'eager' : 'lazy';
  const imgFetchPriority = priority ? 'high' : 'auto';
  const imgDecoding = priority ? 'sync' : 'async';
  const widthAttr = thumbMaxWidth;
  const heightAttr = Math.round(thumbMaxWidth * 0.75);

  const shimmerLayer = !imgLoaded ? (
    <div
      aria-hidden="true"
      className="absolute inset-0 bg-gradient-to-r from-[#F3E9DA] via-[#E6D8C3] to-[#F3E9DA] dark:from-[#2B1E17] dark:via-[#3A2920] dark:to-[#2B1E17] animate-pulse"
    />
  ) : null;

  // 1. Verified owner-uploaded photo always takes highest priority
  if (needsOwner && safePrimaryUrl) {
    return (
      <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-[#F3E9DA] dark:bg-[#261B15]">
        {shimmerLayer}
        <img
          ref={imgRef}
          src={safePrimaryUrl}
          alt={alt}
          width={widthAttr}
          height={heightAttr}
          loading={imgLoadingAttr}
          fetchPriority={imgFetchPriority}
          decoding={imgDecoding}
          onLoad={() => setImgLoaded(true)}
          onError={() => {
            markPlacePhotoFailed(placeId, safePrimaryUrl);
            setOwnerFailed(true);
          }}
          className={`${className} transition-all duration-300 ease-out group-hover:scale-105 ${
            imgLoaded ? 'opacity-100' : 'opacity-0'
          }`}
        />
        {showLabel && label && (
          <div className="bg-[#3B2A20]/80 text-[#FFFCF6] text-[10px] leading-tight px-2 py-1 absolute bottom-0 left-0 right-0 truncate">
            {label}
          </div>
        )}
      </div>
    );
  }

  // 2. Direct Google Places SDK photo (cached by placeId, queued strictly 1 at a time with 600ms delay)
  if (activePlacesUrl && !placesFailed && canLoadPlacesPhoto) {
    const attrName = placesAttribution?.displayName;
    return (
      <div ref={containerRef} className="relative w-full h-full overflow-hidden bg-[#F3E9DA] dark:bg-[#261B15]">
        {shimmerLayer}
        {queuedPlacesSrc && (
          <img
            ref={imgRef}
            src={queuedPlacesSrc}
            alt={alt}
            width={widthAttr}
            height={heightAttr}
            loading={imgLoadingAttr}
            fetchPriority={imgFetchPriority}
            decoding={imgDecoding}
            onLoad={() => {
              markPlacePhotoLoadedForId(placeId, activePlacesUrl);
              if (slotReleaseRef.current) {
                slotReleaseRef.current();
                slotReleaseRef.current = null;
              }
              setImgLoaded(true);
            }}
            onError={() => {
              if (slotReleaseRef.current) {
                slotReleaseRef.current();
                slotReleaseRef.current = null;
              }
              if (isGooglePlacesMediaUrl(activePlacesUrl)) {
                notifyPlacesPhotoLoadError();
              }
              markPlacePhotoFailed(placeId, activePlacesUrl);
              setPlacesFailed(true);
            }}
            className={`${className} transition-all duration-300 ease-out group-hover:scale-105 ${
              imgLoaded ? 'opacity-100' : 'opacity-0'
            }`}
          />
        )}
        {attrName && imgLoaded && (
          <div
            title={`Photo by ${attrName}`}
            className="bg-[#3B2A20]/70 text-[#FFFCF6]/95 text-[9px] leading-tight px-2 py-0.5 absolute bottom-0 left-0 right-0 truncate"
          >
            Photo: {attrName}
          </div>
        )}
      </div>
    );
  }

  // 3. Clean espresso-and-parchment illustrated cafe placeholder (no retry loops, optional Load Photo button when deferred)
  const {Icon, categoryLabel} = getCategoryMeta(primaryType, cafeName);
  const initials = getInitials(cafeName);
  const showLoadPhotoButton = Boolean(activePlacesUrl && !placesFailed && !canLoadPlacesPhoto);

  return (
    <div
      ref={containerRef}
      className="relative w-full h-full overflow-hidden flex flex-col items-center justify-center bg-gradient-to-br from-[#F3E9DA] via-[#EDE0CB] to-[#E6D8C3] dark:from-[#32231B] dark:via-[#281B14] dark:to-[#1F150F] border-b sm:border-b-0 sm:border-r border-[#E4D5C1]/80 dark:border-[#4A372B] select-none px-3 py-3"
      role={showLoadPhotoButton ? undefined : 'img'}
      aria-label={showLoadPhotoButton ? undefined : alt}
    >
      {/* Subtle paper ring & warm corner highlight */}
      <div
        aria-hidden="true"
        className="absolute -top-6 -right-6 w-24 h-24 rounded-full bg-[#FFF9F0]/65 dark:bg-[#A34A30]/15 blur-lg pointer-events-none"
      />
      <div
        aria-hidden="true"
        className="absolute inset-2.5 rounded-xl border border-[#D8C3AA]/55 dark:border-[#5C4537]/45 pointer-events-none"
      />

      <div className="relative z-10 flex flex-col items-center gap-1.5 transition-transform duration-300 ease-out group-hover:scale-105">
        <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl border border-[#D6BFAA] dark:border-[#5E4537] bg-[#FFF9F0]/90 dark:bg-[#221711]/90 shadow-[0_3px_10px_rgba(59,42,32,0.08)] flex flex-col items-center justify-center gap-0.5">
          <span className="font-display text-lg sm:text-xl font-semibold leading-none tracking-wide text-[#3B2A20] dark:text-[#F3E9DA]">
            {initials}
          </span>
          <Icon className="w-3.5 h-3.5 text-[#A34A30] dark:text-[#E08A68] mt-0.5" aria-hidden="true" />
        </div>

        <span className="inline-flex items-center gap-1 text-[10px] font-semibold tracking-[0.14em] text-[#7A5D4B] dark:text-[#C8B6A4] uppercase">
          {categoryLabel}
        </span>

        {showLoadPhotoButton && (
          <button
            type="button"
            aria-label={`Load photo for ${cafeName || alt}`}
            onClick={(e) => {
              e.stopPropagation();
              requestManualPhotoLoad(placeId);
              setManualRequested(true);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.stopPropagation();
              }
            }}
            className="mt-1 inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[#D4B59E] dark:border-[#5E4537] bg-[#FFF9F0]/95 dark:bg-[#2B1E17]/95 text-[11px] font-medium text-[#3B2A20] dark:text-[#F3E9DA] hover:border-[#A34A30] hover:text-[#A34A30] dark:hover:border-[#E08A68] dark:hover:text-[#E08A68] shadow-xs transition-colors cursor-pointer"
          >
            <Camera className="w-3 h-3 shrink-0" aria-hidden="true" />
            <span>Load Photo</span>
          </button>
        )}
      </div>
    </div>
  );
}
