import { create } from "zustand";
import type { ManifestV1, StationCompact } from "../types/cdn";
import type {
  HotelFilters,
  HotelPlace,
  HotelRadiusKm,
  HotelSearchMode,
  HotelTargetPoint,
} from "../types/hotel";
import {
  resolvePoiSearchGroup,
  type PoiFilters,
  type PoiSearchGroup,
  type PoiSearchSelection,
  type RoutePoiPlace,
} from "../types/poi";
import type {
  ComputedRoute,
  RefuelWindow,
  RouteFilters,
  RouteRestrictions,
  RouteStationResult,
  SortMode,
  UserLocation,
  VehicleProfile,
  WaypointInput,
} from "../types/route";
import type { GeoWorkerRequest, GeoWorkerResponse } from "../workers/geo.worker";
import { syncCorridorCells, syncNearbyCells } from "../services/cdn/cellSyncService";
import { reverseGeocodeCity } from "../services/geocoding/photonClient";
import {
  fetchHotelsAlongRoute,
  fetchHotelsAroundPoint,
  readCachedHotelsAlongRoute,
  readCachedHotelsAroundPoint,
} from "../services/poi/hotelClient";
import { isUserAbortError } from "../services/poi/overpassClient";
import {
  fetchPoisAlongRoute,
  fetchPoisAroundPoint,
  readCachedPoisAlongRoute,
  readCachedPoisAroundPoint,
} from "../services/poi/poiRouteClient";
import {
  buildSearchParamsSignature,
  detectSinglePointFromWaypoints,
  type SearchCategoryId,
  type SearchDistanceKm,
  type SearchTargetPoint,
} from "../types/search";
import {
  getSingleGpsPosition,
  startGpsTracking,
  stopGpsTracking,
  type GpsTrackingStatus,
} from "../services/gps/gpsTracker";
import { haversineMeters } from "../utils/geohash";
import {
  enrichPoisWithUserLocation,
  enrichResultsWithUserLocation,
} from "../utils/userDistance";
import { enrichHotelsWithUserLocation } from "../utils/hotelHelpers";
import {
  calculateSmartRoute,
  DEFAULT_RESTRICTIONS,
  fetchRealDetour,
} from "../services/routing/routingAdapter";
import {
  clearActiveTripSnapshot,
  db,
  getActiveTripSnapshot,
  saveActiveTripSnapshot,
  type SavedRouteRecord,
} from "../services/storage/db";
import { parseGpxToRoute } from "../features/route/gpxParser";
import { calculateRefuelWindows } from "../features/route/windowCalculator";
import {
  applyTextScaleToRoot,
  loadSavedTextScale,
  saveTextScale,
  type TextScale,
} from "../utils/textScale";

const DEFAULT_VEHICLE: VehicleProfile = {
  fuelPreference: "GASOLINE_95_AUTO",
  tankLiters: 50,
  consumptionL100: 6.5,
  currentRangeKm: 350,
  reserveKm: 80,
  timeValueEurH: 0,
};

const DEFAULT_FILTERS: RouteFilters = {
  bufferMeters: 5000,
  onlyPublic: true,
  excludeHighway: false,
  onlyInOptimalWindow: false,
  maxAgeDays: 14,
};

const DEFAULT_POI_FILTERS: PoiFilters = {
  query: "",
  category: "all",
  onlyDriveThrough: false,
  onlyNearStation: false,
  onlyTakeaway: false,
  onlyAccessibleOrToilets: false,
  onlyAheadOfUser: false,
  onlyVisitableNow: false,
  onlyFree: false,
  brand: null,
};

const DEFAULT_HOTEL_FILTERS: HotelFilters = {
  query: "",
  minStars: 0,
  category: null,
  onlyParking: false,
  onlyWifi: false,
  brand: null,
  sortBy: "distance",
};

function loadInitialVehicle(): VehicleProfile {
  try {
    const raw = localStorage.getItem("nafta_vehicle_v1");
    if (raw) return { ...DEFAULT_VEHICLE, ...JSON.parse(raw) };
  } catch {
    // ignorar
  }
  return DEFAULT_VEHICLE;
}

function loadInitialRestrictions(): RouteRestrictions {
  try {
    const raw = localStorage.getItem("nafta_restrictions_v1");
    if (raw) return { ...DEFAULT_RESTRICTIONS, ...JSON.parse(raw) };
  } catch {
    // ignorar
  }
  return DEFAULT_RESTRICTIONS;
}

function loadInitialPlannedStops(): string[] {
  try {
    const raw = localStorage.getItem("nafta_planned_stops_v1");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string");
    }
  } catch {
    // ignorar
  }
  return [];
}

function loadInitialPlannedPois(): string[] {
  try {
    const raw = localStorage.getItem("nafta_planned_pois_v1");
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === "string");
    }
  } catch {
    // ignorar
  }
  return [];
}

let workerInstance: Worker | null = null;
let workerReqSeq = 0;
let tripSessionSeq = 0;
let poiLoadSeq = 0;
let hotelLoadSeq = 0;
let activePoiAbortController: AbortController | null = null;
let activeHotelAbortController: AbortController | null = null;
let lastEnrichAt = 0;
let lastEnrichLat = 0;
let lastEnrichLon = 0;

function abortPendingPois(): void {
  if (activePoiAbortController) {
    activePoiAbortController.abort();
    activePoiAbortController = null;
  }
}

function abortPendingHotels(): void {
  if (activeHotelAbortController) {
    activeHotelAbortController.abort();
    activeHotelAbortController = null;
  }
}

const PARTIAL_WARNING_TEXT = "Resultados parciales: no se pudo consultar algún tramo";

function poiBelongsToGroup(p: RoutePoiPlace, group: PoiSearchGroup): boolean {
  if (group === "paradas") return p.category === "rest_area";
  if (group === "atracciones") return p.category === "attraction";
  return (
    p.category === "fast_food" ||
    p.category === "restaurant" ||
    p.category === "cafe_bakery"
  );
}

function runGeoWorker(payload: Omit<GeoWorkerRequest, "requestId">): Promise<GeoWorkerResponse> {
  if (!workerInstance) {
    workerInstance = new Worker(new URL("../workers/geo.worker.ts", import.meta.url), {
      type: "module",
    });
  }
  const requestId = ++workerReqSeq;
  return new Promise((resolve, reject) => {
    const onMessage = (ev: MessageEvent<GeoWorkerResponse>) => {
      if (ev.data.requestId === requestId) {
        workerInstance?.removeEventListener("message", onMessage);
        workerInstance?.removeEventListener("error", onError);
        resolve(ev.data);
      }
    };
    const onError = (err: ErrorEvent) => {
      workerInstance?.removeEventListener("message", onMessage);
      workerInstance?.removeEventListener("error", onError);
      reject(new Error(err.message || "Error en el motor geoespacial."));
    };
    workerInstance!.addEventListener("message", onMessage);
    workerInstance!.addEventListener("error", onError);
    workerInstance!.postMessage({ ...payload, requestId } satisfies GeoWorkerRequest);
  });
}

export type SheetMode = "collapsed" | "half" | "expanded";

interface SyncStats {
  totalCellsNeeded: number;
  cellsFromCache: number;
  cellsDownloaded: number;
  offlineFallback: boolean;
  elapsedMs: number;
  manifest: ManifestV1 | null;
}

interface NaftaState {
  waypoints: WaypointInput[];
  route: ComputedRoute | null;
  windows: RefuelWindow[];
  vehicle: VehicleProfile;
  filters: RouteFilters;
  restrictions: RouteRestrictions;
  sortMode: SortMode;
  rawStations: StationCompact[];
  results: RouteStationResult[];
  fuelHasLoaded: boolean;
  fuelLoading: boolean;
  fuelError: string | null;
  plannedStopUids: string[];
  selectedUid: string | null;
  selectionSource: "map" | "list" | null;
  selectionSeq: number;
  sheetMode: SheetMode;
  plannerExpanded: boolean;
  vehicleModalOpen: boolean;
  textScale: TextScale;
  loadingStep: string | null;
  errorMsg: string | null;
  syncStats: SyncStats | null;
  savedRoutes: SavedRouteRecord[];
  hasOfflineSnapshot: boolean;
  snapshotSavedAt: number | null;
  userLocation: UserLocation | null;
  gpsStatus: GpsTrackingStatus;
  gpsErrorMsg: string | null;
  isFollowingUser: boolean;
  mapPickMode: "origin" | "destination" | null;
  nearbyMode: boolean;
  nearbyRadiusKm: SearchDistanceKm;
  selectedCategory: SearchCategoryId | null;
  searchDistanceKm: SearchDistanceKm;
  singlePointMode: boolean;
  singlePointTarget: SearchTargetPoint | null;
  lastRouteSignature: string | null;
  lastSearchSignature: string | null;
  lastSearchDistanceKm: SearchDistanceKm | null;
  routePois: RoutePoiPlace[];
  activePoiSearchCategory: PoiSearchSelection;
  loadedPoiCategories: PoiSearchGroup[];
  poisLoading: boolean;
  poisError: string | null;
  poisPartialWarning: string | null;
  poisFromCache: boolean;
  poisOfflineCache: boolean;
  showPoiLayer: boolean;
  selectedPoiId: string | null;
  poiFilters: PoiFilters;
  plannedPoiIds: string[];
  hotelsMode: boolean;
  hotelSearchMode: HotelSearchMode;
  hotelTarget: HotelTargetPoint | null;
  hotelRadiusKm: HotelRadiusKm;
  hotels: HotelPlace[];
  hotelsLoading: boolean;
  hotelsError: string | null;
  hotelsPartialWarning: string | null;
  hotelsFromCache: boolean;
  hotelsOfflineCache: boolean;
  hotelsHasLoaded: boolean;
  showHotelsLayer: boolean;
  selectedHotelId: string | null;
  hotelFilters: HotelFilters;

  setWaypoints: (waypoints: WaypointInput[]) => void;
  updateWaypoint: (id: string, patch: Partial<WaypointInput>) => void;
  setMapPickMode: (mode: "origin" | "destination" | null) => void;
  setWaypointFromMap: (role: "origin" | "destination", lat: number, lng: number) => void;
  addIntermediateWaypoint: () => void;
  removeWaypoint: (id: string) => void;
  reverseWaypoints: () => void;
  setVehicle: (patch: Partial<VehicleProfile>) => void;
  setFilters: (patch: Partial<RouteFilters>) => void;
  setRestrictions: (patch: Partial<RouteRestrictions>) => void;
  setSortMode: (mode: SortMode) => void;
  setSelectedUid: (uid: string | null) => void;
  selectStationFromMap: (uid: string) => void;
  togglePlannedStop: (uid: string) => void;
  clearPlannedStops: () => void;
  setSheetMode: (mode: SheetMode) => void;
  setPlannerExpanded: (open: boolean) => void;
  setVehicleModalOpen: (open: boolean) => void;
  setTextScale: (scale: TextScale) => void;
  clearError: () => void;

  startLiveGps: () => Promise<void>;
  stopLiveGps: () => Promise<void>;
  setUserLocation: (loc: UserLocation) => void;
  setIsFollowingUser: (following: boolean) => void;
  searchNearbyStations: (radiusKm?: SearchDistanceKm) => Promise<void>;
  exitNearbyMode: () => void;
  setSelectedCategory: (category: SearchCategoryId) => void;
  setSearchDistanceKm: (km: SearchDistanceKm) => void;
  executeUnifiedSearch: (force?: boolean) => Promise<void>;
  loadPoisAroundPoint: (
    target: SearchTargetPoint,
    radiusKm: SearchDistanceKm,
    group: PoiSearchGroup,
    force?: boolean
  ) => Promise<void>;

  togglePoiLayer: () => void;
  setShowPoiLayer: (show: boolean) => void;
  setPoiFilters: (patch: Partial<PoiFilters>) => void;
  resetPoiFilters: () => void;
  setSelectedPoiId: (id: string | null) => void;
  selectPoiFromMap: (id: string) => void;
  togglePlannedPoi: (id: string) => void;
  loadPoisForActiveRoute: (category?: PoiSearchSelection, force?: boolean) => Promise<void>;
  hydrateCachedPoisForActiveRoute: (category?: PoiSearchSelection) => Promise<void>;

