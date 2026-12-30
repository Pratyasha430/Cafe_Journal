import {useEffect, useRef} from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {Bookmark, Bike, Compass, ExternalLink, RefreshCw, WifiOff, X} from 'lucide-react';
import {buildDirectionsUrl} from '../lib/places';
import {formatDistance} from '../lib/ranking';
import {getBikeEstimateFromDistanceKm, TRAVEL_MODE_META} from '../lib/routes';
import type {
  LatLngPoint,
  RankedCafe,
  RouteEstimate,
  RouteTravelMode,
  SearchArea,
} from '../lib/types';

interface CafeMapProps {
  searchArea: SearchArea | null;
  cafes: RankedCafe[];
  topMatchIds: string[];
  selectedCafeId: string | null;
  infoWindowCafeId: string | null;
  activeRoute: RouteEstimate | null;
  activeRouteCafeId: string | null;
  activeRouteDestination: LatLngPoint | null;
  activeTravelMode: RouteTravelMode;
  quotaExceeded?: boolean;
  mapIdUnavailable?: boolean;
  isOffline?: boolean;
  mapsLoadError?: boolean;
  onMapIdUnavailable?: () => void;
  onViewFavourites?: () => void;
  onRetryLiveMap?: () => void;
  onSelectCafe: (cafeId: string | null) => void;
  onShowRoute: (cafeId: string) => void;
  onOpenDetails: (cafeId: string) => void;
}

const DEFAULT_CENTER: [number, number] = [51.5072, -0.1276];

function makeOriginIcon(): L.DivIcon {
  return L.divIcon({
    className: 'cafe-journal-origin-marker',
    html: `<div style="width:16px;height:16px;border-radius:9999px;background:#332118;border:2.5px solid #FFFCF8;box-shadow:0 2px 6px rgba(0,0,0,0.28);"></div>`,
    iconSize: [16, 16],
    iconAnchor: [8, 8],
  });
}

