const BASE32 = "0123456789bcdefghjkmnpqrstuvwxyz";

export interface GeohashBbox {
  minLat: number;
  maxLat: number;
  minLng: number;
  maxLng: number;
}

/** Codifica (lat, lng) a GeoHash base32. */
export function encodeGeohash(lat: number, lng: number, precision = 4): string {
  let minLat = -90;
  let maxLat = 90;
  let minLng = -180;
  let maxLng = 180;
  let isEven = true;
  let bit = 0;
  let ch = 0;
  let hash = "";

  while (hash.length < precision) {
    if (isEven) {
      const mid = (minLng + maxLng) / 2;
      if (lng >= mid) {
        ch |= 1 << (4 - bit);
        minLng = mid;
      } else {
        maxLng = mid;
      }
    } else {
      const mid = (minLat + maxLat) / 2;
      if (lat >= mid) {
        ch |= 1 << (4 - bit);
        minLat = mid;
      } else {
        maxLat = mid;
      }
    }
    isEven = !isEven;
    if (bit < 4) {
      bit++;
    } else {
      hash += BASE32[ch];
      bit = 0;
      ch = 0;
    }
  }
  return hash;
}

/** Decodifica un GeoHash a su bounding box aproximado. */
export function decodeGeohashBbox(hash: string): GeohashBbox {
  let minLat = -90;
  let maxLat = 90;
  let minLng = -180;
  let maxLng = 180;
  let isEven = true;

  for (const char of hash) {
    const idx = BASE32.indexOf(char);
    if (idx === -1) break;
    for (let bit = 4; bit >= 0; bit--) {
      const mask = 1 << bit;
      if (isEven) {
        const mid = (minLng + maxLng) / 2;
        if (idx & mask) minLng = mid;
        else maxLng = mid;
      } else {
        const mid = (minLat + maxLat) / 2;
        if (idx & mask) minLat = mid;
        else maxLat = mid;
      }
      isEven = !isEven;
    }
  }
  return { minLat, maxLat, minLng, maxLng };
}

/** Devuelve la celda GeoHash y sus 8 vecinas (anillo 3x3). */
export function geohashWithNeighbors(hash: string): string[] {
  const bbox = decodeGeohashBbox(hash);
  const latStep = bbox.maxLat - bbox.minLat;
  const lngStep = bbox.maxLng - bbox.minLng;
  const centerLat = (bbox.minLat + bbox.maxLat) / 2;
  const centerLng = (bbox.minLng + bbox.maxLng) / 2;
  const precision = hash.length;

  const set = new Set<string>();
  for (let dLat = -1; dLat <= 1; dLat++) {
    for (let dLng = -1; dLng <= 1; dLng++) {
      const nLat = Math.max(-89.9, Math.min(89.9, centerLat + dLat * latStep));
      const nLng = Math.max(-179.9, Math.min(179.9, centerLng + dLng * lngStep));
      set.add(encodeGeohash(nLat, nLng, precision));
    }
  }
  return Array.from(set);
}

/** Distancia aproximada Haversine en metros entre dos coordenadas [lng, lat]. */
export function haversineMeters(a: [number, number], b: [number, number]): number {
  const R = 6371000;
  const toRad = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toRad;
  const dLng = (b[0] - a[0]) * toRad;
  const lat1 = a[1] * toRad;
  const lat2 = b[1] * toRad;
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 2 * R * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Calcula el conjunto único de celdas GeoHash4 (con anillo vecino) que cubren la ruta. */
export function cellsForPolyline(coords: [number, number][], precision = 4): string[] {
  if (coords.length === 0) return [];
  const baseCells = new Set<string>();
  let lastSample = coords[0];
  baseCells.add(encodeGeohash(lastSample[1], lastSample[0], precision));

  for (let i = 1; i < coords.length; i++) {
    const pt = coords[i];
    if (i === coords.length - 1 || haversineMeters(lastSample, pt) >= 3000) {
      baseCells.add(encodeGeohash(pt[1], pt[0], precision));
      lastSample = pt;
    }
  }

  const expanded = new Set<string>();
  for (const cell of baseCells) {
    for (const neighbor of geohashWithNeighbors(cell)) {
      expanded.add(neighbor);
    }
  }
  return Array.from(expanded);
}

/**
 * Calcula las celdas GeoHash4 que cubren un radio en km alrededor de (lat, lon).
 * Incluye margen adicional para garantizar cobertura completa en los bordes de celda.
 */
export function cellsForRadius(
  lat: number,
  lon: number,
  radiusKm: number,
  precision = 4
): string[] {
  const safeRadius = Math.max(1, radiusKm) + 6;
  const degLat = safeRadius / 111.32;
  const cosLat = Math.max(0.2, Math.cos((lat * Math.PI) / 180));
  const degLng = safeRadius / (111.32 * cosLat);

  const minLat = Math.max(-89.9, lat - degLat);
  const maxLat = Math.min(89.9, lat + degLat);
  const minLng = Math.max(-179.9, lon - degLng);
  const maxLng = Math.min(179.9, lon + degLng);

  const set = new Set<string>();
  set.add(encodeGeohash(lat, lon, precision));

  const latStep = 0.08;
  const lngStep = 0.15;

  for (let curLat = minLat; curLat <= maxLat + 1e-6; curLat += latStep) {
    const clampedLat = Math.min(maxLat, curLat);
    for (let curLng = minLng; curLng <= maxLng + 1e-6; curLng += lngStep) {
      const clampedLng = Math.min(maxLng, curLng);
      set.add(encodeGeohash(clampedLat, clampedLng, precision));
    }
    set.add(encodeGeohash(clampedLat, maxLng, precision));
  }
  for (let curLng = minLng; curLng <= maxLng + 1e-6; curLng += lngStep) {
    set.add(encodeGeohash(maxLat, Math.min(maxLng, curLng), precision));
  }
  set.add(encodeGeohash(maxLat, maxLng, precision));

  return Array.from(set);
}