  openHotelsPanel: () => void;
  exitHotelsMode: () => void;
  setHotelSearchSelection: (mode: HotelSearchMode, target?: HotelTargetPoint | null) => void;
  hydrateCachedHotels: (
    mode?: HotelSearchMode,
    target?: HotelTargetPoint | null,
    radiusKm?: HotelRadiusKm
  ) => Promise<void>;
  searchHotelsAtPlace: (
    target: HotelTargetPoint,
    radiusKm?: HotelRadiusKm,
    force?: boolean
  ) => Promise<void>;
  searchHotelsNearby: (radiusKm?: HotelRadiusKm, force?: boolean) => Promise<void>;
  searchHotelsAlongRoute: (force?: boolean) => Promise<void>;
  setHotelRadiusKm: (radius: HotelRadiusKm) => void;
  toggleHotelsLayer: () => void;
  setShowHotelsLayer: (show: boolean) => void;
  setHotelFilters: (patch: Partial<HotelFilters>) => void;
  resetHotelFilters: () => void;
  setSelectedHotelId: (id: string | null) => void;
  selectHotelFromMap: (id: string) => void;

  loadSavedRoutes: () => Promise<void>;
  restoreLastTripSnapshot: () => Promise<void>;
  startNewRoute: () => Promise<void>;
  openSavedRoute: (rec: SavedRouteRecord) => Promise<void>;
  deleteSavedRoute: (id: string) => Promise<void>;
  loadExampleRoute: (preset: "burdeos_madrid" | "madrid_lisboa") => Promise<void>;
  calculateAndSearch: () => Promise<void>;
  searchFuelAlongRoute: (force?: boolean) => Promise<void>;
  importGpxFile: (file: File) => Promise<void>;
  recomputeStations: () => Promise<void>;
  refineStationDetour: (uid: string) => Promise<void>;
}

function persistCurrentSnapshot(get: () => NaftaState, savedAt: number): void {
  const s = get();
  if (!s.route || s.route.coordinates.length < 2) return;
  void saveActiveTripSnapshot({
    version: 1,
    savedAt,
    waypoints: s.waypoints,
    route: s.route,
    windows: s.windows,
    filters: s.filters,
    restrictions: s.restrictions,
    rawStations: s.rawStations,
    results: s.results,
    plannedStopUids: s.plannedStopUids,
    routePois: s.routePois,
    showPoiLayer: s.showPoiLayer,
    plannedPoiIds: s.plannedPoiIds,
    routeHotels: s.hotelSearchMode === "route" ? s.hotels : undefined,
    manifestGeneratedAt: s.syncStats?.manifest?.generated_at,
  });
}

