import RBush from "rbush";
import type { StationCompact } from "../types/cdn";
import { resolveFuelForStation } from "../types/fuel";
import type {
  NearbyPoiRef,
  NearbyStationRef,
  RoutePoiPlace,
} from "../types/poi";
import type {
  ComputedRoute,
  RefuelWindow,
  RouteFilters,
  RouteStationResult,
  UserLocation,
  VehicleProfile,
} from "../types/route";
import { haversineMeters } from "../utils/geohash";
import { formatFreshness } from "../utils/formatters";
import { evaluateOpeningAtEta } from "../utils/openingHoursEval";
import { projectUserOnRoute } from "../utils/userDistance";

interface SegmentBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  segIdx: number;
}

interface PointBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  idx: number;
}

export interface GeoWorkerRequest {
  requestId: number;
  mode?: "route" | "nearby" | "cross_pois";
  route?: ComputedRoute | null;
  userLocation?: UserLocation | null;
  targetPoint?: { lat: number; lon: number } | null;
  nearbyRadiusKm?: number;
  stations: StationCompact[];
  vehicle: VehicleProfile;
  filters: RouteFilters;
  windows: RefuelWindow[];
  routePois?: RoutePoiPlace[];
  existingResults?: RouteStationResult[];
}

export interface GeoWorkerResponse {
  requestId: number;
  results: RouteStationResult[];
  routePois?: RoutePoiPlace[];
  elapsedMs: number;
}

const CROSS_MATCH_RADIUS_M = 400;

/**
 * Cruza gasolineras y puntos de interés en ruta dentro de un radio < 400 m:
 * - Cada gasolinera enlaza comida rápida o restaurante cercano (< 400 m).
 * - Cada local/área enlaza la gasolinera más económica o cercana (< 400 m).
 */
function crossMatchStationsAndPois(
  results: RouteStationResult[],
  routePois: RoutePoiPlace[]
): { results: RouteStationResult[]; routePois: RoutePoiPlace[] } {
  if (results.length === 0 || routePois.length === 0) {
    return {
      results: results.map((r) => (r.nearbyPoi ? { ...r, nearbyPoi: null } : r)),
      routePois: routePois.map((p) =>
        p.nearbyStation ? { ...p, nearbyStation: null } : p
      ),
    };
  }

  const foodPois = routePois.filter(
    (p) => p.category === "fast_food" || p.category === "restaurant"
  );

  const foodTree = new RBush<PointBox>();
  foodTree.load(
    foodPois.map((p, idx) => ({
      minX: p.lon,
      minY: p.lat,
      maxX: p.lon,
      maxY: p.lat,
      idx,
    }))
  );

  const stTree = new RBush<PointBox>();
  stTree.load(
    results.map((r, idx) => ({
      minX: r.station.lng,
      minY: r.station.lat,
      maxX: r.station.lng,
      maxY: r.station.lat,
      idx,
    }))
  );

  const dLat = 0.0045; // ~500 m
  const dLng = 0.0075; // ~500 m en latitudes medias europeas

  const matchedResults: RouteStationResult[] = results.map((r) => {
    const hits = foodTree.search({
      minX: r.station.lng - dLng,
      minY: r.station.lat - dLat,
      maxX: r.station.lng + dLng,
      maxY: r.station.lat + dLat,
    });

    let bestPoi: RoutePoiPlace | null = null;
    let bestDist = Infinity;

    for (const hit of hits) {
      const poi = foodPois[hit.idx];
      const d = haversineMeters([r.station.lng, r.station.lat], [poi.lon, poi.lat]);
      if (d < CROSS_MATCH_RADIUS_M) {
        const tieBreakBetter =
          Math.abs(d - bestDist) < 20 &&
          bestPoi !== null &&
          ((poi.category === "fast_food" && bestPoi.category !== "fast_food") ||
            (poi.brand !== null && bestPoi.brand === null) ||
            (poi.driveThrough && !bestPoi.driveThrough));
        if (d < bestDist || tieBreakBetter) {
          bestDist = d;
          bestPoi = poi;
        }
      }
    }

    const nearbyPoi: NearbyPoiRef | null = bestPoi
      ? {
          id: bestPoi.id,
          category: bestPoi.category,
          name: bestPoi.brand || bestPoi.name,
          brand: bestPoi.brand,
          distanceM: Math.round(bestDist),
          driveThrough: bestPoi.driveThrough,
        }
      : null;

    return {
      ...r,
      nearbyPoi,
    };
  });

  const matchedPois: RoutePoiPlace[] = routePois.map((poi) => {
    const hits = stTree.search({
      minX: poi.lon - dLng,
      minY: poi.lat - dLat,
      maxX: poi.lon + dLng,
      maxY: poi.lat + dLat,
    });

    let bestGreen: RouteStationResult | null = null;
    let bestGreenDist = Infinity;
    let bestAny: RouteStationResult | null = null;
    let bestAnyDist = Infinity;

    for (const hit of hits) {
      const st = results[hit.idx];
      const d = haversineMeters([poi.lon, poi.lat], [st.station.lng, st.station.lat]);
      if (d < CROSS_MATCH_RADIUS_M) {
        if (st.trafficLight === "GREEN" && d < bestGreenDist) {
          bestGreenDist = d;
          bestGreen = st;
        }
        if (d < bestAnyDist) {
          bestAnyDist = d;
          bestAny = st;
        }
      }
    }

    const chosen = bestGreen ?? bestAny;
    const chosenDist = bestGreen ? bestGreenDist : bestAnyDist;

    const nearbyStation: NearbyStationRef | null = chosen
      ? {
          uid: chosen.station.uid,
          name: chosen.station.brand || chosen.station.name,
          unitPriceEur: chosen.unitPriceEur,
          distanceM: Math.round(chosenDist),
          isCheap: chosen.trafficLight === "GREEN" || chosen.netSavingsEur > 0,
        }
      : null;

    return {
      ...poi,
      nearbyStation,
    };
  });

  return {
    results: matchedResults,
    routePois: matchedPois,
  };
}

