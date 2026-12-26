import Dexie, { type Table } from "dexie";
import type { ManifestV1, StationCompact } from "../../types/cdn";
import type { HotelPlace } from "../../types/hotel";
import type { OverpassElement } from "../poi/overpassClient";
import type { RoutePoiPlace } from "../../types/poi";
import type {
  ComputedRoute,
  RefuelWindow,
  RouteFilters,
  RouteRestrictions,
  RouteStationResult,
  VehicleProfile,
  WaypointInput,
} from "../../types/route";

export interface CachedCellRecord {
  cellId: string;
  hash: string;
  stations: StationCompact[];
  cachedAt: number;
}

export interface MetaRecord {
  key: string;
  value: unknown;
}

export interface SavedRouteRecord {
  id: string;
  name: string;
  waypoints: WaypointInput[];
  computedRoute: ComputedRoute;
  updatedAt: number;
}

export interface VehicleProfileRecord extends VehicleProfile {
  id: string;
}

export interface GeocodeResultItem {
  label: string;
  sublabel: string;
  lat: number;
  lng: number;
}

export interface GeocodeCacheRecord {
  query: string;
  results: GeocodeResultItem[];
  cachedAt: number;
}

export interface PoiCacheRecord {
  key: string;
  category: string;
  elements: OverpassElement[];
  fetchedAt: number;
  expiresAt: number;
}

export interface HotelCacheRecord {
  key: string;
  category: string;
  elements: OverpassElement[];
  fetchedAt: number;
  expiresAt: number;
}

export interface OverpassCacheLookup {
  elements: OverpassElement[];
  fresh: boolean;
  fetchedAt: number;
}

export const POI_CACHE_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const HOTEL_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const OVERPASS_CACHE_MAX_ENTRIES = 200;

class NaftaOfflineDB extends Dexie {
  cells_cache!: Table<CachedCellRecord, string>;
  meta!: Table<MetaRecord, string>;
  saved_routes!: Table<SavedRouteRecord, string>;
  vehicle_profiles!: Table<VehicleProfileRecord, string>;
  geocode_cache!: Table<GeocodeCacheRecord, string>;
  poi_cache!: Table<PoiCacheRecord, string>;
  hotel_cache!: Table<HotelCacheRecord, string>;

  constructor() {
    super("nafta_offline_db");
    this.version(1).stores({
      cells_cache: "cellId, cachedAt",
      meta: "key",
      saved_routes: "id, updatedAt",
      vehicle_profiles: "id",
      geocode_cache: "query, cachedAt",
    });
    // Migración aditiva v2: tablas persistentes para caché de POIs y hoteles sin alterar las existentes
    this.version(2).stores({
      cells_cache: "cellId, cachedAt",
      meta: "key",
      saved_routes: "id, updatedAt",
      vehicle_profiles: "id",
      geocode_cache: "query, cachedAt",
      poi_cache: "key, fetchedAt, expiresAt",
      hotel_cache: "key, fetchedAt, expiresAt",
    });
  }
}

export const db = new NaftaOfflineDB();

export async function getCachedManifest(): Promise<ManifestV1 | null> {
  const rec = await db.meta.get("manifest_v1");
  return (rec?.value as ManifestV1) ?? null;
}

export async function saveCachedManifest(manifest: ManifestV1): Promise<void> {
  await db.meta.put({ key: "manifest_v1", value: manifest });
}

export interface ActiveTripSnapshot {
  version: 1;
  savedAt: number;
  waypoints: WaypointInput[];
  route: ComputedRoute;
  windows: RefuelWindow[];
  filters: RouteFilters;
  restrictions?: RouteRestrictions;
  rawStations: StationCompact[];
  results: RouteStationResult[];
  plannedStopUids: string[];
  routePois?: RoutePoiPlace[];
  showPoiLayer?: boolean;
  plannedPoiIds?: string[];
  routeHotels?: HotelPlace[];
  fastFoodPlaces?: RoutePoiPlace[];
  showFastFoodLayer?: boolean;
  manifestGeneratedAt?: string;
}

