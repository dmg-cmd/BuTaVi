import RBush from "rbush";
import type { HotelPlace, HotelRadiusKm, HotelTourismType } from "../../types/hotel";
import type { ComputedRoute, UserLocation } from "../../types/route";
import { haversineMeters } from "../../utils/geohash";
import { enrichHotelsWithUserLocation } from "../../utils/hotelHelpers";
import {
  buildOverpassCacheKey,
  getHotelCacheEntry,
  putHotelCacheEntry,
} from "../storage/db";
import {
  fetchOverpassCategoryBbox,
  isUserAbortError,
  OverpassAbortError,
  type OverpassBbox,
  type OverpassElement,
} from "./overpassClient";
import { buildRouteBboxes } from "./poiRouteClient";

export interface FetchHotelsOptions {
  signal?: AbortSignal;
  forceRefresh?: boolean;
}

export interface FetchHotelsResult {
  hotels: HotelPlace[];
  partial: boolean;
  failedChunks: number;
  totalChunks: number;
  fromCache: boolean;
  staleCache: boolean;
}

export interface CachedHotelsLookup {
  hotels: HotelPlace[];
  hasAnyCache: boolean;
  allFresh: boolean;
  partial: boolean;
  staleCache: boolean;
}

const ROUTE_HOTEL_CORRIDOR_M = 2500;
const MAX_CONCURRENT_CHUNKS = 1;

const HOTEL_BRANDS: Array<{ canonical: string; patterns: string[] }> = [
  { canonical: "Ibis Budget", patterns: ["ibis budget"] },
  { canonical: "Ibis Styles", patterns: ["ibis styles"] },
  { canonical: "Ibis", patterns: ["ibis"] },
  { canonical: "Novotel", patterns: ["novotel"] },
  { canonical: "Mercure", patterns: ["mercure"] },
  { canonical: "Campanile", patterns: ["campanile"] },
  { canonical: "B&B Hotels", patterns: ["b&b hotel", "b&b hot", "b and b"] },
  { canonical: "Première Classe", patterns: ["premiere classe", "première classe"] },
  { canonical: "Kyriad", patterns: ["kyriad"] },
  { canonical: "hotelF1", patterns: ["hotelf1", "hotel f1", "formule 1"] },
  { canonical: "Parador", patterns: ["parador"] },
  { canonical: "NH Hotels", patterns: ["nh hotel", "nh collection", "nhow"] },
  { canonical: "Meliá", patterns: ["melia", "meliá", "tryp"] },
  { canonical: "Barceló", patterns: ["barcelo", "barceló", "occidental"] },
  { canonical: "AC Hotels", patterns: ["ac hotel"] },
  { canonical: "Eurostars", patterns: ["eurostars"] },
  { canonical: "Holiday Inn", patterns: ["holiday inn"] },
  { canonical: "Best Western", patterns: ["best western"] },
  { canonical: "Hilton", patterns: ["hilton", "hampton by hilton"] },
  { canonical: "Marriott", patterns: ["marriott", "courtyard", "moxy"] },
  { canonical: "Radisson", patterns: ["radisson"] },
  { canonical: "Logis", patterns: ["logis"] },
  { canonical: "Brit Hotel", patterns: ["brit hotel"] },
  { canonical: "Pestana", patterns: ["pestana"] },
  { canonical: "Vila Galé", patterns: ["vila gale", "vila galé"] },
  { canonical: "Sercotel", patterns: ["sercotel"] },
  { canonical: "Exe", patterns: ["exe "] },
  { canonical: "H10", patterns: ["h10 "] },
];

interface SegmentBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  segIdx: number;
}

function normalizeToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function inferHotelBrand(rawBrand?: string, rawName?: string): string | null {
  const brandClean = rawBrand?.trim();
  if (brandClean) {
    const norm = normalizeToken(brandClean);
    for (const entry of HOTEL_BRANDS) {
      if (entry.patterns.some((p) => norm.includes(p))) {
        return entry.canonical;
      }
    }
    return brandClean;
  }

  const nameClean = rawName?.trim();
  if (nameClean) {
    const norm = normalizeToken(nameClean);
    for (const entry of HOTEL_BRANDS) {
      if (entry.patterns.some((p) => norm.includes(p))) {
        return entry.canonical;
      }
    }
  }

  return null;
}

function parseStars(raw?: string): number | null {
  if (!raw) return null;
  const match = raw.trim().match(/([1-5])/);
  if (!match) return null;
  return Number(match[1]);
}