/** Calcula la fracción proyectada u in [0,1] y la lateralidad (producto cruzado) en metros locales. */
function projectOnSegment(
  stLng: number,
  stLat: number,
  a: [number, number],
  b: [number, number]
): { u: number; projCoord: [number, number]; crossZ: number } {
  const meanLatRad = (((a[1] + b[1]) * 0.5) * Math.PI) / 180;
  const mPerDegLat = 111320;
  const mPerDegLng = 111320 * Math.cos(meanLatRad);

  const ax = 0;
  const ay = 0;
  const bx = (b[0] - a[0]) * mPerDegLng;
  const by = (b[1] - a[1]) * mPerDegLat;
  const px = (stLng - a[0]) * mPerDegLng;
  const py = (stLat - a[1]) * mPerDegLat;

  const lenSq = bx * bx + by * by;
  const u = lenSq > 0 ? Math.max(0, Math.min(1, ((px - ax) * bx + (py - ay) * by) / lenSq)) : 0;
  const qx = ax + u * bx;
  const qy = ay + u * by;

  // Vector t = (bx, by), vector v = (px - qx, py - qy)
  // En Europa continental (circulación derecha), z > 0 indica lado izquierdo del sentido de marcha
  const crossZ = bx * (py - qy) - by * (px - qx);

  const projCoord: [number, number] = [
    a[0] + u * (b[0] - a[0]),
    a[1] + u * (b[1] - a[1]),
  ];

  return { u, projCoord, crossZ };
}

