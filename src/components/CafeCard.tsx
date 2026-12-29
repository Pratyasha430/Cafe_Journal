import {Bike, Bookmark, Car, ExternalLink, Footprints, MapPin, Route, Share2, Sparkles} from 'lucide-react';
import {AMBIENCE_META_BY_ID, getEffectiveAmbienceTags} from '../lib/ambience';
import {formatPersonalTagLabel} from '../lib/moodTags';
import {buildDirectionsUrl} from '../lib/places';
import {formatDistance} from '../lib/ranking';
import {
  formatRouteDistance,
  formatRouteDuration,
  getBikeEstimateFromDistanceKm,
} from '../lib/routes';
import type {CafeRouteMap, FavouriteRecord, RankedCafe} from '../lib/types';
import {CafeImage} from './CafeImage';

interface CafeCardProps {
  ranked: RankedCafe;
  topRank?: number;
  ownerCoverUrl?: string | null;
  isSelected: boolean;
  isRouteActive?: boolean;
  routeMap?: CafeRouteMap;
  favourite?: FavouriteRecord;
  showReason?: boolean;
  matchesTaste?: boolean;
  isOffline?: boolean;
  priority?: boolean;
  autoLoadPhoto?: boolean;
  onSelect: () => void;
  onShowRoute: () => void;
  onToggleSave: () => void;
  onShareSpot: () => void;
  onOpenDetails: () => void;
}

