import RBush from "rbush";
import type { PoiCategory, PoiSearchGroup, RoutePoiPlace } from "../../types/poi";
import type { ComputedRoute, UserLocation } from "../../types/route";
import { haversineMeters } from "../../utils/geohash";
import { enrichPoisWithUserLocation } from "../../utils/userDistance";
import {
  buildOverpassCacheKey,
  getPoiCacheEntry,
  putPoiCacheEntry,
} from "../storage/db";
import {
  fetchOverpassCategoryBbox,
  isUserAbortError,
  OverpassAbortError,
  type OverpassBbox,
  type OverpassElement,
} from "./overpassClient";

export const CORRIDOR_MAX_METERS = 1600;
const SEGMENT_CHUNK_LENGTH_M = 110_000;
const MIN_TAIL_CHUNK_M = 15_000;
const MAX_CONCURRENT_CHUNKS = 1;

const KNOWN_BRANDS: Array<{ canonical: string; patterns: string[] }> = [
  { canonical: "McDonald's", patterns: ["mcdonald", "mc donald"] },
  { canonical: "Burger King", patterns: ["burger king", "burgerking"] },
  { canonical: "KFC", patterns: ["kfc", "kentucky fried chicken"] },
  { canonical: "Subway", patterns: ["subway"] },
  { canonical: "Taco Bell", patterns: ["taco bell", "tacobell"] },
  { canonical: "Popeyes", patterns: ["popeyes"] },
  { canonical: "Quick", patterns: ["quick"] },
  { canonical: "Domino's", patterns: ["domino's", "dominos"] },
  { canonical: "Pizza Hut", patterns: ["pizza hut", "pizzahut"] },
  { canonical: "Five Guys", patterns: ["five guys"] },
  { canonical: "Telepizza", patterns: ["telepizza"] },
  { canonical: "Pans & Company", patterns: ["pans & company", "pans and company"] },
  { canonical: "O'Tacos", patterns: ["o'tacos", "otacos", "o tacos"] },
  { canonical: "Carl's Jr.", patterns: ["carl's jr", "carls jr"] },
  { canonical: "Starbucks", patterns: ["starbucks"] },
  { canonical: "Paul", patterns: ["paul"] },
  { canonical: "Brioche Dorée", patterns: ["brioche doree", "brioche dorée"] },
  { canonical: "Marie Blachère", patterns: ["marie blachere", "marie blachère"] },
  { canonical: "Boulangerie Ange", patterns: ["boulangerie ange"] },
  { canonical: "Columbus Café", patterns: ["columbus cafe", "columbus café"] },
  { canonical: "Costa Coffee", patterns: ["costa coffee"] },
  { canonical: "Autogrill", patterns: ["autogrill"] },
  { canonical: "Areas", patterns: ["areas"] },
  { canonical: "VIPS", patterns: ["vips"] },
  { canonical: "Rodilla", patterns: ["rodilla"] },
  { canonical: "100 Montaditos", patterns: ["100 montaditos"] },
];

type RouteBbox = OverpassBbox;

interface SegmentBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  segIdx: number;
}

function computeSliceBbox(
  coords: [number, number][],
  fromIdx: number,
  toIdx: number,
  corridorM: number = CORRIDOR_MAX_METERS
): RouteBbox {
  let minLat = Infinity;
  let minLon = Infinity;
  let maxLat = -Infinity;
  let maxLon = -Infinity;

  for (let i = fromIdx; i <= toIdx; i++) {
    const [lon, lat] = coords[i];
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }

  // Margen dinámico en grados a partir de metros y latitud extrema del tramo
  const refLat = Math.max(Math.abs(minLat), Math.abs(maxLat));
  const cosLat = Math.max(0.2, Math.cos((refLat * Math.PI) / 180));
  const marginLat = corridorM / 111_320 + 0.0015;
  const marginLon = corridorM / (111_320 * cosLat) + 0.0015;

  return {
    minLat: Number(Math.max(-89.9, minLat - marginLat).toFixed(4)),
    minLon: Number(Math.max(-179.9, minLon - marginLon).toFixed(4)),
    maxLat: Number(Math.min(89.9, maxLat + marginLat).toFixed(4)),
    maxLon: Number(Math.min(179.9, maxLon + marginLon).toFixed(4)),
  };
}