function classifyTourismType(raw?: string): HotelTourismType | null {
  if (raw === "hotel") return "hotel";
  if (raw === "motel") return "motel";
  if (raw === "guest_house") return "guest_house";
  if (raw === "hostel") return "hostel";
  if (raw === "apartment") return "apartment";
  return null;
}

function hotelMetadataScore(h: HotelPlace): number {
  let score = 0;
  if (h.brand) score += 3;
  if (h.stars) score += 2;
  if (h.phone) score += 2;
  if (h.website) score += 1;
  if (h.parking) score += 1;
  if (h.wifi) score += 1;
  if (h.address.street) score += 1;
  if (h.address.city) score += 1;
  return score;
}

function dedupeHotels(rawHotels: HotelPlace[]): HotelPlace[] {
  const deduped: HotelPlace[] = [];
  for (const hotel of rawHotels) {
    const normName = normalizeToken(hotel.name);
    const existingIdx = deduped.findIndex((other) => {
      if (normalizeToken(other.name) !== normName) return false;
      return haversineMeters([other.lon, other.lat], [hotel.lon, hotel.lat]) < 45;
    });

    if (existingIdx === -1) {
      deduped.push(hotel);
    } else if (hotelMetadataScore(hotel) > hotelMetadataScore(deduped[existingIdx])) {
      deduped[existingIdx] = hotel;
    }
  }
  return deduped;
}

function normalizeHotelElement(
  el: OverpassElement,
  kmFromTarget: number,
  kmFromOrigin: number | null,
  perpendicularDistanceM: number | null
): HotelPlace | null {
  const lat = el.type === "node" ? el.lat : el.center?.lat;
  const lon = el.type === "node" ? el.lon : el.center?.lon;
  if (typeof lat !== "number" || typeof lon !== "number") return null;

  const tags = el.tags ?? {};
  const tourismType = classifyTourismType(tags.tourism);
  if (!tourismType) return null;

  const brand = inferHotelBrand(tags.brand, tags.name);
  const defaultName =
    tourismType === "motel"
      ? "Motel"
      : tourismType === "guest_house"
      ? "Casa de huéspedes"
      : tourismType === "hostel"
      ? "Hostal / Albergue"
      : tourismType === "apartment"
      ? "Apartamento turístico"
      : "Hotel";
  const name = tags.name?.trim() || brand || defaultName;
  const stars = parseStars(tags.stars);
  const starsRaw = tags.stars?.trim() || null;
  const phone =
    tags.phone?.trim() ||
    tags["contact:phone"]?.trim() ||
    tags["contact:mobile"]?.trim() ||
    null;
  const website =
    tags.website?.trim() ||
    tags["contact:website"]?.trim() ||
    tags.url?.trim() ||
    null;
  const wheelchair = tags.wheelchair === "yes" || tags.wheelchair === "limited";
  const parking =
    (Boolean(tags.parking) && tags.parking !== "no") ||
    tags["amenity:parking"] === "yes";
  const wifi =
    Boolean(tags.internet_access) && tags.internet_access !== "no";

  const street =
    [tags["addr:street"], tags["addr:housenumber"]].filter(Boolean).join(" ").trim() ||
    [tags["addr:place"], tags["addr:housenumber"]].filter(Boolean).join(" ").trim() ||
    tags["addr:full"]?.trim() ||
    "";
  const postcode = tags["addr:postcode"]?.trim() || "";
  const city =
    tags["addr:city"]?.trim() ||
    tags["addr:town"]?.trim() ||
    tags["addr:village"]?.trim() ||
    tags["addr:municipality"]?.trim() ||
    (tags["addr:street"] ? tags["addr:place"]?.trim() : "") ||
    "";

  return {
    id: `${el.type}/${el.id}`,
    tourismType,
    name,
    brand,
    stars,
    starsRaw,
    phone,
    website,
    wheelchair,
    parking,
    wifi,
    lat,
    lon,
    address: {
      street,
      postcode,
      city,
    },
    kmFromTarget,
    kmFromOrigin,
    perpendicularDistanceM,
    kmFromMe: null,
    isBehindUser: false,
  };
}

function buildRadiusBbox(
  targetLat: number,
  targetLon: number,
  radiusKm: HotelRadiusKm
): OverpassBbox {
  const degLat = radiusKm / 111.32;
  const cosLat = Math.max(0.2, Math.cos((targetLat * Math.PI) / 180));
  const degLon = radiusKm / (111.32 * cosLat);

  return {
    minLat: Number(Math.max(-89.9, targetLat - degLat).toFixed(4)),
    minLon: Number(Math.max(-179.9, targetLon - degLon).toFixed(4)),
    maxLat: Number(Math.min(89.9, targetLat + degLat).toFixed(4)),
    maxLon: Number(Math.min(179.9, targetLon + degLon).toFixed(4)),
  };
}

