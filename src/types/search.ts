import type { FuelPreference } from "./fuel";
import type { RouteRestrictions, WaypointInput } from "./route";
import { haversineMeters } from "../utils/geohash";

export type SearchCategoryId = "fuel" | "hotels" | "attractions" | "food" | "stops";

export type SearchDistanceKm = 2 | 5 | 10 | 15 | 30;

export const SEARCH_DISTANCE_OPTIONS: readonly SearchDistanceKm[] = [2, 5, 10, 15, 30];

export interface SearchCategoryOption {
  id: SearchCategoryId;
  label: string;
  icon: string;
  description: string;
  searchActionLabel: string;
}

/**
 * Configuración extensible de categorías principales de búsqueda.
 * Para añadir una nueva categoría en el futuro basta con agregarla aquí
 * y enlazar su manejador en el store y la vista contextual.
 */
export const SEARCH_CATEGORY_OPTIONS: readonly SearchCategoryOption[] = [
  {
    id: "fuel",
    label: "Gasolina",
    icon: "⛽",
    description: "Gasolineras, precios y paradas óptimas",
    searchActionLabel: "Buscar gasolina",
  },
  {
    id: "hotels",
    label: "Hoteles",
    icon: "🏨",
    description: "Alojamiento en ruta o alrededor del punto",
    searchActionLabel: "Buscar hoteles",
  },
  {
    id: "attractions",
    label: "Atracciones",
    icon: "🏛️",
    description: "Museos, castillos, miradores y monumentos",
    searchActionLabel: "Buscar atracciones",
  },
  {
    id: "food",
    label: "Comida",
    icon: "🍔",
    description: "Restaurantes, comida rápida, cafés y panaderías",
    searchActionLabel: "Buscar comida",
  },
  {
    id: "stops",
    label: "Paradas",
    icon: "🅿️",
    description: "Áreas de servicio, descanso y picnic",
    searchActionLabel: "Buscar paradas",
  },
];

export interface SearchTargetPoint {
  label: string;
  lat: number;
  lon: number;
}

export const SINGLE_POINT_TOLERANCE_M = 200;

/**
 * Detecta si Salida y Llegada representan el mismo punto (< 200 m) sin paradas
 * intermedias alejadas, permitiendo lanzar búsquedas por radio sin calcular ruta.
 */
export function detectSinglePointFromWaypoints(waypoints: WaypointInput[]): {
  isSinglePoint: boolean;
  point: SearchTargetPoint | null;
} {
  if (waypoints.length < 2) {
    return { isSinglePoint: false, point: null };
  }
  const origin = waypoints[0];
  const dest = waypoints[waypoints.length - 1];
  if (
    origin.lat === null ||
    origin.lng === null ||
    dest.lat === null ||
    dest.lng === null
  ) {
    return { isSinglePoint: false, point: null };
  }

  const distOriginDest = haversineMeters(
    [origin.lng, origin.lat],
    [dest.lng, dest.lat]
  );
  if (distOriginDest >= SINGLE_POINT_TOLERANCE_M) {
    return { isSinglePoint: false, point: null };
  }

  for (let i = 1; i < waypoints.length - 1; i++) {
    const mid = waypoints[i];
    if (mid.lat !== null && mid.lng !== null) {
      const distMid = haversineMeters([origin.lng, origin.lat], [mid.lng, mid.lat]);
      if (distMid >= SINGLE_POINT_TOLERANCE_M) {
        return { isSinglePoint: false, point: null };
      }
    }
  }

  const label = (origin.label || dest.label || "Punto seleccionado").split(",")[0].trim();
  return {
    isSinglePoint: true,
    point: {
      label: label || "Punto seleccionado",
      lat: origin.lat,
      lon: origin.lng,
    },
  };
}

/**
 * Construye una firma determinista de los parámetros actuales de búsqueda para
 * detectar cambios pendientes sin disparar peticiones automáticas.
 */
export function buildSearchParamsSignature(params: {
  category: SearchCategoryId | null;
  searchDistanceKm: SearchDistanceKm;
  fuelPreference: FuelPreference;
  waypoints: WaypointInput[];
  restrictions: RouteRestrictions;
}): string {
  const { category, searchDistanceKm, fuelPreference, waypoints, restrictions } = params;
  const wpKey = waypoints
    .map((w) =>
      w.lat !== null && w.lng !== null
        ? `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`
        : w.label.trim().toLowerCase()
    )
    .join("|");
  const fuelKey = category === "fuel" ? fuelPreference : "-";
  const restKey = [
    restrictions.optimizeMode,
    restrictions.avoidTolls ? "t" : "",
    restrictions.avoidFerries ? "f" : "",
    restrictions.avoidHighways ? "h" : "",
  ].join("");
  return `${category ?? "none"}#${searchDistanceKm}km#${fuelKey}#${wpKey}#${restKey}`;
}