function findIndexAtDistance(cumDist: number[], targetM: number): number {
  let lo = 0;
  let hi = cumDist.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (cumDist[mid] < targetM) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function processNearbyStations(
  request: GeoWorkerRequest,
  t0: number
): GeoWorkerResponse {
  const { requestId, userLocation, targetPoint, nearbyRadiusKm, stations, vehicle, filters } = request;
  const rawCenter = targetPoint ?? userLocation;
  if (
    !rawCenter ||
    !Number.isFinite(rawCenter.lat) ||
    !Number.isFinite(rawCenter.lon) ||
    Math.abs(rawCenter.lat) > 90 ||
    Math.abs(rawCenter.lon) > 180 ||
    stations.length === 0
  ) {
    return { requestId, results: [], elapsedMs: Math.round(performance.now() - t0) };
  }
  const center = { lat: rawCenter.lat, lon: rawCenter.lon };
  const validUserLoc =
    userLocation &&
    Number.isFinite(userLocation.lat) &&
    Number.isFinite(userLocation.lon) &&
    Math.abs(userLocation.lat) <= 90 &&
    Math.abs(userLocation.lon) <= 180
      ? userLocation
      : null;

  const maxMeters = (nearbyRadiusKm ?? 15) * 1000;
  const nowMs = Date.now();
  const litersToRefuel = Math.max(
    10,
    Math.min(vehicle.tankLiters, Number((vehicle.tankLiters * 0.75).toFixed(1)))
  );

  interface NearbyCandidate {
    station: StationCompact;
    resolvedFuel: ReturnType<typeof resolveFuelForStation> & string;
    unitPriceEur: number;
    distM: number;
    kmFromMe: number;
    detourKm: number;
    detourMin: number;
    etaIso: string;
    netTotalCostEur: number;
    effectivePricePerLiter: number;
    openAtEta: "OPEN" | "CLOSED" | "UNKNOWN";
    staleAgeDays: number;
  }

  const candidates: NearbyCandidate[] = [];

  for (const st of stations) {
    if (filters.onlyPublic && !st.pub) continue;
    if (filters.excludeHighway && st.hw) continue;

    const resolvedFuel = resolveFuelForStation(vehicle.fuelPreference, st.cc, st.prices);
    if (!resolvedFuel) continue;
    const priceEntry = st.prices[resolvedFuel];
    if (!priceEntry || priceEntry.p === null) continue;

    const distM = haversineMeters([center.lon, center.lat], [st.lng, st.lat]);
    if (distM > maxMeters) continue;

    const kmFromMe = validUserLoc
      ? Number(
          (
            haversineMeters([validUserLoc.lon, validUserLoc.lat], [st.lng, st.lat]) / 1000
          ).toFixed(1)
        )
      : Number((distM / 1000).toFixed(1));
    const detourKm = Number((kmFromMe * 1.25).toFixed(1));
    const detourMin = Math.max(1, Math.round((detourKm / 45) * 60));
    const etaIso = new Date(nowMs + detourMin * 60000).toISOString();

    const detourFuelCost = ((detourKm * 2) / 100) * vehicle.consumptionL100 * priceEntry.p;
    const timeCost = ((detourMin * 2) / 60) * vehicle.timeValueEurH;
    const netTotalCostEur = litersToRefuel * priceEntry.p + detourFuelCost + timeCost;
    const effectivePricePerLiter = netTotalCostEur / litersToRefuel;

    const { ageDays } = formatFreshness(priceEntry.ts);
    const openAtEta = evaluateOpeningAtEta(st.hours, st.auto24, etaIso);

    candidates.push({
      station: st,
      resolvedFuel,
      unitPriceEur: priceEntry.p,
      distM,
      kmFromMe,
      detourKm,
      detourMin,
      etaIso,
      netTotalCostEur: Number(netTotalCostEur.toFixed(2)),
      effectivePricePerLiter: Number(effectivePricePerLiter.toFixed(4)),
      openAtEta,
      staleAgeDays: ageDays,
    });
  }

  if (candidates.length === 0) {
    return { requestId, results: [], elapsedMs: Math.round(performance.now() - t0) };
  }

  const validEff = candidates
    .filter((c) => c.openAtEta !== "CLOSED" && c.staleAgeDays <= filters.maxAgeDays)
    .map((c) => c.effectivePricePerLiter)
    .sort((a, b) => a - b);

  const pool =
    validEff.length > 0
      ? validEff
      : candidates.map((c) => c.effectivePricePerLiter).sort((a, b) => a - b);
  const p25 = pool[Math.floor(pool.length * 0.25)] ?? pool[0];
  const median = pool[Math.floor(pool.length * 0.5)] ?? pool[0];
  const p75 = pool[Math.floor(pool.length * 0.75)] ?? pool[pool.length - 1];

  const results: RouteStationResult[] = candidates.map((c) => {
    const netSavingsEur = Number(((median - c.effectivePricePerLiter) * litersToRefuel).toFixed(2));
    let trafficLight: RouteStationResult["trafficLight"];
    if (c.openAtEta === "CLOSED" || c.staleAgeDays > filters.maxAgeDays) {
      trafficLight = "GRAY";
    } else if (c.effectivePricePerLiter <= p25) {
      trafficLight = "GREEN";
    } else if (c.effectivePricePerLiter <= p75) {
      trafficLight = "AMBER";
    } else {
      trafficLight = "RED";
    }

    return {
      station: c.station,
      resolvedFuel: c.resolvedFuel,
      unitPriceEur: c.unitPriceEur,
      kmFromOrigin: c.kmFromMe,
      kmFromMe: c.kmFromMe,
      routeDeltaKm: null,
      isBehindUser: false,
      isNearbyResult: true,
      etaIso: c.etaIso,
      perpendicularDistanceM: Math.round(c.distM),
      oppositeLaneRisk: false,
      detourKm: c.detourKm,
      detourMin: c.detourMin,
      detourSource: "HEURISTIC",
      litersToRefuel,
      netTotalCostEur: c.netTotalCostEur,
      effectivePricePerLiter: c.effectivePricePerLiter,
      netSavingsEur,
      trafficLight,
      openAtEta: c.openAtEta,
      windowIndex: null,
      entryCoord: [center.lon, center.lat],
      exitCoord: [c.station.lng, c.station.lat],
      baseSubsegmentDistM: Math.max(100, Math.round(c.distM)),
      baseSubsegmentDurS: Math.max(10, c.detourMin * 60),
    };
  });

  results.sort((a, b) => {
    const d = (a.kmFromMe ?? 0) - (b.kmFromMe ?? 0);
    return d !== 0 ? d : a.unitPriceEur - b.unitPriceEur;
  });

  return {
    requestId,
    results,
    elapsedMs: Math.round(performance.now() - t0),
  };
}

self.onmessage = (ev: MessageEvent<GeoWorkerRequest>) => {
  const t0 = performance.now();
  const { requestId, mode, route, userLocation, stations, vehicle, filters, windows } = ev.data;

  if (mode === "nearby") {
    self.postMessage(processNearbyStations(ev.data, t0));
    return;
  }

  if (mode === "cross_pois") {
    const matched = crossMatchStationsAndPois(
      ev.data.existingResults ?? [],
      ev.data.routePois ?? []
    );
    self.postMessage({
      requestId,
      results: matched.results,
      routePois: matched.routePois,
      elapsedMs: Math.round(performance.now() - t0),
    } satisfies GeoWorkerResponse);
    return;
  }

  if (!route || route.coordinates.length < 2 || stations.length === 0) {
    self.postMessage({ requestId, results: [], elapsedMs: 0 } satisfies GeoWorkerResponse);
    return;
  }

  const coords = route.coordinates;
  const cumDist = route.cumulativeDistanceM;
  const cumDur = route.cumulativeDurationS;

  // 1. Indexar segmentos de la polilínea en R-Tree con margen del buffer
  const tree = new RBush<SegmentBox>();
  const boxes: SegmentBox[] = [];
  const dLat = filters.bufferMeters / 111320 + 0.002;

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const meanLatRad = (((a[1] + b[1]) * 0.5) * Math.PI) / 180;
    const dLng = filters.bufferMeters / (111320 * Math.max(0.2, Math.cos(meanLatRad))) + 0.002;
    boxes.push({
      minX: Math.min(a[0], b[0]) - dLng,
      minY: Math.min(a[1], b[1]) - dLat,
      maxX: Math.max(a[0], b[0]) + dLng,
      maxY: Math.max(a[1], b[1]) + dLat,
      segIdx: i,
    });
  }
  tree.load(boxes);

  const depMs = new Date(route.departureIso).getTime() || Date.now();
  const fullTankRangeKm = (vehicle.tankLiters / Math.max(2, vehicle.consumptionL100)) * 100;
  const initialLitersInTank = Math.min(
    vehicle.tankLiters,
    (vehicle.currentRangeKm / 100) * vehicle.consumptionL100
  );

  interface TempCandidate {
    station: StationCompact;
    resolvedFuel: ReturnType<typeof resolveFuelForStation> & string;
    unitPriceEur: number;
    kmFromOrigin: number;
    etaIso: string;
    perpendicularDistanceM: number;
    oppositeLaneRisk: boolean;
    detourKm: number;
    detourMin: number;
    litersToRefuel: number;
    netTotalCostEur: number;
    effectivePricePerLiter: number;
    openAtEta: "OPEN" | "CLOSED" | "UNKNOWN";
    staleAgeDays: number;
    windowIndex: number | null;
    entryCoord: [number, number];
    exitCoord: [number, number];
    baseSubsegmentDistM: number;
    baseSubsegmentDurS: number;
  }

  const candidates: TempCandidate[] = [];

  for (const st of stations) {
    if (filters.onlyPublic && !st.pub) continue;
    if (filters.excludeHighway && st.hw) continue;

    const resolvedFuel = resolveFuelForStation(vehicle.fuelPreference, st.cc, st.prices);
    if (!resolvedFuel) continue;
    const priceEntry = st.prices[resolvedFuel];
    if (!priceEntry || priceEntry.p === null) continue;

    const { ageDays } = formatFreshness(priceEntry.ts);

    const hits = tree.search({ minX: st.lng, minY: st.lat, maxX: st.lng, maxY: st.lat });
    if (hits.length === 0) continue;

    let bestDistM = Infinity;
    let bestSegIdx = -1;
    let bestU = 0;
    let bestCrossZ = 0;

    for (const hit of hits) {
      const i = hit.segIdx;
      const a = coords[i];
      const b = coords[i + 1];
      const { u, projCoord, crossZ } = projectOnSegment(st.lng, st.lat, a, b);
      const dM = haversineMeters([st.lng, st.lat], projCoord);
      if (dM < bestDistM) {
        bestDistM = dM;
        bestSegIdx = i;
        bestU = u;
        bestCrossZ = crossZ;
      }
    }

    if (bestSegIdx === -1 || bestDistM > filters.bufferMeters) continue;

    const segDistM = cumDist[bestSegIdx + 1] - cumDist[bestSegIdx];
    const distFromOriginM = cumDist[bestSegIdx] + bestU * segDistM;
    const kmFromOrigin = distFromOriginM / 1000;

    const segDurS = cumDur[bestSegIdx + 1] - cumDur[bestSegIdx];
    const durFromOriginS = cumDur[bestSegIdx] + bestU * segDurS;
    const etaIso = new Date(depMs + durFromOriginS * 1000).toISOString();

    // Detección de carril contrario en autopista (sentido europeo por la derecha)
    const oppositeLaneRisk = st.hw && bestCrossZ > 0 && bestDistM > 20;

    // Heurística Nivel 1 de desvío ida y vuelta
    const tortuosity = st.hw ? 1.85 : 1.35;
    const extraOppositeKm = oppositeLaneRisk ? 3.5 : 0;
    const detourKm = Number(((2 * (bestDistM / 1000) * tortuosity) + extraOppositeKm).toFixed(2));
    const detourMin = Math.round((detourKm / 45) * 60 + (bestDistM > 80 ? 1.5 : 0.5));

    // Litros estimados a repostar en ese punto del viaje
    const consumedBeforeStation = (kmFromOrigin / 100) * vehicle.consumptionL100;
    const remainingAtStation = Math.max(0, initialLitersInTank - consumedBeforeStation);
    const litersToRefuel = Math.max(
      10,
      Math.min(vehicle.tankLiters, Number((vehicle.tankLiters - remainingAtStation).toFixed(1)))
    );

    const detourFuelCost = (detourKm / 100) * vehicle.consumptionL100 * priceEntry.p;
    const timeCost = (detourMin / 60) * vehicle.timeValueEurH;
    const netTotalCostEur = litersToRefuel * priceEntry.p + detourFuelCost + timeCost;
    const effectivePricePerLiter = netTotalCostEur / litersToRefuel;

    const openAtEta = evaluateOpeningAtEta(st.hours, st.auto24, etaIso);

    // Determinar ventana óptima
    let windowIndex: number | null = null;
    for (const w of windows) {
      if (kmFromOrigin >= w.startKm && kmFromOrigin <= w.endKm) {
        windowIndex = w.index;
        break;
      }
    }
    if (filters.onlyInOptimalWindow && windowIndex === null && fullTankRangeKm > 0) {
      continue;
    }

    // Puntos de entrada/salida ±4 km para posible refinamiento OSRM real
    const inIdx = findIndexAtDistance(cumDist, Math.max(0, distFromOriginM - 4000));
    const outIdx = findIndexAtDistance(
      cumDist,
      Math.min(route.totalDistanceM, distFromOriginM + 4000)
    );

    candidates.push({
      station: st,
      resolvedFuel,
      unitPriceEur: priceEntry.p,
      kmFromOrigin: Number(kmFromOrigin.toFixed(1)),
      etaIso,
      perpendicularDistanceM: Math.round(bestDistM),
      oppositeLaneRisk,
      detourKm,
      detourMin,
      litersToRefuel,
      netTotalCostEur: Number(netTotalCostEur.toFixed(2)),
      effectivePricePerLiter: Number(effectivePricePerLiter.toFixed(4)),
      openAtEta,
      staleAgeDays: ageDays,
      windowIndex,
      entryCoord: coords[inIdx],
      exitCoord: coords[outIdx],
      baseSubsegmentDistM: Math.max(100, cumDist[outIdx] - cumDist[inIdx]),
      baseSubsegmentDurS: Math.max(10, cumDur[outIdx] - cumDur[inIdx]),
    });
  }

  if (candidates.length === 0) {
    self.postMessage({
      requestId,
      results: [],
      elapsedMs: Math.round(performance.now() - t0),
    } satisfies GeoWorkerResponse);
    return;
  }

  // Calcular mediana y cuartiles P25/P75 de precio efectivo entre estaciones válidas
  const validEff = candidates
    .filter((c) => c.openAtEta !== "CLOSED" && c.staleAgeDays <= filters.maxAgeDays)
    .map((c) => c.effectivePricePerLiter)
    .sort((a, b) => a - b);

  const pool = validEff.length > 0 ? validEff : candidates.map((c) => c.effectivePricePerLiter).sort((a, b) => a - b);
  const p25 = pool[Math.floor(pool.length * 0.25)] ?? pool[0];
  const median = pool[Math.floor(pool.length * 0.5)] ?? pool[0];
  const p75 = pool[Math.floor(pool.length * 0.75)] ?? pool[pool.length - 1];

  // Proyectar ubicación actual del usuario sobre la ruta (si está disponible)
  let userKmOnRoute = 0;
  let userOnRoute = false;
  if (userLocation) {
    const proj = projectUserOnRoute(route, userLocation);
    userKmOnRoute = proj.userKmOnRoute;
    userOnRoute = proj.distToRouteM <= 15000;
  }

  const results: RouteStationResult[] = candidates.map((c) => {
    const netSavingsEur = Number(((median - c.effectivePricePerLiter) * c.litersToRefuel).toFixed(2));
    let trafficLight: RouteStationResult["trafficLight"];
    if (c.openAtEta === "CLOSED" || c.staleAgeDays > filters.maxAgeDays) {
      trafficLight = "GRAY";
    } else if (c.effectivePricePerLiter <= p25) {
      trafficLight = "GREEN";
    } else if (c.effectivePricePerLiter <= p75) {
      trafficLight = "AMBER";
    } else {
      trafficLight = "RED";
    }

    const kmFromMe = userLocation
      ? Number(
          (
            haversineMeters(
              [userLocation.lon, userLocation.lat],
              [c.station.lng, c.station.lat]
            ) / 1000
          ).toFixed(1)
        )
      : null;
    const routeDeltaKm =
      userLocation && userOnRoute ? Number((c.kmFromOrigin - userKmOnRoute).toFixed(1)) : null;
    const isBehindUser = routeDeltaKm !== null ? routeDeltaKm < -0.3 : false;

    return {
      station: c.station,
      resolvedFuel: c.resolvedFuel,
      unitPriceEur: c.unitPriceEur,
      kmFromOrigin: c.kmFromOrigin,
      kmFromMe,
      routeDeltaKm,
      isBehindUser,
      isNearbyResult: false,
      etaIso: c.etaIso,
      perpendicularDistanceM: c.perpendicularDistanceM,
      oppositeLaneRisk: c.oppositeLaneRisk,
      detourKm: c.detourKm,
      detourMin: c.detourMin,
      detourSource: "HEURISTIC",
      litersToRefuel: c.litersToRefuel,
      netTotalCostEur: c.netTotalCostEur,
      effectivePricePerLiter: c.effectivePricePerLiter,
      netSavingsEur,
      trafficLight,
      openAtEta: c.openAtEta,
      windowIndex: c.windowIndex,
      entryCoord: c.entryCoord,
      exitCoord: c.exitCoord,
      baseSubsegmentDistM: c.baseSubsegmentDistM,
      baseSubsegmentDurS: c.baseSubsegmentDurS,
    };
  });

  // Ordenar por defecto por kilómetro desde el origen
  results.sort((a, b) => a.kmFromOrigin - b.kmFromOrigin);

  const incomingPois = ev.data.routePois ?? [];
  if (incomingPois.length > 0) {
    const matched = crossMatchStationsAndPois(results, incomingPois);
    self.postMessage({
      requestId,
      results: matched.results,
      routePois: matched.routePois,
      elapsedMs: Math.round(performance.now() - t0),
    } satisfies GeoWorkerResponse);
    return;
  }

  self.postMessage({
    requestId,
    results,
    elapsedMs: Math.round(performance.now() - t0),
  } satisfies GeoWorkerResponse);
};
