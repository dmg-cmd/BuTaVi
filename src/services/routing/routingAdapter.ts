import type { ComputedRoute, RouteRestrictions } from "../../types/route";
import { haversineMeters } from "../../utils/geohash";

const VALHALLA_URL = "https://valhalla1.openstreetmap.de/route";
const OSRM_BASE = "https://router.project-osrm.org/route/v1/driving";

export const DEFAULT_RESTRICTIONS: RouteRestrictions = {
  avoidTolls: false,
  avoidHighways: false,
  avoidFerries: false,
  optimizeMode: "fastest",
};

export function hasActiveRestrictions(r: RouteRestrictions): boolean {
  return r.avoidTolls || r.avoidHighways || r.avoidFerries || r.optimizeMode === "shortest";
}

function hasExclusionRestrictions(r: RouteRestrictions): boolean {
  return r.avoidTolls || r.avoidHighways || r.avoidFerries;
}

interface ValhallaSummary {
  length: number; // km (por units: "kilometers")
  time: number; // segundos
  has_toll?: boolean;
}

interface ValhallaLeg {
  shape: string;
  summary: ValhallaSummary;
}

interface ValhallaResponse {
  trip?: {
    legs: ValhallaLeg[];
    summary: ValhallaSummary;
  };
  error?: string;
}

interface OsrmRouteResponse {
  code: string;
  message?: string;
  routes?: Array<{
    distance: number;
    duration: number;
    geometry: {
      type: "LineString";
      coordinates: [number, number][];
    };
    legs: Array<{
      distance: number;
      duration: number;
      annotation?: {
        distance?: number[];
        duration?: number[];
      };
    }>;
  }>;
}

/**
 * Decodifica una polilínea codificada de Valhalla (precisión 6) a pares [lng, lat].
 */
export function decodePolyline6(encoded: string): [number, number][] {
  const coords: [number, number][] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const len = encoded.length;

  while (index < len) {
    let b: number;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dLat = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lat += dLat;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    const dLng = (result & 1) !== 0 ? ~(result >> 1) : result >> 1;
    lng += dLng;

    coords.push([lng / 1e6, lat / 1e6]);
  }
  return coords;
}

function buildValhallaAutoOptions(r: RouteRestrictions) {
  return {
    use_tolls: r.avoidTolls ? 0 : 1,
    toll_booth_penalty: r.avoidTolls ? 10000 : 0,
    toll_booth_cost: r.avoidTolls ? 10000 : 0,
    use_highways: r.avoidHighways ? 0 : 1,
    use_ferry: r.avoidFerries ? 0 : 1,
    shortest: r.optimizeMode === "shortest",
  };
}

/** Calcula ruta usando Valhalla público con soporte estricto de exclusión de peajes. */
export async function calculateValhallaRoute(
  waypoints: Array<{ label: string; lat: number; lng: number }>,
  restrictions: RouteRestrictions
): Promise<ComputedRoute> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 25000);

  try {
    const body = {
      locations: waypoints.map((w) => ({ lon: w.lng, lat: w.lat })),
      costing: "auto",
      costing_options: {
        auto: buildValhallaAutoOptions(restrictions),
      },
      units: "kilometers",
    };

    const res = await fetch(VALHALLA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`Error del servicio Valhalla (HTTP ${res.status}).`);
    }

    const data = (await res.json()) as ValhallaResponse;
    if (!data.trip || !data.trip.legs || data.trip.legs.length === 0) {
      throw new Error(data.error || "Valhalla no devolvió un trazado válido.");
    }

    const coordinates: [number, number][] = [];
    const cumulativeDistanceM: number[] = [];
    const cumulativeDurationS: number[] = [];

    let accDistM = 0;
    let accDurS = 0;

    for (let legIdx = 0; legIdx < data.trip.legs.length; legIdx++) {
      const leg = data.trip.legs[legIdx];
      const legCoords = decodePolyline6(leg.shape);
      if (legCoords.length === 0) continue;

      const legHaversine: number[] = [0];
      for (let i = 1; i < legCoords.length; i++) {
        legHaversine.push(legHaversine[i - 1] + haversineMeters(legCoords[i - 1], legCoords[i]));
      }
      const totalHav = legHaversine[legHaversine.length - 1] || 1;
      const legDistM = leg.summary.length * 1000;
      const legDurS = leg.summary.time;

      for (let i = 0; i < legCoords.length; i++) {
        if (legIdx > 0 && i === 0) continue; // Evitar duplicar punto de unión entre tramos
        const ratio = legHaversine[i] / totalHav;
        coordinates.push(legCoords[i]);
        cumulativeDistanceM.push(accDistM + ratio * legDistM);
        cumulativeDurationS.push(accDurS + ratio * legDurS);
      }

      accDistM += legDistM;
      accDurS += legDurS;
    }

    const originName = waypoints[0].label.split(",")[0];
    const destName = waypoints[waypoints.length - 1].label.split(",")[0];

    return {
      id: `valhalla-${Date.now()}`,
      name: `${originName} → ${destName}`,
      source: "VALHALLA",
      provider: "valhalla",
      restrictionsHonored: true,
      hasToll: Boolean(data.trip.summary.has_toll),
      restrictions: { ...restrictions },
      coordinates,
      cumulativeDistanceM,
      cumulativeDurationS,
      totalDistanceM: data.trip.summary.length * 1000,
      totalDurationS: data.trip.summary.time,
      departureIso: new Date().toISOString(),
    };
  } finally {
    clearTimeout(timer);
  }
}

