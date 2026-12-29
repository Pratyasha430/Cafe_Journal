import type {LatLngPoint, RouteEstimate, RouteTravelMode} from './types';

export const ALL_TRAVEL_MODES: RouteTravelMode[] = ['WALKING', 'BICYCLING', 'DRIVING'];

export const TRAVEL_MODE_META: Record<
  RouteTravelMode,
  {label: string; shortLabel: string; strokeColor: string; strokeWeight: number}
> = {
  WALKING: {
    label: 'Walking',
    shortLabel: 'Walk',
    strokeColor: '#4F6F52',
    strokeWeight: 5,
  },
  BICYCLING: {
    label: 'Bike',
    shortLabel: 'Bike',
    strokeColor: '#332118',
    strokeWeight: 5,
  },
  DRIVING: {
    label: 'Car',
    shortLabel: 'Car',
    strokeColor: '#A85538',
    strokeWeight: 5,
  },
};

export function formatRouteDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters < 0) return '—';
  if (meters < 1000) {
    return `${Math.round(meters / 10) * 10} m`;
  }
  return `${(meters / 1000).toFixed(1)} km`;
}

export function formatRouteDuration(millis: number): string {
  if (!Number.isFinite(millis) || millis < 0) return '—';
  const totalMinutes = Math.max(1, Math.round(millis / 60_000));
  if (totalMinutes < 60) {
    return `${totalMinutes} min`;
  }
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  return mins > 0 ? `${hours} h ${mins} min` : `${hours} h`;
}

/**
 * Haversine straight-line distance in meters between two points.
 */
function haversineMeters(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6_371_000;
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

const ESTIMATED_SPEED_KMH: Record<RouteTravelMode, number> = {
  WALKING: 4.5, // ~13.3 min/km
  BICYCLING: 15, // ~4 min/km
  DRIVING: 24, // ~2.5 min/km urban speed
};

/**
 * Produces a realistic estimate for any travel mode (Walk, Bike, or Car)
 * using a known road route distance when available, or haversine * 1.3.
 */
export function buildEstimatedRoute(
  mode: RouteTravelMode,
  origin: LatLngPoint,
  destination: LatLngPoint,
  referenceRoute?: RouteEstimate,
): RouteEstimate {
  const distanceMeters =
    referenceRoute?.status === 'ok' &&
    typeof referenceRoute.distanceMeters === 'number' &&
    referenceRoute.distanceMeters > 0
      ? referenceRoute.distanceMeters
      : Math.round(haversineMeters(origin, destination) * 1.3);

  const speedMetersPerHour = ESTIMATED_SPEED_KMH[mode] * 1_000;
  const durationMillis = Math.max(
    60_000,
    Math.round((distanceMeters / speedMetersPerHour) * 3_600_000),
  );

  return {
    mode,
    status: 'ok',
    distanceMeters,
    durationMillis,
    isEstimated: true,
    polyline: referenceRoute?.polyline,
  };
}

export function buildEstimatedBikeRoute(
  origin: LatLngPoint,
  destination: LatLngPoint,
  walking?: RouteEstimate,
  driving?: RouteEstimate,
): RouteEstimate {
  const baseRoute =
    driving?.status === 'ok' && typeof driving.distanceMeters === 'number'
      ? driving
      : walking?.status === 'ok' && typeof walking.distanceMeters === 'number'
        ? walking
        : undefined;

  return buildEstimatedRoute('BICYCLING', origin, destination, baseRoute);
}

export interface BikeDistanceSummary {
  label: string;
  durationText: string;
  distanceKmText: string;
  isEstimated: boolean;
}

export function getBikeEstimateFromDistanceKm(
  distanceKm: number,
  routeEstimate?: RouteEstimate,
): BikeDistanceSummary {
  const hasLiveRoute =
    routeEstimate?.status === 'ok' &&
    typeof routeEstimate.distanceMeters === 'number' &&
    routeEstimate.distanceMeters > 0 &&
    typeof routeEstimate.durationMillis === 'number' &&
    routeEstimate.durationMillis > 0;

  const roadMeters = hasLiveRoute
    ? routeEstimate.distanceMeters!
    : Math.max(50, Math.round(distanceKm * 1000 * 1.25));

  const durationMillis = hasLiveRoute
    ? routeEstimate.durationMillis!
    : Math.max(60_000, Math.round((roadMeters / 15_000) * 3_600_000));

  const durationText = formatRouteDuration(durationMillis);
  const kmRounded = Math.max(0.1, roadMeters / 1000);
  const distanceKmText = `${kmRounded.toFixed(1)} km`;
  const isEstimated = !hasLiveRoute || Boolean(routeEstimate?.isEstimated);

  return {
    label: `${isEstimated ? '~' : ''}${durationText} bike · ${distanceKmText}`,
    durationText,
    distanceKmText,
    isEstimated,
  };
}

const routeSessionCache: Record<string, RouteEstimate> = {};

/**
 * Computes a route using OpenStreetMap / OSRM via our server proxy (/api/osm-route).
 * Falls back seamlessly to realistic distance/duration estimates if OSRM is unavailable.
 */
export async function computeCafeRoute(
  _routesLib: unknown,
  origin: LatLngPoint,
  destination: LatLngPoint,
  mode: RouteTravelMode,
): Promise<RouteEstimate> {
  const cacheKey = `${origin.lat.toFixed(4)},${origin.lng.toFixed(4)}->${destination.lat.toFixed(4)},${destination.lng.toFixed(4)}:${mode}`;
  if (routeSessionCache[cacheKey]) {
    return routeSessionCache[cacheKey];
  }

  try {
    const params = new URLSearchParams({
      originLat: String(origin.lat),
      originLng: String(origin.lng),
      destLat: String(destination.lat),
      destLng: String(destination.lng),
      mode,
    });
    const res = await fetch(`/api/osm-route?${params.toString()}`);
    if (!res.ok) {
      return buildEstimatedRoute(mode, origin, destination);
    }
    const data = (await res.json()) as {
      distanceMeters?: number;
      durationMillis?: number;
      polyline?: LatLngPoint[];
    };
    const result: RouteEstimate = {
      mode,
      status: 'ok',
      distanceMeters: data.distanceMeters ?? 0,
      durationMillis: data.durationMillis ?? 0,
      polyline: Array.isArray(data.polyline) ? data.polyline : undefined,
    };
    routeSessionCache[cacheKey] = result;
    return result;
  } catch {
    return buildEstimatedRoute(mode, origin, destination);
  }
}

export function buildModeDirectionsUrl(
  origin: LatLngPoint | null,
  destination: LatLngPoint,
  _destinationPlaceId: string,
  mode: RouteTravelMode,
): string {
  const engine =
    mode === 'WALKING'
      ? 'fossgis_osrm_foot'
      : mode === 'BICYCLING'
        ? 'fossgis_osrm_bike'
        : 'fossgis_osrm_car';
  if (origin) {
    return `https://www.openstreetmap.org/directions?engine=${engine}&route=${encodeURIComponent(
      `${origin.lat},${origin.lng};${destination.lat},${destination.lng}`,
    )}`;
  }
  return `https://www.openstreetmap.org/?mlat=${destination.lat}&mlon=${destination.lng}#map=16/${destination.lat}/${destination.lng}`;
}
