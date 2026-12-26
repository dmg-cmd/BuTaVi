import type { ComputedRoute } from "../../types/route";
import { haversineMeters } from "../../utils/geohash";

interface OsrmLegAnnotation {
  distance?: number[];
  duration?: number[];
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
      annotation?: OsrmLegAnnotation;
    }>;
  }>;
}

const OSRM_BASE = "https://router.project-osrm.org/route/v1/driving";

/**
 * Calcula una ruta por carretera usando el servidor público OSRM
 * y construye los arrays acumulados de distancia y tiempo por vértice.
 */
export async function calculateOsrmRoute(
  waypoints: Array<{ label: string; lat: number; lng: number }>
): Promise<ComputedRoute> {
  if (waypoints.length < 2) {
    throw new Error("Se necesitan al menos un origen y un destino.");
  }

  const coordStr = waypoints.map((w) => `${w.lng.toFixed(6)},${w.lat.toFixed(6)}`).join(";");
  const url = `${OSRM_BASE}/${coordStr}?overview=full&geometries=geojson&annotations=distance,duration`;

  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Error del servicio OSRM (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as OsrmRouteResponse;
  if (data.code !== "Ok" || !data.routes || data.routes.length === 0) {
    throw new Error(data.message || "OSRM no pudo encontrar una ruta entre los puntos indicados.");
  }

  const route = data.routes[0];
  const coords = route.geometry.coordinates;
  const n = coords.length;

  // Construimos distancias acumuladas exactas sobre la polilínea geométrica
  // y prorrateamos la duración total proporcionalmente si las anotaciones no coinciden 1:1.
  const cumDist = new Array<number>(n).fill(0);
  for (let i = 1; i < n; i++) {
    cumDist[i] = cumDist[i - 1] + haversineMeters(coords[i - 1], coords[i]);
  }
  const geomTotalDist = cumDist[n - 1] || 1;
  const scaleDist = route.distance / geomTotalDist;
  for (let i = 1; i < n; i++) {
    cumDist[i] *= scaleDist;
  }

  // Intentar usar anotaciones de duración si el número de segmentos coincide exactamente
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
    coordinates: coords,
    cumulativeDistanceM: cumDist,
    cumulativeDurationS: cumDur,
    totalDistanceM: route.distance,
    totalDurationS: route.duration,
    departureIso: new Date().toISOString(),
  };
}

/**
 * Calcula el desvío real por carretera (P_in -> Estación -> P_out) bajo demanda
 * para verificar el impacto real (incluyendo giros/cambios de sentido en autopista).
 */
export async function fetchRealOsrmDetour(
  entryCoord: [number, number],
  stationCoord: [number, number],
  exitCoord: [number, number],
  baseDistM: number,
  baseDurS: number
): Promise<{ detourKm: number; detourMin: number }> {
  const coordStr = [entryCoord, stationCoord, exitCoord]
    .map((c) => `${c[0].toFixed(6)},${c[1].toFixed(6)}`)
    .join(";");
  const url = `${OSRM_BASE}/${coordStr}?overview=false`;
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
    detourMin: Math.round(extraMin + 2), // +2 min por parada en surtidor
  };
}