function makeCafeIcon(params: {
  isSelected: boolean;
  isRouteTarget: boolean;
  isTopMatch: boolean;
  rankIndex: number;
}): L.DivIcon {
  const {isSelected, isRouteTarget, isTopMatch, rankIndex} = params;
  const active = isSelected || isRouteTarget;
  const size = active ? 32 : isTopMatch ? 28 : 22;
  const bg = active ? '#332118' : isTopMatch ? '#A85538' : '#FFFCF8';
  const border = active ? '#FFFCF8' : isTopMatch ? '#FFFFFF' : '#A85538';
  const color = active || isTopMatch ? '#FFFFFF' : '#A85538';
  const label = isTopMatch
    ? `<span style="font-size:11px;font-weight:700;line-height:1;">${rankIndex + 1}</span>`
    : `<span style="width:7px;height:7px;border-radius:9999px;background:${color};display:block;"></span>`;

  return L.divIcon({
    className: 'cafe-journal-pin-marker',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2px solid ${border};color:${color};display:flex;align-items:center;justify-content:center;box-shadow:0 3px 10px rgba(51,33,24,0.28);transition:transform .15s;">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function OfflineOrErrorMapCard({
  isOffline,
  cachedCount,
  onViewFavourites,
  onRetryLiveMap,
}: {
  isOffline: boolean;
  cachedCount: number;
  onViewFavourites?: () => void;
  onRetryLiveMap?: () => void;
}) {
  return (
    <div className="relative w-full h-full min-h-[340px] lg:min-h-0 rounded-2xl overflow-hidden border-[1.5px] border-[#DFCCB8] dark:border-[#4A372B] bg-gradient-to-br from-[#FAF5ED] via-[#F3E9DA] to-[#EAE0CF] dark:from-[#2B1E17] dark:via-[#231812] dark:to-[#1B120D] journal-card-shadow flex items-center justify-center p-6 sm:p-8 text-center">
      <div
        aria-hidden="true"
        className="absolute inset-4 rounded-xl border border-dashed border-[#D6BFA6]/65 dark:border-[#4A372B]/70 pointer-events-none"
      />
      <div className="relative z-10 max-w-sm space-y-4">
        <div className="w-14 h-14 mx-auto rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#2F2119] flex items-center justify-center text-[#A34A30] dark:text-[#E08A68] shadow-[0_4px_14px_rgba(59,42,32,0.08)]">
          {isOffline ? (
            <WifiOff className="w-6 h-6" aria-hidden="true" />
          ) : (
            <Compass className="w-6 h-6" aria-hidden="true" />
          )}
        </div>

        <div className="space-y-1.5">
          <h3 className="font-display text-xl font-semibold text-[#3B2A20] dark:text-[#F3E9DA]">
            {isOffline ? 'Live map paused offline' : 'Live map couldn’t load'}
          </h3>
          <p className="text-xs sm:text-sm text-[#6E5B4F] dark:text-[#C8B6A4] leading-relaxed">
            {isOffline
              ? 'Live maps and new cafe searches need an internet connection. Your saved journal, passport stamps, and cached spots stay ready.'
              : 'OpenStreetMap had trouble connecting right now. You can browse your saved journal anytime or try reloading the map.'}
          </p>
          {cachedCount > 0 && (
            <p className="text-xs font-medium text-[#A34A30] dark:text-[#E08A68] pt-0.5">
              {cachedCount} cached {cachedCount === 1 ? 'spot' : 'spots'} available in the list
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          {onViewFavourites && (
            <button
              type="button"
              onClick={onViewFavourites}
              className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[42px] rounded-full bg-[#A34A30] dark:bg-[#C86D4D] text-white dark:text-[#1E1510] text-xs sm:text-sm font-semibold hover:bg-[#8B3D26] dark:hover:bg-[#D57C5D] transition-colors cursor-pointer shadow-[0_4px_14px_rgba(163,74,48,0.25)]"
            >
              <Bookmark className="w-4 h-4" aria-hidden="true" />
              My Favourites
            </button>
          )}
          {!isOffline && onRetryLiveMap && (
            <button
              type="button"
              onClick={onRetryLiveMap}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 min-h-[42px] rounded-full border border-[#D4B59E] dark:border-[#5C4537] bg-[#FCF8F2] dark:bg-[#221812] text-xs font-semibold text-[#3B2A20] dark:text-[#F3E9DA] hover:border-[#A34A30] dark:hover:border-[#C86D4D] transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Retry live map
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function CafeMap({
  searchArea,
  cafes,
  topMatchIds,
  selectedCafeId,
  infoWindowCafeId,
  activeRoute,
  activeRouteCafeId,
  activeRouteDestination,
  activeTravelMode,
  isOffline = false,
  mapsLoadError = false,
  onViewFavourites,
  onRetryLiveMap,
  onSelectCafe,
  onShowRoute,
  onOpenDetails,
}: CafeMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const lastFittedBoundsRef = useRef<string>('');
  const lastFittedRouteRef = useRef<string>('');

  const onSelectCafeRef = useRef(onSelectCafe);
  onSelectCafeRef.current = onSelectCafe;

  // Initialize Leaflet map with OpenStreetMap tiles (works offline for cached tiles & pins)
  useEffect(() => {
    if (mapsLoadError || !containerRef.current || mapRef.current) return;

    const initialCenter: [number, number] = searchArea
      ? [searchArea.lat, searchArea.lng]
      : DEFAULT_CENTER;

    const map = L.map(containerRef.current, {
      center: initialCenter,
      zoom: searchArea ? 14 : 12,
      zoomControl: true,
    });

    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    map.on('click', () => {
      onSelectCafeRef.current(null);
    });

    const markersLayer = L.layerGroup().addTo(map);
    const routeLayer = L.layerGroup().addTo(map);

    mapRef.current = map;
    markersLayerRef.current = markersLayer;
    routeLayerRef.current = routeLayer;

    const refreshSize = () => {
      window.requestAnimationFrame(() => {
        map.invalidateSize({animate: false});
      });
    };

    const el = containerRef.current;
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            map.invalidateSize({animate: false});
          })
        : null;
    resizeObserver?.observe(el);
    window.addEventListener('cafe-finder-entered', refreshSize);
    refreshSize();
    const initTimer = window.setTimeout(() => map.invalidateSize({animate: false}), 250);

    return () => {
      window.clearTimeout(initTimer);
      window.removeEventListener('cafe-finder-entered', refreshSize);
      resizeObserver?.disconnect();
      map.remove();
      mapRef.current = null;
      markersLayerRef.current = null;
      routeLayerRef.current = null;
    };
  }, [mapsLoadError]);

  // Render origin and cafe markers
  useEffect(() => {
    const map = mapRef.current;
    const markersLayer = markersLayerRef.current;
    if (!map || !markersLayer) return;

    markersLayer.clearLayers();

    if (searchArea) {
      L.marker([searchArea.lat, searchArea.lng], {
        icon: makeOriginIcon(),
        zIndexOffset: 50,
        title: `Search area: ${searchArea.label}`,
      }).addTo(markersLayer);
    }

    for (const ranked of cafes) {
      const topIdx = topMatchIds.indexOf(ranked.cafe.id);
      const isTopMatch = topIdx !== -1;
      const isSelected = selectedCafeId === ranked.cafe.id;
      const isRouteTarget = activeRouteCafeId === ranked.cafe.id;

      const marker = L.marker([ranked.cafe.location.lat, ranked.cafe.location.lng], {
        icon: makeCafeIcon({isSelected, isRouteTarget, isTopMatch, rankIndex: topIdx}),
        zIndexOffset: isRouteTarget ? 600 : isSelected ? 500 : isTopMatch ? 300 : 100,
        title: ranked.cafe.displayName,
      });

      marker.on('click', (e) => {
        L.DomEvent.stopPropagation(e);
        onSelectCafeRef.current(ranked.cafe.id);
      });

      marker.addTo(markersLayer);
    }
  }, [searchArea, cafes, topMatchIds, selectedCafeId, activeRouteCafeId]);

  // Fit bounds when searchArea or cafe list changes (without active route)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || activeRouteCafeId) return;

    const areaKey = searchArea ? `${searchArea.lat.toFixed(5)},${searchArea.lng.toFixed(5)}` : '';
    const idsKey = cafes.map((item) => item.cafe.id).join('|');
    const combinedKey = `${areaKey}#${idsKey}`;
    if (!areaKey && cafes.length === 0) return;

    if (lastFittedBoundsRef.current !== combinedKey) {
      lastFittedBoundsRef.current = combinedKey;
      const boundsPoints: [number, number][] = [];
      if (searchArea) boundsPoints.push([searchArea.lat, searchArea.lng]);
      for (const item of cafes) {
        boundsPoints.push([item.cafe.location.lat, item.cafe.location.lng]);
      }
      if (boundsPoints.length >= 2) {
        map.fitBounds(L.latLngBounds(boundsPoints), {padding: [48, 48]});
      } else if (searchArea) {
        map.setView([searchArea.lat, searchArea.lng], 14);
      }
    }
  }, [searchArea, cafes, activeRouteCafeId]);

  // Pan to selected cafe
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedCafeId || activeRouteCafeId) return;
    const target = cafes.find((item) => item.cafe.id === selectedCafeId)?.cafe;
    if (!target) return;
    map.panTo([target.location.lat, target.location.lng]);
    if (map.getZoom() < 15) {
      map.setZoom(15);
    }
  }, [selectedCafeId, cafes, activeRouteCafeId]);

  // Render active route polyline
  useEffect(() => {
    const map = mapRef.current;
    const routeLayer = routeLayerRef.current;
    if (!map || !routeLayer) return;

    routeLayer.clearLayers();

    if (!activeRouteCafeId || !searchArea || !activeRouteDestination) {
      lastFittedRouteRef.current = '';
      return;
    }

    const meta = TRAVEL_MODE_META[activeTravelMode];
    const hasNativePolyline = Boolean(
      activeRoute?.status === 'ok' &&
        Array.isArray(activeRoute.polyline) &&
        activeRoute.polyline.length > 1,
    );

    const routeKey = hasNativePolyline
      ? `osm:${activeTravelMode}:${activeRouteCafeId}:${activeRoute?.distanceMeters ?? 0}`
      : `fallback:${searchArea.lat.toFixed(5)},${searchArea.lng.toFixed(5)}->${activeRouteDestination.lat.toFixed(5)},${activeRouteDestination.lng.toFixed(5)}`;

    const latLngs: [number, number][] = hasNativePolyline
      ? activeRoute!.polyline!.map((p) => [p.lat, p.lng])
      : [
          [searchArea.lat, searchArea.lng],
          [activeRouteDestination.lat, activeRouteDestination.lng],
        ];

    L.polyline(latLngs, {
      color: meta.strokeColor || '#A85538',
      weight: hasNativePolyline ? meta.strokeWeight : 3.5,
      opacity: 0.92,
      dashArray: hasNativePolyline ? undefined : '8 10',
    }).addTo(routeLayer);

    if (lastFittedRouteRef.current !== routeKey) {
      lastFittedRouteRef.current = routeKey;
      map.fitBounds(L.latLngBounds(latLngs), {padding: [56, 56]});
    }
  }, [searchArea, activeRoute, activeRouteCafeId, activeRouteDestination, activeTravelMode]);

  if (mapsLoadError) {
    return (
      <OfflineOrErrorMapCard
        isOffline={isOffline}
        cachedCount={cafes.length}
        onViewFavourites={onViewFavourites}
        onRetryLiveMap={onRetryLiveMap}
      />
    );
  }

  const activeInfoCafe = infoWindowCafeId
    ? cafes.find((item) => item.cafe.id === infoWindowCafeId) ?? null
    : null;

  return (
    <div className="relative w-full h-full min-h-[340px] lg:min-h-0 rounded-2xl overflow-hidden border border-[#DFD3C3] bg-[#FFFCF8] dark:border-[#4A372B] dark:bg-[#2B1E17] journal-card-shadow">
      <div ref={containerRef} className="w-full h-full min-h-[340px] z-0" />

      {isOffline && (
        <div className="absolute top-3 right-3 z-[500] inline-flex items-center gap-1.5 rounded-full border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2]/95 dark:bg-[#2B1E17]/95 px-3 py-1 text-[11px] font-medium text-[#6E5B4F] dark:text-[#C8B6A4] shadow-sm">
          <span>Offline map · showing cached area</span>
        </div>
      )}

      {activeInfoCafe && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-3 sm:w-72 z-[500] rounded-2xl border border-[#DFCCB8] dark:border-[#4A372B] bg-[#FCF8F2]/98 dark:bg-[#2B1E17]/98 p-3.5 shadow-[0_12px_30px_rgba(30,21,16,0.22)] text-left"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <p className="font-display font-semibold text-sm leading-snug text-[#332118] dark:text-[#F2E9DB] truncate">
                {activeInfoCafe.cafe.displayName}
              </p>
              <p className="text-xs text-[#6E5B4F] dark:text-[#C8B6A4] mt-0.5 tabular-nums">
                {activeInfoCafe.cafe.rating !== null
                  ? `${activeInfoCafe.cafe.rating.toFixed(1)} (${activeInfoCafe.cafe.userRatingCount})`
                  : 'OpenStreetMap spot'}
                {' · '}
                {formatDistance(activeInfoCafe.distanceKm)}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectCafe(null)}
              aria-label="Close pin popup"
              className="w-6 h-6 rounded-full flex items-center justify-center text-[#6E5B4F] dark:text-[#C8B6A4] hover:bg-[#F2E9DB] dark:hover:bg-[#3A2A20] shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          <p className="text-xs text-[#A34A30] dark:text-[#E08A68] font-medium mt-1 inline-flex items-center gap-1 tabular-nums">
            <Bike className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{getBikeEstimateFromDistanceKm(activeInfoCafe.distanceKm).label}</span>
          </p>

          <p className="text-xs mt-1">
            {activeInfoCafe.cafe.isOpenNow === true ? (
              <span className="text-[#4F6F52] dark:text-[#8FC093] font-medium">Open now</span>
            ) : activeInfoCafe.cafe.isOpenNow === false ? (
              <span className="text-[#A85538] dark:text-[#E08A68] font-medium">Closed</span>
            ) : (
              <span className="text-[#6E5B4F] dark:text-[#C8B6A4]">Hours unknown</span>
            )}
          </p>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 mt-2.5 pt-2 border-t border-[#DFD3C3] dark:border-[#4A372B]">
            <button
              type="button"
              onClick={() => onShowRoute(activeInfoCafe.cafe.id)}
              className="text-xs font-medium text-[#A85538] dark:text-[#E08A68] hover:underline cursor-pointer"
            >
              Show route
            </button>
            <button
              type="button"
              onClick={() => onOpenDetails(activeInfoCafe.cafe.id)}
              className="text-xs font-medium text-[#332118] dark:text-[#F2E9DB] hover:underline cursor-pointer"
            >
              Details
            </button>
            <a
              href={buildDirectionsUrl(activeInfoCafe.cafe)}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={isOffline || undefined}
              title={isOffline ? 'Needs an internet connection to open OpenStreetMap' : undefined}
              onClick={(e) => {
                if (isOffline) e.preventDefault();
              }}
              className={`inline-flex items-center gap-1 text-xs font-medium text-[#6E5B4F] dark:text-[#C8B6A4] ml-auto ${
                isOffline ? 'opacity-50 cursor-not-allowed' : 'hover:underline'
              }`}
            >
              OpenStreetMap
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
