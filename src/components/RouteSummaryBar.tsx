import {ArrowUpRight, MapPin, Loader2, X} from 'lucide-react';
import {
  ALL_TRAVEL_MODES,
  TRAVEL_MODE_META,
  buildModeDirectionsUrl,
  formatRouteDistance,
  formatRouteDuration,
} from '../lib/routes';
import type {
  CafeRouteMap,
  LatLngPoint,
  LiveCafe,
  RouteTravelMode,
} from '../lib/types';

interface RouteSummaryBarProps {
  origin: LatLngPoint | null;
  cafe: LiveCafe;
  activeMode: RouteTravelMode;
  routeMap: CafeRouteMap;
  onSelectMode: (mode: RouteTravelMode) => void;
  onClear: () => void;
}

/** Custom warm illustrated sneaker SVG matching the vintage journal aesthetic */
function WalkSneakerIcon() {
  return (
    <svg viewBox="0 0 48 34" fill="none" aria-hidden="true" className="w-10 h-7 shrink-0">
      <path d="M3 20 H9" stroke="#D9B99B" strokeWidth="1.8" strokeLinecap="round" opacity="0.85" />
      <path d="M5 24 H11" stroke="#D9B99B" strokeWidth="1.8" strokeLinecap="round" opacity="0.7" />
      <path
        d="M15 8 C17 13, 21 15, 25 14 L29 19 C33 21, 39 21, 42 24 C43 25, 43 27, 42 28 H14 C12 28, 11 26, 11 23 L13 10 C13.3 8.5, 14.3 7.5, 15 8 Z"
        fill="#C99976"
        stroke="#F6E6D4"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path
        d="M11 26.5 C12 28.5, 13.5 29.5, 16 29.5 H41 C42.5 29.5, 43 28.2, 42.5 27 H11 Z"
        fill="#F3E5D5"
      />
      <path d="M23 14.5 L26 12.8" stroke="#F6E6D4" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M26 17.5 L29 15.8" stroke="#F6E6D4" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M29.5 20.5 L32 19" stroke="#F6E6D4" strokeWidth="1.3" strokeLinecap="round" />
      <path d="M16 21 C21 20, 25 22, 31 24.5" stroke="#4D3020" strokeWidth="1.6" strokeLinecap="round" opacity="0.65" />
    </svg>
  );
}

/** Custom illustrated vintage bicycle with basket SVG */
function VintageBikeIcon() {
  return (
    <svg viewBox="0 0 54 34" fill="none" aria-hidden="true" className="w-12 h-8 shrink-0">
      <circle cx="13" cy="23" r="8.5" stroke="#FFF1E3" strokeWidth="1.7" fill="rgba(255,241,227,0.08)" />
      <circle cx="13" cy="23" r="1.8" fill="#FFF1E3" />
      <circle cx="41" cy="23" r="8.5" stroke="#FFF1E3" strokeWidth="1.7" fill="rgba(255,241,227,0.08)" />
      <circle cx="41" cy="23" r="1.8" fill="#FFF1E3" />
      <path
        d="M13 23 L23 12 H36 L26 23 H13 Z M23 12 L26 23 M36 12 L41 23"
        stroke="#F6D5B8"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M20 9.5 H25.5" stroke="#5B2D1E" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M23 12 L22.5 9.8" stroke="#F6D5B8" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M36 12 L34.5 7.5 C34 6, 32 6, 30.8 7" stroke="#5B2D1E" strokeWidth="1.9" strokeLinecap="round" />
      <path
        d="M37 10 H45 L44 16 H38 Z"
        fill="#E5BA96"
        stroke="#5B2D1E"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M37.5 13 H44.5" stroke="#5B2D1E" strokeWidth="0.9" opacity="0.55" />
    </svg>
  );
}