function buildOsrmExcludeParam(r: RouteRestrictions): string {
  const excludes: string[] = [];
  if (r.avoidTolls) excludes.push("toll");
  if (r.avoidHighways) excludes.push("motorway");
  if (r.avoidFerries) excludes.push("ferry");
  return excludes.length > 0 ? `&exclude=${excludes.join(",")}` : "";
}

/** Calcula ruta usando OSRM público (con parámetro &exclude=... si hay restricciones). */
export async function calculateOsrmRoute(
  waypoints: Array<{ label: string; lat: number; lng: number }>,
  restrictions: RouteRestrictions = DEFAULT_RESTRICTIONS,
  isFallback = false
): Promise<ComputedRoute> {
  if (waypoints.length < 2) {
    throw new Error("Se necesitan al menos un origen y un destino.");
  }

  const coordStr = waypoints.map((w) => `${w.lng.toFixed(6)},${w.lat.toFixed(6)}`).join(";");
  const excludeParam = buildOsrmExcludeParam(restrictions);
  const altParam = restrictions.optimizeMode === "shortest" ? "&alternatives=true" : "";
  const url = `${OSRM_BASE}/${coordStr}?overview=full&geometries=geojson&annotations=distance,duration${excludeParam}${altParam}`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Error del servicio OSRM (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as OsrmRouteResponse;
  if (data.code !== "Ok" || !data.routes || data.routes.length === 0) {
    throw new Error(data.message || "OSRM no pudo encontrar una ruta entre los puntos indicados.");
  }

  const route =
    restrictions.optimizeMode === "shortest"
      ? data.routes.reduce(
          (best, cur) => (cur.distance < best.distance ? cur : best),
          data.routes[0]
        )
      : data.routes[0];
  const coords = route.geometry.coordinates;
  const n = coords.length;

  const cumDist = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    cumDist[i] = cumDist[i - 1] + haversineMeters(coords[i - 1], coords[i]);
  }
  const geomTotalDist = cumDist[n - 1] || 1;
  const scaleDist = route.distance / geomTotalDist;
  for (let i = 1; i < n; i++) {
    cumDist[i] *= scaleDist;
  }

  const annDur: number[] = [];
  for (const leg of route.legs) {
    if (leg.annotation?.duration) {
      annDur.push(...leg.annotation.duration);
    }
  }

  const cumDur = new Array<number>(n).fill(0);
  if (annDur.length === n - 1) {
    for (let i = 1; i < n; i++) {
      cumDur[i] = cumDur[i - 1] + annDur[i - 1];
    }
  } else {
    for (let i = 1; i < n; i++) {
      cumDur[i] = (cumDist[i] / (route.distance || 1)) * route.duration;
    }
  }

  const originName = waypoints[0].label.split(",")[0];
  const destName = waypoints[waypoints.length - 1].label.split(",")[0];

  return {
    id: `osrm-${Date.now()}`,
    name: `${originName} → ${destName}`,
    source: "OSRM",
    provider: isFallback ? "osrm-fallback" : "osrm",
    restrictionsHonored: !hasExclusionRestrictions(restrictions),
    restrictions: { ...restrictions },
    coordinates: coords,
    cumulativeDistanceM: cumDist,
    cumulativeDurationS: cumDur,
    totalDistanceM: route.distance,
    totalDurationS: route.duration,
    departureIso: new Date().toISOString(),
  };
}

