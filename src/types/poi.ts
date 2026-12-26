export type PoiCategory = "fast_food" | "restaurant" | "cafe_bakery" | "rest_area" | "attraction";

export interface NearbyStationRef {
  uid: string;
  name: string;
  unitPriceEur: number;
  distanceM: number;
  isCheap: boolean;
}

export interface NearbyPoiRef {
  id: string;
  category: PoiCategory;
  name: string;
  brand: string | null;
  distanceM: number;
  driveThrough: boolean;
}

export interface PoiAddress {
  street: string;
  postcode: string;
  city: string;
}

export interface RoutePoiPlace {
  id: string;
  category: PoiCategory;
  name: string;
  brand: string | null;
  cuisine: string | null;
  driveThrough: boolean;
  takeaway: boolean;
  wheelchair: boolean;
  toilets: boolean;
  openingHours: string | null;
  subtypeLabel?: string | null;
  access?: string | null;
  visitable?: "yes" | "no";
  fee?: "yes" | "no";
  website?: string | null;
  lat: number;
  lon: number;
  address: PoiAddress;
  kmFromOrigin: number;
  perpendicularDistanceM: number;
  kmFromMe?: number | null;
  routeDeltaKm?: number | null;
  isBehindUser?: boolean;
  nearbyStation?: NearbyStationRef | null;
}

export interface PoiFilters {
  query: string;
  category: "all" | PoiCategory;
  onlyDriveThrough: boolean;
  onlyNearStation: boolean;
  onlyTakeaway: boolean;
  onlyAccessibleOrToilets: boolean;
  onlyAheadOfUser: boolean;
  onlyVisitableNow?: boolean;
  onlyFree?: boolean;
  brand: string | null;
}

// Alias retrocompatibles para importaciones previas
export type FastFoodAddress = PoiAddress;
export type FastFoodPlace = RoutePoiPlace;
export type NearbyFastFoodRef = NearbyPoiRef;
export type FastFoodFilters = PoiFilters;

export type OverpassSearchCategory =
  | "comida"
  | "paradas"
  | "gasolineras"
  | "hoteles"
  | "atracciones";
export type PoiSearchGroup = "comida" | "paradas" | "atracciones";
export type PoiSearchSelection = "all" | PoiSearchGroup;

export const ALL_POI_SEARCH_GROUPS: readonly PoiSearchGroup[] = ["comida", "paradas"];

/**
 * Resuelve los grupos de consulta Overpass requeridos para el filtro activo en la UI.
 * Para `"all"` devuelve tanto `comida` como `paradas` para mostrar la unión real.
 */
export function resolvePoiSearchGroups(category: PoiFilters["category"]): PoiSearchGroup[] {
  if (category === "all") return ["comida", "paradas"];
  if (category === "rest_area") return ["paradas"];
  if (category === "attraction") return ["atracciones"];
  return ["comida"];
}

/**
 * Resuelve el grupo de consulta Overpass correspondiente a la categoría activa en la UI.
 */
export function resolvePoiSearchGroup(category: PoiFilters["category"]): PoiSearchGroup {
  if (category === "rest_area") return "paradas";
  if (category === "attraction") return "atracciones";
  return "comida";
}