function processHotelElementsAroundPoint(
  elements: OverpassElement[],
  targetLat: number,
  targetLon: number,
  radiusKm: HotelRadiusKm,
  userLocation: UserLocation | null
): HotelPlace[] {
  const maxMeters = radiusKm * 1000;
  const rawHotels: HotelPlace[] = [];

  for (const el of elements) {
    const lat = el.type === "node" ? el.lat : el.center?.lat;
    const lon = el.type === "node" ? el.lon : el.center?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") continue;

    const distM = haversineMeters([targetLon, targetLat], [lon, lat]);
    if (distM > maxMeters) continue;

    const normalized = normalizeHotelElement(
      el,
      Number((distM / 1000).toFixed(1)),
      null,
      null
    );
    if (normalized) rawHotels.push(normalized);
  }

  const deduped = dedupeHotels(rawHotels);
  deduped.sort((a, b) => a.kmFromTarget - b.kmFromTarget);
  return enrichHotelsWithUserLocation(deduped, null, userLocation);
}

/**
 * Lee únicamente los hoteles cacheados en IndexedDB alrededor de un punto (SWR / offline).
 */
export async function readCachedHotelsAroundPoint(
  targetLat: number,
  targetLon: number,
  radiusKm: HotelRadiusKm,
  userLocation: UserLocation | null
): Promise<CachedHotelsLookup> {
  const bbox = buildRadiusBbox(targetLat, targetLon, radiusKm);
  const cacheKey = buildOverpassCacheKey(`pt:${radiusKm}km:hoteles`, bbox);
  const cached = await getHotelCacheEntry(cacheKey);
  if (!cached) {
    return {
      hotels: [],
      hasAnyCache: false,
      allFresh: false,
      partial: false,
      staleCache: false,
    };
  }
  return {
    hotels: processHotelElementsAroundPoint(
      cached.elements,
      targetLat,
      targetLon,
      radiusKm,
      userLocation
    ),
    hasAnyCache: true,
    allFresh: cached.fresh,
    partial: false,
    staleCache: !cached.fresh,
  };
}

/**
 * Busca hoteles, moteles, casas de huéspedes, hostales y apartamentos en un radio
 * (5 / 15 / 30 km) alrededor de un punto objetivo, usando caché persistente en IndexedDB.
 */
export async function fetchHotelsAroundPoint(
  targetLat: number,
  targetLon: number,
  radiusKm: HotelRadiusKm,
  userLocation: UserLocation | null,
  options: FetchHotelsOptions = {}
): Promise<FetchHotelsResult> {
  const { signal, forceRefresh = false } = options;
  if (signal?.aborted) {
    throw new OverpassAbortError();
  }

  const bbox = buildRadiusBbox(targetLat, targetLon, radiusKm);
  const cacheKey = buildOverpassCacheKey(`pt:${radiusKm}km:hoteles`, bbox);
  const cached = await getHotelCacheEntry(cacheKey);

  if (!forceRefresh && cached?.fresh) {
    return {
      hotels: processHotelElementsAroundPoint(
        cached.elements,
        targetLat,
        targetLon,
        radiusKm,
        userLocation
      ),
      partial: false,
      failedChunks: 0,
      totalChunks: 1,
      fromCache: true,
      staleCache: false,
    };
  }

  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  if (isOffline) {
    if (cached) {
      return {
        hotels: processHotelElementsAroundPoint(
          cached.elements,
          targetLat,
          targetLon,
          radiusKm,
          userLocation
        ),
        partial: false,
        failedChunks: 0,
        totalChunks: 1,
        fromCache: true,
        staleCache: true,
      };
    }
    throw new Error("Sin conexión a Internet y sin hoteles guardados para esta zona.");
  }

  try {
    const elements = await fetchOverpassCategoryBbox("hoteles", bbox, signal);
    void putHotelCacheEntry(cacheKey, "hoteles", elements);
    return {
      hotels: processHotelElementsAroundPoint(
        elements,
        targetLat,
        targetLon,
        radiusKm,
        userLocation
      ),
      partial: false,
      failedChunks: 0,
      totalChunks: 1,
      fromCache: false,
      staleCache: false,
    };
  } catch (err) {
    if (isUserAbortError(err) || signal?.aborted) {
      throw new OverpassAbortError();
    }
    if (cached) {
      return {
        hotels: processHotelElementsAroundPoint(
          cached.elements,
          targetLat,
          targetLon,
          radiusKm,
          userLocation
        ),
        partial: false,
        failedChunks: 0,
        totalChunks: 1,
        fromCache: true,
        staleCache: true,
      };
    }
    throw err;
  }
}