const ACTIVE_TRIP_KEY = "active_trip_snapshot_v1";

export async function saveActiveTripSnapshot(snapshot: ActiveTripSnapshot): Promise<void> {
  await db.meta.put({ key: ACTIVE_TRIP_KEY, value: snapshot });
}

export async function getActiveTripSnapshot(): Promise<ActiveTripSnapshot | null> {
  const rec = await db.meta.get(ACTIVE_TRIP_KEY);
  return (rec?.value as ActiveTripSnapshot) ?? null;
}

export async function clearActiveTripSnapshot(): Promise<void> {
  await db.meta.delete(ACTIVE_TRIP_KEY);
}

/**
 * Construye una clave determinista de caché redondeando el bbox a 3 decimales.
 */
export function buildOverpassCacheKey(
  category: string,
  bbox: { minLat: number; minLon: number; maxLat: number; maxLon: number }
): string {
  const bboxKey = [
    bbox.minLat.toFixed(3),
    bbox.minLon.toFixed(3),
    bbox.maxLat.toFixed(3),
    bbox.maxLon.toFixed(3),
  ].join(",");
  return `${category}|${bboxKey}|v1`;
}

async function pruneOverpassCacheLru<T extends { key: string; fetchedAt: number }>(
  table: Table<T, string>,
  maxEntries: number = OVERPASS_CACHE_MAX_ENTRIES
): Promise<void> {
  const total = await table.count();
  if (total <= maxEntries) return;
  const excess = total - maxEntries;
  const oldKeys = await table.orderBy("fetchedAt").limit(excess).primaryKeys();
  if (oldKeys.length > 0) {
    await table.bulkDelete(oldKeys);
  }
}

export async function getPoiCacheEntry(key: string): Promise<OverpassCacheLookup | null> {
  try {
    const rec = await db.poi_cache.get(key);
    if (!rec) return null;
    const now = Date.now();
    const fresh = rec.expiresAt > now;
    if (fresh) {
      // Actualizar `fetchedAt` para aproximación LRU sin alterar `expiresAt`
      void db.poi_cache.update(key, { fetchedAt: now }).catch(() => {});
    }
    return { elements: rec.elements, fresh, fetchedAt: rec.fetchedAt };
  } catch {
    return null;
  }
}

export async function putPoiCacheEntry(
  key: string,
  category: string,
  elements: OverpassElement[],
  ttlMs: number = POI_CACHE_TTL_MS
): Promise<void> {
  try {
    const now = Date.now();
    await db.poi_cache.put({
      key,
      category,
      elements,
      fetchedAt: now,
      expiresAt: now + ttlMs,
    });
    await pruneOverpassCacheLru(db.poi_cache);
  } catch {
    // Ignorar errores de cuota o IndexedDB no disponible
  }
}

export async function getHotelCacheEntry(key: string): Promise<OverpassCacheLookup | null> {
  try {
    const rec = await db.hotel_cache.get(key);
    if (!rec) return null;
    const now = Date.now();
    const fresh = rec.expiresAt > now;
    if (fresh) {
      void db.hotel_cache.update(key, { fetchedAt: now }).catch(() => {});
    }
    return { elements: rec.elements, fresh, fetchedAt: rec.fetchedAt };
  } catch {
    return null;
  }
}

export async function putHotelCacheEntry(
  key: string,
  category: string,
  elements: OverpassElement[],
  ttlMs: number = HOTEL_CACHE_TTL_MS
): Promise<void> {
  try {
    const now = Date.now();
    await db.hotel_cache.put({
      key,
      category,
      elements,
      fetchedAt: now,
      expiresAt: now + ttlMs,
    });
    await pruneOverpassCacheLru(db.hotel_cache);
  } catch {
    // Ignorar errores de cuota o IndexedDB no disponible
  }
}