/**
 * Selector inteligente de enrutamiento:
 * - Si hay restricciones (ej. Sin peajes), prioriza Valhalla y cae a OSRM como respaldo.
 * - Sin restricciones, prioriza OSRM y cae a Valhalla como respaldo.
 */
export async function calculateSmartRoute(
  waypoints: Array<{ label: string; lat: number; lng: number }>,
  restrictions: RouteRestrictions
): Promise<ComputedRoute> {
  if (waypoints.length < 2) {
    throw new Error("Se necesitan al menos un origen y un destino.");
  }

  if (hasActiveRestrictions(restrictions)) {
    try {
      return await calculateValhallaRoute(waypoints, restrictions);
    } catch {
      return await calculateOsrmRoute(waypoints, restrictions, true);
    }
  }

  try {
    return await calculateOsrmRoute(waypoints, restrictions, false);
  } catch {
    return await calculateValhallaRoute(waypoints, restrictions);
  }
}

/**
 * Calcula el desvío real por carretera (P_in -> Estación -> P_out) bajo demanda
 * respetando las restricciones de ruta activas (ej. sin peajes).
 */
export async function fetchRealDetour(
  entryCoord: [number, number],
  stationCoord: [number, number],
  exitCoord: [number, number],
  baseDistM: number,
  baseDurS: number,
  restrictions: RouteRestrictions = DEFAULT_RESTRICTIONS
): Promise<{ detourKm: number; detourMin: number; source: "OSRM_REAL" | "VALHALLA_REAL" }> {
  const tryValhalla = async () => {
    const body = {
      locations: [entryCoord, stationCoord, exitCoord].map((c) => ({ lon: c[0], lat: c[1] })),
      costing: "auto",
      costing_options: { auto: buildValhallaAutoOptions(restrictions) },
      units: "kilometers",
    };
    const res = await fetch(VALHALLA_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`Valhalla HTTP ${res.status}`);
    const data = (await res.json()) as ValhallaResponse;
    if (!data.trip?.summary) throw new Error("Sin respuesta de Valhalla.");
    const extraDistKm = Math.max(0, (data.trip.summary.length * 1000 - baseDistM) / 1000);
    const extraMin = Math.max(0, (data.trip.summary.time - baseDurS) / 60);
    return {
      detourKm: Number(extraDistKm.toFixed(2)),
      detourMin: Math.round(extraMin + 2),
      source: "VALHALLA_REAL" as const,
    };
  };

  const tryOsrm = async () => {
    const coordStr = [entryCoord, stationCoord, exitCoord]
      .map((c) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`)
      .join(";");
    const excludeParam = buildOsrmExcludeParam(restrictions);
    const url = `${OSRM_BASE}/${coordStr}?overview=false${excludeParam}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`OSRM HTTP ${res.status}`);
    const data = (await res.json()) as OsrmRouteResponse;
    if (data.code !== "Ok" || !data.routes?.[0]) {
      throw new Error("No se pudo calcular el desvío real.");
    }
    const r = data.routes[0];
    const extraDistKm = Math.max(0, (r.distance - baseDistM) / 1000);
    const extraMin = Math.max(0, (r.duration - baseDurS) / 60);
    return {
      detourKm: Number(extraDistKm.toFixed(2)),
      detourMin: Math.round(extraMin + 2),
      source: "OSRM_REAL" as const,
    };
  };

  if (hasActiveRestrictions(restrictions)) {
    try {
      return await tryValhalla();
    } catch {
      return await tryOsrm();
    }
  }
  return await tryOsrm();
}