function projectOnSegmentFast(
  lng: number,
  lat: number,
  a: [number, number],
  b: [number, number]
): { u: number; distM: number } {
  const meanLatRad = (((a[1] + b[1]) * 0.5) * Math.PI) / 180;
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos(meanLatRad);

  const bx = (b[0] - a[0]) * mPerDegLng;
  const by = (b[1] - a[1]) * mPerDegLat;
  const px = (lng - a[0]) * mPerDegLng;
  const py = (lat - a[1]) * mPerDegLat;

  const lenSq = bx * bx + by * by;
  const u = lenSq > 0 ? Math.max(0, Math.min(1, (px * bx + py * by) / lenSq)) : 0;
  const projLng = a[0] + u * (b[0] - a[0]);
  const projLat = a[1] + u * (b[1] - a[1]);

  return {
    u,
    distM: haversineMeters([lng, lat], [projLng, projLat]),
  };
}

function processHotelElementsAlongRoute(
  elements: OverpassElement[],
  route: ComputedRoute,
  userLocation: UserLocation | null,
  corridorM: number = ROUTE_HOTEL_CORRIDOR_M
): HotelPlace[] {
  const coords = route.coordinates;
  const cumDist = route.cumulativeDistanceM;
  if (elements.length === 0 || coords.length < 2) return [];

  const segTree = new RBush<SegmentBox>();
  const boxes: SegmentBox[] = [];
  const dLat = corridorM / 111320 + 0.002;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const meanLatRad = (((a[1] + b[1]) * 0.5) * Math.PI) / 180;
    const dLng =
      corridorM / (111320 * Math.max(0.2, Math.cos(meanLatRad))) + 0.002;
    boxes.push({
      minX: Math.min(a[0], b[0]) - dLng,
      minY: Math.min(a[1], b[1]) - dLat,
      maxX: Math.max(a[0], b[0]) + dLng,
      maxY: Math.max(a[1], b[1]) + dLat,
      segIdx: i,
    });
  }
  segTree.load(boxes);

  const rawHotels: HotelPlace[] = [];
  for (const el of elements) {
    const lat = el.type === "node" ? el.lat : el.center?.lat;
    const lon = el.type === "node" ? el.lon : el.center?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") continue;

    const hits = segTree.search({ minX: lon, minY: lat, maxX: lon, maxY: lat });
    if (hits.length === 0) continue;

    let bestDistM = Infinity;
    let bestSegIdx = -1;
    let bestU = 0;

    for (const hit of hits) {
      const i = hit.segIdx;
      const { u, distM } = projectOnSegmentFast(lon, lat, coords[i], coords[i + 1]);
      if (distM < bestDistM) {
        bestDistM = distM;
        bestSegIdx = i;
        bestU = u;
      }
    }

    if (bestSegIdx === -1 || bestDistM > corridorM) continue;

    const segDistM = cumDist[bestSegIdx + 1] - cumDist[bestSegIdx];
    const kmFromOrigin = Number(((cumDist[bestSegIdx] + bestU * segDistM) / 1000).toFixed(1));
    const normalized = normalizeHotelElement(
      el,
      kmFromOrigin,
      kmFromOrigin,
      Math.round(bestDistM)
    );
    if (normalized) rawHotels.push(normalized);
  }

  const deduped = dedupeHotels(rawHotels);
  deduped.sort((a, b) => (a.kmFromOrigin ?? 0) - (b.kmFromOrigin ?? 0));
  return enrichHotelsWithUserLocation(deduped, route, userLocation);
}

/**
 * Lee únicamente los hoteles cacheados en IndexedDB para la ruta activa (SWR / offline).
 */