/** Custom illustrated vintage rounded car SVG */
function VintageCarIcon() {
  return (
    <svg viewBox="0 0 54 34" fill="none" aria-hidden="true" className="w-12 h-8 shrink-0">
      <path
        d="M7 24 C7 19, 10 16, 15 15 L20 9 C22 7, 25 6.5, 30 6.5 C35 6.5, 38 9, 41 14 C46 14.5, 49 17.5, 49 22 V24 C49 25.2, 48 26, 46.5 26 H9.5 C8 26, 7 25.2, 7 24 Z"
        fill="#E1BD94"
        stroke="#523625"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
      <path
        d="M19 14.5 L22.2 10.2 C23.2 9, 25 8.8, 28 8.8 V14.5 H19 Z"
        fill="#FBF3E8"
        stroke="#523625"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path
        d="M30 8.8 C33.5 8.8, 36.2 10.5, 38 14.5 H30 V8.8 Z"
        fill="#FBF3E8"
        stroke="#523625"
        strokeWidth="1.1"
        strokeLinejoin="round"
      />
      <path d="M12 19.5 H44" stroke="#523625" strokeWidth="1" opacity="0.45" strokeLinecap="round" />
      <path d="M27.5 17.2 H30.5" stroke="#523625" strokeWidth="1.2" strokeLinecap="round" />
      <circle cx="17" cy="26" r="4.5" fill="#523625" />
      <circle cx="17" cy="26" r="2" fill="#F2E4D1" />
      <circle cx="39" cy="26" r="4.5" fill="#523625" />
      <circle cx="39" cy="26" r="2" fill="#F2E4D1" />
    </svg>
  );
}

/** Smooth dotted trail & footprints graphic inside Walk card bottom-right */
function WalkingTrailArt() {
  return (
    <svg viewBox="0 0 100 62" fill="none" aria-hidden="true" className="w-24 h-15 shrink-0 opacity-80">
      <path
        d="M6 52 C20 52, 24 44, 38 44 C52 44, 56 38, 70 40 C80 41, 86 38, 94 38"
        stroke="#C9A889"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeDasharray="2 5.5"
        opacity="0.78"
      />
      <ellipse cx="70" cy="24" rx="3.3" ry="5.5" transform="rotate(-18 70 24)" fill="#D9B99B" opacity="0.82" />
      <circle cx="71.6" cy="32" r="2.1" fill="#D9B99B" opacity="0.68" />
      <ellipse cx="83" cy="17" rx="3.3" ry="5.5" transform="rotate(-10 83 17)" fill="#D9B99B" opacity="0.92" />
      <circle cx="83.6" cy="25" r="2.1" fill="#D9B99B" opacity="0.76" />
    </svg>
  );
}