export function CafeCard({
  ranked,
  topRank,
  ownerCoverUrl,
  isSelected,
  isRouteActive = false,
  routeMap,
  favourite,
  showReason = false,
  matchesTaste = false,
  isOffline = false,
  priority = false,
  autoLoadPhoto = false,
  onSelect,
  onShowRoute,
  onToggleSave,
  onShareSpot,
  onOpenDetails,
}: CafeCardProps) {
  const {cafe, distanceKm, reason} = ranked;
  const isSaved = Boolean(favourite);
  const {tags: ambienceTags, isManual: hasManualAmbience} = getEffectiveAmbienceTags(cafe, favourite);
  const visibleAmbienceTags = ambienceTags.slice(0, 2);

  const openText =
    cafe.isOpenNow === true
      ? 'Open now'
      : cafe.isOpenNow === false
        ? 'Closed now'
        : 'Hours unknown';

  const walkEst = routeMap?.WALKING;
  const bikeEst = routeMap?.BICYCLING;
  const carEst = routeMap?.DRIVING;
  const bikeSummary = getBikeEstimateFromDistanceKm(distanceKm, bikeEst);
  const hasAnyRouteEstimate =
    walkEst?.status === 'ok' || bikeEst?.status === 'ok' || carEst?.status === 'ok';

  return (
    <article
      onClick={onSelect}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect();
        }
      }}
      tabIndex={0}
      role="button"
      aria-pressed={isSelected}
      className={`group text-left rounded-2xl border bg-[#FFFCF8] dark:bg-[#2B1E17] journal-card-shadow overflow-hidden transition-all duration-200 cursor-pointer hover:-translate-y-0.5 hover:shadow-[0_8px_28px_rgba(51,33,24,0.09)] dark:hover:shadow-[0_10px_28px_rgba(0,0,0,0.45)] ${
        isSelected || isRouteActive
          ? 'border-[#A85538] dark:border-[#C86D4D] ring-1 ring-[#A85538]/60 dark:ring-[#C86D4D]/70'
          : 'border-[#DFD3C3] dark:border-[#4A372B] hover:border-[#A85538]/60 dark:hover:border-[#C86D4D]/60'
      }`}
    >
      <div className="flex flex-col sm:flex-row">
        {/* Real venue photo or warm parchment fallback card */}
        <div className="w-full aspect-[4/3] sm:aspect-auto sm:w-36 md:w-40 shrink-0 relative sm:min-h-[164px]">
          <CafeImage
            placeId={cafe.id}
            primaryUrl={ownerCoverUrl}
            placesPhotoUrl={cafe.photoUrl}
            placesAttribution={cafe.photoAttribution}
            cafeName={cafe.displayName}
            primaryType={cafe.primaryType}
            address={cafe.formattedAddress}
            lat={cafe.location.lat}
            lng={cafe.location.lng}
            websiteUri={cafe.websiteURI}
            priority={priority}
            autoLoad={autoLoadPhoto}
            label="Owner cover photo"
            showLabel={Boolean(ownerCoverUrl)}
            alt={cafe.displayName}
          />
        </div>

        {/* Card content */}
        <div className="flex-1 p-4 sm:p-5 flex flex-col justify-between min-w-0">
          <div>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                {typeof topRank === 'number' && (
                  <p className="text-xs font-medium italic text-[#A85538] dark:text-[#E08A68] mb-0.5">
                    Journal pick #{topRank}
                  </p>
                )}
                <h3 className="font-display text-lg sm:text-[19px] font-semibold leading-snug text-[#332118] dark:text-[#F2E9DB] break-words">
                  {cafe.displayName}
                </h3>
              </div>
              <span
                className={`text-[11px] font-medium px-2.5 py-0.5 rounded-full whitespace-nowrap shrink-0 ${
                  cafe.isOpenNow === true
                    ? 'bg-[#4F6F52] text-white'
                    : cafe.isOpenNow === false
                      ? 'bg-[#E9DFD1] text-[#332118] dark:bg-[#3A2920] dark:text-[#C8B6A4]'
                      : 'bg-[#F4ECE1] text-[#6E5B4F] border border-[#E2D5C5] dark:bg-[#35251D] dark:text-[#C8B6A4] dark:border-[#4A372B]'
                }`}
              >
                {openText}
              </span>
            </div>

            {/* Clean metadata row */}
            <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-1.5 tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <span className="font-semibold text-[#332118] dark:text-[#F2E9DB]">
                {cafe.rating !== null ? cafe.rating.toFixed(1) : 'No rating'}
              </span>
              {cafe.rating !== null && (
                <span>({cafe.userRatingCount.toLocaleString()})</span>
              )}
              <span aria-hidden="true">·</span>
              <span>{formatDistance(distanceKm)}</span>
            </p>

            <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-1.5 flex items-start gap-1.5">
              <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#A85538]/80 dark:text-[#C86D4D]" aria-hidden="true" />
              <span className="line-clamp-1">{cafe.formattedAddress}</span>
            </p>

            <p className="text-xs text-[#3B2A20] dark:text-[#E8D8C6] mt-1.5 inline-flex items-center gap-1.5 tabular-nums font-medium">
              <Bike className="w-3.5 h-3.5 shrink-0 text-[#A34A30] dark:text-[#E08A68]" aria-hidden="true" />
              <span>{bikeSummary.label}</span>
            </p>

            {(visibleAmbienceTags.length > 0 || matchesTaste) && (
              <div className="flex flex-wrap items-center gap-1.5 mt-2">
                {matchesTaste && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-[#C86D4D]/55 bg-[#FDF1EB] text-[#A85538] dark:border-[#C86D4D]/60 dark:bg-[#3A2218] dark:text-[#F09C7E] text-[11px] font-semibold">
                    <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                    Matches your vibe
                  </span>
                )}
                {visibleAmbienceTags.map((tagId) => {
                  const meta = AMBIENCE_META_BY_ID[tagId];
                  const TagIcon = meta.Icon;
                  return (
                    <span
                      key={tagId}
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-medium ${
                        hasManualAmbience
                          ? 'bg-[#F2E9DB] border-[#D4B59E] text-[#332118] dark:bg-[#38271E] dark:border-[#6E4D3B] dark:text-[#F2E9DB]'
                          : 'bg-[#FAF5ED] border-[#E6D9CB] text-[#5C4638] dark:bg-[#241913] dark:border-[#4A372B] dark:text-[#D9C9B8]'
                      }`}
                    >
                      <TagIcon
                        className="w-3 h-3 text-[#A85538] dark:text-[#C86D4D] shrink-0"
                        aria-hidden="true"
                      />
                      {meta.label}
                    </span>
                  );
                })}
              </div>
            )}

            {hasAnyRouteEstimate && (
              <p className="text-[11px] text-[#332118] dark:text-[#F2E9DB] mt-2.5 pt-2.5 border-t border-[#E8DEC9] dark:border-[#3D2D23] tabular-nums flex flex-wrap items-center gap-x-3.5 gap-y-1">
                {walkEst?.status === 'ok' &&
                  typeof walkEst.distanceMeters === 'number' &&
                  typeof walkEst.durationMillis === 'number' && (
                    <span className="inline-flex items-center gap-1">
                      <Footprints className="w-3.5 h-3.5 text-[#4F6F52] dark:text-[#86B38A]" aria-hidden="true" />
                      {formatRouteDistance(walkEst.distanceMeters)} ({formatRouteDuration(walkEst.durationMillis)})
                    </span>
                  )}
                {bikeEst?.status === 'ok' &&
                  typeof bikeEst.distanceMeters === 'number' &&
                  typeof bikeEst.durationMillis === 'number' && (
                    <span className="inline-flex items-center gap-1">
                      <Bike className="w-3.5 h-3.5 text-[#332118] dark:text-[#E8D8C6]" aria-hidden="true" />
                      {formatRouteDistance(bikeEst.distanceMeters)} ({bikeEst.isEstimated ? '~' : ''}
                      {formatRouteDuration(bikeEst.durationMillis)})
                    </span>
                  )}
                {carEst?.status === 'ok' &&
                  typeof carEst.distanceMeters === 'number' &&
                  typeof carEst.durationMillis === 'number' && (
                    <span className="inline-flex items-center gap-1">
                      <Car className="w-3.5 h-3.5 text-[#A85538] dark:text-[#C86D4D]" aria-hidden="true" />
                      {formatRouteDistance(carEst.distanceMeters)} ({formatRouteDuration(carEst.durationMillis)})
                    </span>
                  )}
              </p>
            )}

            {showReason && reason && (
              <p className="text-xs text-[#332118] dark:text-[#F2E9DB] mt-2.5 pt-2.5 border-t border-[#E8DEC9] dark:border-[#3D2D23] italic">
                {reason}
              </p>
            )}

            {favourite &&
              (favourite.tags.length > 0 ||
                favourite.noise ||
                favourite.note ||
                favourite.visitStatus ||
                favourite.personalRating) && (
                <p className="text-xs text-[#4F6F52] dark:text-[#8FC093] mt-2 truncate font-medium">
                  {[
                    favourite.visitStatus === 'visited'
                      ? favourite.personalRating
                        ? `Visited · ${favourite.personalRating}★`
                        : 'Visited'
                      : favourite.visitStatus === 'want_to_go'
                        ? 'Want to go'
                        : '',
                    favourite.noise ? `Noise: ${favourite.noise}` : '',
                    ...favourite.tags.map((t) => formatPersonalTagLabel(t)).filter(Boolean),
                    favourite.note ? `"${favourite.note}"` : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 mt-4 pt-3 border-t border-[#E8DEC9] dark:border-[#3D2D23]">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onShowRoute();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                isRouteActive
                  ? 'bg-[#332118] text-[#FFFCF8] dark:bg-[#F2E9DB] dark:text-[#1E1510]'
                  : 'bg-[#A85538] text-white hover:bg-[#8F442B] dark:bg-[#C86D4D] dark:text-[#1E1510] dark:font-semibold dark:hover:bg-[#D57C5D]'
              }`}
            >
              <Route className="w-3.5 h-3.5" aria-hidden="true" />
              {isRouteActive ? 'Route shown' : 'Route'}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleSave();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-full border transition-colors whitespace-nowrap cursor-pointer ${
                isSaved
                  ? 'bg-[#332118] text-[#FFFCF8] border-[#332118] dark:bg-[#F2E9DB] dark:text-[#1E1510] dark:border-[#F2E9DB]'
                  : 'bg-[#F4ECE1] text-[#332118] border-[#E2D5C5] hover:border-[#332118] dark:bg-[#35251D] dark:text-[#F2E9DB] dark:border-[#4A372B] dark:hover:border-[#C86D4D]'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" fill={isSaved ? 'currentColor' : 'none'} aria-hidden="true" />
              {isSaved ? 'Saved' : 'Save'}
            </button>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onShareSpot();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium rounded-full border border-[#E2D5C5] bg-[#FAF5ED] text-[#332118] hover:border-[#A85538] hover:text-[#A85538] dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#F2E9DB] dark:hover:border-[#C86D4D] dark:hover:text-[#E08A68] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Share2 className="w-3 h-3" aria-hidden="true" />
              Share spot
            </button>

            <a
              href={buildDirectionsUrl(cafe)}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={isOffline || undefined}
              title={isOffline ? 'Needs an internet connection to open OpenStreetMap' : undefined}
              onClick={(e) => {
                e.stopPropagation();
                if (isOffline) e.preventDefault();
              }}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] text-xs font-medium rounded-full text-[#332118] dark:text-[#F2E9DB] transition-colors whitespace-nowrap ${
                isOffline
                  ? 'opacity-50 cursor-not-allowed'
                  : 'hover:bg-[#F2E9DB] dark:hover:bg-[#38271E]'
              }`}
            >
              Maps
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetails();
              }}
              className="px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-full text-[#6E5B4F] hover:text-[#332118] hover:bg-[#F2E9DB] dark:text-[#C8B6A4] dark:hover:text-[#F2E9DB] dark:hover:bg-[#38271E] transition-colors whitespace-nowrap cursor-pointer ml-auto"
            >
              Details
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