export async function readCachedHotelsAlongRoute(
  route: ComputedRoute,
  userLocation: UserLocation | null,
  corridorM: number = ROUTE_HOTEL_CORRIDOR_M
): Promise<CachedHotelsLookup> {
  if (!route || route.coordinates.length < 2) {
    return {
      hotels: [],
      hasAnyCache: false,
      allFresh: false,
      partial: false,
      staleCache: false,
    };
  }

  const bboxes = buildRouteBboxes(route, corridorM);
  if (bboxes.length === 0) {
    return {
      hotels: [],
      hasAnyCache: false,
      allFresh: false,
      partial: false,
      staleCache: false,
    };
  }

  const uniqueElements = new Map<string, OverpassElement>();
  let okCount = 0;
  let failedChunks = 0;
  let staleHits = 0;

  for (const bbox of bboxes) {
    const cacheKey = buildOverpassCacheKey(`rt:${corridorM}m:hoteles`, bbox);
    const cached = await getHotelCacheEntry(cacheKey);
    if (cached) {
      okCount++;
      if (!cached.fresh) staleHits++;
      for (const el of cached.elements) {
        const key = `${el.type}/${el.id}`;
        if (!uniqueElements.has(key)) uniqueElements.set(key, el);
      }
    } else {
      failedChunks++;
    }
  }

  const hasAnyCache = okCount > 0;
  return {
    hotels: hasAnyCache
      ? processHotelElementsAlongRoute(
          Array.from(uniqueElements.values()),
          route,
          userLocation,
          corridorM
        )
      : [],
    hasAnyCache,
    allFresh: hasAnyCache && failedChunks === 0 && staleHits === 0,
    partial: failedChunks > 0 && okCount > 0,
    staleCache: staleHits > 0,
  };
}

/**
 * Busca hoteles, moteles, casas de huéspedes, hostales y apartamentos a lo largo del
 * corredor de la ruta activa reutilizando los bounding boxes dinámicos en tramos de
 * 110 km, caché persistente en IndexedDB y filtrado local `RBush`.
 */
export async function fetchHotelsAlongRoute(
  route: ComputedRoute,
  userLocation: UserLocation | null,
  options: FetchHotelsOptions = {},
  corridorM: number = ROUTE_HOTEL_CORRIDOR_M
): Promise<FetchHotelsResult> {
  const { signal, forceRefresh = false } = options;
  const coords = route.coordinates;
  if (!route || coords.length < 2) {
    return {
      hotels: [],
      partial: false,
      failedChunks: 0,
      totalChunks: 0,
      fromCache: false,
      staleCache: false,
    };
  }

  const bboxes = buildRouteBboxes(route, corridorM);
  if (bboxes.length === 0) {
    return {
      hotels: [],
      partial: false,
      failedChunks: 0,
      totalChunks: 0,
      fromCache: false,
      staleCache: false,
    };
  }

  const uniqueElements = new Map<string, OverpassElement>();
  let nextIdx = 0;
  let okCount = 0;
  let failedChunks = 0;
  let cacheHits = 0;
  let staleHits = 0;
  let lastError: unknown = null;

  const mergeElements = (elems: OverpassElement[]) => {
    for (const el of elems) {
      const key = `${el.type}/${el.id}`;
      if (!uniqueElements.has(key)) {
        uniqueElements.set(key, el);
      }
    }
  };

  const workerCount = Math.min(MAX_CONCURRENT_CHUNKS, bboxes.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (nextIdx < bboxes.length) {
      if (signal?.aborted) {
        throw new OverpassAbortError();
      }
      const curIdx = nextIdx++;
      const bbox = bboxes[curIdx];
      const cacheKey = buildOverpassCacheKey(`rt:${corridorM}m:hoteles`, bbox);
      const cached = await getHotelCacheEntry(cacheKey);

      if (!forceRefresh && cached?.fresh) {
        okCount++;
        cacheHits++;
        mergeElements(cached.elements);
        continue;
      }

      const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
      if (isOffline) {
        if (cached) {
          okCount++;
          cacheHits++;
          staleHits++;
          mergeElements(cached.elements);
        } else {
          failedChunks++;
          lastError = new Error("Sin conexión a Internet.");
        }
        continue;
      }

      try {
        const elems = await fetchOverpassCategoryBbox("hoteles", bbox, signal);
        okCount++;
        mergeElements(elems);
        void putHotelCacheEntry(cacheKey, "hoteles", elems);
      } catch (err) {
        if (isUserAbortError(err) || signal?.aborted) {
          throw new OverpassAbortError();
        }
        lastError = err;
        if (cached) {
          okCount++;
          cacheHits++;
          staleHits++;
          mergeElements(cached.elements);
        } else {
          failedChunks++;
        }
      }
    }
  });

  await Promise.all(workers);

  if (okCount === 0 && lastError) {
    throw lastError instanceof Error
      ? lastError
      : new Error("No se pudo consultar Overpass API para hoteles en ruta.");
  }

  return {
    hotels: processHotelElementsAlongRoute(
      Array.from(uniqueElements.values()),
      route,
      userLocation,
      corridorM
    ),
    partial: failedChunks > 0 && okCount > 0,
    failedChunks,
    totalChunks: bboxes.length,
    fromCache: okCount > 0 && cacheHits === okCount,
    staleCache: staleHits > 0,
  };
}
