import type { PoiFilters, RoutePoiPlace } from "../types/poi";
import type { ComputedRoute, RouteStationResult, UserLocation } from "../types/route";
import { haversineMeters } from "./geohash";
import { evaluateOpeningAtEta } from "./openingHoursEval";

export interface GeoPolygon {
  type: "Polygon";
  coordinates: [number, number][][];
}

/**
 * Proyecta cualquier coordenada (lat, lon) sobre los segmentos de la polilínea
 * para obtener el kilómetro de avance en ruta y la distancia perpendicular al trazado.
 */
export function projectPointOnRoute(
  route: ComputedRoute,
  lat: number,
  lon: number
): { kmOnRoute: number; distToRouteM: number } {
  const coords = route.coordinates;
  const cumDist = route.cumulativeDistanceM;
  if (coords.length < 2 || cumDist.length < 2) {
    return { kmOnRoute: 0, distToRouteM: Infinity };
  }

  let bestDistM = Infinity;
  let bestKm = 0;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const meanLatRad = (((a[1] + b[1]) * 0.5) * Math.PI) / 180;
    const mPerDegLat = 111320;
    const mPerDegLng = 111320 * Math.cos(meanLatRad);

    const bx = (b[0] - a[0]) * mPerDegLng;
    const by = (b[1] - a[1]) * mPerDegLat;
    const px = (lon - a[0]) * mPerDegLng;
    const py = (lat - a[1]) * mPerDegLat;

    const lenSq = bx * bx + by * by;
    const u = lenSq > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / lenSq)) : 0;
    const projCoord: [number, number] = [
      a[0] + u * (b[0] - a[0]),
      a[1] + u * (b[1] - a[1]),
    ];

    const dM = haversineMeters([lon, lat], projCoord);
    if (dM < bestDistM) {
      bestDistM = dM;
      const segDistM = cumDist[i + 1] - cumDist[i];
      bestKm = (cumDist[i] + u * segDistM) / 1000;
    }
  }

  return {
    kmOnRoute: Number(bestKm.toFixed(2)),
    distToRouteM: bestDistM,
  };
}

/**
 * Proyecta la ubicación actual del usuario sobre los segmentos de la polilínea
 * para obtener el kilómetro de avance en ruta y la distancia perpendicular al trazado.
 */
export function projectUserOnRoute(
  route: ComputedRoute,
  userLocation: UserLocation
): { userKmOnRoute: number; distToRouteM: number } {
  const { kmOnRoute, distToRouteM } = projectPointOnRoute(
    route,
    userLocation.lat,
    userLocation.lon
  );
  return { userKmOnRoute: kmOnRoute, distToRouteM };
}

/**
 * Enriquece cada estación calculada con la distancia real desde el usuario (`kmFromMe`)
 * y determina si se encuentra por delante o ya quedó atrás en el sentido de la ruta.
 */
export function enrichResultsWithUserLocation(
  results: RouteStationResult[],
  route: ComputedRoute | null,
  userLocation: UserLocation | null
): RouteStationResult[] {
  if (!userLocation || results.length === 0) return results;

  let userKmOnRoute = 0;
  let onRoute = false;

  if (route && route.coordinates.length >= 2) {
    const proj = projectUserOnRoute(route, userLocation);
    userKmOnRoute = proj.userKmOnRoute;
    onRoute = proj.distToRouteM <= 15000;
  }

  return results.map((item) => {
    const distM = haversineMeters(
      [userLocation.lon, userLocation.lat],
      [item.station.lng, item.station.lat]
    );
    const kmFromMe = Number((distM / 1000).toFixed(1));

    if (route && onRoute && !item.isNearbyResult) {
      const routeDeltaKm = Number((item.kmFromOrigin - userKmOnRoute).toFixed(1));
      const isBehindUser = routeDeltaKm < -0.3;
      return {
        ...item,
        kmFromMe,
        routeDeltaKm,
        isBehindUser,
      };
    }

    return {
      ...item,
      kmFromMe,
      routeDeltaKm: null,
      isBehindUser: false,
    };
  });
}

/**
 * Enriquece cada punto de interés en ruta con la distancia real desde el usuario (`kmFromMe`)
 * e indica si está por delante o ya quedó atrás en el sentido de la ruta.
 */