export function RouteSummaryBar({
  origin,
  cafe,
  activeMode,
  routeMap,
  onSelectMode,
  onClear,
}: RouteSummaryBarProps) {
  return (
    <div
      role="region"
      aria-label={`Route to ${cafe.displayName}`}
      className="rounded-2xl border-[1.5px] border-[#D4B59E] bg-[#FCF8F2] dark:border-[#4A372B] dark:bg-[#2B1E17] px-5 py-5 sm:px-7 sm:py-6 shadow-[0_10px_28px_rgba(62,39,27,0.09)] dark:shadow-[0_12px_30px_rgba(0,0,0,0.42)] space-y-5"
    >
      {/* Header row */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="inline-flex items-center gap-1.5 font-display italic text-sm font-medium text-[#8C5B3E] dark:text-[#E08A68]">
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Route to cafe
          </p>
          <p className="font-display text-xl sm:text-[23px] font-semibold text-[#2E1E14] dark:text-[#F2E9DB] leading-snug mt-0.5 truncate">
            {cafe.displayName}
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0 pt-1">
          <a
            href={buildModeDirectionsUrl(origin, cafe.location, cafe.id, activeMode)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-sm font-medium text-[#9B4F33] hover:text-[#7E3E26] dark:text-[#E08A68] dark:hover:text-[#F2E9DB] transition-colors whitespace-nowrap"
          >
            OpenStreetMap
            <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
          </a>
          <button
            type="button"
            onClick={onClear}
            aria-label="Clear route"
            className="w-9 h-9 flex items-center justify-center rounded-[10px] border border-[#DFCCB8] bg-[#F7F1E7] text-[#5B4739] hover:text-[#2E1E14] hover:border-[#9E7E63] dark:border-[#4A372B] dark:bg-[#221812] dark:text-[#C8B6A4] dark:hover:text-[#F2E9DB] dark:hover:border-[#C86D4D] shadow-sm transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Three-tone color-blocked travel mode cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {ALL_TRAVEL_MODES.map((mode) => {
          const meta = TRAVEL_MODE_META[mode];
          const estimate = routeMap[mode];
          const isActive = activeMode === mode;

          const cardClasses =
            mode === 'WALKING'
              ? `bg-gradient-to-br from-[#432C20] to-[#2C1B13] dark:from-[#36241B] dark:to-[#1C120D] text-white border-[#5D4031]/70 dark:border-[#5D4031] shadow-[0_6px_16px_rgba(51,33,24,0.12)] ${
                  isActive
                    ? 'shadow-[0_10px_24px_rgba(44,27,19,0.28)] border-[#785542] dark:border-[#C86D4D]'
                    : 'opacity-[0.96] hover:opacity-100'
                }`
              : mode === 'BICYCLING'
                ? `bg-gradient-to-br from-[#B86748] to-[#9E5035] dark:from-[#C86D4D] dark:to-[#A65337] text-white border-[#9B4D33]/55 shadow-[0_6px_16px_rgba(51,33,24,0.12)] ${
                    isActive
                      ? 'shadow-[0_10px_24px_rgba(158,80,53,0.34)] border-[#F2C9A8]/70'
                      : 'opacity-[0.96] hover:opacity-100'
                  }`
                : `bg-gradient-to-br from-[#FBF6EE] to-[#F1E6D6] dark:from-[#36261E] dark:to-[#241913] text-[#2E1E14] dark:text-[#F2E9DB] border-[#E5D7C5] dark:border-[#4A372B] shadow-[0_6px_16px_rgba(51,33,24,0.12)] ${
                    isActive
                      ? 'shadow-[0_10px_24px_rgba(51,33,24,0.18)] border-[#B8987B] dark:border-[#C86D4D]'
                      : 'opacity-[0.96] hover:opacity-100'
                  }`;

          const mutedText =
            mode === 'WALKING'
              ? 'text-[#DFCBB8]'
              : mode === 'BICYCLING'
                ? 'text-[#FCECE0]/92'
                : 'text-[#7A6453] dark:text-[#C8B6A4]';

          const distanceText =
            mode === 'BICYCLING' ? 'text-[#FFF4EA]' : 'text-[#5B4739] dark:text-[#DFCBB8]';

          const durationLabel =
            estimate?.status === 'ok' && typeof estimate.durationMillis === 'number'
              ? `${estimate.isEstimated ? '~' : ''}${formatRouteDuration(estimate.durationMillis)}`
              : null;

          const distanceLabel =
            estimate?.status === 'ok' && typeof estimate.distanceMeters === 'number'
              ? formatRouteDistance(estimate.distanceMeters)
              : null;

          return (
            <button
              key={mode}
              type="button"
              onClick={() => onSelectMode(mode)}
              aria-pressed={isActive}
              className={`relative overflow-hidden text-left p-5 rounded-2xl border transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_22px_rgba(51,33,24,0.18)] cursor-pointer flex flex-col justify-between min-h-[138px] ${cardClasses}`}
            >
              {/* Top row: illustrated icon + label */}
              <div className="relative z-10 flex items-center gap-3">
                {mode === 'WALKING' && <WalkSneakerIcon />}
                {mode === 'BICYCLING' && <VintageBikeIcon />}
                {mode === 'DRIVING' && <VintageCarIcon />}
                <div className="min-w-0">
                  <span className="block text-[17px] font-semibold leading-tight">
                    {meta.shortLabel}
                  </span>
                </div>
              </div>

              {/* Bottom row: asymmetric editorial layout */}
              {!estimate || estimate.status === 'loading' ? (
                <div className={`relative z-10 mt-5 inline-flex items-center gap-2 text-sm font-medium ${mutedText}`}>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  Calculating…
                </div>
              ) : durationLabel && distanceLabel ? (
                mode === 'WALKING' ? (
                  <div className="relative z-10 mt-4 flex items-end justify-between gap-2 tabular-nums">
                    <div>
                      <div className="text-[26px] font-bold leading-none tracking-tight whitespace-nowrap">
                        {durationLabel}
                      </div>
                      <div className={`text-xs font-medium mt-1.5 ${mutedText} whitespace-nowrap`}>
                        {distanceLabel} · Easy stroll
                      </div>
                    </div>
                    <WalkingTrailArt />
                  </div>
                ) : (
                  <div className="relative z-10 mt-5 flex items-end justify-between gap-2 tabular-nums">
                    <div>
                      <div className="text-[26px] font-bold leading-none tracking-tight whitespace-nowrap">
                        {durationLabel}
                      </div>
                      <div className={`text-xs font-medium mt-1.5 ${mutedText}`}>
                        {mode === 'BICYCLING' ? 'Fast & scenic route' : 'Via main road'}
                      </div>
                    </div>
                    <div className={`text-sm font-medium pb-4 whitespace-nowrap ${distanceText}`}>
                      {distanceLabel}
                    </div>
                  </div>
                )
              ) : (
                <div className={`relative z-10 mt-5 text-lg font-semibold ${mutedText}`}>—</div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
