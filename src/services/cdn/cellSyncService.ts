import type { CellPayloadV1, ManifestV1, StationCompact } from "../../types/cdn";
import { cellsForPolyline, cellsForRadius } from "../../utils/geohash";
import { db, getCachedManifest, saveCachedManifest } from "../storage/db";

export interface SyncCorridorResult {
  stations: StationCompact[];
  manifest: ManifestV1 | null;
  totalCellsNeeded: number;
  cellsFromCache: number;
  cellsDownloaded: number;
  offlineFallback: boolean;
}

const MAX_CONCURRENT_CELLS = 6;
const MAX_CACHED_CELLS = 350;

async function fetchManifest(): Promise<{ manifest: ManifestV1 | null; offline: boolean }> {
  try {
    const res = await fetch("./data/manifest.json", { cache: "no-cache" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const manifest = (await res.json()) as ManifestV1;
    await saveCachedManifest(manifest);
    return { manifest, offline: false };
  } catch {
    const cached = await getCachedManifest();
    return { manifest: cached, offline: true };
  }
}

async function fetchCellJson(cellId: string): Promise<CellPayloadV1 | null> {
  try {
    const res = await fetch(`./data/cells/${cellId}.json`);
    if (!res.ok) return null;
    return (await res.json()) as CellPayloadV1;
  } catch {
    return null;
  }
}

async function syncCellsByIds(
  requiredCells: string[],
  manifest: ManifestV1 | null,
  offline: boolean
): Promise<SyncCorridorResult> {
  // Si hay manifest, filtramos solo las celdas que existen en el snapshot
  const existingCells = manifest
    ? requiredCells.filter((c) => Boolean(manifest.cells[c]))
    : requiredCells;

  const cachedRows = await db.cells_cache.bulkGet(existingCells);
  const cachedMap = new Map<string, StationCompact[]>();
  const toDownload: string[] = [];

  existingCells.forEach((cellId, idx) => {
    const cached = cachedRows[idx];
    const expectedHash = manifest?.cells[cellId]?.hash;
    if (cached && (!expectedHash || cached.hash === expectedHash || offline)) {
      cachedMap.set(cellId, cached.stations);
    } else {
      toDownload.push(cellId);
    }
  });

  let downloadedCount = 0;
  if (!offline && toDownload.length > 0) {
    for (let i = 0; i < toDownload.length; i += MAX_CONCURRENT_CELLS) {
      const batch = toDownload.slice(i, i + MAX_CONCURRENT_CELLS);
      const payloads = await Promise.all(batch.map((c) => fetchCellJson(c)));
      const now = Date.now();
      const recordsToPut = [];

      for (let j = 0; j < batch.length; j++) {
        const cellId = batch[j];
        const payload = payloads[j];
        if (payload) {
          downloadedCount++;
          cachedMap.set(cellId, payload.stations);
          recordsToPut.push({
            cellId,
            hash: manifest?.cells[cellId]?.hash ?? "",
            stations: payload.stations,
            cachedAt: now,
          });
        } else {
          // Si falla una celda en red, intentar usar la copia antigua en IndexedDB
          const fallback = await db.cells_cache.get(cellId);
          if (fallback) cachedMap.set(cellId, fallback.stations);
        }
      }
      if (recordsToPut.length > 0) {
        await db.cells_cache.bulkPut(recordsToPut);
      }
    }

    // Evicción LRU simple si la caché supera el límite razonable
    const totalStored = await db.cells_cache.count();
    if (totalStored > MAX_CACHED_CELLS) {
      const oldest = await db.cells_cache
        .orderBy("cachedAt")
        .limit(totalStored - MAX_CACHED_CELLS)
        .primaryKeys();
      await db.cells_cache.bulkDelete(oldest);
    }
  }

  // Deduplicar estaciones por uid
  const stationMap = new Map<string, StationCompact>();
  for (const list of cachedMap.values()) {
    for (const st of list) {
      stationMap.set(st.uid, st);
    }
  }

  return {
    stations: Array.from(stationMap.values()),
    manifest,
    totalCellsNeeded: existingCells.length,
    cellsFromCache: existingCells.length - toDownload.length,
    cellsDownloaded: downloadedCount,
    offlineFallback: offline,
  };
}

/**
 * Sincroniza de forma diferencial (delta sync) solo las celdas GeoHash4
 * que cubren el corredor de la ruta, almacenándolas en IndexedDB.
 */
export async function syncCorridorCells(
  coordinates: [number, number][]
): Promise<SyncCorridorResult> {
  const { manifest, offline } = await fetchManifest();
  const requiredCells = cellsForPolyline(coordinates, manifest?.grid_precision ?? 4);
  return syncCellsByIds(requiredCells, manifest, offline);
}

/**
 * Lee las celdas GeoHash4 locales empaquetadas (o en caché IndexedDB) dentro de un radio
 * en kilómetros alrededor de la ubicación GPS actual para el modo offline "Cerca de mí".
 */
export async function syncNearbyCells(
  lat: number,
  lon: number,
  radiusKm: number
): Promise<SyncCorridorResult> {
  const { manifest, offline } = await fetchManifest();
  const requiredCells = cellsForRadius(lat, lon, radiusKm, manifest?.grid_precision ?? 4);
  return syncCellsByIds(requiredCells, manifest, offline);
}