export function enrichPoisWithUserLocation(
  places: RoutePoiPlace[],
  route: ComputedRoute | null,
  userLocation: UserLocation | null
): RoutePoiPlace[] {
  if (!userLocation || places.length === 0) return places;

  let userKmOnRoute = 0;
  let onRoute = false;

  if (route && route.coordinates.length >= 2) {
    const proj = projectUserOnRoute(route, userLocation);
    userKmOnRoute = proj.userKmOnRoute;
    onRoute = proj.distToRouteM <= 15000;
  }

  return places.map((place) => {
    const distM = haversineMeters(
      [userLocation.lon, userLocation.lat],
      [place.lon, place.lat]
    );
    const kmFromMe = Number((distM / 1000).toFixed(1));

    if (route && onRoute) {
      const routeDeltaKm = Number((place.kmFromOrigin - userKmOnRoute).toFixed(1));
      const isBehindUser = routeDeltaKm < -0.3;
      return {
        ...place,
        kmFromMe,
        routeDeltaKm,
        isBehindUser,
      };
    }

    return {
      ...place,
      kmFromMe,
      routeDeltaKm: null,
      isBehindUser: false,
    };
  });
}

export const enrichFastFoodWithUserLocation = enrichPoisWithUserLocation;

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Estima la hora ISO de paso por un POI a lo largo de la ruta activa.
 */
export function estimatePoiEtaIso(
  place: RoutePoiPlace,
  route: ComputedRoute | null,
  nowMs: number = Date.now()
): string {
  let etaMs = nowMs;
  if (route && route.totalDistanceM > 0 && route.totalDurationS > 0) {
    if (
      place.routeDeltaKm !== null &&
      place.routeDeltaKm !== undefined &&
      place.routeDeltaKm >= 0
    ) {
      etaMs +=
        ((place.routeDeltaKm * 1000) / route.totalDistanceM) *
        route.totalDurationS *
        1000;
    } else {
      const frac = Math.max(
        0,
        Math.min(1, (place.kmFromOrigin * 1000) / route.totalDistanceM)
      );
      etaMs += frac * route.totalDurationS * 1000;
    }
  }
  return new Date(etaMs).toISOString();
}

/** Filtra los lugares en ruta según búsqueda libre, categoría, servicios, visitabilidad, costo y marca. */
export function filterRoutePois(
  places: RoutePoiPlace[],
  filters: PoiFilters,
  route: ComputedRoute | null = null
): RoutePoiPlace[] {
  const normQuery = normalizeSearchText(filters.query);
  const normBrand = filters.brand ? normalizeSearchText(filters.brand) : null;
  const nowMs = Date.now();

  return places.filter((p) => {
    if (filters.category !== "all" && p.category !== filters.category) return false;
    if (filters.onlyDriveThrough && !p.driveThrough) return false;
    if (filters.onlyNearStation && !p.nearbyStation) return false;
    if (filters.onlyTakeaway && !p.takeaway) return false;
    if (filters.onlyAccessibleOrToilets && !p.toilets && !p.wheelchair) return false;
    if (filters.onlyAheadOfUser && p.isBehindUser) return false;
    if (filters.onlyVisitableNow) {
      if (p.visitable === "no") return false;
      const openStatus = evaluateOpeningAtEta(
        p.openingHours,
        false,
        estimatePoiEtaIso(p, route, nowMs)
      );
      if (openStatus === "CLOSED") return false;
    }
    if (filters.onlyFree && p.fee !== "no") return false;
    if (normBrand) {
      const placeBrand = p.brand ? normalizeSearchText(p.brand) : "";
      if (placeBrand !== normBrand) return false;
    }
    if (normQuery) {
      const haystack = normalizeSearchText(
        [
          p.name,
          p.brand ?? "",
          p.subtypeLabel ?? "",
          p.cuisine ?? "",
          p.address.city,
          p.address.postcode,
          p.address.street,
        ].join(" ")
      );
      if (!haystack.includes(normQuery)) return false;
    }
    return true;
  });
}

export const filterFastFoodPlaces = filterRoutePois;

/**
 * Construye un polígono GeoJSON aproximando un círculo geodésico para el halo
 * de precisión GPS en MapLibre (acotado entre 10 m y 1500 m).
 */
export function buildAccuracyCirclePolygon(
  lon: number,
  lat: number,
  radiusMeters: number,
  steps = 48
): GeoPolygon {
  const clampedMeters = Math.max(10, Math.min(1500, radiusMeters || 25));
  const earthRadiusM = 6371000;
  const latRad = (lat * Math.PI) / 180;
  const dLat = (clampedMeters / earthRadiusM) * (180 / Math.PI);
  const dLon = dLat / Math.max(0.15, Math.cos(latRad));

  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = (i / steps) * 2 * Math.PI;
    ring.push([lon + dLon * Math.cos(angle), lat + dLat * Math.sin(angle)]);
  }

  return {
    type: "Polygon",
    coordinates: [ring],
  };
}
