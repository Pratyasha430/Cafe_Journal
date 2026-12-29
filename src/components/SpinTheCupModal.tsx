import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  Bike,
  Coffee,
  ExternalLink,
  MapPin,
  RefreshCw,
  Star,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import {buildDirectionsUrl} from '../lib/places';
import {
  buildModeDirectionsUrl,
  getBikeEstimateFromDistanceKm,
} from '../lib/routes';
import type {
  CafeRouteMap,
  FavouriteRecord,
  LiveCafe,
  OwnerMenuItemDoc,
  SearchArea,
} from '../lib/types';
import {CafeImage} from './CafeImage';

export interface SpinCupCandidate {
  placeId: string;
  cafe: LiveCafe | null;
  distanceKm?: number;
  fav?: FavouriteRecord;
  ownerCoverUrl?: string | null;
  menuItems?: OwnerMenuItemDoc[];
}

interface SpinTheCupModalProps {
  open: boolean;
  candidates: SpinCupCandidate[];
  sourceLabel: string;
  activeCraving?: string;
  searchArea?: SearchArea | null;
  routesByKey?: Record<string, CafeRouteMap>;
  onOpenDetails?: (placeId: string) => void;
  onClose: () => void;
}

function haversineKm(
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

export function SpinTheCupModal({
  open,
  candidates,
  sourceLabel,
  activeCraving = '',
  searchArea = null,
  routesByKey = {},
  onOpenDetails,
  onClose,
}: SpinTheCupModalProps) {
  const [spinning, setSpinning] = useState(false);
  const [shuffleName, setShuffleName] = useState('');
  const [winnerId, setWinnerId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);

  const clearTimers = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const triggerSpin = useCallback(
    (excludePlaceId: string | null) => {
      clearTimers();
      if (candidates.length === 0) {
        setWinnerId(null);
        setSpinning(false);
        return;
      }

      const pool =
        candidates.length > 1 && excludePlaceId
          ? candidates.filter((c) => c.placeId !== excludePlaceId)
          : candidates;
      const chosen = pool[Math.floor(Math.random() * pool.length)];

      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;

      if (reducedMotion || candidates.length === 1) {
        setWinnerId(chosen.placeId);
        setSpinning(false);
        setShuffleName('');
        return;
      }

      setSpinning(true);
      let step = 0;
      setShuffleName(candidates[0].cafe?.displayName || 'Brewing a spot...');
      intervalRef.current = window.setInterval(() => {
        step += 1;
        const preview = candidates[step % candidates.length];
        setShuffleName(preview.cafe?.displayName || 'Picking your corner...');
      }, 85);

      timerRef.current = window.setTimeout(() => {
        clearTimers();
        setWinnerId(chosen.placeId);
        setSpinning(false);
        setShuffleName('');
      }, 720);
    },
    [candidates, clearTimers],
  );

  useEffect(() => {
    if (!open) {
      clearTimers();
      setSpinning(false);
      setWinnerId(null);
      return;
    }
    triggerSpin(null);
    return clearTimers;
  }, [open, triggerSpin, clearTimers]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const winner = useMemo(
    () => candidates.find((c) => c.placeId === winnerId) ?? candidates[0] ?? null,
    [candidates, winnerId],
  );

  const computedDistanceKm = useMemo(() => {
    if (!winner) return null;
    if (typeof winner.distanceKm === 'number' && Number.isFinite(winner.distanceKm)) {
      return winner.distanceKm;
    }
    if (searchArea && winner.cafe) {
      return haversineKm(
        {lat: searchArea.lat, lng: searchArea.lng},
        winner.cafe.location,
      );
    }
    return null;
  }, [winner, searchArea]);

  const bikeSummary = useMemo(() => {
    if (computedDistanceKm === null || !winner) return null;
    const routeKey = searchArea
      ? `${winner.placeId}:${searchArea.lat.toFixed(4)},${searchArea.lng.toFixed(4)}`
      : '';
    const routeMap = routeKey ? routesByKey[routeKey] : undefined;
    return getBikeEstimateFromDistanceKm(computedDistanceKm, routeMap?.BICYCLING);
  }, [computedDistanceKm, winner, searchArea, routesByKey]);

  const dishSuggestion = useMemo(() => {
    if (!winner) return '';
    if (activeCraving.trim()) {
      return activeCraving.trim();
    }
    if (winner.fav?.orderedDish?.trim()) {
      return winner.fav.orderedDish.trim();
    }
    if (winner.fav?.mustTryItems && winner.fav.mustTryItems.length > 0) {
      return winner.fav.mustTryItems[0];
    }
    if (winner.menuItems && winner.menuItems.length > 0) {
      return winner.menuItems[0].name;
    }
    return '';
  }, [winner, activeCraving]);

  const directionsHref = useMemo(() => {
    if (!winner) return '#';
    if (winner.cafe) {
      if (searchArea) {
        return buildModeDirectionsUrl(
          {lat: searchArea.lat, lng: searchArea.lng},
          winner.cafe.location,
          winner.cafe.id,
          'BICYCLING',
        );
      }
      return buildDirectionsUrl(winner.cafe);
    }
    const url = new URL('https://www.google.com/maps/search/');
    url.searchParams.set('api', '1');
    url.searchParams.set('query', 'cafe');
    url.searchParams.set('query_place_id', winner.placeId);
    return url.toString();
  }, [winner, searchArea]);

  if (!open || candidates.length === 0) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="spin-cup-title"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#1E1510]/55 dark:bg-black/70 backdrop-blur-[2px] p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border-[1.5px] border-[#D4B59E] dark:border-[#5C4537] bg-[#F3E9DA] dark:bg-[#2B1E17] shadow-[0_24px_60px_rgba(30,21,16,0.35)] overflow-hidden"
      >
        {/* Modal Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#DFCCB8] dark:border-[#4A372B] bg-[#FAF4EA] dark:bg-[#241913]">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#A34A30] dark:text-[#E08A68]">
              Spin the Cup · {sourceLabel}
            </p>
            <h2
              id="spin-cup-title"
              className="font-display text-xl font-semibold text-[#3B2A20] dark:text-[#F3E9DA]"
            >
              {spinning ? 'Choosing your next coffee corner...' : "Here's your pour"}
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close Spin the Cup"
            className="w-8 h-8 rounded-full border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#2B1E17] text-[#6E5B4F] dark:text-[#C8B6A4] hover:text-[#3B2A20] dark:hover:text-[#F3E9DA] flex items-center justify-center transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        {spinning ? (
          <div className="px-6 py-12 flex flex-col items-center text-center space-y-4">
            <div className="w-16 h-16 rounded-full border-2 border-[#A34A30]/35 dark:border-[#C86D4D]/40 bg-[#FCF8F2] dark:bg-[#221812] flex items-center justify-center shadow-inner">
              <Coffee
                className="w-7 h-7 text-[#A34A30] dark:text-[#E08A68] animate-spin"
                aria-hidden="true"
              />
            </div>
            <div className="space-y-1 max-w-xs">
              <p className="font-display text-lg font-semibold text-[#3B2A20] dark:text-[#F3E9DA] truncate">
                {shuffleName}
              </p>
              <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
                Shuffling {candidates.length} matching spot{candidates.length === 1 ? '' : 's'}...
              </p>
            </div>
          </div>
        ) : winner ? (
          <div className="p-5 space-y-4">
            {/* Photo */}
            <div className="h-44 w-full rounded-2xl overflow-hidden border border-[#DFCCB8] dark:border-[#4A372B]">
              <CafeImage
                placeId={winner.placeId}
                primaryUrl={winner.ownerCoverUrl}
                placesPhotoUrl={winner.cafe?.photoUrl}
                placesAttribution={winner.cafe?.photoAttribution}
                fallbackPhotoUrls={(winner.cafe?.photoCandidates ?? [])
                  .slice(1)
                  .map((p) => p.thumbUrl)}
                cafeName={winner.cafe?.displayName}
                primaryType={winner.cafe?.primaryType}
                address={winner.cafe?.formattedAddress}
                lat={winner.cafe?.location?.lat}
                lng={winner.cafe?.location?.lng}
                websiteUri={winner.cafe?.websiteURI}
                autoLoad={true}
                alt={winner.cafe ? winner.cafe.displayName : 'Selected cafe'}
              />
            </div>

            {/* Cafe Title + Details */}
            <div className="space-y-2">
              <h3 className="font-display text-2xl font-semibold text-[#3B2A20] dark:text-[#F3E9DA] leading-snug">
                {winner.cafe ? winner.cafe.displayName : 'Saved Cafe'}
              </h3>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
                {winner.cafe?.rating !== null && winner.cafe?.rating !== undefined && (
                  <span className="inline-flex items-center gap-1 font-semibold text-[#3B2A20] dark:text-[#F3E9DA] tabular-nums">
                    <Star
                      className="w-3.5 h-3.5 text-[#A34A30] fill-[#A34A30] dark:text-[#E08A68] dark:fill-[#E08A68]"
                      aria-hidden="true"
                    />
                    {winner.cafe.rating.toFixed(1)}
                    <span className="font-normal text-[#6E5B4F] dark:text-[#C8B6A4]">
                      ({winner.cafe.userRatingCount.toLocaleString()})
                    </span>
                  </span>
                )}

                {bikeSummary && (
                  <span className="inline-flex items-center gap-1 font-medium text-[#3B2A20] dark:text-[#F3E9DA] tabular-nums">
                    <Bike className="w-3.5 h-3.5 text-[#A34A30] dark:text-[#E08A68]" aria-hidden="true" />
                    {bikeSummary.label}
                  </span>
                )}

                {winner.cafe?.isOpenNow === true && (
                  <span className="font-medium text-[#4F6F52] dark:text-[#8FC093]">
                    Open now
                  </span>
                )}
                {winner.cafe?.isOpenNow === false && (
                  <span className="font-medium text-[#A34A30] dark:text-[#E08A68]">
                    Closed now
                  </span>
                )}
              </div>

              {winner.cafe?.formattedAddress && (
                <p className="flex items-start gap-1.5 text-xs text-[#6E5B4F] dark:text-[#C8B6A4]">
                  <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#A34A30] dark:text-[#E08A68]" aria-hidden="true" />
                  <span>{winner.cafe.formattedAddress}</span>
                </p>
              )}

              {dishSuggestion && (
                <div className="rounded-xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#221812] px-3.5 py-2.5 flex items-center gap-2 text-xs text-[#3B2A20] dark:text-[#F3E9DA]">
                  <UtensilsCrossed className="w-3.5 h-3.5 text-[#A34A30] dark:text-[#E08A68] shrink-0" aria-hidden="true" />
                  <span>
                    <strong className="font-semibold">Quick dish pick:</strong> {dishSuggestion}
                  </span>
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => triggerSpin(winner.placeId)}
                disabled={candidates.length <= 1}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-full border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2] dark:bg-[#221812] text-xs sm:text-sm font-semibold text-[#3B2A20] dark:text-[#F3E9DA] hover:border-[#A34A30] dark:hover:border-[#C86D4D] disabled:opacity-50 transition-colors whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#A34A30] dark:text-[#E08A68]" aria-hidden="true" />
                Spin Again
              </button>

              <a
                href={directionsHref}
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-full bg-[#A34A30] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-xs sm:text-sm font-semibold hover:bg-[#8B3D26] dark:hover:bg-[#D57C5D] transition-colors whitespace-nowrap shadow-xs"
              >
                Take Me There
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>

            {onOpenDetails && winner.cafe && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDetails(winner.placeId);
                }}
                className="w-full py-1.5 text-xs font-medium text-[#A34A30] dark:text-[#E08A68] hover:underline cursor-pointer"
              >
                Inspect full cafe details &amp; hours
              </button>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