/**
 * Construye 1 bounding box único para rutas de hasta 110 km o divide la ruta
 * en tramos consecutivos de ~110 km cuando supera ese umbral, aplicando margen
 * dinámico dependiente de la latitud según el ancho de corredor solicitado.
 */
export function buildRouteBboxes(
  route: ComputedRoute,
  corridorM: number = CORRIDOR_MAX_METERS
): RouteBbox[] {
  const coords = route.coordinates;
  const cumDist = route.cumulativeDistanceM;
  if (coords.length < 2) return [];

  if (route.totalDistanceM <= SEGMENT_CHUNK_LENGTH_M) {
    return [computeSliceBbox(coords, 0, coords.length - 1, corridorM)];
  }

  const slices: Array<{ from: number; to: number }> = [];

  if (cumDist.length !== coords.length) {
    // Respaldo seguro por índice de coordenadas si no hay distancias acumuladas válidas
    const targetChunks = Math.max(2, Math.ceil(route.totalDistanceM / SEGMENT_CHUNK_LENGTH_M));
    const step = Math.max(1, Math.ceil((coords.length - 1) / targetChunks));
    for (let from = 0; from < coords.length - 1; from += step) {
      const to = Math.min(coords.length - 1, from + step);
      slices.push({ from, to });
    }
    return slices.map((s) => computeSliceBbox(coords, s.from, s.to, corridorM));
  }

  let startIdx = 0;

  for (let i = 1; i < coords.length; i++) {
    const chunkDist = cumDist[i] - cumDist[startIdx];
    const isLast = i === coords.length - 1;

    if (chunkDist >= SEGMENT_CHUNK_LENGTH_M || isLast) {
      if (isLast && slices.length > 0 && chunkDist < MIN_TAIL_CHUNK_M) {
        slices[slices.length - 1].to = i;
      } else {
        slices.push({ from: startIdx, to: i });
      }
      startIdx = i;
    }
  }

  return slices.map((s) => computeSliceBbox(coords, s.from, s.to, corridorM));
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

function normalizeToken(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

function inferKnownBrand(rawBrand?: string, rawName?: string): string | null {
  const brandClean = rawBrand?.trim();
  if (brandClean) {
    const norm = normalizeToken(brandClean);
    for (const entry of KNOWN_BRANDS) {
      if (entry.patterns.some((p) => norm.includes(p))) {
        return entry.canonical;
      }
    }
    return brandClean;
  }

  const nameClean = rawName?.trim();
  if (nameClean) {
    const norm = normalizeToken(nameClean);
    for (const entry of KNOWN_BRANDS) {
      if (entry.canonical === "Paul" || entry.canonical === "Areas") {
        const key = entry.canonical.toLowerCase();
        if (norm === key || norm.startsWith(`${key} `)) return entry.canonical;
        continue;
      }
      if (entry.patterns.some((p) => norm.includes(p))) {
        return entry.canonical;
      }
    }
  }

  return null;
}

const ATTRACTION_TOURISM_LABELS: Record<string, string> = {
  museum: "Museo",
  gallery: "Galería",
  viewpoint: "Mirador",
  zoo: "Zoológico",
  theme_park: "Parque temático",
  attraction: "Atracción",
};

const ATTRACTION_HISTORIC_LABELS: Record<string, string> = {
  castle: "Castillo",
  monument: "Monumento",
  ruins: "Ruinas",
  archaeological_site: "Sitio arqueológico",
  fort: "Fuerte",
};

function classifyAttractionSubtypeLabel(tags: Record<string, string>): string | null {
  const tourism = tags.tourism?.trim();
  if (tourism && tourism !== "attraction" && ATTRACTION_TOURISM_LABELS[tourism]) {
    return ATTRACTION_TOURISM_LABELS[tourism];
  }
  const historic = tags.historic?.trim();
  if (historic && ATTRACTION_HISTORIC_LABELS[historic]) {
    return ATTRACTION_HISTORIC_LABELS[historic];
  }
  if (tourism === "attraction") {
    return ATTRACTION_TOURISM_LABELS.attraction;
  }
  return null;
}

function classifyPoiCategory(
  tags: Record<string, string>,
  preferredGroup?: PoiSearchGroup
): PoiCategory | null {
  const isRestArea =
    tags.highway === "rest_area" ||
    tags.highway === "services" ||
    tags.tourism === "picnic_site";
  const isAttraction = classifyAttractionSubtypeLabel(tags) !== null;

  if (preferredGroup === "atracciones") {
    return isAttraction ? "attraction" : null;
  }
  if (preferredGroup === "paradas") {
    return isRestArea ? "rest_area" : null;
  }

  if (isRestArea) return "rest_area";
  if (tags.amenity === "fast_food" || tags.amenity === "food_court") return "fast_food";
  if (tags.amenity === "restaurant") return "restaurant";
  if (tags.amenity === "cafe" || tags.shop === "bakery") return "cafe_bakery";
  if (isAttraction) return "attraction";
  return null;
}

function defaultPoiName(category: PoiCategory, tags: Record<string, string>): string {
  if (category === "rest_area") {
    if (tags.tourism === "picnic_site") return "Área de picnic";
    return tags.highway === "services" ? "Área de servicio" : "Área de descanso";
  }
  if (category === "attraction") {
    return classifyAttractionSubtypeLabel(tags) ?? "Atracción";
  }
  if (category === "restaurant") return "Restaurante";
  if (category === "cafe_bakery") {
    return tags.shop === "bakery" ? "Panadería" : "Cafetería";
  }
  return tags.amenity === "food_court" ? "Zona de comidas" : "Comida rápida";
}

function metadataScore(place: RoutePoiPlace): number {
  let score = 0;
  if (place.brand) score += 3;
  if (place.driveThrough) score += 2;
  if (place.takeaway) score += 1;
  if (place.toilets) score += 1;
  if (place.wheelchair) score += 1;
  if (place.openingHours) score += 2;
  if (place.cuisine) score += 1;
  if (place.website) score += 1;
  if (place.fee !== undefined) score += 1;
  if (place.subtypeLabel) score += 1;
  if (place.address.street) score += 1;
  if (place.address.city) score += 1;
  return score;
}

export interface FetchBboxesResult {
  elements: OverpassElement[];
  partial: boolean;
  failedChunks: number;
  totalChunks: number;
  fromCache: boolean;
  staleCache: boolean;
}

export interface FetchPoisOptions {
  signal?: AbortSignal;
  forceRefresh?: boolean;
  cacheOnly?: boolean;
}

export interface FetchPoisResult {
  places: RoutePoiPlace[];
  partial: boolean;
  failedChunks: number;
  totalChunks: number;
  fromCache: boolean;
  staleCache: boolean;
  hasCachedData: boolean;
  allFresh: boolean;
}

async function fetchAllBboxes(
  bboxes: RouteBbox[],
  category: PoiSearchGroup,
  options: FetchPoisOptions = {},
  corridorM: number = CORRIDOR_MAX_METERS
): Promise<FetchBboxesResult> {
  const { signal, forceRefresh = false, cacheOnly = false } = options;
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
      const cacheKey = buildOverpassCacheKey(`rt:${corridorM}m:${category}`, bbox);
      const cached = await getPoiCacheEntry(cacheKey);

      if (!forceRefresh && cached?.fresh) {
        okCount++;
        cacheHits++;
        mergeElements(cached.elements);
        continue;
      }

      if (cacheOnly) {
        if (cached) {
          okCount++;
          cacheHits++;
          if (!cached.fresh) staleHits++;
          mergeElements(cached.elements);
        } else {
          failedChunks++;
        }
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
        const elems = await fetchOverpassCategoryBbox(category, bbox, signal);
        okCount++;
        mergeElements(elems);
        void putPoiCacheEntry(cacheKey, category, elems);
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

  if (!cacheOnly && okCount === 0 && lastError) {
    throw lastError instanceof Error
      ? lastError
      : new Error("Error consultando Overpass API.");
  }

  return {
    elements: Array.from(uniqueElements.values()),
    partial: failedChunks > 0 && okCount > 0,
    failedChunks,
    totalChunks: bboxes.length,
    fromCache: okCount > 0 && cacheHits === okCount,
    staleCache: staleHits > 0,
  };
}

function processPoiElementsAlongRoute(
  elements: OverpassElement[],
  route: ComputedRoute,
  userLocation: UserLocation | null,
  preferredGroup?: PoiSearchGroup,
  corridorM: number = CORRIDOR_MAX_METERS
): RoutePoiPlace[] {
  const coords = route.coordinates;
  const cumDist = route.cumulativeDistanceM;
  if (elements.length === 0 || coords.length < 2) return [];

  // Indexar segmentos de la ruta en RBush para filtrar al corredor solicitado al instante
  const segTree = new RBush<SegmentBox>();
  const boxes: SegmentBox[] = [];
  const dLat = corridorM / 111320 + 0.0015;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const meanLatRad = (((a[1] + b[1]) * 0.5) * Math.PI) / 180;
    const dLng =
      corridorM / (111320 * Math.max(0.2, Math.cos(meanLatRad))) + 0.0015;
    boxes.push({
      minX: Math.min(a[0], b[0]) - dLng,
      minY: Math.min(a[1], b[1]) - dLat,
      maxX: Math.max(a[0], b[0]) + dLng,
      maxY: Math.max(a[1], b[1]) + dLat,
      segIdx: i,
    });
  }
  segTree.load(boxes);

  const rawPlaces: RoutePoiPlace[] = [];

  for (const el of elements) {
    const lat = el.type === "node" ? el.lat : el.center?.lat;
    const lon = el.type === "node" ? el.lon : el.center?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") continue;

    const tags = el.tags ?? {};
    const category = classifyPoiCategory(tags, preferredGroup);
    if (!category) continue;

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

    const brand = inferKnownBrand(tags.brand, tags.name);
    const name = tags.name?.trim() || brand || defaultPoiName(category, tags);
    const cuisine = tags.cuisine?.trim() || null;
    const driveThrough = tags.drive_through === "yes";
    const takeaway = tags.takeaway === "yes";
    const wheelchair = tags.wheelchair === "yes";
    const toilets = tags.toilets === "yes";
    const openingHours = tags.opening_hours?.trim() || null;
    const rawAccess = tags.access?.trim().toLowerCase() || null;
    const visitable: "yes" | "no" =
      rawAccess === "no" || rawAccess === "private" || rawAccess === "customers"
        ? "no"
        : "yes";
    const rawFee = tags.fee?.trim().toLowerCase();
    const fee: "yes" | "no" | undefined =
      rawFee === "yes" ? "yes" : rawFee === "no" ? "no" : undefined;
    const website = tags["contact:website"]?.trim() || tags.website?.trim() || null;
    const subtypeLabel =
      category === "attraction" ? classifyAttractionSubtypeLabel(tags) : null;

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

    rawPlaces.push({
      id: `${el.type}/${el.id}`,
      category,
      name,
      brand,
      cuisine,
      driveThrough,
      takeaway,
      wheelchair,
      toilets,
      openingHours,
      subtypeLabel,
      access: rawAccess,
      visitable,
      fee,
      website,
      lat,
      lon,
      address: {
        street,
        postcode,
        city,
      },
      kmFromOrigin,
      perpendicularDistanceM: Math.round(bestDistM),
      kmFromMe: null,
      routeDeltaKm: null,
      isBehindUser: false,
      nearbyStation: null,
    });
  }

  // Deduplicar posibles pares node + way del mismo lugar a < 45 m
  const deduped: RoutePoiPlace[] = [];
  for (const place of rawPlaces) {
    const normName = normalizeToken(place.brand || place.name);
    const existingIdx = deduped.findIndex((other) => {
      if (other.category !== place.category) return false;
      const otherNorm = normalizeToken(other.brand || other.name);
      if (normName !== otherNorm) return false;
      return haversineMeters([other.lon, other.lat], [place.lon, place.lat]) < 45;
    });

    if (existingIdx === -1) {
      deduped.push(place);
    } else if (metadataScore(place) > metadataScore(deduped[existingIdx])) {
      deduped[existingIdx] = place;
    }
  }

  deduped.sort((a, b) => a.kmFromOrigin - b.kmFromOrigin);
  return enrichPoisWithUserLocation(deduped, route, userLocation);
}

/**
 * Lee únicamente los POIs cacheados en IndexedDB para la ruta activa (estrategia SWR / offline).
 */
export async function readCachedPoisAlongRoute(
  route: ComputedRoute,
  userLocation: UserLocation | null,
  category: PoiSearchGroup = "comida",
  corridorM: number = CORRIDOR_MAX_METERS
): Promise<{
  places: RoutePoiPlace[];
  hasAnyCache: boolean;
  allFresh: boolean;
  partial: boolean;
  staleCache: boolean;
}> {
  if (!route || route.coordinates.length < 2) {
    return {
      places: [],
      hasAnyCache: false,
      allFresh: false,
      partial: false,
      staleCache: false,
    };
  }

  const bboxes = buildRouteBboxes(route, corridorM);
  if (bboxes.length === 0) {
    return {
      places: [],
      hasAnyCache: false,
      allFresh: false,
      partial: false,
      staleCache: false,
    };
  }

  const batch = await fetchAllBboxes(bboxes, category, { cacheOnly: true }, corridorM);
  const okCount = batch.totalChunks - batch.failedChunks;
  const hasAnyCache = okCount > 0;
  const allFresh = hasAnyCache && batch.failedChunks === 0 && !batch.staleCache;
  const places = hasAnyCache
    ? processPoiElementsAlongRoute(batch.elements, route, userLocation, category, corridorM)
    : [];

  return {
    places,
    hasAnyCache,
    allFresh,
    partial: batch.partial,
    staleCache: batch.staleCache,
  };
}

/**
 * Consulta Overpass API por Bounding Box (`nwr` + `out tags center;` + `[timeout:15]`,
 * separada por categoría, cacheada en IndexedDB y particionada en tramos de 110 km)
 * y filtrada localmente al corredor solicitado mediante RBush.
 */
export async function fetchPoisAlongRoute(
  route: ComputedRoute,
  userLocation: UserLocation | null,
  category: PoiSearchGroup = "comida",
  options: FetchPoisOptions = {},
  corridorM: number = CORRIDOR_MAX_METERS
): Promise<FetchPoisResult> {
  const coords = route.coordinates;
  if (!route || coords.length < 2) {
    return {
      places: [],
      partial: false,
      failedChunks: 0,
      totalChunks: 0,
      fromCache: false,
      staleCache: false,
      hasCachedData: false,
      allFresh: false,
    };
  }

  const bboxes = buildRouteBboxes(route, corridorM);
  if (bboxes.length === 0) {
    return {
      places: [],
      partial: false,
      failedChunks: 0,
      totalChunks: 0,
      fromCache: false,
      staleCache: false,
      hasCachedData: false,
      allFresh: false,
    };
  }

  const batch = await fetchAllBboxes(bboxes, category, options, corridorM);
  const places = processPoiElementsAlongRoute(
    batch.elements,
    route,
    userLocation,
    category,
    corridorM
  );

  return {
    places,
    partial: batch.partial,
    failedChunks: batch.failedChunks,
    totalChunks: batch.totalChunks,
    fromCache: batch.fromCache,
    staleCache: batch.staleCache,
    hasCachedData: batch.fromCache,
    allFresh: batch.fromCache && !batch.staleCache && !batch.partial,
  };
}

function buildPointRadiusBbox(
  targetLat: number,
  targetLon: number,
  radiusKm: number
): RouteBbox {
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

function processPoiElementsAroundPoint(
  elements: OverpassElement[],
  targetLat: number,
  targetLon: number,
  radiusKm: number,
  userLocation: UserLocation | null,
  preferredGroup?: PoiSearchGroup
): RoutePoiPlace[] {
  const maxMeters = radiusKm * 1000;
  const rawPlaces: RoutePoiPlace[] = [];

  for (const el of elements) {
    const lat = el.type === "node" ? el.lat : el.center?.lat;
    const lon = el.type === "node" ? el.lon : el.center?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") continue;

    const tags = el.tags ?? {};
    const category = classifyPoiCategory(tags, preferredGroup);
    if (!category) continue;

    const distM = haversineMeters([targetLon, targetLat], [lon, lat]);
    if (distM > maxMeters) continue;

    const brand = inferKnownBrand(tags.brand, tags.name);
    const name = tags.name?.trim() || brand || defaultPoiName(category, tags);
    const cuisine = tags.cuisine?.trim() || null;
    const driveThrough = tags.drive_through === "yes";
    const takeaway = tags.takeaway === "yes";
    const wheelchair = tags.wheelchair === "yes";
    const toilets = tags.toilets === "yes";
    const openingHours = tags.opening_hours?.trim() || null;
    const rawAccess = tags.access?.trim().toLowerCase() || null;
    const visitable: "yes" | "no" =
      rawAccess === "no" || rawAccess === "private" || rawAccess === "customers"
        ? "no"
        : "yes";
    const rawFee = tags.fee?.trim().toLowerCase();
    const fee: "yes" | "no" | undefined =
      rawFee === "yes" ? "yes" : rawFee === "no" ? "no" : undefined;
    const website = tags["contact:website"]?.trim() || tags.website?.trim() || null;
    const subtypeLabel =
      category === "attraction" ? classifyAttractionSubtypeLabel(tags) : null;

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

    const kmFromTarget = Number((distM / 1000).toFixed(1));
    rawPlaces.push({
      id: `${el.type}/${el.id}`,
      category,
      name,
      brand,
      cuisine,
      driveThrough,
      takeaway,
      wheelchair,
      toilets,
      openingHours,
      subtypeLabel,
      access: rawAccess,
      visitable,
      fee,
      website,
      lat,
      lon,
      address: {
        street,
        postcode,
        city,
      },
      kmFromOrigin: kmFromTarget,
      perpendicularDistanceM: Math.round(distM),
      kmFromMe: null,
      routeDeltaKm: null,
      isBehindUser: false,
      nearbyStation: null,
    });
  }

  const deduped: RoutePoiPlace[] = [];
  for (const place of rawPlaces) {
    const normName = normalizeToken(place.brand || place.name);
    const existingIdx = deduped.findIndex((other) => {
      if (other.category !== place.category) return false;
      const otherNorm = normalizeToken(other.brand || other.name);
      if (normName !== otherNorm) return false;
      return haversineMeters([other.lon, other.lat], [place.lon, place.lat]) < 45;
    });

    if (existingIdx === -1) {
      deduped.push(place);
    } else if (metadataScore(place) > metadataScore(deduped[existingIdx])) {
      deduped[existingIdx] = place;
    }
  }

  deduped.sort((a, b) => a.kmFromOrigin - b.kmFromOrigin);
  return enrichPoisWithUserLocation(deduped, null, userLocation);
}

/**
 * Lee únicamente los POIs cacheados en IndexedDB alrededor de un punto único.
 */
export async function readCachedPoisAroundPoint(
  targetLat: number,
  targetLon: number,
  radiusKm: number,
  userLocation: UserLocation | null,
  category: PoiSearchGroup = "comida"
): Promise<{
  places: RoutePoiPlace[];
  hasAnyCache: boolean;
  allFresh: boolean;
  partial: boolean;
  staleCache: boolean;
}> {
  const bbox = buildPointRadiusBbox(targetLat, targetLon, radiusKm);
  const cacheKey = buildOverpassCacheKey(`pt:${radiusKm}km:${category}`, bbox);
  const cached = await getPoiCacheEntry(cacheKey);
  if (!cached) {
    return {
      places: [],
      hasAnyCache: false,
      allFresh: false,
      partial: false,
      staleCache: false,
    };
  }
  return {
    places: processPoiElementsAroundPoint(
      cached.elements,
      targetLat,
      targetLon,
      radiusKm,
      userLocation,
      category
    ),
    hasAnyCache: true,
    allFresh: cached.fresh,
    partial: false,
    staleCache: !cached.fresh,
  };
}

/**
 * Consulta POIs (comida, paradas o atracciones) en un radio en km alrededor de
 * un punto único reutilizando la caché persistente `poi_cache` de IndexedDB.
 */
export async function fetchPoisAroundPoint(
  targetLat: number,
  targetLon: number,
  radiusKm: number,
  userLocation: UserLocation | null,
  category: PoiSearchGroup = "comida",
  options: FetchPoisOptions = {}
): Promise<FetchPoisResult> {
  const { signal, forceRefresh = false } = options;
  if (signal?.aborted) {
    throw new OverpassAbortError();
  }

  const bbox = buildPointRadiusBbox(targetLat, targetLon, radiusKm);
  const cacheKey = buildOverpassCacheKey(`pt:${radiusKm}km:${category}`, bbox);
  const cached = await getPoiCacheEntry(cacheKey);

  if (!forceRefresh && cached?.fresh) {
    return {
      places: processPoiElementsAroundPoint(
        cached.elements,
        targetLat,
        targetLon,
        radiusKm,
        userLocation,
        category
      ),
      partial: false,
      failedChunks: 0,
      totalChunks: 1,
      fromCache: true,
      staleCache: false,
      hasCachedData: true,
      allFresh: true,
    };
  }

  const isOffline = typeof navigator !== "undefined" && !navigator.onLine;
  if (isOffline) {
    if (cached) {
      return {
        places: processPoiElementsAroundPoint(
          cached.elements,
          targetLat,
          targetLon,
          radiusKm,
          userLocation,
          category
        ),
        partial: false,
        failedChunks: 0,
        totalChunks: 1,
        fromCache: true,
        staleCache: true,
        hasCachedData: true,
        allFresh: false,
      };
    }
    throw new Error("Sin conexión a Internet y sin datos guardados para esta zona.");
  }

  try {
    const elems = await fetchOverpassCategoryBbox(category, bbox, signal);
    void putPoiCacheEntry(cacheKey, category, elems);
    return {
      places: processPoiElementsAroundPoint(
        elems,
        targetLat,
        targetLon,
        radiusKm,
        userLocation,
        category
      ),
      partial: false,
      failedChunks: 0,
      totalChunks: 1,
      fromCache: false,
      staleCache: false,
      hasCachedData: false,
      allFresh: false,
    };
  } catch (err) {
    if (isUserAbortError(err) || signal?.aborted) {
      throw new OverpassAbortError();
    }
    if (cached) {
      return {
        places: processPoiElementsAroundPoint(
          cached.elements,
          targetLat,
          targetLon,
          radiusKm,
          userLocation,
          category
        ),
        partial: false,
        failedChunks: 0,
        totalChunks: 1,
        fromCache: true,
        staleCache: true,
        hasCachedData: true,
        allFresh: false,
      };
    }
    throw err;
  }
}