export const useNaftaStore = create<NaftaState>((set, get) => ({
  waypoints: [
    { id: "origin", label: "", lat: null, lng: null },
    { id: "dest", label: "", lat: null, lng: null },
  ],
  route: null,
  windows: [],
  vehicle: loadInitialVehicle(),
  filters: DEFAULT_FILTERS,
  restrictions: loadInitialRestrictions(),
  sortMode: "none",
  rawStations: [],
  results: [],
  fuelHasLoaded: false,
  fuelLoading: false,
  fuelError: null,
  plannedStopUids: loadInitialPlannedStops(),
  selectedUid: null,
  selectionSource: null,
  selectionSeq: 0,
  sheetMode: "half",
  plannerExpanded: true,
  vehicleModalOpen: false,
  textScale: loadSavedTextScale(),
  loadingStep: null,
  errorMsg: null,
  syncStats: null,
  savedRoutes: [],
  hasOfflineSnapshot: false,
  snapshotSavedAt: null,
  userLocation: null,
  gpsStatus: "idle",
  gpsErrorMsg: null,
  isFollowingUser: false,
  mapPickMode: null,
  nearbyMode: false,
  nearbyRadiusKm: 5,
  selectedCategory: null,
  searchDistanceKm: 5,
  singlePointMode: false,
  singlePointTarget: null,
  lastRouteSignature: null,
  lastSearchSignature: null,
  lastSearchDistanceKm: null,
  routePois: [],
  activePoiSearchCategory: "all",
  loadedPoiCategories: [],
  poisLoading: false,
  poisError: null,
  poisPartialWarning: null,
  poisFromCache: false,
  poisOfflineCache: false,
  showPoiLayer: false,
  selectedPoiId: null,
  poiFilters: DEFAULT_POI_FILTERS,
  plannedPoiIds: loadInitialPlannedPois(),
  hotelsMode: false,
  hotelSearchMode: "place",
  hotelTarget: null,
  hotelRadiusKm: 5,
  hotels: [],
  hotelsLoading: false,
  hotelsError: null,
  hotelsPartialWarning: null,
  hotelsFromCache: false,
  hotelsOfflineCache: false,
  hotelsHasLoaded: false,
  showHotelsLayer: false,
  selectedHotelId: null,
  hotelFilters: DEFAULT_HOTEL_FILTERS,

  setWaypoints: (waypoints) => set({ waypoints }),
  updateWaypoint: (id, patch) =>
    set((s) => ({
      waypoints: s.waypoints.map((w) => (w.id === id ? { ...w, ...patch } : w)),
    })),
  setMapPickMode: (mode) =>
    set((s) => ({
      mapPickMode: mode,
      isFollowingUser: mode ? false : s.isFollowingUser,
      plannerExpanded: mode
        ? false
        : !s.route && !s.nearbyMode && !s.hotelsMode
        ? true
        : s.plannerExpanded,
    })),
  setWaypointFromMap: (role, lat, lng) => {
    const lat6 = Number(lat.toFixed(6));
    const lng6 = Number(lng.toFixed(6));
    const coordLabel = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;

    set((s) => {
      const targetIdx = role === "origin" ? 0 : s.waypoints.length - 1;
      const nextWps = s.waypoints.map((w, idx) =>
        idx === targetIdx ? { ...w, label: coordLabel, lat: lat6, lng: lng6 } : w
      );
      return {
        waypoints: nextWps,
        mapPickMode: null,
        isFollowingUser: false,
        plannerExpanded:
          !s.route && !s.nearbyMode && !s.hotelsMode ? true : s.plannerExpanded,
      };
    });

    if (navigator.onLine) {
      void reverseGeocodeCity(lat6, lng6).then((city) => {
        if (!city) return;
        set((s) => {
          const targetIdx = role === "origin" ? 0 : s.waypoints.length - 1;
          const cur = s.waypoints[targetIdx];
          if (
            !cur ||
            cur.lat === null ||
            cur.lng === null ||
            Math.abs(cur.lat - lat6) >= 1e-5 ||
            Math.abs(cur.lng - lng6) >= 1e-5
          ) {
            return s;
          }
          const nextWps = s.waypoints.map((w, idx) =>
            idx === targetIdx ? { ...w, label: city } : w
          );
          return { waypoints: nextWps };
        });
      });
    }
  },
  addIntermediateWaypoint: () =>
    set((s) => {
      if (s.waypoints.length >= 10) return s;
      const copy = [...s.waypoints];
      copy.splice(copy.length - 1, 0, {
        id: `wp-${Date.now()}`,
        label: "",
        lat: null,
        lng: null,
      });
      return { waypoints: copy };
    }),
  removeWaypoint: (id) =>
    set((s) => {
      if (s.waypoints.length <= 2) return s;
      return { waypoints: s.waypoints.filter((w) => w.id !== id) };
    }),
  reverseWaypoints: () =>
    set((s) => ({
      waypoints: [...s.waypoints].reverse(),
    })),

  setVehicle: (patch) => {
    const next = { ...get().vehicle, ...patch };
    try {
      localStorage.setItem("nafta_vehicle_v1", JSON.stringify(next));
    } catch {
      // ignorar
    }
    set({ vehicle: next });
    void get().recomputeStations();
  },

  setFilters: (patch) => {
    set((s) => ({ filters: { ...s.filters, ...patch } }));
    void get().recomputeStations();
  },

  setRestrictions: (patch) => {
    const next = { ...get().restrictions, ...patch };
    try {
      localStorage.setItem("nafta_restrictions_v1", JSON.stringify(next));
    } catch {
      // ignorar
    }
    set({ restrictions: next });
  },

  setSortMode: (sortMode) => set({ sortMode }),
  setSelectedUid: (selectedUid) =>
    set((s) => ({
      selectedUid,
      selectedPoiId: selectedUid ? null : s.selectedPoiId,
      selectedHotelId: selectedUid ? null : s.selectedHotelId,
      isFollowingUser: false,
      selectionSource: selectedUid ? "list" : null,
      selectionSeq: s.selectionSeq + 1,
    })),
  selectStationFromMap: (uid) =>
    set((s) => {
      const needSwitchTab =
        s.sortMode === "none" ||
        (s.sortMode === "roadbook" && !s.plannedStopUids.includes(uid)) ||
        s.sortMode === "pois" ||
        s.sortMode === "hotels";
      return {
        selectedUid: uid,
        selectedPoiId: null,
        selectedHotelId: null,
        isFollowingUser: false,
        selectionSource: "map",
        selectionSeq: s.selectionSeq + 1,
        plannerExpanded: false,
        sheetMode: s.sheetMode === "collapsed" ? "half" : s.sheetMode,
        selectedCategory: "fuel",
        sortMode: needSwitchTab
          ? s.nearbyMode || s.singlePointMode
            ? "distance"
            : "route"
          : s.sortMode,
      };
    }),
  togglePlannedStop: (uid) => {
    const cur = get().plannedStopUids;
    const next = cur.includes(uid) ? cur.filter((id) => id !== uid) : [...cur, uid];
    try {
      localStorage.setItem("nafta_planned_stops_v1", JSON.stringify(next));
    } catch {
      // ignorar
    }
    set({ plannedStopUids: next });
    if (get().route) {
      const savedAt = Date.now();
      set({ hasOfflineSnapshot: true, snapshotSavedAt: savedAt });
      persistCurrentSnapshot(get, savedAt);
    }
  },
  clearPlannedStops: () => {
    try {
      localStorage.setItem("nafta_planned_stops_v1", "[]");
      localStorage.setItem("nafta_planned_pois_v1", "[]");
    } catch {
      // ignorar
    }
    set({ plannedStopUids: [], plannedPoiIds: [] });
    if (get().route) {
      const savedAt = Date.now();
      set({ hasOfflineSnapshot: true, snapshotSavedAt: savedAt });
      persistCurrentSnapshot(get, savedAt);
    }
  },
  setSheetMode: (sheetMode) => set({ sheetMode }),
  setPlannerExpanded: (plannerExpanded) => set({ plannerExpanded }),
  setVehicleModalOpen: (vehicleModalOpen) => set({ vehicleModalOpen }),
  setTextScale: (textScale) => {
    saveTextScale(textScale);
    applyTextScaleToRoot(textScale);
    set({ textScale });
  },
  clearError: () => set({ errorMsg: null }),

  startLiveGps: async () => {
    await startGpsTracking(
      (loc) => {
        get().setUserLocation(loc);
      },
      (gpsStatus, errMsg) => {
        set({
          gpsStatus,
          gpsErrorMsg: errMsg ?? null,
        });
      }
    );
  },

  stopLiveGps: async () => {
    await stopGpsTracking();
  },

  setUserLocation: (loc) => {
    const state = get();
    const now = Date.now();
    const movedM =
      lastEnrichAt > 0
        ? haversineMeters([lastEnrichLon, lastEnrichLat], [loc.lon, loc.lat])
        : Infinity;
    const needsFirstEnrich =
      (state.results.length > 0 && state.results[0]?.kmFromMe === undefined) ||
      (state.routePois.length > 0 && state.routePois[0]?.kmFromMe === undefined) ||
      (state.hotels.length > 0 && state.hotels[0]?.kmFromMe === undefined);
    const shouldEnrich =
      (state.results.length > 0 || state.routePois.length > 0 || state.hotels.length > 0) &&
      (needsFirstEnrich || now - lastEnrichAt >= 1500 || movedM >= 20);

    if (shouldEnrich) {
      lastEnrichAt = now;
      lastEnrichLat = loc.lat;
      lastEnrichLon = loc.lon;
      set({
        userLocation: loc,
        gpsStatus: "watching",
        gpsErrorMsg: null,
        results: enrichResultsWithUserLocation(state.results, state.route, loc),
        routePois: enrichPoisWithUserLocation(
          state.routePois,
          state.route,
          loc
        ),
        hotels: enrichHotelsWithUserLocation(state.hotels, state.route, loc),
      });
    } else {
      set({
        userLocation: loc,
        gpsStatus: "watching",
        gpsErrorMsg: null,
      });
    }
  },

  setIsFollowingUser: (isFollowingUser) => set({ isFollowingUser }),

  searchNearbyStations: async (radiusKm) => {
    const radius = radiusKm ?? get().nearbyRadiusKm;
    const session = ++tripSessionSeq;

    set({
      loadingStep: "Obteniendo ubicación GPS actual...",
      errorMsg: null,
    });

    let loc = get().userLocation;
    if (!loc) {
      try {
        loc = await getSingleGpsPosition();
        get().setUserLocation(loc);
        void get().startLiveGps();
      } catch (err) {
        set({
          loadingStep: null,
          errorMsg:
            err instanceof Error
              ? err.message
              : "No se pudo obtener tu posición GPS para buscar estaciones cercanas.",
        });
        return;
      }
    }

    if (session !== tripSessionSeq) return;

    set({
      route: null,
      windows: [],
      hasOfflineSnapshot: false,
      snapshotSavedAt: null,
      nearbyMode: true,
      hotelsMode: false,
      nearbyRadiusKm: radius,
      plannerExpanded: false,
      selectedUid: null,
      selectionSource: null,
      loadingStep: `Leyendo celdas locales en ${radius} km...`,
    });

    try {
      const sync = await syncNearbyCells(loc.lat, loc.lon, radius);
      if (session !== tripSessionSeq) return;

      set({ loadingStep: `Analizando ${sync.stations.length} estaciones cercanas...` });

      const workerRes = await runGeoWorker({
        mode: "nearby",
        userLocation: loc,
        nearbyRadiusKm: radius,
        stations: sync.stations,
        vehicle: get().vehicle,
        filters: get().filters,
        windows: [],
      });
      if (session !== tripSessionSeq) return;

      set({
        rawStations: sync.stations,
        results: workerRes.results,
        fuelHasLoaded: true,
        fuelLoading: false,
        fuelError: null,
        selectedUid: workerRes.results[0]?.station.uid ?? null,
        isFollowingUser: false,
        sortMode: "distance",
        sheetMode: "half",
        loadingStep: null,
        syncStats: {
          totalCellsNeeded: sync.totalCellsNeeded,
          cellsFromCache: sync.cellsFromCache,
          cellsDownloaded: sync.cellsDownloaded,
          offlineFallback: sync.offlineFallback,
          elapsedMs: workerRes.elapsedMs,
          manifest: sync.manifest,
        },
      });
    } catch (err) {
      set({
        loadingStep: null,
        errorMsg:
          err instanceof Error ? err.message : "Error leyendo estaciones cercanas en modo offline.",
      });
    }
  },

  exitNearbyMode: () => {
    tripSessionSeq++;
    poiLoadSeq++;
    hotelLoadSeq++;
    abortPendingPois();
    abortPendingHotels();
    set({
      nearbyMode: false,
      hotelsMode: false,
      mapPickMode: null,
      isFollowingUser: false,
      rawStations: [],
      results: [],
      fuelHasLoaded: false,
      fuelLoading: false,
      fuelError: null,
      routePois: [],
      activePoiSearchCategory: "all",
      loadedPoiCategories: [],
      poisLoading: false,
      poisError: null,
      poisPartialWarning: null,
      poisFromCache: false,
      poisOfflineCache: false,
      showPoiLayer: false,
      selectedPoiId: null,
      poiFilters: DEFAULT_POI_FILTERS,
      hotels: [],
      hotelsLoading: false,
      hotelsError: null,
      hotelsPartialWarning: null,
      hotelsFromCache: false,
      hotelsOfflineCache: false,
      hotelsHasLoaded: false,
      showHotelsLayer: false,
      selectedHotelId: null,
      hotelTarget: null,
      hotelFilters: DEFAULT_HOTEL_FILTERS,
      selectedUid: null,
      selectionSource: null,
      lastRouteSignature: null,
      lastSearchSignature: null,
      lastSearchDistanceKm: null,
      sortMode: "none",
      plannerExpanded: true,
      syncStats: null,
      errorMsg: null,
      loadingStep: null,
    });
  },

  togglePoiLayer: () => {
    const next = !get().showPoiLayer;
    get().setShowPoiLayer(next);
  },

  setShowPoiLayer: (show) => {
    set((s) => ({
      showPoiLayer: show,
      sortMode:
        show && s.route && s.routePois.length === 0 ? "pois" : s.sortMode,
      sheetMode:
        show && s.route && s.routePois.length === 0 && s.sheetMode === "collapsed"
          ? "half"
          : s.sheetMode,
    }));
    if (show && get().route) {
      // Solo lectura local de caché IndexedDB; nunca auto-dispara peticiones a Overpass
      const catFilter = get().poiFilters.category;
      const selection: PoiSearchSelection =
        catFilter === "all" ? "comida" : resolvePoiSearchGroup(catFilter);
      void get().hydrateCachedPoisForActiveRoute(selection);
      const savedAt = Date.now();
      set({ hasOfflineSnapshot: true, snapshotSavedAt: savedAt });
      persistCurrentSnapshot(get, savedAt);
    }
  },

  setPoiFilters: (patch) => {
    const switchingAwayFromAttractions =
      patch.category !== undefined && patch.category !== "attraction";
    const nextFilters: PoiFilters = {
      ...get().poiFilters,
      ...patch,
      ...(switchingAwayFromAttractions
        ? { onlyVisitableNow: false, onlyFree: false }
        : {}),
    };
    const nextSelection: PoiSearchSelection =
      nextFilters.category === "all" ? "comida" : resolvePoiSearchGroup(nextFilters.category);
    set({
      poiFilters: nextFilters,
      activePoiSearchCategory: nextSelection,
      ...(patch.category !== undefined ? { poisError: null } : {}),
    });
    if (patch.category !== undefined && get().route) {
      // Al cambiar chip de categoría solo se consulta caché local, sin red automática
      void get().hydrateCachedPoisForActiveRoute(nextSelection);
    }
  },

  resetPoiFilters: () =>
    set({
      poiFilters: DEFAULT_POI_FILTERS,
      activePoiSearchCategory: "all",
      poisError: null,
    }),

  setSelectedPoiId: (id) =>
    set((s) => ({
      selectedPoiId: id,
      selectedUid: id ? null : s.selectedUid,
      selectedHotelId: id ? null : s.selectedHotelId,
      isFollowingUser: false,
      selectionSource: id ? "list" : null,
      selectionSeq: s.selectionSeq + 1,
      showPoiLayer: id ? true : s.showPoiLayer,
    })),

  selectPoiFromMap: (id) =>
    set((s) => {
      const found = s.routePois.find((p) => p.id === id);
      let nextPoiFilters = s.poiFilters;
      let nextActiveCategory = s.activePoiSearchCategory;

      if (found?.category === "attraction") {
        nextPoiFilters = {
          ...s.poiFilters,
          category: "attraction",
          brand: null,
        };
        nextActiveCategory = "atracciones";
      } else if (found?.category === "rest_area") {
        nextPoiFilters = {
          ...s.poiFilters,
          category: "rest_area",
          onlyVisitableNow: false,
          onlyFree: false,
          brand: null,
        };
        nextActiveCategory = "paradas";
      } else if (
        found &&
        (s.poiFilters.category === "attraction" || s.poiFilters.category === "rest_area")
      ) {
        nextPoiFilters = {
          ...s.poiFilters,
          category: "all",
          onlyVisitableNow: false,
          onlyFree: false,
          brand: null,
        };
        nextActiveCategory = "comida";
      }

      return {
        selectedPoiId: id,
        selectedUid: null,
        selectedHotelId: null,
        isFollowingUser: false,
        selectionSource: "map",
        selectionSeq: s.selectionSeq + 1,
        showPoiLayer: true,
        plannerExpanded: false,
        sheetMode: s.sheetMode === "collapsed" ? "half" : s.sheetMode,
        selectedCategory:
          found?.category === "attraction"
            ? "attractions"
            : found?.category === "rest_area"
            ? "stops"
            : "food",
        sortMode: "pois",
        poiFilters: nextPoiFilters,
        activePoiSearchCategory: nextActiveCategory,
      };
    }),

  togglePlannedPoi: (id) => {
    const cur = get().plannedPoiIds;
    const next = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id];
    try {
      localStorage.setItem("nafta_planned_pois_v1", JSON.stringify(next));
    } catch {
      // ignorar
    }
    set({ plannedPoiIds: next });
    if (get().route) {
      const savedAt = Date.now();
      set({ hasOfflineSnapshot: true, snapshotSavedAt: savedAt });
      persistCurrentSnapshot(get, savedAt);
    }
  },

  hydrateCachedPoisForActiveRoute: async (category) => {
    const route = get().route;
    if (!route || route.coordinates.length < 2) return;

    const filterCat = get().poiFilters.category;
    const targetSelection: PoiSearchSelection =
      category ?? (filterCat === "all" ? "all" : resolvePoiSearchGroup(filterCat));

    const requiredGroups: PoiSearchGroup[] =
      targetSelection === "all" ? ["comida", "paradas"] : [targetSelection];

    const missingGroups = requiredGroups.filter(
      (g) => !get().loadedPoiCategories.includes(g)
    );
    if (missingGroups.length === 0) return;

    const session = tripSessionSeq;
    const routeId = route.id;

    try {
      const corridorM = get().searchDistanceKm * 1000;
      const cacheChecks = await Promise.all(
        missingGroups.map(async (group) => ({
          group,
          cached: await readCachedPoisAlongRoute(
            route,
            get().userLocation,
            group,
            corridorM
          ),
        }))
      );
      if (session !== tripSessionSeq || get().route?.id !== routeId) return;

      let workingPois = get().routePois;
      const loadedSet = new Set<PoiSearchGroup>(get().loadedPoiCategories);
      let anyCacheHit = false;
      let anyCachePartial = false;
      let anyStale = false;

      for (const { group, cached } of cacheChecks) {
        if (!cached.hasAnyCache) continue;
        anyCacheHit = true;
        if (cached.partial) anyCachePartial = true;
        if (cached.staleCache) anyStale = true;
        const preserved = workingPois.filter((p) => !poiBelongsToGroup(p, group));
        const byId = new Map<string, RoutePoiPlace>();
        for (const p of preserved) byId.set(p.id, p);
        for (const p of cached.places) byId.set(p.id, p);
        workingPois = Array.from(byId.values()).sort(
          (a, b) => a.kmFromOrigin - b.kmFromOrigin
        );
        loadedSet.add(group);
      }

      if (!anyCacheHit) return;

      const workerRes = await runGeoWorker({
        mode: "cross_pois",
        existingResults: get().results,
        routePois: workingPois,
        stations: [],
        vehicle: get().vehicle,
        filters: get().filters,
        windows: get().windows,
      });
      if (session !== tripSessionSeq || get().route?.id !== routeId) return;

      set({
        results: workerRes.results,
        routePois: workerRes.routePois ?? workingPois,
        loadedPoiCategories: Array.from(loadedSet),
        showPoiLayer: true,
        poisError: null,
        poisFromCache: true,
        poisOfflineCache: !navigator.onLine || anyStale,
        poisPartialWarning: anyCachePartial ? PARTIAL_WARNING_TEXT : null,
      });
    } catch {
      // Silencioso: la hidratación de caché nunca debe mostrar errores ni spinners
    }
  },

  loadPoisForActiveRoute: async (category, force = false) => {
    const route = get().route;
    if (!route || route.coordinates.length < 2) {
      set({ poisLoading: false });
      return;
    }

    const filterCat = get().poiFilters.category;
    const targetSelection: PoiSearchSelection =
      category ?? (filterCat === "all" ? "all" : resolvePoiSearchGroup(filterCat));

    const requiredGroups: PoiSearchGroup[] =
      targetSelection === "all" ? ["comida", "paradas"] : [targetSelection];

    const groupsToLoad = force
      ? requiredGroups
      : requiredGroups.filter((g) => !get().loadedPoiCategories.includes(g));

    if (groupsToLoad.length === 0) {
      set({
        poisLoading: false,
        showPoiLayer: true,
        activePoiSearchCategory: targetSelection,
      });
      return;
    }

    abortPendingPois();
    const controller = new AbortController();
    activePoiAbortController = controller;

    const session = tripSessionSeq;
    const reqSeq = ++poiLoadSeq;
    const routeId = route.id;

    const isStale = () =>
      session !== tripSessionSeq ||
      reqSeq !== poiLoadSeq ||
      get().route?.id !== routeId ||
      controller.signal.aborted;

    const mergeGroupPois = (
      currentPois: RoutePoiPlace[],
      group: PoiSearchGroup,
      incoming: RoutePoiPlace[]
    ): RoutePoiPlace[] => {
      const preserved = currentPois.filter((p) => !poiBelongsToGroup(p, group));
      const byId = new Map<string, RoutePoiPlace>();
      for (const p of preserved) byId.set(p.id, p);
      for (const p of incoming) byId.set(p.id, p);
      return Array.from(byId.values()).sort((a, b) => a.kmFromOrigin - b.kmFromOrigin);
    };

    set({
      poisLoading: true,
      showPoiLayer: true,
      poisError: null,
      poisPartialWarning: null,
      activePoiSearchCategory: targetSelection,
    });

    try {
      const corridorM = get().searchDistanceKm * 1000;
      // 1. Stale-while-revalidate: leer primero caché persistente en IndexedDB
      const cacheChecks = await Promise.all(
        groupsToLoad.map(async (group) => ({
          group,
          cached: await readCachedPoisAlongRoute(
            route,
            get().userLocation,
            group,
            corridorM
          ),
        }))
      );
      if (isStale()) return;

      let workingPois = get().routePois;
      const loadedSet = new Set<PoiSearchGroup>(get().loadedPoiCategories);
      let anyCacheHit = false;
      let anyCachePartial = false;
      let allFresh = true;

      for (const { group, cached } of cacheChecks) {
        if (cached.hasAnyCache) {
          anyCacheHit = true;
          workingPois = mergeGroupPois(workingPois, group, cached.places);
          loadedSet.add(group);
          if (cached.partial) anyCachePartial = true;
        }
        if (!cached.allFresh) {
          allFresh = false;
        }
      }

      const isOffline = !navigator.onLine;
      if (isOffline) {
        const hasExistingInRoute = get().routePois.length > 0;
        if (anyCacheHit || hasExistingInRoute) {
          const workerRes = await runGeoWorker({
            mode: "cross_pois",
            existingResults: get().results,
            routePois: workingPois,
            stations: [],
            vehicle: get().vehicle,
            filters: get().filters,
            windows: get().windows,
          });
          if (isStale()) return;
          const missingAnyGroup = groupsToLoad.some((g) => !loadedSet.has(g));
          const savedAt = Date.now();
          set({
            results: workerRes.results,
            routePois: workerRes.routePois ?? workingPois,
            loadedPoiCategories: Array.from(loadedSet),
            poisLoading: false,
            poisError: null,
            poisFromCache: true,
            poisOfflineCache: true,
            poisPartialWarning: anyCachePartial || missingAnyGroup ? PARTIAL_WARNING_TEXT : null,
            hasOfflineSnapshot: true,
            snapshotSavedAt: savedAt,
          });
          persistCurrentSnapshot(get, savedAt);
        } else {
          set({
            poisLoading: false,
            poisFromCache: false,
            poisOfflineCache: false,
            poisPartialWarning: null,
            poisError: "Sin conexión y sin datos de comida o paradas guardados para esta ruta.",
          });
        }
        return;
      }

      // Online y sin force: si todo está fresco en caché, mostrar directamente sin llamar a Overpass
      if (!force && allFresh && anyCacheHit) {
        const workerRes = await runGeoWorker({
          mode: "cross_pois",
          existingResults: get().results,
          routePois: workingPois,
          stations: [],
          vehicle: get().vehicle,
          filters: get().filters,
          windows: get().windows,
        });
        if (isStale()) return;
        const savedAt = Date.now();
        set({
          results: workerRes.results,
          routePois: workerRes.routePois ?? workingPois,
          loadedPoiCategories: Array.from(loadedSet),
          poisLoading: false,
          poisError: null,
          poisPartialWarning: null,
          poisFromCache: true,
          poisOfflineCache: false,
          hasOfflineSnapshot: true,
          snapshotSavedAt: savedAt,
        });
        persistCurrentSnapshot(get, savedAt);
        return;
      }

      // Si hay datos stale en caché, pintarlos de inmediato mientras se revalida en segundo plano
      if (anyCacheHit) {
        set({
          routePois: workingPois,
          loadedPoiCategories: Array.from(loadedSet),
          poisFromCache: true,
          poisOfflineCache: true,
        });
      }

      // 2. Descarga secuencial (concurrencia 1) de los grupos requeridos
      let anyNetworkPartial = false;
      let usedStaleFallback = false;
      let successCount = 0;
      let lastGroupError: unknown = null;
      const networkLoaded = new Set<PoiSearchGroup>(get().loadedPoiCategories);
      let networkPois = anyCacheHit ? workingPois : get().routePois;

      for (const group of groupsToLoad) {
        if (isStale()) return;
        try {
          const res = await fetchPoisAlongRoute(
            route,
            get().userLocation,
            group,
            {
              signal: controller.signal,
              forceRefresh: force,
            },
            get().searchDistanceKm * 1000
          );
          if (isStale()) return;

          networkPois = mergeGroupPois(networkPois, group, res.places);
          networkLoaded.add(group);
          successCount++;
          if (res.partial) anyNetworkPartial = true;
          if (res.staleCache) usedStaleFallback = true;
        } catch (err) {
          if (isUserAbortError(err) || isStale()) return;
          lastGroupError = err;
          anyNetworkPartial = true;
        }
      }

      if (successCount === 0 && !anyCacheHit) {
        throw lastGroupError instanceof Error
          ? lastGroupError
          : new Error("No se pudo consultar Overpass API.");
      }

      const workerRes = await runGeoWorker({
        mode: "cross_pois",
        existingResults: get().results,
        routePois: networkPois,
        stations: [],
        vehicle: get().vehicle,
        filters: get().filters,
        windows: get().windows,
      });
      if (isStale()) return;

      const savedAt = Date.now();
      set({
        results: workerRes.results,
        routePois: workerRes.routePois ?? networkPois,
        loadedPoiCategories: Array.from(networkLoaded),
        poisLoading: false,
        poisError: null,
        poisPartialWarning: anyNetworkPartial ? PARTIAL_WARNING_TEXT : null,
        poisFromCache: usedStaleFallback || (successCount === 0 && anyCacheHit),
        poisOfflineCache: usedStaleFallback || (successCount === 0 && anyCacheHit),
        hasOfflineSnapshot: true,
        snapshotSavedAt: savedAt,
      });
      persistCurrentSnapshot(get, savedAt);
    } catch (err) {
      if (isUserAbortError(err) || isStale()) return;
      const label =
        targetSelection === "all" ? "comida y paradas" : targetSelection;
      set({
        poisLoading: false,
        poisFromCache: false,
        poisOfflineCache: false,
        poisPartialWarning: null,
        poisError:
          err instanceof Error
            ? `No se pudo cargar ${label} (${err.message}).`
            : "No se pudo consultar Overpass API.",
      });
    } finally {
      if (reqSeq === poiLoadSeq) {
        if (activePoiAbortController === controller) {
          activePoiAbortController = null;
        }
        if (get().poisLoading) {
          set({ poisLoading: false });
        }
      }
    }
  },

  openHotelsPanel: () =>
    set((s) => ({
      hotelsMode: !s.route && !s.nearbyMode ? true : s.hotelsMode,
      sortMode: "hotels",
      mapPickMode: null,
      plannerExpanded: false,
      sheetMode: s.sheetMode === "collapsed" ? "half" : "half",
      isFollowingUser: false,
    })),

  exitHotelsMode: () => {
    hotelLoadSeq++;
    abortPendingHotels();
    set({
      hotelsMode: false,
      hotels: [],
      hotelsLoading: false,
      hotelsError: null,
      hotelsPartialWarning: null,
      hotelsFromCache: false,
      hotelsOfflineCache: false,
      hotelsHasLoaded: false,
      showHotelsLayer: false,
      selectedHotelId: null,
      hotelTarget: null,
      hotelFilters: DEFAULT_HOTEL_FILTERS,
      sortMode: "none",
      plannerExpanded: true,
    });
  },

  setHotelSearchSelection: (mode, target) => {
    const prevMode = get().hotelSearchMode;
    const prevTarget = get().hotelTarget;
    const route = get().route;
    const userLocation = get().userLocation;

    let nextTarget: HotelTargetPoint | null = prevTarget;
    if (mode === "route") {
      if (route && route.coordinates.length >= 2) {
        const mid = route.coordinates[Math.floor(route.coordinates.length / 2)];
        nextTarget = { label: route.name, lat: mid[1], lon: mid[0] };
      } else {
        nextTarget = null;
      }
    } else if (mode === "nearby") {
      nextTarget = userLocation
        ? { label: "Mi ubicación GPS", lat: userLocation.lat, lon: userLocation.lon }
        : null;
    } else if (target !== undefined) {
      nextTarget = target;
    }

    const targetChanged =
      mode === "place" &&
      target !== undefined &&
      (prevTarget?.lat !== nextTarget?.lat ||
        prevTarget?.lon !== nextTarget?.lon ||
        prevTarget?.label !== nextTarget?.label);

    if (mode !== prevMode || targetChanged) {
      hotelLoadSeq++;
      abortPendingHotels();
      set({
        hotelSearchMode: mode,
        hotelTarget: nextTarget,
        hotels: [],
        hotelsLoading: false,
        hotelsError: null,
        hotelsPartialWarning: null,
        hotelsFromCache: false,
        hotelsOfflineCache: false,
        hotelsHasLoaded: false,
        selectedHotelId: null,
        hotelFilters: {
          ...get().hotelFilters,
          sortBy: mode === "route" ? "route" : "distance",
        },
      });
    } else {
      set({
        hotelTarget: nextTarget,
        hotelsError: null,
      });
    }

    // Solo lectura local de caché IndexedDB; nunca auto-dispara peticiones a Overpass
    void get().hydrateCachedHotels(mode, nextTarget, get().hotelRadiusKm);
  },

  hydrateCachedHotels: async (mode, target, radiusKm) => {
    const targetMode = mode ?? get().hotelSearchMode;
    const radius = radiusKm ?? get().hotelRadiusKm;
    const targetPoint = target !== undefined ? target : get().hotelTarget;
    const route = get().route;
    const userLocation = get().userLocation;

    const session = tripSessionSeq;
    const reqSeq = hotelLoadSeq;

    try {
      let cached: Awaited<ReturnType<typeof readCachedHotelsAroundPoint>> | null = null;
      if (targetMode === "route") {
        if (!route || route.coordinates.length < 2) return;
        cached = await readCachedHotelsAlongRoute(
          route,
          userLocation,
          get().searchDistanceKm * 1000
        );
      } else if (targetMode === "place") {
        if (!targetPoint) return;
        cached = await readCachedHotelsAroundPoint(
          targetPoint.lat,
          targetPoint.lon,
          radius,
          userLocation
        );
      } else if (targetMode === "nearby") {
        if (!userLocation) return;
        cached = await readCachedHotelsAroundPoint(
          userLocation.lat,
          userLocation.lon,
          radius,
          userLocation
        );
      }

      if (
        !cached ||
        !cached.hasAnyCache ||
        session !== tripSessionSeq ||
        reqSeq !== hotelLoadSeq ||
        get().hotelSearchMode !== targetMode
      ) {
        return;
      }

      set({
        hotels: cached.hotels,
        hotelsHasLoaded: true,
        showHotelsLayer: true,
        hotelsError: null,
        hotelsFromCache: true,
        hotelsOfflineCache: !navigator.onLine || cached.staleCache,
        hotelsPartialWarning: cached.partial ? PARTIAL_WARNING_TEXT : null,
      });
    } catch {
      // Silencioso: la hidratación de caché nunca debe mostrar errores ni spinners
    }
  },

  searchHotelsAtPlace: async (target, radiusKm, force = false) => {
    const radius = radiusKm ?? get().hotelRadiusKm;
    abortPendingHotels();
    const controller = new AbortController();
    activeHotelAbortController = controller;
    const reqSeq = ++hotelLoadSeq;
    const isStale = () => reqSeq !== hotelLoadSeq || controller.signal.aborted;

    set({
      hotelsMode: !get().route && !get().nearbyMode,
      hotelSearchMode: "place",
      hotelTarget: target,
      hotelRadiusKm: radius,
      hotelsLoading: true,
      hotelsError: null,
      hotelsPartialWarning: null,
      showHotelsLayer: true,
      selectedHotelId: null,
      selectedUid: null,
      selectedPoiId: null,
      isFollowingUser: false,
      sortMode: "hotels",
      plannerExpanded: false,
      sheetMode: get().sheetMode === "collapsed" ? "half" : get().sheetMode,
      hotelFilters: { ...get().hotelFilters, sortBy: "distance" },
    });

    try {
      const cached = await readCachedHotelsAroundPoint(
        target.lat,
        target.lon,
        radius,
        get().userLocation
      );
      if (isStale()) return;

      if (!navigator.onLine) {
        if (cached.hasAnyCache) {
          set({
            hotels: cached.hotels,
            hotelsHasLoaded: true,
            hotelsLoading: false,
            hotelsError: null,
            hotelsPartialWarning: null,
            hotelsFromCache: true,
            hotelsOfflineCache: true,
          });
        } else {
          set({
            hotelsLoading: false,
            hotelsFromCache: false,
            hotelsOfflineCache: false,
            hotelsError: "Sin conexión y sin hoteles guardados para esta zona.",
          });
        }
        return;
      }

      if (!force && cached.allFresh) {
        set({
          hotels: cached.hotels,
          hotelsHasLoaded: true,
          hotelsLoading: false,
          hotelsError: null,
          hotelsPartialWarning: null,
          hotelsFromCache: true,
          hotelsOfflineCache: false,
        });
        return;
      }

      if (cached.hasAnyCache) {
        set({ hotels: cached.hotels, hotelsHasLoaded: true, hotelsFromCache: true, hotelsOfflineCache: true });
      }

      const res = await fetchHotelsAroundPoint(
        target.lat,
        target.lon,
        radius,
        get().userLocation,
        { signal: controller.signal, forceRefresh: force }
      );
      if (isStale()) return;
      set({
        hotels: res.hotels,
        hotelsHasLoaded: true,
        hotelsLoading: false,
        hotelsError: null,
        hotelsPartialWarning: res.partial ? PARTIAL_WARNING_TEXT : null,
        hotelsFromCache: res.fromCache,
        hotelsOfflineCache: res.staleCache,
      });
    } catch (err) {
      if (isUserAbortError(err) || isStale()) return;
      set({
        hotelsLoading: false,
        hotelsFromCache: false,
        hotelsOfflineCache: false,
        hotelsError:
          err instanceof Error
            ? `No se pudieron cargar hoteles (${err.message}).`
            : "Error consultando Overpass API para hoteles.",
      });
    } finally {
      if (reqSeq === hotelLoadSeq) {
        if (activeHotelAbortController === controller) {
          activeHotelAbortController = null;
        }
        if (get().hotelsLoading) {
          set({ hotelsLoading: false });
        }
      }
    }
  },

  searchHotelsNearby: async (radiusKm, force = false) => {
    const radius = radiusKm ?? get().hotelRadiusKm;
    abortPendingHotels();
    const controller = new AbortController();
    activeHotelAbortController = controller;
    const reqSeq = ++hotelLoadSeq;
    const isStale = () => reqSeq !== hotelLoadSeq || controller.signal.aborted;

    set({
      hotelsMode: !get().route && !get().nearbyMode,
      hotelSearchMode: "nearby",
      hotelRadiusKm: radius,
      hotelsLoading: true,
      hotelsError: null,
      hotelsPartialWarning: null,
      showHotelsLayer: true,
      selectedHotelId: null,
      isFollowingUser: false,
      sortMode: "hotels",
      plannerExpanded: false,
      sheetMode: get().sheetMode === "collapsed" ? "half" : get().sheetMode,
      hotelFilters: { ...get().hotelFilters, sortBy: "distance" },
    });

    try {
      let loc = get().userLocation;
      if (!loc) {
        loc = await getSingleGpsPosition();
        if (isStale()) return;
        get().setUserLocation(loc);
        void get().startLiveGps();
      }

      if (isStale()) return;
      const target: HotelTargetPoint = {
        label: "Mi ubicación GPS",
        lat: loc.lat,
        lon: loc.lon,
      };
      set({ hotelTarget: target });

      const cached = await readCachedHotelsAroundPoint(loc.lat, loc.lon, radius, loc);
      if (isStale()) return;

      if (!navigator.onLine) {
        if (cached.hasAnyCache) {
          set({
            hotels: cached.hotels,
            hotelsHasLoaded: true,
            hotelsLoading: false,
            hotelsError: null,
            hotelsPartialWarning: null,
            hotelsFromCache: true,
            hotelsOfflineCache: true,
          });
        } else {
          set({
            hotelsLoading: false,
            hotelsFromCache: false,
            hotelsOfflineCache: false,
            hotelsError: "Sin conexión y sin hoteles cercanos guardados.",
          });
        }
        return;
      }

      if (!force && cached.allFresh) {
        set({
          hotels: cached.hotels,
          hotelsHasLoaded: true,
          hotelsLoading: false,
          hotelsError: null,
          hotelsPartialWarning: null,
          hotelsFromCache: true,
          hotelsOfflineCache: false,
        });
        return;
      }

      if (cached.hasAnyCache) {
        set({ hotels: cached.hotels, hotelsHasLoaded: true, hotelsFromCache: true, hotelsOfflineCache: true });
      }

      const res = await fetchHotelsAroundPoint(loc.lat, loc.lon, radius, loc, {
        signal: controller.signal,
        forceRefresh: force,
      });
      if (isStale()) return;
      set({
        hotels: res.hotels,
        hotelsHasLoaded: true,
        hotelsLoading: false,
        hotelsError: null,
        hotelsPartialWarning: res.partial ? PARTIAL_WARNING_TEXT : null,
        hotelsFromCache: res.fromCache,
        hotelsOfflineCache: res.staleCache,
      });
    } catch (err) {
      if (isUserAbortError(err) || isStale()) return;
      set({
        hotelsLoading: false,
        hotelsFromCache: false,
        hotelsOfflineCache: false,
        hotelsError:
          err instanceof Error
            ? `No se pudieron cargar hoteles cercanos (${err.message}).`
            : "Error consultando Overpass API para hoteles.",
      });
    } finally {
      if (reqSeq === hotelLoadSeq) {
        if (activeHotelAbortController === controller) {
          activeHotelAbortController = null;
        }
        if (get().hotelsLoading) {
          set({ hotelsLoading: false });
        }
      }
    }
  },

  searchHotelsAlongRoute: async (force = false) => {
    const route = get().route;
    if (!route || route.coordinates.length < 2) {
      set({ hotelsLoading: false });
      return;
    }

    abortPendingHotels();
    const controller = new AbortController();
    activeHotelAbortController = controller;
    const session = tripSessionSeq;
    const reqSeq = ++hotelLoadSeq;
    const routeId = route.id;
    const isStale = () =>
      session !== tripSessionSeq ||
      reqSeq !== hotelLoadSeq ||
      get().route?.id !== routeId ||
      controller.signal.aborted;

    const mid = route.coordinates[Math.floor(route.coordinates.length / 2)];
    set({
      hotelSearchMode: "route",
      hotelTarget: { label: route.name, lat: mid[1], lon: mid[0] },
      hotelsLoading: true,
      hotelsError: null,
      hotelsPartialWarning: null,
      showHotelsLayer: true,
      selectedHotelId: null,
      isFollowingUser: false,
      sortMode: "hotels",
      hotelFilters: { ...get().hotelFilters, sortBy: "route" },
    });

    try {
      const cached = await readCachedHotelsAlongRoute(
        route,
        get().userLocation,
        get().searchDistanceKm * 1000
      );
      if (isStale()) return;

      if (!navigator.onLine) {
        if (cached.hasAnyCache) {
          const savedAt = Date.now();
          set({
            hotels: cached.hotels,
            hotelsHasLoaded: true,
            hotelsLoading: false,
            hotelsError: null,
            hotelsPartialWarning: cached.partial ? PARTIAL_WARNING_TEXT : null,
            hotelsFromCache: true,
            hotelsOfflineCache: true,
            hasOfflineSnapshot: true,
            snapshotSavedAt: savedAt,
          });
          persistCurrentSnapshot(get, savedAt);
        } else if (get().hotels.length > 0 && get().hotelSearchMode === "route") {
          set({
            hotelsHasLoaded: true,
            hotelsLoading: false,
            hotelsError: null,
            hotelsFromCache: true,
            hotelsOfflineCache: true,
          });
        } else {
          set({
            hotelsLoading: false,
            hotelsFromCache: false,
            hotelsOfflineCache: false,
            hotelsError: "Sin conexión y sin hoteles guardados para esta ruta.",
          });
        }
        return;
      }

      if (!force && cached.allFresh) {
        const savedAt = Date.now();
        set({
          hotels: cached.hotels,
          hotelsHasLoaded: true,
          hotelsLoading: false,
          hotelsError: null,
          hotelsPartialWarning: null,
          hotelsFromCache: true,
          hotelsOfflineCache: false,
          hasOfflineSnapshot: true,
          snapshotSavedAt: savedAt,
        });
        persistCurrentSnapshot(get, savedAt);
        return;
      }

      if (cached.hasAnyCache) {
        set({ hotels: cached.hotels, hotelsHasLoaded: true, hotelsFromCache: true, hotelsOfflineCache: true });
      }

      const res = await fetchHotelsAlongRoute(
        route,
        get().userLocation,
        {
          signal: controller.signal,
          forceRefresh: force,
        },
        get().searchDistanceKm * 1000
      );
      if (isStale()) return;
      const savedAt = Date.now();
      set({
        hotels: res.hotels,
        hotelsHasLoaded: true,
        hotelsLoading: false,
        hotelsError: null,
        hotelsPartialWarning: res.partial ? PARTIAL_WARNING_TEXT : null,
        hotelsFromCache: res.fromCache,
        hotelsOfflineCache: res.staleCache,
        hasOfflineSnapshot: true,
        snapshotSavedAt: savedAt,
      });
      persistCurrentSnapshot(get, savedAt);
    } catch (err) {
      if (isUserAbortError(err) || isStale()) return;
      set({
        hotelsLoading: false,
        hotelsFromCache: false,
        hotelsOfflineCache: false,
        hotelsPartialWarning: null,
        hotelsError:
          err instanceof Error
            ? `No se pudieron cargar hoteles en ruta (${err.message}).`
            : "Error consultando Overpass API para hoteles en ruta.",
      });
    } finally {
      if (reqSeq === hotelLoadSeq) {
        if (activeHotelAbortController === controller) {
          activeHotelAbortController = null;
        }
        if (get().hotelsLoading) {
          set({ hotelsLoading: false });
        }
      }
    }
  },

  setHotelRadiusKm: (radius) => {
    hotelLoadSeq++;
    abortPendingHotels();
    set({
      hotelRadiusKm: radius,
      hotels: [],
      hotelsLoading: false,
      hotelsError: null,
      hotelsPartialWarning: null,
      hotelsFromCache: false,
      hotelsOfflineCache: false,
      hotelsHasLoaded: false,
    });
    // Solo lectura local de caché IndexedDB; el usuario dispara la búsqueda con el botón
    void get().hydrateCachedHotels(get().hotelSearchMode, get().hotelTarget, radius);
  },

  toggleHotelsLayer: () => {
    const next = !get().showHotelsLayer;
    get().setShowHotelsLayer(next);
  },

  setShowHotelsLayer: (show) => {
    set((s) => ({
      showHotelsLayer: show,
      hotelSearchMode: show && s.route && s.hotels.length === 0 ? "route" : s.hotelSearchMode,
      sortMode: show && s.route && s.hotels.length === 0 ? "hotels" : s.sortMode,
      sheetMode:
        show && s.route && s.hotels.length === 0 && s.sheetMode === "collapsed"
          ? "half"
          : s.sheetMode,
    }));
    if (show && get().route) {
      // Solo lectura local de caché IndexedDB; nunca auto-dispara peticiones a Overpass
      void get().hydrateCachedHotels("route");
    }
  },

  setHotelFilters: (patch) =>
    set((s) => {
      const next: HotelFilters = { ...s.hotelFilters, ...patch };
      // Coordinar filtro exacto por categoría de color con el filtro de estrellas mínimas
      if (patch.category !== undefined && patch.category !== null && patch.minStars === undefined) {
        next.minStars = 0;
      } else if (patch.minStars !== undefined && patch.minStars > 0 && patch.category === undefined) {
        next.category = null;
      }
      return { hotelFilters: next };
    }),

  resetHotelFilters: () => set({ hotelFilters: DEFAULT_HOTEL_FILTERS }),

  setSelectedHotelId: (id) =>
    set((s) => ({
      selectedHotelId: id,
      selectedUid: id ? null : s.selectedUid,
      selectedPoiId: id ? null : s.selectedPoiId,
      isFollowingUser: false,
      selectionSource: id ? "list" : null,
      selectionSeq: s.selectionSeq + 1,
      showHotelsLayer: id ? true : s.showHotelsLayer,
    })),

  selectHotelFromMap: (id) =>
    set((s) => ({
      selectedHotelId: id,
      selectedUid: null,
      selectedPoiId: null,
      isFollowingUser: false,
      selectionSource: "map",
      selectionSeq: s.selectionSeq + 1,
      showHotelsLayer: true,
      plannerExpanded: false,
      sheetMode: s.sheetMode === "collapsed" ? "half" : s.sheetMode,
      selectedCategory: "hotels",
      sortMode: "hotels",
    })),

  loadSavedRoutes: async () => {
    const list = await db.saved_routes.orderBy("updatedAt").reverse().limit(8).toArray();
    set({ savedRoutes: list });
  },

  restoreLastTripSnapshot: async () => {
    try {
      if (get().route) return;
      const snap = await getActiveTripSnapshot();
      if (!snap || !snap.route || snap.route.coordinates.length < 2) return;
      if (get().route) return;

      try {
        localStorage.setItem(
          "nafta_planned_stops_v1",
          JSON.stringify(snap.plannedStopUids ?? [])
        );
        localStorage.setItem(
          "nafta_planned_pois_v1",
          JSON.stringify(snap.plannedPoiIds ?? [])
        );
      } catch {
        // ignorar
      }

      const initialResults = enrichResultsWithUserLocation(
        snap.results ?? [],
        snap.route,
        get().userLocation
      );
      const rawPois = snap.routePois ?? snap.fastFoodPlaces ?? [];
      const initialPois = enrichPoisWithUserLocation(
        rawPois,
        snap.route,
        get().userLocation
      );

      const restoredLoadedCategories: PoiSearchGroup[] = [];
      if (initialPois.some((p) => poiBelongsToGroup(p, "comida"))) {
        restoredLoadedCategories.push("comida");
      }
      if (initialPois.some((p) => poiBelongsToGroup(p, "paradas"))) {
        restoredLoadedCategories.push("paradas");
      }
      if (initialPois.some((p) => poiBelongsToGroup(p, "atracciones"))) {
        restoredLoadedCategories.push("atracciones");
      }

      set({
        waypoints: snap.waypoints,
        route: snap.route,
        windows: snap.windows ?? [],
        filters: snap.filters ?? DEFAULT_FILTERS,
        restrictions: snap.restrictions ?? snap.route.restrictions ?? get().restrictions,
        rawStations: snap.rawStations ?? [],
        results: initialResults,
        fuelHasLoaded: initialResults.length > 0,
        fuelLoading: false,
        fuelError: null,
        sortMode: "none",
        plannedStopUids: snap.plannedStopUids ?? [],
        plannedPoiIds: snap.plannedPoiIds ?? [],
        routePois: initialPois,
        activePoiSearchCategory: "all",
        loadedPoiCategories: restoredLoadedCategories,
        poisLoading: false,
        poisError: null,
        poisPartialWarning: null,
        poisFromCache: initialPois.length > 0,
        poisOfflineCache: !navigator.onLine && initialPois.length > 0,
        showPoiLayer: snap.showPoiLayer ?? snap.showFastFoodLayer ?? false,
        selectedPoiId: null,
        poiFilters: DEFAULT_POI_FILTERS,
        hotelsMode: false,
        hotels: enrichHotelsWithUserLocation(
          snap.routeHotels ?? [],
          snap.route,
          get().userLocation
        ),
        hotelsLoading: false,
        hotelsError: null,
        hotelsPartialWarning: null,
        hotelsFromCache: (snap.routeHotels?.length ?? 0) > 0,
        hotelsOfflineCache: !navigator.onLine && (snap.routeHotels?.length ?? 0) > 0,
        hotelsHasLoaded: (snap.routeHotels?.length ?? 0) > 0,
        showHotelsLayer: false,
        selectedHotelId: null,
        hotelFilters: DEFAULT_HOTEL_FILTERS,
        isFollowingUser: false,
        selectedUid: null,
        selectionSource: null,
        nearbyMode: false,
        plannerExpanded: false,
        sheetMode: "half",
        hasOfflineSnapshot: true,
        snapshotSavedAt: snap.savedAt,
        loadingStep: null,
        errorMsg: null,
        syncStats: {
          totalCellsNeeded: 0,
          cellsFromCache: 0,
          cellsDownloaded: 0,
          offlineFallback: !navigator.onLine,
          elapsedMs: 0,
          manifest: null,
        },
      });
    } catch {
      // Ignorar errores de lectura de IndexedDB
    }
  },

  startNewRoute: async () => {
    tripSessionSeq++;
    poiLoadSeq++;
    hotelLoadSeq++;
    abortPendingPois();
    abortPendingHotels();
    try {
      localStorage.setItem("nafta_planned_stops_v1", "[]");
      localStorage.setItem("nafta_planned_pois_v1", "[]");
    } catch {
      // ignorar
    }
    set({
      waypoints: [
        { id: "origin", label: "", lat: null, lng: null },
        { id: "dest", label: "", lat: null, lng: null },
      ],
      route: null,
      windows: [],
      rawStations: [],
      results: [],
      fuelHasLoaded: false,
      fuelLoading: false,
      fuelError: null,
      plannedStopUids: [],
      plannedPoiIds: [],
      routePois: [],
      activePoiSearchCategory: "all",
      loadedPoiCategories: [],
      poisLoading: false,
      poisError: null,
      poisPartialWarning: null,
      poisFromCache: false,
      poisOfflineCache: false,
      showPoiLayer: false,
      selectedPoiId: null,
      poiFilters: DEFAULT_POI_FILTERS,
      hotelsMode: false,
      hotels: [],
      hotelsLoading: false,
      hotelsError: null,
      hotelsPartialWarning: null,
      hotelsFromCache: false,
      hotelsOfflineCache: false,
      hotelsHasLoaded: false,
      showHotelsLayer: false,
      selectedHotelId: null,
      hotelTarget: null,
      hotelFilters: DEFAULT_HOTEL_FILTERS,
      isFollowingUser: false,
      mapPickMode: null,
      selectedUid: null,
      selectionSource: null,
      nearbyMode: false,
      selectedCategory: null,
      singlePointMode: false,
      singlePointTarget: null,
      lastRouteSignature: null,
      lastSearchSignature: null,
      lastSearchDistanceKm: null,
      sortMode: "none",
      sheetMode: "half",
      plannerExpanded: true,
      hasOfflineSnapshot: false,
      snapshotSavedAt: null,
      syncStats: null,
      errorMsg: null,
      loadingStep: null,
    });
    try {
      await clearActiveTripSnapshot();
    } catch {
      // ignorar
    }
  },

  openSavedRoute: async (rec) => {
    tripSessionSeq++;
    poiLoadSeq++;
    hotelLoadSeq++;
    abortPendingPois();
    abortPendingHotels();
    const savedAt = Date.now();
    set({
      waypoints: rec.waypoints,
      route: rec.computedRoute,
      nearbyMode: false,
      hotelsMode: false,
      isFollowingUser: false,
      lastRouteSignature: null,
      lastSearchSignature: null,
      lastSearchDistanceKm: null,
      sortMode: "none",
      rawStations: [],
      windows: [],
      results: [],
      fuelHasLoaded: false,
      fuelLoading: false,
      fuelError: null,
      routePois: [],
      activePoiSearchCategory: "all",
      loadedPoiCategories: [],
      poisLoading: false,
      poisError: null,
      poisPartialWarning: null,
      poisFromCache: false,
      poisOfflineCache: false,
      showPoiLayer: false,
      selectedPoiId: null,
      poiFilters: DEFAULT_POI_FILTERS,
      hotels: [],
      hotelsLoading: false,
      hotelsError: null,
      hotelsPartialWarning: null,
      hotelsFromCache: false,
      hotelsOfflineCache: false,
      hotelsHasLoaded: false,
      selectedHotelId: null,
      hotelTarget: null,
      showHotelsLayer: false,
      selectedUid: null,
      selectionSource: null,
      plannerExpanded: false,
      sheetMode: "half",
      hasOfflineSnapshot: true,
      snapshotSavedAt: savedAt,
      loadingStep: null,
      errorMsg: null,
      syncStats: null,
    });
    persistCurrentSnapshot(get, savedAt);
  },

  deleteSavedRoute: async (id) => {
    await db.saved_routes.delete(id);
    await get().loadSavedRoutes();
  },

  loadExampleRoute: async (preset) => {
    const presets: Record<typeof preset, WaypointInput[]> = {
      burdeos_madrid: [
        { id: "origin", label: "Burdeos, Francia", lat: 44.8378, lng: -0.5792 },
        { id: "wp-irun", label: "Irún, España", lat: 43.3383, lng: -1.7892 },
        { id: "dest", label: "Madrid, España", lat: 40.4168, lng: -3.7038 },
      ],
      madrid_lisboa: [
        { id: "origin", label: "Madrid, España", lat: 40.4168, lng: -3.7038 },
        { id: "dest", label: "Lisboa, Portugal", lat: 38.7223, lng: -9.1393 },
      ],
    };
    set({ waypoints: presets[preset], errorMsg: null });
  },

  setSelectedCategory: (category) => {
    const s = get();
    const categoryChanged = s.selectedCategory !== category;
    const clearSelectionPatch = categoryChanged
      ? {
          selectedUid: null,
          selectedPoiId: null,
          selectedHotelId: null,
          selectionSource: null as "map" | "list" | null,
        }
      : {};
    if (category === "fuel") {
      set({
        selectedCategory: "fuel",
        sortMode: s.singlePointMode || s.nearbyMode ? "distance" : "route",
        fuelError: null,
        ...clearSelectionPatch,
      });
      return;
    }
    if (category === "hotels") {
      set({
        selectedCategory: "hotels",
        sortMode: "hotels",
        hotelsError: null,
        ...clearSelectionPatch,
      });
      if (s.route && !s.singlePointMode) {
        void get().hydrateCachedHotels("route");
      } else if (s.singlePointTarget) {
        void get().hydrateCachedHotels("place", s.singlePointTarget, s.searchDistanceKm);
      }
      return;
    }
    const nextFilterCat =
      category === "attractions" ? "attraction" : category === "stops" ? "rest_area" : "all";
    const nextGroup: PoiSearchGroup =
      category === "attractions" ? "atracciones" : category === "stops" ? "paradas" : "comida";
    set({
      selectedCategory: category,
      sortMode: "pois",
      poisError: null,
      ...clearSelectionPatch,
      poiFilters: {
        ...s.poiFilters,
        category: nextFilterCat,
        brand: null,
        ...(category !== "attractions" ? { onlyVisitableNow: false, onlyFree: false } : {}),
      },
      activePoiSearchCategory: nextGroup,
    });
    if (s.route && !s.singlePointMode) {
      void get().hydrateCachedPoisForActiveRoute(nextGroup);
    } else if (s.singlePointTarget && !s.loadedPoiCategories.includes(nextGroup)) {
      const target = s.singlePointTarget;
      const km = s.searchDistanceKm;
      void readCachedPoisAroundPoint(target.lat, target.lon, km, s.userLocation, nextGroup)
        .then((cached) => {
          if (
            !cached.hasAnyCache ||
            get().singlePointTarget?.lat !== target.lat ||
            get().singlePointTarget?.lon !== target.lon ||
            get().searchDistanceKm !== km
          ) {
            return;
          }
          set((cur) => {
            const preserved = cur.routePois.filter((p) => !poiBelongsToGroup(p, nextGroup));
            const byId = new Map<string, RoutePoiPlace>();
            for (const p of preserved) byId.set(p.id, p);
            for (const p of cached.places) byId.set(p.id, p);
            const loaded = new Set<PoiSearchGroup>(cur.loadedPoiCategories);
            loaded.add(nextGroup);
            return {
              routePois: Array.from(byId.values()).sort(
                (a, b) => a.kmFromOrigin - b.kmFromOrigin
              ),
              loadedPoiCategories: Array.from(loaded),
              showPoiLayer: true,
              poisFromCache: true,
              poisOfflineCache: !navigator.onLine || cached.staleCache,
              poisError: null,
            };
          });
        })
        .catch(() => {
          // Hidratación silenciosa de caché local
        });
    }
  },

  setSearchDistanceKm: (km) => {
    set((s) => ({
      searchDistanceKm: km,
      nearbyRadiusKm: km,
      hotelRadiusKm: km,
      filters: {
        ...s.filters,
        bufferMeters: km * 1000,
      },
    }));
  },

  loadPoisAroundPoint: async (target, radiusKm, group, force = false) => {
    if (!force && get().loadedPoiCategories.includes(group) && get().singlePointTarget?.lat === target.lat && get().singlePointTarget?.lon === target.lon && get().searchDistanceKm === radiusKm) {
      set({ poisLoading: false, showPoiLayer: true, activePoiSearchCategory: group });
      return;
    }

    abortPendingPois();
    const controller = new AbortController();
    activePoiAbortController = controller;

    const session = tripSessionSeq;
    const reqSeq = ++poiLoadSeq;
    const isStale = () =>
      session !== tripSessionSeq || reqSeq !== poiLoadSeq || controller.signal.aborted;

    const mergeGroupPois = (
      currentPois: RoutePoiPlace[],
      incoming: RoutePoiPlace[]
    ): RoutePoiPlace[] => {
      const preserved = currentPois.filter((p) => !poiBelongsToGroup(p, group));
      const byId = new Map<string, RoutePoiPlace>();
      for (const p of preserved) byId.set(p.id, p);
      for (const p of incoming) byId.set(p.id, p);
      return Array.from(byId.values()).sort((a, b) => a.kmFromOrigin - b.kmFromOrigin);
    };

    set({
      poisLoading: true,
      showPoiLayer: true,
      poisError: null,
      poisPartialWarning: null,
      activePoiSearchCategory: group,
    });

    try {
      const cached = await readCachedPoisAroundPoint(
        target.lat,
        target.lon,
        radiusKm,
        get().userLocation,
        group
      );
      if (isStale()) return;

      if (!navigator.onLine) {
        if (cached.hasAnyCache) {
          const loaded = new Set<PoiSearchGroup>(get().loadedPoiCategories);
          loaded.add(group);
          set({
            routePois: mergeGroupPois(get().routePois, cached.places),
            loadedPoiCategories: Array.from(loaded),
            poisLoading: false,
            poisError: null,
            poisFromCache: true,
            poisOfflineCache: true,
          });
        } else {
          set({
            poisLoading: false,
            poisFromCache: false,
            poisOfflineCache: false,
            poisError: "Sin conexión y sin datos guardados para este punto.",
          });
        }
        return;
      }

      if (!force && cached.allFresh) {
        const loaded = new Set<PoiSearchGroup>(get().loadedPoiCategories);
        loaded.add(group);
        set({
          routePois: mergeGroupPois(get().routePois, cached.places),
          loadedPoiCategories: Array.from(loaded),
          poisLoading: false,
          poisError: null,
          poisFromCache: true,
          poisOfflineCache: false,
        });
        return;
      }

      if (cached.hasAnyCache) {
        const loaded = new Set<PoiSearchGroup>(get().loadedPoiCategories);
        loaded.add(group);
        set({
          routePois: mergeGroupPois(get().routePois, cached.places),
          loadedPoiCategories: Array.from(loaded),
          poisFromCache: true,
          poisOfflineCache: true,
        });
      }

      const res = await fetchPoisAroundPoint(
        target.lat,
        target.lon,
        radiusKm,
        get().userLocation,
        group,
        {
          signal: controller.signal,
          forceRefresh: force,
        }
      );
      if (isStale()) return;

      const loaded = new Set<PoiSearchGroup>(get().loadedPoiCategories);
      loaded.add(group);
      set({
        routePois: mergeGroupPois(get().routePois, res.places),
        loadedPoiCategories: Array.from(loaded),
        poisLoading: false,
        poisError: null,
        poisFromCache: res.fromCache,
        poisOfflineCache: res.staleCache,
      });
    } catch (err) {
      if (isUserAbortError(err) || isStale()) return;
      set({
        poisLoading: false,
        poisFromCache: false,
        poisOfflineCache: false,
        poisError:
          err instanceof Error
            ? `No se pudo consultar ${group} (${err.message}).`
            : "Error consultando Overpass API.",
      });
    } finally {
      if (reqSeq === poiLoadSeq) {
        if (activePoiAbortController === controller) {
          activePoiAbortController = null;
        }
        if (get().poisLoading) {
          set({ poisLoading: false });
        }
      }
    }
  },

  executeUnifiedSearch: async (force = false) => {
    const category = get().selectedCategory;
    if (!category) {
      set({
        errorMsg:
          "Elige primero qué quieres buscar (Gasolina, Hoteles, Atracciones, Comida o Paradas).",
      });
      return;
    }

    const waypoints = get().waypoints;
    const validWps = waypoints.filter(
      (w): w is { id: string; label: string; lat: number; lng: number } =>
        w.lat !== null && w.lng !== null
    );
    if (validWps.length < 2) {
      set({
        errorMsg: "Selecciona una Salida y una Llegada válidas (sugerencias, GPS o mapa).",
      });
      return;
    }

    const km = get().searchDistanceKm;
    const prevDistanceKm = get().lastSearchDistanceKm;
    const distanceChanged = prevDistanceKm !== null && prevDistanceKm !== km;
    const restrictions = get().restrictions;
    const singleCheck = detectSinglePointFromWaypoints(waypoints);
    const currentSearchSig = buildSearchParamsSignature({
      category,
      searchDistanceKm: km,
      fuelPreference: get().vehicle.fuelPreference,
      waypoints,
      restrictions,
    });

    // Asegurar buffer sincronizado con el desplegable de distancia vigente del store
    set((s) => ({
      errorMsg: null,
      mapPickMode: null,
      nearbyRadiusKm: km,
      hotelRadiusKm: km,
      filters: { ...s.filters, bufferMeters: km * 1000 },
      ...(distanceChanged
        ? {
            fuelHasLoaded: false,
            loadedPoiCategories: [],
            hotelsHasLoaded: false,
          }
        : {}),
    }));

    if (singleCheck.isSinglePoint && singleCheck.point) {
      const point = singleCheck.point;
      const prevTarget = get().singlePointTarget;
      const targetChanged =
        !get().singlePointMode ||
        !prevTarget ||
        haversineMeters([prevTarget.lon, prevTarget.lat], [point.lon, point.lat]) >= 100;

      if (targetChanged) {
        tripSessionSeq++;
        poiLoadSeq++;
        hotelLoadSeq++;
        abortPendingPois();
        abortPendingHotels();
        set({
          route: null,
          lastRouteSignature: null,
          windows: [],
          rawStations: [],
          results: [],
          fuelHasLoaded: false,
          fuelLoading: false,
          fuelError: null,
          routePois: [],
          loadedPoiCategories: [],
          poisLoading: false,
          poisError: null,
          poisPartialWarning: null,
          poisFromCache: false,
          poisOfflineCache: false,
          showPoiLayer: false,
          selectedPoiId: null,
          hotels: [],
          hotelsLoading: false,
          hotelsError: null,
          hotelsPartialWarning: null,
          hotelsFromCache: false,
          hotelsOfflineCache: false,
          hotelsHasLoaded: false,
          showHotelsLayer: false,
          selectedHotelId: null,
          selectedUid: null,
          syncStats: null,
        });
      }

      set({
        singlePointMode: true,
        singlePointTarget: point,
        nearbyMode: false,
        hotelsMode: false,
        plannerExpanded: false,
        sheetMode: "half",
        isFollowingUser: false,
      });

      if (category === "fuel") {
        const session = tripSessionSeq;
        set({ sortMode: "distance", fuelLoading: true, fuelError: null, selectedUid: null });
        try {
          const sync = await syncNearbyCells(point.lat, point.lon, km);
          if (session !== tripSessionSeq) return;
          const workerRes = await runGeoWorker({
            mode: "nearby",
            targetPoint: { lat: point.lat, lon: point.lon },
            userLocation: get().userLocation,
            nearbyRadiusKm: km,
            stations: sync.stations,
            vehicle: get().vehicle,
            filters: get().filters,
            windows: [],
          });
          if (session !== tripSessionSeq) return;
          set({
            rawStations: sync.stations,
            results: workerRes.results,
            fuelHasLoaded: true,
            fuelLoading: false,
            fuelError: null,
            lastSearchSignature: currentSearchSig,
            lastSearchDistanceKm: km,
            selectedUid: workerRes.results[0]?.station.uid ?? null,
            syncStats: {
              totalCellsNeeded: sync.totalCellsNeeded,
              cellsFromCache: sync.cellsFromCache,
              cellsDownloaded: sync.cellsDownloaded,
              offlineFallback: sync.offlineFallback,
              elapsedMs: workerRes.elapsedMs,
              manifest: sync.manifest,
            },
          });
        } catch (err) {
          if (session !== tripSessionSeq) return;
          set({
            fuelLoading: false,
            fuelError:
              err instanceof Error
                ? err.message
                : "No se pudieron cargar las gasolineras alrededor de este punto.",
          });
        } finally {
          if (session === tripSessionSeq && get().fuelLoading) {
            set({ fuelLoading: false });
          }
        }
        return;
      }

      if (category === "hotels") {
        set({ sortMode: "hotels" });
        await get().searchHotelsAtPlace(point, km, force);
        set({ lastSearchSignature: currentSearchSig, lastSearchDistanceKm: km });
        return;
      }

      const nextFilterCat =
        category === "attractions" ? "attraction" : category === "stops" ? "rest_area" : "all";
      const nextGroup: PoiSearchGroup =
        category === "attractions" ? "atracciones" : category === "stops" ? "paradas" : "comida";
      set({
        sortMode: "pois",
        poiFilters: {
          ...get().poiFilters,
          category: nextFilterCat,
          brand: null,
          ...(category !== "attractions" ? { onlyVisitableNow: false, onlyFree: false } : {}),
        },
      });
      await get().loadPoisAroundPoint(point, km, nextGroup, force);
      set({ lastSearchSignature: currentSearchSig, lastSearchDistanceKm: km });
      return;
    }

    // Modo Ruta (Salida y Llegada distintas)
    const sig = `${validWps
      .map((w) => `${w.lat.toFixed(5)},${w.lng.toFixed(5)}`)
      .join("|")}|${JSON.stringify(restrictions)}`;
    const needsRouteCalc =
      !get().route || get().singlePointMode || get().lastRouteSignature !== sig;

    if (needsRouteCalc) {
      const session = ++tripSessionSeq;
      const hasCustom =
        restrictions.avoidTolls ||
        restrictions.avoidHighways ||
        restrictions.avoidFerries ||
        restrictions.optimizeMode === "shortest";
      set({
        loadingStep: restrictions.avoidTolls
          ? "Calculando ruta sin peajes (Valhalla)..."
          : hasCustom
          ? "Calculando ruta con preferencias..."
          : "Calculando ruta...",
        errorMsg: null,
        selectedUid: null,
      });

      try {
        const route = await calculateSmartRoute(validWps, restrictions);
        if (session !== tripSessionSeq) return;

        await db.saved_routes.put({
          id: route.id,
          name: route.name,
          waypoints: get().waypoints,
          computedRoute: route,
          updatedAt: Date.now(),
        });
        await get().loadSavedRoutes();

        const savedAt = Date.now();
        poiLoadSeq++;
        hotelLoadSeq++;
        abortPendingPois();
        abortPendingHotels();
        set({
          route,
          lastRouteSignature: sig,
          singlePointMode: false,
          singlePointTarget: null,
          nearbyMode: false,
          hotelsMode: false,
          isFollowingUser: false,
          plannerExpanded: false,
          sheetMode: "half",
          rawStations: [],
          windows: [],
          results: [],
          fuelHasLoaded: false,
          fuelLoading: false,
          fuelError: null,
          routePois: [],
          loadedPoiCategories: [],
          poisLoading: false,
          poisError: null,
          poisPartialWarning: null,
          poisFromCache: false,
          poisOfflineCache: false,
          showPoiLayer: false,
          selectedPoiId: null,
          hotels: [],
          hotelsLoading: false,
          hotelsError: null,
          hotelsPartialWarning: null,
          hotelsFromCache: false,
          hotelsOfflineCache: false,
          hotelsHasLoaded: false,
          showHotelsLayer: false,
          selectedHotelId: null,
          hotelTarget: null,
          selectedUid: null,
          syncStats: null,
          hasOfflineSnapshot: true,
          snapshotSavedAt: savedAt,
          loadingStep: null,
        });
        persistCurrentSnapshot(get, savedAt);
      } catch (err) {
        set({
          loadingStep: null,
          errorMsg: err instanceof Error ? err.message : "Error inesperado calculando la ruta.",
        });
        return;
      }
    } else {
      set({
        plannerExpanded: false,
        sheetMode: "half",
        singlePointMode: false,
        singlePointTarget: null,
      });
    }

    if (category === "fuel") {
      set({ sortMode: "route" });
      await get().searchFuelAlongRoute(force);
      set({ lastSearchSignature: currentSearchSig, lastSearchDistanceKm: km });
      return;
    }
    if (category === "hotels") {
      await get().searchHotelsAlongRoute(force);
      set({ lastSearchSignature: currentSearchSig, lastSearchDistanceKm: km });
      return;
    }
    const nextFilterCat =
      category === "attractions" ? "attraction" : category === "stops" ? "rest_area" : "all";
    const nextGroup: PoiSearchGroup =
      category === "attractions" ? "atracciones" : category === "stops" ? "paradas" : "comida";
    set({
      sortMode: "pois",
      poiFilters: {
        ...get().poiFilters,
        category: nextFilterCat,
        brand: null,
        ...(category !== "attractions" ? { onlyVisitableNow: false, onlyFree: false } : {}),
      },
    });
    await get().loadPoisForActiveRoute(nextGroup, force);
    set({ lastSearchSignature: currentSearchSig, lastSearchDistanceKm: km });
  },

  calculateAndSearch: async () => {
    const validWps = get().waypoints.filter(
      (w): w is { id: string; label: string; lat: number; lng: number } =>
        w.lat !== null && w.lng !== null
    );
    if (validWps.length < 2) {
      set({ errorMsg: "Selecciona un origen y un destino válidos de las sugerencias o GPS." });
      return;
    }

    const session = ++tripSessionSeq;
    const restrictions = get().restrictions;
    const hasCustom =
      restrictions.avoidTolls ||
      restrictions.avoidHighways ||
      restrictions.avoidFerries ||
      restrictions.optimizeMode === "shortest";
    set({
      loadingStep: restrictions.avoidTolls
        ? "Calculando ruta sin peajes (Valhalla)..."
        : hasCustom
        ? "Calculando ruta con restricciones..."
        : "Calculando ruta en OSRM...",
      errorMsg: null,
      selectedUid: null,
      mapPickMode: null,
    });
    try {
      const route = await calculateSmartRoute(validWps, restrictions);
      if (session !== tripSessionSeq) return;

      // Guardar ruta para disponibilidad offline en carretera
      await db.saved_routes.put({
        id: route.id,
        name: route.name,
        waypoints: get().waypoints,
        computedRoute: route,
        updatedAt: Date.now(),
      });
      await get().loadSavedRoutes();

      const savedAt = Date.now();
      poiLoadSeq++;
      hotelLoadSeq++;
      abortPendingPois();
      abortPendingHotels();
      set({
        route,
        nearbyMode: false,
        hotelsMode: false,
        isFollowingUser: false,
        plannerExpanded: false,
        sortMode: "none",
        rawStations: [],
        windows: [],
        results: [],
        fuelHasLoaded: false,
        fuelLoading: false,
        fuelError: null,
        routePois: [],
        activePoiSearchCategory: "all",
        loadedPoiCategories: [],
        poisLoading: false,
        poisError: null,
        poisPartialWarning: null,
        poisFromCache: false,
        poisOfflineCache: false,
        showPoiLayer: false,
        selectedPoiId: null,
        poiFilters: DEFAULT_POI_FILTERS,
        hotels: [],
        hotelsLoading: false,
        hotelsError: null,
        hotelsPartialWarning: null,
        hotelsFromCache: false,
        hotelsOfflineCache: false,
        hotelsHasLoaded: false,
        selectedHotelId: null,
        hotelTarget: null,
        showHotelsLayer: false,
        selectedUid: null,
        selectionSource: null,
        sheetMode: "half",
        hasOfflineSnapshot: true,
        snapshotSavedAt: savedAt,
        loadingStep: null,
        syncStats: null,
      });
      persistCurrentSnapshot(get, savedAt);
    } catch (err) {
      set({
        loadingStep: null,
        errorMsg: err instanceof Error ? err.message : "Error inesperado calculando la ruta.",
      });
    }
  },

  searchFuelAlongRoute: async (force = false) => {
    const route = get().route;
    if (!route || route.coordinates.length < 2) {
      set({ fuelLoading: false });
      return;
    }

    if (!force && get().fuelHasLoaded && get().rawStations.length > 0) {
      set({ fuelLoading: false, fuelError: null });
      return;
    }

    const session = tripSessionSeq;
    const routeId = route.id;
    set({ fuelLoading: true, fuelError: null, selectedUid: null });

    try {
      const sync = await syncCorridorCells(route.coordinates);
      if (session !== tripSessionSeq || get().route?.id !== routeId) return;

      const windows = calculateRefuelWindows(route.totalDistanceM / 1000, get().vehicle);
      const freshFilters = {
        ...get().filters,
        bufferMeters: get().searchDistanceKm * 1000,
      };
      const workerRes = await runGeoWorker({
        mode: "route",
        route,
        userLocation: get().userLocation,
        stations: sync.stations,
        vehicle: get().vehicle,
        filters: freshFilters,
        windows,
        routePois: get().routePois,
      });
      if (session !== tripSessionSeq || get().route?.id !== routeId) return;

      const savedAt = Date.now();
      set((s) => ({
        rawStations: sync.stations,
        windows,
        results: workerRes.results,
        routePois: workerRes.routePois ?? s.routePois,
        fuelHasLoaded: true,
        fuelLoading: false,
        fuelError: null,
        selectedUid: null,
        hasOfflineSnapshot: true,
        snapshotSavedAt: savedAt,
        syncStats: {
          totalCellsNeeded: sync.totalCellsNeeded,
          cellsFromCache: sync.cellsFromCache,
          cellsDownloaded: sync.cellsDownloaded,
          offlineFallback: sync.offlineFallback,
          elapsedMs: workerRes.elapsedMs,
          manifest: sync.manifest,
        },
      }));
      persistCurrentSnapshot(get, savedAt);
    } catch (err) {
      if (session !== tripSessionSeq || get().route?.id !== routeId) return;
      set({
        fuelLoading: false,
        fuelError:
          err instanceof Error
            ? err.message
            : "No se pudieron cargar las gasolineras en esta ruta.",
      });
    } finally {
      if (session === tripSessionSeq && get().fuelLoading) {
        set({ fuelLoading: false });
      }
    }
  },

  importGpxFile: async (file) => {
    const session = ++tripSessionSeq;
    set({ loadingStep: "Leyendo archivo GPX...", errorMsg: null, selectedUid: null });
    try {
      const xml = await file.text();
      if (session !== tripSessionSeq) return;
      const route = parseGpxToRoute(xml, file.name);
      const start = route.coordinates[0];
      const end = route.coordinates[route.coordinates.length - 1];
      const waypoints: WaypointInput[] = [
        { id: "origin", label: `${route.name} (Inicio)`, lat: start[1], lng: start[0] },
        { id: "dest", label: `${route.name} (Fin)`, lat: end[1], lng: end[0] },
      ];

      await db.saved_routes.put({
        id: route.id,
        name: route.name,
        waypoints,
        computedRoute: route,
        updatedAt: Date.now(),
      });
      await get().loadSavedRoutes();

      const savedAt = Date.now();
      poiLoadSeq++;
      hotelLoadSeq++;
      abortPendingPois();
      abortPendingHotels();
      set({
        route,
        waypoints,
        nearbyMode: false,
        hotelsMode: false,
        isFollowingUser: false,
        plannerExpanded: false,
        sortMode: "none",
        rawStations: [],
        windows: [],
        results: [],
        fuelHasLoaded: false,
        fuelLoading: false,
        fuelError: null,
        routePois: [],
        activePoiSearchCategory: "all",
        loadedPoiCategories: [],
        poisLoading: false,
        poisError: null,
        poisPartialWarning: null,
        poisFromCache: false,
        poisOfflineCache: false,
        showPoiLayer: false,
        selectedPoiId: null,
        poiFilters: DEFAULT_POI_FILTERS,
        hotels: [],
        hotelsLoading: false,
        hotelsError: null,
        hotelsPartialWarning: null,
        hotelsFromCache: false,
        hotelsOfflineCache: false,
        hotelsHasLoaded: false,
        selectedHotelId: null,
        hotelTarget: null,
        showHotelsLayer: false,
        selectedUid: null,
        selectionSource: null,
        sheetMode: "half",
        hasOfflineSnapshot: true,
        snapshotSavedAt: savedAt,
        loadingStep: null,
        syncStats: null,
      });
      persistCurrentSnapshot(get, savedAt);
    } catch (err) {
      set({
        loadingStep: null,
        errorMsg: err instanceof Error ? err.message : "No se pudo importar el archivo GPX.",
      });
    }
  },

  recomputeStations: async () => {
    const { route, rawStations, vehicle, filters, nearbyMode, userLocation, nearbyRadiusKm } = get();
    if (nearbyMode && userLocation && rawStations.length > 0) {
      const session = tripSessionSeq;
      const workerRes = await runGeoWorker({
        mode: "nearby",
        userLocation,
        nearbyRadiusKm,
        stations: rawStations,
        vehicle,
        filters,
        windows: [],
      });
      if (session !== tripSessionSeq || !get().nearbyMode) return;
      set((s) => ({
        results: workerRes.results,
        syncStats: s.syncStats ? { ...s.syncStats, elapsedMs: workerRes.elapsedMs } : null,
      }));
      return;
    }

    if (!route || rawStations.length === 0) return;
    const session = tripSessionSeq;
    const windows = calculateRefuelWindows(route.totalDistanceM / 1000, vehicle);
    const workerRes = await runGeoWorker({
      mode: "route",
      route,
      userLocation,
      stations: rawStations,
      vehicle,
      filters,
      windows,
      routePois: get().routePois,
    });
    if (session !== tripSessionSeq || !get().route) return;
    const savedAt = Date.now();
    set((s) => ({
      windows,
      results: workerRes.results,
      routePois: workerRes.routePois ?? s.routePois,
      hasOfflineSnapshot: true,
      snapshotSavedAt: savedAt,
      syncStats: s.syncStats ? { ...s.syncStats, elapsedMs: workerRes.elapsedMs } : null,
    }));
    persistCurrentSnapshot(get, savedAt);
  },

  refineStationDetour: async (uid) => {
    const target = get().results.find((r) => r.station.uid === uid);
    if (!target || target.detourSource !== "HEURISTIC") return;

    try {
      const real = await fetchRealDetour(
        target.entryCoord,
        [target.station.lng, target.station.lat],
        target.exitCoord,
        target.baseSubsegmentDistM,
        target.baseSubsegmentDurS,
        get().restrictions
      );

      const vehicle = get().vehicle;
      const detourFuelCost =
        (real.detourKm / 100) * vehicle.consumptionL100 * target.unitPriceEur;
      const timeCost = (real.detourMin / 60) * vehicle.timeValueEurH;
      const netTotalCostEur = Number(
        (target.litersToRefuel * target.unitPriceEur + detourFuelCost + timeCost).toFixed(2)
      );
      const effectivePricePerLiter = Number((netTotalCostEur / target.litersToRefuel).toFixed(4));

      // Estimar ahorro relativo respecto al precio anterior de referencia
      const oldRefPrice =
        target.effectivePricePerLiter + target.netSavingsEur / target.litersToRefuel;
      const netSavingsEur = Number(
        ((oldRefPrice - effectivePricePerLiter) * target.litersToRefuel).toFixed(2)
      );

      const savedAt = Date.now();
      set((s) => ({
        hasOfflineSnapshot: true,
        snapshotSavedAt: savedAt,
        results: s.results.map((r) =>
          r.station.uid === uid
            ? {
                ...r,
                detourKm: real.detourKm,
                detourMin: real.detourMin,
                detourSource: real.source,
                netTotalCostEur,
                effectivePricePerLiter,
                netSavingsEur,
              }
            : r
        ),
      }));
      persistCurrentSnapshot(get, savedAt);
    } catch {
      // Si falla OSRM bajo demanda (p. ej. sin cobertura), mantener la heurística sin romper UX
    }
  },
}));
