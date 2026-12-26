import type { FuelCode, FuelPreference } from "./fuel";
import type { StationCompact } from "./cdn";
import type { NearbyPoiRef } from "./poi";

export interface WaypointInput {
  id: string;
  label: string;
  lat: number | null;
  lng: number | null;
}

export type OptimizeMode = "fastest" | "shortest";

export interface RouteRestrictions {
  avoidTolls: boolean;
  avoidHighways: boolean;
  avoidFerries: boolean;
  optimizeMode: OptimizeMode;
}

export interface ComputedRoute {
  id: string;
  name: string;
  source: "OSRM" | "VALHALLA" | "GPX";
  provider?: "valhalla" | "osrm" | "osrm-fallback" | "gpx";
  restrictionsHonored?: boolean;
  hasToll?: boolean;
  restrictions?: RouteRestrictions;
  /** Puntos [lng, lat] */
  coordinates: [number, number][];
  /** Distancia acumulada en metros por cada vértice */
  cumulativeDistanceM: number[];
  /** Tiempo acumulado en segundos por cada vértice */
  cumulativeDurationS: number[];
  totalDistanceM: number;
  totalDurationS: number;
  departureIso: string;
}

export interface RefuelWindow {
  index: number;
  startKm: number;
  endKm: number;
  criticalMaxKm: number;
}

export interface VehicleProfile {
  fuelPreference: FuelPreference;
  tankLiters: number;
  consumptionL100: number;
  currentRangeKm: number;
  reserveKm: number;
  timeValueEurH: number;
}

export interface RouteFilters {
  bufferMeters: number;
  onlyPublic: boolean;
  excludeHighway: boolean;
  onlyInOptimalWindow: boolean;
  maxAgeDays: number;
}

export interface UserLocation {
  lat: number;
  lon: number;
  accuracy: number;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}

export type SortMode = "none" | "route" | "distance" | "savings" | "price" | "detour" | "roadbook" | "pois" | "hotels";

export interface RouteStationResult {
  station: StationCompact;
  resolvedFuel: FuelCode;
  unitPriceEur: number;
  kmFromOrigin: number;
  etaIso: string;
  perpendicularDistanceM: number;
  oppositeLaneRisk: boolean;
  detourKm: number;
  detourMin: number;
  detourSource: "HEURISTIC" | "OSRM_REAL" | "VALHALLA_REAL";
  litersToRefuel: number;
  netTotalCostEur: number;
  effectivePricePerLiter: number;
  netSavingsEur: number;
  trafficLight: "GREEN" | "AMBER" | "RED" | "GRAY";
  openAtEta: "OPEN" | "CLOSED" | "UNKNOWN";
  windowIndex: number | null;
  /** Índices aproximados en la polilínea para refinamiento OSRM P_in -> E -> P_out */
  entryCoord: [number, number];
  exitCoord: [number, number];
  baseSubsegmentDistM: number;
  baseSubsegmentDurS: number;
  /** Distancia real en km desde la ubicación actual del usuario */
  kmFromMe?: number | null;
  /** Diferencia en ruta respecto al usuario (+ por delante, - por detrás) */
  routeDeltaKm?: number | null;
  /** Indica si la estación ya quedó atrás respecto al sentido de marcha */
  isBehindUser?: boolean;
  /** Indica si el resultado proviene del modo offline "Cerca de mí" */
  isNearbyResult?: boolean;
  /** Restaurante o local de comida rápida a menos de 400 m */
  nearbyPoi?: NearbyPoiRef | null;
}
