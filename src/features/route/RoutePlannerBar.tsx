import { useEffect, useRef, useState } from "react";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronUp,
  Crosshair,
  FileUp,
  Fuel,
  HardDrive,
  History,
  Loader2,
  MapPin,
  Navigation,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useNaftaStore } from "../../app/store";
import {
  getCurrentGpsPosition,
  reverseGeocodeCity,
  searchLocations,
} from "../../services/geocoding/photonClient";
import type { GeocodeResultItem } from "../../services/storage/db";
import { FUEL_LABELS, type FuelPreference } from "../../types/fuel";
import {
  buildSearchParamsSignature,
  detectSinglePointFromWaypoints,
  SEARCH_CATEGORY_OPTIONS,
  SEARCH_DISTANCE_OPTIONS,
  type SearchDistanceKm,
} from "../../types/search";
import { formatKm } from "../../utils/formatters";
import { HOTEL_COLOR_LEGEND } from "../../utils/hotelHelpers";
import {
  TEXT_SCALE_FONT_SIZES,
  TEXT_SCALE_LABELS,
  TEXT_SCALE_ORDER,
  type TextScale,
} from "../../utils/textScale";

export function RoutePlannerBar() {
  const waypoints = useNaftaStore((s) => s.waypoints);
  const route = useNaftaStore((s) => s.route);
  const vehicle = useNaftaStore((s) => s.vehicle);
  const restrictions = useNaftaStore((s) => s.restrictions);
  const plannerExpanded = useNaftaStore((s) => s.plannerExpanded);
  const savedRoutes = useNaftaStore((s) => s.savedRoutes);
  const loadingStep = useNaftaStore((s) => s.loadingStep);
  const hasOfflineSnapshot = useNaftaStore((s) => s.hasOfflineSnapshot);
  const userLocation = useNaftaStore((s) => s.userLocation);
  const gpsStatus = useNaftaStore((s) => s.gpsStatus);
  const nearbyMode = useNaftaStore((s) => s.nearbyMode);
  const hotelsMode = useNaftaStore((s) => s.hotelsMode);
  const singlePointMode = useNaftaStore((s) => s.singlePointMode);
  const singlePointTarget = useNaftaStore((s) => s.singlePointTarget);
  const mapPickMode = useNaftaStore((s) => s.mapPickMode);

  const selectedCategory = useNaftaStore((s) => s.selectedCategory);
  const searchDistanceKm = useNaftaStore((s) => s.searchDistanceKm);
  const lastSearchSignature = useNaftaStore((s) => s.lastSearchSignature);
  const fuelHasLoaded = useNaftaStore((s) => s.fuelHasLoaded);
  const fuelLoading = useNaftaStore((s) => s.fuelLoading);
  const hotelsHasLoaded = useNaftaStore((s) => s.hotelsHasLoaded);
  const hotelsLoading = useNaftaStore((s) => s.hotelsLoading);
  const hotelFilters = useNaftaStore((s) => s.hotelFilters);
  const routePois = useNaftaStore((s) => s.routePois);
  const loadedPoiCategories = useNaftaStore((s) => s.loadedPoiCategories);
  const poisLoading = useNaftaStore((s) => s.poisLoading);
  const poiFilters = useNaftaStore((s) => s.poiFilters);

  const updateWaypoint = useNaftaStore((s) => s.updateWaypoint);
  const setMapPickMode = useNaftaStore((s) => s.setMapPickMode);
  const addIntermediateWaypoint = useNaftaStore((s) => s.addIntermediateWaypoint);
  const removeWaypoint = useNaftaStore((s) => s.removeWaypoint);
  const reverseWaypoints = useNaftaStore((s) => s.reverseWaypoints);
  const setVehicle = useNaftaStore((s) => s.setVehicle);
  const setRestrictions = useNaftaStore((s) => s.setRestrictions);
  const setHotelFilters = useNaftaStore((s) => s.setHotelFilters);
  const setPoiFilters = useNaftaStore((s) => s.setPoiFilters);
  const setPlannerExpanded = useNaftaStore((s) => s.setPlannerExpanded);
  const setVehicleModalOpen = useNaftaStore((s) => s.setVehicleModalOpen);
  const textScale = useNaftaStore((s) => s.textScale);
  const setTextScale = useNaftaStore((s) => s.setTextScale);
  const setSelectedCategory = useNaftaStore((s) => s.setSelectedCategory);
  const setSearchDistanceKm = useNaftaStore((s) => s.setSearchDistanceKm);
  const executeUnifiedSearch = useNaftaStore((s) => s.executeUnifiedSearch);
  const importGpxFile = useNaftaStore((s) => s.importGpxFile);
  const loadExampleRoute = useNaftaStore((s) => s.loadExampleRoute);
  const openSavedRoute = useNaftaStore((s) => s.openSavedRoute);
  const deleteSavedRoute = useNaftaStore((s) => s.deleteSavedRoute);
  const startNewRoute = useNaftaStore((s) => s.startNewRoute);
  const exitNearbyMode = useNaftaStore((s) => s.exitNearbyMode);
  const exitHotelsMode = useNaftaStore((s) => s.exitHotelsMode);

  const [activeInputId, setActiveInputId] = useState<string | null>(null);
  const [suggestions, setSuggestions] = useState<GeocodeResultItem[]>([]);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [showSaved, setShowSaved] = useState(false);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const [textScaleMenuOpen, setTextScaleMenuOpen] = useState(false);
  const [routePrefsOpen, setRoutePrefsOpen] = useState(false);
  const gpxInputRef = useRef<HTMLInputElement | null>(null);
  const categoryMenuRef = useRef<HTMLDivElement | null>(null);
  const textScaleMenuRef = useRef<HTMLDivElement | null>(null);

  const activeWaypoint = waypoints.find((w) => w.id === activeInputId);
  const activeQuery = activeWaypoint?.label ?? "";
  const activeHasCoords =
    activeWaypoint !== undefined &&
    activeWaypoint.lat !== null &&
    activeWaypoint.lng !== null;

  useEffect(() => {
    if (!activeInputId || activeHasCoords || activeQuery.trim().length < 2) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      const items = await searchLocations(activeQuery);
      setSuggestions(items);
    }, 280);
    return () => clearTimeout(timer);
  }, [activeInputId, activeQuery, activeHasCoords]);

  useEffect(() => {
    if (!categoryMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (categoryMenuRef.current && !categoryMenuRef.current.contains(e.target as Node)) {
        setCategoryMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setCategoryMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [categoryMenuOpen]);

  useEffect(() => {
    if (!textScaleMenuOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (textScaleMenuRef.current && !textScaleMenuRef.current.contains(e.target as Node)) {
        setTextScaleMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTextScaleMenuOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [textScaleMenuOpen]);

  const stepTextScale = (delta: -1 | 1) => {
    const idx = TEXT_SCALE_ORDER.indexOf(textScale);
    const nextIdx = Math.max(0, Math.min(TEXT_SCALE_ORDER.length - 1, idx + delta));
    const nextScale: TextScale = TEXT_SCALE_ORDER[nextIdx];
    setTextScale(nextScale);
  };

  const handleUseGps = async () => {
    setGpsLoading(true);
    setGpsError(null);
    setActiveInputId(null);
    setSuggestions([]);
    try {
      const recentFresh =
        userLocation && Date.now() - userLocation.timestamp < 15000
          ? { lat: userLocation.lat, lng: userLocation.lon }
          : null;
      const pos = recentFresh ?? (await getCurrentGpsPosition());
      const city = await reverseGeocodeCity(pos.lat, pos.lng);
      const label = city
        ? `GPS · ${city}`
        : `GPS (${pos.lat.toFixed(4)}, ${pos.lng.toFixed(4)})`;
      updateWaypoint("origin", {
        label,
        lat: pos.lat,
        lng: pos.lng,
      });
    } catch (err) {
      setGpsError(err instanceof Error ? err.message : "Error obteniendo GPS.");
    } finally {
      setGpsLoading(false);
    }
  };

  const handleMatchOriginAsDestination = () => {
    const origin = waypoints[0];
    const dest = waypoints[waypoints.length - 1];
    if (!origin || origin.lat === null || origin.lng === null || !dest) return;
    updateWaypoint(dest.id, {
      label: origin.label,
      lat: origin.lat,
      lng: origin.lng,
    });
    setActiveInputId(null);
    setSuggestions([]);
  };

  const handleSelectSuggestion = (item: GeocodeResultItem) => {
    if (!activeInputId) return;
    const text = item.sublabel ? `${item.label}, ${item.sublabel}` : item.label;
    updateWaypoint(activeInputId, { label: text, lat: item.lat, lng: item.lng });
    setActiveInputId(null);
    setSuggestions([]);
  };

  const handleGpxChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      void importGpxFile(file);
    }
    e.target.value = "";
  };

  const activeCategoryOption =
    selectedCategory !== null
      ? SEARCH_CATEGORY_OPTIONS.find((opt) => opt.id === selectedCategory) ?? null
      : null;

  const singlePointCheck = detectSinglePointFromWaypoints(waypoints);
  const originHasCoords =
    waypoints[0]?.lat !== null && waypoints[0]?.lng !== null;
  const hasAnyActiveSession = Boolean(route || singlePointMode || nearbyMode || hotelsMode);
  const isSearching = Boolean(loadingStep || fuelLoading || hotelsLoading || poisLoading);

  const attractionsLoaded =
    loadedPoiCategories.includes("atracciones") &&
    routePois.some((p) => p.category === "attraction");

  const selectedCategoryHasResults =
    selectedCategory === "fuel"
      ? fuelHasLoaded
      : selectedCategory === "hotels"
      ? hotelsHasLoaded
      : selectedCategory === "attractions"
      ? loadedPoiCategories.includes("atracciones")
      : selectedCategory === "food"
      ? loadedPoiCategories.includes("comida")
      : selectedCategory === "stops"
      ? loadedPoiCategories.includes("paradas")
      : false;

  const activePrefsCount =
    (restrictions.optimizeMode === "shortest" ? 1 : 0) +
    (restrictions.avoidTolls ? 1 : 0) +
    (restrictions.avoidFerries ? 1 : 0) +
    (restrictions.avoidHighways ? 1 : 0);

  const showOsrmFallbackWarning = Boolean(
    route &&
      route.provider === "osrm-fallback" &&
      route.restrictionsHonored === false
  );

  const currentSearchSignature = buildSearchParamsSignature({
    category: selectedCategory,
    searchDistanceKm,
    fuelPreference: vehicle.fuelPreference,
    waypoints,
    restrictions,
  });

  const hasPendingChanges = Boolean(
    lastSearchSignature &&
      selectedCategory &&
      currentSearchSignature !== lastSearchSignature
  );

  return (
    <header className="fixed top-0 inset-x-0 z-30 pt-[max(env(safe-area-inset-top),28px)] px-2 pb-2 sm:p-3 pointer-events-none">
      <div className="max-w-xl mx-auto bg-slate-900/95 backdrop-blur-md border border-slate-800 rounded-2xl shadow-2xl pointer-events-auto overflow-visible">
        {/* Cabecera limpia y compacta */}
        <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <button
            type="button"
            onClick={() => setPlannerExpanded(!plannerExpanded)}
            className="flex items-center gap-2 text-left min-w-[140px] flex-1"
          >
            <div className="w-7 h-7 rounded-lg bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center shrink-0">
              <Fuel className="w-4 h-4 text-emerald-400" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-xs font-bold tracking-wide text-emerald-400 uppercase flex items-center gap-1.5">
                <span className="shrink-0">BuTaVi</span>
                <span className="text-[10px] font-semibold normal-case tracking-normal px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 border border-emerald-500/35 shrink-0">
                  v{__APP_VERSION__}
                </span>
                {route && (
                  <span className="text-[11px] font-medium text-slate-300 normal-case truncate">
                    · {route.name} ({formatKm(route.totalDistanceM / 1000)})
                  </span>
                )}
                {!route && singlePointMode && singlePointTarget && (
                  <span className="text-[11px] font-medium text-sky-300 normal-case truncate">
                    · {singlePointTarget.label} (±{searchDistanceKm} km)
                  </span>
                )}
              </div>
              {route && hasOfflineSnapshot ? (
                <div className="text-[10px] text-emerald-300/90 truncate flex items-center gap-1 mt-0.5">
                  <HardDrive className="w-2.5 h-2.5 shrink-0" />
                  <span className="truncate">
                    {showOsrmFallbackWarning
                      ? `OSRM (respaldo) · ${route.name}`
                      : `${restrictions.avoidTolls ? "Sin peajes · " : ""}${
                          route.source === "VALHALLA"
                            ? "Valhalla"
                            : route.source === "GPX"
                            ? "GPX"
                            : "OSRM"
                        } · ${route.name}`}
                  </span>
                </div>
              ) : !hasAnyActiveSession ? (
                <div className="text-[11px] text-slate-400 truncate">
                  {userLocation
                    ? `Buscador Táctico para Viaje · GPS ±${userLocation.accuracy} m`
                    : gpsStatus === "denied"
                    ? "Buscador Táctico para Viaje · Marca A/B o escribe"
                    : "Buscador Táctico para Viaje"}
                </div>
              ) : null}
            </div>
            {plannerExpanded ? (
              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>

          <div className="flex items-center gap-1.5 shrink-0">
            {nearbyMode && (
              <button
                type="button"
                onClick={exitNearbyMode}
                title="Salir"
                className="px-2.5 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-[11px] font-semibold text-white border border-rose-400/50 flex items-center gap-1"
              >
                <X className="w-3 h-3" />
                <span>Salir</span>
              </button>
            )}
            {!route && !nearbyMode && hotelsMode && (
              <button
                type="button"
                onClick={exitHotelsMode}
                title="Salir"
                className="px-2.5 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-[11px] font-semibold text-white border border-rose-400/50 flex items-center gap-1"
              >
                <X className="w-3 h-3" />
                <span>Salir</span>
              </button>
            )}
            {(route || singlePointMode) && (
              <button
                type="button"
                onClick={() => {
                  setSuggestions([]);
                  setActiveInputId(null);
                  void startNewRoute();
                }}
                title="Limpiar búsqueda actual"
                className="px-2.5 py-1.5 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-[11px] font-semibold text-white border border-rose-400/50 flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                <span>Borrar</span>
              </button>
            )}
            <div ref={textScaleMenuRef} className="relative">
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={textScaleMenuOpen}
                aria-label="Ajustar tamaño de texto"
                title={`Tamaño de texto (${TEXT_SCALE_LABELS[textScale]})`}
                onClick={() => {
                  setCategoryMenuOpen(false);
                  setTextScaleMenuOpen((open) => !open);
                }}
                className={`px-2 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 border transition-colors ${
                  textScale !== "normal"
                    ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-200"
                    : "bg-slate-800 hover:bg-slate-700 border-slate-700/80 text-slate-200"
                }`}
              >
                <span>Aa</span>
              </button>

              {textScaleMenuOpen && (
                <div
                  role="dialog"
                  aria-label="Tamaño de texto de la interfaz"
                  className="absolute right-0 top-full mt-1.5 z-50 w-60 max-w-[calc(100vw-1.5rem)] bg-slate-900 border border-slate-700 rounded-xl p-2.5 shadow-2xl space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 px-0.5">
                    <span className="text-[11px] font-semibold text-slate-200">
                      Tamaño de texto
                    </span>
                    <span className="text-[10px] font-mono text-emerald-300">
                      {TEXT_SCALE_FONT_SIZES[textScale]}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => stepTextScale(-1)}
                      disabled={textScale === "normal"}
                      aria-label="Reducir tamaño de texto"
                      className="py-1.5 px-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-slate-100"
                    >
                      A-
                    </button>
                    <button
                      type="button"
                      onClick={() => setTextScale("normal")}
                      aria-label="Tamaño de texto normal"
                      className={`py-1.5 px-2 rounded-lg border text-xs font-bold transition-colors ${
                        textScale === "normal"
                          ? "bg-emerald-500/25 border-emerald-400/70 text-emerald-200"
                          : "border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100"
                      }`}
                    >
                      A
                    </button>
                    <button
                      type="button"
                      onClick={() => stepTextScale(1)}
                      disabled={textScale === "xlarge"}
                      aria-label="Aumentar tamaño de texto"
                      className="py-1.5 px-2 rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-slate-100"
                    >
                      A+
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                    {TEXT_SCALE_ORDER.map((sc) => {
                      const active = textScale === sc;
                      return (
                        <button
                          key={sc}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setTextScale(sc)}
                          className={`py-1.5 px-1.5 rounded-lg border text-center leading-tight transition-colors ${
                            active
                              ? "bg-emerald-500/25 border-emerald-400/70 text-emerald-200 font-semibold"
                              : "bg-slate-950/70 border-slate-800 text-slate-300 hover:bg-slate-800"
                          }`}
                        >
                          <div className="text-[11px]">{TEXT_SCALE_LABELS[sc]}</div>
                          <div className="text-[9px] opacity-80">{TEXT_SCALE_FONT_SIZES[sc]}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
            <input
              ref={gpxInputRef}
              type="file"
              accept=".gpx,application/gpx+xml"
              onChange={handleGpxChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => gpxInputRef.current?.click()}
              title="Importar archivo GPX"
              className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 flex items-center gap-1"
            >
              <FileUp className="w-3.5 h-3.5 text-sky-400" />
              <span>GPX</span>
            </button>
          </div>
        </div>

        {/* Aviso explícito cuando Valhalla falla y entra el respaldo OSRM con restricciones */}
        {showOsrmFallbackWarning && (
          <div className="mx-3 mb-2 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/50 text-[11px] text-amber-200 leading-snug break-words">
            Valhalla no respondió: ruta calculada con OSRM, puede incluir peajes, ferris o autopistas.
          </div>
        )}

        {/* Flujo lineal: 1) Qué buscar + Distancia -> 2) Dónde buscar -> 3) Botón Buscar */}
        {plannerExpanded && (
          <div className="px-3 pb-3 pt-2 border-t border-slate-800/80 space-y-2.5 max-h-[78vh] overflow-y-auto overflow-x-hidden thin-scroll">
            {/* BLOQUE 1 — Qué buscar + Distancia */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 px-0.5">
                1. Qué buscar y distancia
              </div>
              <div className="flex flex-wrap items-stretch gap-1.5">
                <div ref={categoryMenuRef} className="relative flex-1 min-w-[170px]">
                  <button
                    type="button"
                    aria-haspopup="listbox"
                    aria-expanded={categoryMenuOpen}
                    onClick={() => {
                      setTextScaleMenuOpen(false);
                      setCategoryMenuOpen((open) => !open);
                    }}
                    className={`w-full px-2.5 py-2 rounded-xl border text-xs flex items-center justify-between gap-2 text-left transition-colors ${
                      activeCategoryOption
                        ? "bg-slate-800/95 border-emerald-500/50 text-white"
                        : "bg-slate-950 border-slate-700 text-slate-300"
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      {activeCategoryOption ? (
                        <>
                          <span aria-hidden="true" className="text-sm leading-none shrink-0">
                            {activeCategoryOption.icon}
                          </span>
                          <span className="font-semibold truncate">
                            {activeCategoryOption.label}
                          </span>
                        </>
                      ) : (
                        <>
                          <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">Qué buscar en la ruta</span>
                        </>
                      )}
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                        categoryMenuOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {categoryMenuOpen && (
                    <div
                      role="listbox"
                      aria-label="Categorías de búsqueda"
                      className="absolute left-0 right-0 top-full mt-1.5 z-40 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden divide-y divide-slate-800/80 max-h-[45vh] overflow-y-auto thin-scroll"
                    >
                      {SEARCH_CATEGORY_OPTIONS.map((opt) => {
                        const isSelected = selectedCategory === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            role="option"
                            aria-selected={isSelected}
                            onClick={() => {
                              setSelectedCategory(opt.id);
                              setCategoryMenuOpen(false);
                            }}
                            className={`w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left transition-colors ${
                              isSelected
                                ? "bg-slate-800 text-white"
                                : "hover:bg-slate-800/70 text-slate-200"
                            }`}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <span aria-hidden="true" className="text-base leading-none shrink-0">
                                {opt.icon}
                              </span>
                              <div className="min-w-0">
                                <div className="text-xs font-semibold break-words whitespace-normal">
                                  {opt.label}
                                </div>
                                <div className="text-[10px] text-slate-400 break-words whitespace-normal leading-snug">
                                  {opt.description}
                                </div>
                              </div>
                            </div>
                            {isSelected && <Check className="w-4 h-4 text-emerald-400 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>

                <select
                  aria-label="Distancia o radio de búsqueda"
                  value={searchDistanceKm}
                  onChange={(e) =>
                    setSearchDistanceKm(Number(e.target.value) as SearchDistanceKm)
                  }
                  className="min-w-[5.5rem] w-auto shrink-0 bg-slate-950 border border-slate-700 focus:border-sky-400 rounded-xl px-2 py-2 text-xs font-semibold text-sky-200 focus:outline-none"
                >
                  {SEARCH_DISTANCE_OPTIONS.map((km) => (
                    <option key={km} value={km}>
                      {km} km
                    </option>
                  ))}
                </select>
              </div>

              {/* Panel secundario contextual según categoría seleccionada */}
              {selectedCategory === "fuel" && (
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-950/70 border border-emerald-500/30 rounded-xl p-2">
                  <select
                    aria-label="Tipo de combustible"
                    value={vehicle.fuelPreference}
                    onChange={(e) =>
                      setVehicle({ fuelPreference: e.target.value as FuelPreference })
                    }
                    className="flex-1 min-w-[150px] bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-lg px-2 py-1.5 text-[11px] text-emerald-200 focus:outline-none"
                  >
                    {(Object.keys(FUEL_LABELS) as FuelPreference[]).map((k) => (
                      <option key={k} value={k}>
                        {FUEL_LABELS[k]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => setVehicleModalOpen(true)}
                    title="Configurar depósito, consumo y autonomía"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] text-slate-200 shrink-0"
                  >
                    <SlidersHorizontal className="w-3 h-3 text-emerald-400" />
                    <span>{vehicle.tankLiters}L</span>
                  </button>
                </div>
              )}

              {selectedCategory === "hotels" && (
                <div className="space-y-2 bg-slate-950/70 border border-purple-400/30 rounded-xl px-2.5 py-2 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-slate-300">Estrellas mínimas:</span>
                    <div className="flex flex-wrap items-center gap-1">
                      {([0, 3, 4] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setHotelFilters({ minStars: st })}
                          className={`px-2 py-1 rounded-lg border transition-colors ${
                            hotelFilters.minStars === st
                              ? "bg-purple-400 text-slate-950 border-purple-300 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          {st === 0 ? "Todas" : `${st}★+`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="space-y-1 pt-1.5 border-t border-slate-800/80">
                    <span className="block text-[10px] text-slate-400">Colores en mapa:</span>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[10px] text-slate-200">
                      {HOTEL_COLOR_LEGEND.map((item) => (
                        <span
                          key={item.category}
                          title={item.label}
                          className="inline-flex items-center gap-1 break-words"
                        >
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                            style={{ backgroundColor: item.color }}
                          />
                          <span>{item.shortLabel}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {selectedCategory === "attractions" && (
                <div className="bg-slate-950/70 border border-fuchsia-400/30 rounded-xl px-2.5 py-2 text-[11px]">
                  {attractionsLoaded ? (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          setPoiFilters({
                            onlyVisitableNow: !poiFilters.onlyVisitableNow,
                          })
                        }
                        className={`px-2.5 py-1 rounded-lg border transition-colors ${
                          poiFilters.onlyVisitableNow
                            ? "bg-fuchsia-400 text-slate-950 border-fuchsia-300 font-semibold"
                            : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                        }`}
                      >
                        Solo visitables ahora
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setPoiFilters({
                            onlyFree: !poiFilters.onlyFree,
                          })
                        }
                        className={`px-2.5 py-1 rounded-lg border transition-colors ${
                          poiFilters.onlyFree
                            ? "bg-emerald-400 text-slate-950 border-emerald-300 font-semibold"
                            : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                        }`}
                      >
                        Solo gratis
                      </button>
                    </div>
                  ) : (
                    <span className="text-slate-400">
                      Museos, castillos, miradores, ruinas y monumentos.
                    </span>
                  )}
                </div>
              )}

              {selectedCategory === "food" && (
                <div className="bg-slate-950/70 border border-orange-400/30 rounded-xl px-2.5 py-1.5 text-[11px] text-slate-300">
                  Restaurantes, comida rápida, cafeterías y panaderías.
                </div>
              )}

              {selectedCategory === "stops" && (
                <div className="bg-slate-950/70 border border-sky-400/30 rounded-xl px-2.5 py-1.5 text-[11px] text-slate-300">
                  Áreas de servicio, descanso y picnic.
                </div>
              )}
            </div>

            {/* BLOQUE 2 — Dónde buscar (Salida, Llegada y Preferencias de ruta) */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 px-0.5">
                2. Dónde buscar
              </div>
              <div className="space-y-1.5">
                {waypoints.map((wp, idx) => {
                  const isOrigin = idx === 0;
                  const isDest = idx === waypoints.length - 1;
                  const placeholder = isOrigin
                    ? "Salida (ciudad, dirección o GPS)"
                    : isDest
                    ? "Llegada (igual a salida = buscar en ese punto)"
                    : `Parada intermedia ${idx}`;

                  return (
                    <div key={wp.id} className="relative flex flex-wrap items-center gap-1.5">
                      <MapPin
                        className={`w-4 h-4 shrink-0 ${
                          isOrigin
                            ? "text-emerald-400"
                            : isDest
                            ? "text-rose-400"
                            : "text-sky-400"
                        }`}
                      />
                      <div className="relative flex-1 min-w-[150px]">
                        <input
                          type="text"
                          value={wp.label}
                          placeholder={placeholder}
                          onFocus={() => setActiveInputId(wp.id)}
                          onChange={(e) =>
                            updateWaypoint(wp.id, {
                              label: e.target.value,
                              lat: null,
                              lng: null,
                            })
                          }
                          className="w-full bg-slate-800/90 border border-slate-700 focus:border-emerald-500 rounded-xl pl-2.5 pr-8 py-2 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                        />
                        {wp.label.length > 0 && (
                          <button
                            type="button"
                            onClick={() => {
                              updateWaypoint(wp.id, { label: "", lat: null, lng: null });
                              setActiveInputId(wp.id);
                              setSuggestions([]);
                            }}
                            aria-label="Limpiar campo"
                            title="Limpiar campo"
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-slate-400 hover:text-white hover:bg-slate-700"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                        {isOrigin && (
                          <>
                            <button
                              type="button"
                              onClick={handleUseGps}
                              disabled={gpsLoading}
                              title="Usar mi ubicación GPS actual"
                              className="px-2 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-400 text-xs font-medium flex items-center gap-1 shrink-0"
                            >
                              <Crosshair
                                className={`w-3.5 h-3.5 ${gpsLoading ? "animate-spin" : ""}`}
                              />
                              <span>GPS</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setSuggestions([]);
                                setActiveInputId(null);
                                setMapPickMode(mapPickMode === "origin" ? null : "origin");
                              }}
                              title="Marcar Salida (A) en el mapa"
                              className={`px-2 py-2 rounded-xl border text-xs font-medium flex items-center gap-1 shrink-0 transition-colors ${
                                mapPickMode === "origin"
                                  ? "bg-emerald-500 text-slate-950 border-emerald-300 font-semibold"
                                  : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-emerald-300"
                              }`}
                            >
                              <span>📍</span>
                              <span>Mapa</span>
                            </button>
                          </>
                        )}
                        {isDest && (
                          <>
                            {originHasCoords && (
                              <button
                                type="button"
                                onClick={handleMatchOriginAsDestination}
                                title="Fijar igual a Salida para buscar solo en ese punto"
                                className="px-2 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sky-300 text-[11px] font-medium shrink-0"
                              >
                                = Salida
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setSuggestions([]);
                                setActiveInputId(null);
                                setMapPickMode(
                                  mapPickMode === "destination" ? null : "destination"
                                );
                              }}
                              title="Marcar Llegada (B) en el mapa"
                              className={`px-2 py-2 rounded-xl border text-xs font-medium flex items-center gap-1 shrink-0 transition-colors ${
                                mapPickMode === "destination"
                                  ? "bg-rose-500 text-white border-rose-300 font-semibold"
                                  : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-rose-300"
                              }`}
                            >
                              <span>📍</span>
                              <span>Mapa</span>
                            </button>
                          </>
                        )}
                        {!isOrigin && !isDest && (
                          <button
                            type="button"
                            onClick={() => removeWaypoint(wp.id)}
                            className="p-2 rounded-xl bg-slate-800 text-slate-400 hover:text-rose-400 shrink-0"
                            title="Eliminar parada intermedia"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {gpsError && (
                <p className="text-[11px] text-amber-300 bg-amber-950/50 border border-amber-800/60 rounded-lg px-2.5 py-1.5">
                  {gpsError}
                </p>
              )}

              {/* Autocompletado Photon */}
              {activeInputId && suggestions.length > 0 && (
                <ul className="bg-slate-950 border border-slate-700 rounded-xl divide-y divide-slate-800 max-h-44 overflow-y-auto thin-scroll">
                  {suggestions.map((s, i) => (
                    <li key={`${s.lat}-${s.lng}-${i}`}>
                      <button
                        type="button"
                        onClick={() => handleSelectSuggestion(s)}
                        className="w-full text-left px-3 py-2 hover:bg-slate-800/80 transition-colors"
                      >
                        <div className="text-xs font-medium text-slate-100 truncate">
                          {s.label}
                        </div>
                        {s.sublabel && (
                          <div className="text-[11px] text-slate-400 truncate">
                            {s.sublabel}
                          </div>
                        )}
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {/* Herramientas compactas de puntos */}
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={addIntermediateWaypoint}
                  className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
                  title="Añadir punto intermedio"
                >
                  <Plus className="w-3 h-3 text-sky-400" />
                  <span>Punto intermedio</span>
                </button>
                <button
                  type="button"
                  onClick={reverseWaypoints}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"
                  title="Invertir sentido"
                >
                  <ArrowUpDown className="w-3.5 h-3.5" />
                </button>
                {savedRoutes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSaved(!showSaved)}
                    className="px-2 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 flex items-center gap-1"
                    title="Rutas guardadas offline"
                  >
                    <History className="w-3 h-3 text-amber-400" />
                    <span>Guardadas ({savedRoutes.length})</span>
                  </button>
                )}
              </div>

              {/* Aviso de punto único o Preferencias de ruta */}
              {singlePointCheck.isSinglePoint ? (
                <div className="bg-sky-500/10 border border-sky-400/40 rounded-xl px-2.5 py-2 text-[11px] text-sky-200">
                  📍 Búsqueda alrededor de este punto (radio <strong>{searchDistanceKm} km</strong>).
                  No se calculará ruta.
                </div>
              ) : (
                <div className="bg-slate-950/60 border border-slate-800 rounded-xl overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setRoutePrefsOpen((open) => !open)}
                    className="w-full px-2.5 py-2 flex items-center justify-between text-[11px] text-slate-200 hover:bg-slate-900/70"
                  >
                    <span className="font-medium flex items-center gap-1.5">
                      <span>Preferencias de ruta</span>
                      {activePrefsCount > 0 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 text-[10px] font-semibold">
                          {activePrefsCount} activa{activePrefsCount > 1 ? "s" : ""}
                        </span>
                      )}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 text-slate-400 transition-transform ${
                        routePrefsOpen ? "rotate-180" : ""
                      }`}
                    />
                  </button>

                  {routePrefsOpen && (
                    <div className="px-2.5 pb-2.5 pt-1 border-t border-slate-800/80 space-y-2 text-[11px]">
                      <div className="space-y-1">
                        <div className="text-[10px] text-slate-400 font-medium">Modo</div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => setRestrictions({ optimizeMode: "fastest" })}
                            className={`px-2.5 py-1 rounded-lg border transition-colors ${
                              restrictions.optimizeMode === "fastest"
                                ? "bg-emerald-500/25 border-emerald-400/70 text-emerald-200 font-semibold"
                                : "bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white"
                            }`}
                          >
                            Más rápida
                          </button>
                          <button
                            type="button"
                            onClick={() => setRestrictions({ optimizeMode: "shortest" })}
                            className={`px-2.5 py-1 rounded-lg border transition-colors ${
                              restrictions.optimizeMode === "shortest"
                                ? "bg-violet-500/25 border-violet-400/70 text-violet-200 font-semibold"
                                : "bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white"
                            }`}
                          >
                            Más corta
                          </button>
                          <button
                            type="button"
                            disabled
                            title="No disponible con el motor actual (Valhalla / OSRM público)"
                            className="px-2.5 py-1 rounded-lg border border-slate-800 bg-slate-900/80 text-slate-500 cursor-not-allowed"
                          >
                            Ecológica
                          </button>
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Ecológica: no disponible con el motor actual (Valhalla + OSRM público).
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="text-[10px] text-slate-400 font-medium">
                          Evitar (Valhalla)
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setRestrictions({ avoidTolls: !restrictions.avoidTolls })
                            }
                            className={`px-2.5 py-1 rounded-lg border transition-colors ${
                              restrictions.avoidTolls
                                ? "bg-emerald-500/20 border-emerald-400/70 text-emerald-200 font-semibold"
                                : "bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white"
                            }`}
                          >
                            🚫 Sin peaje
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setRestrictions({ avoidFerries: !restrictions.avoidFerries })
                            }
                            className={`px-2.5 py-1 rounded-lg border transition-colors ${
                              restrictions.avoidFerries
                                ? "bg-sky-500/20 border-sky-400/70 text-sky-200 font-semibold"
                                : "bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white"
                            }`}
                          >
                            ⛴️ Sin ferry
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setRestrictions({ avoidHighways: !restrictions.avoidHighways })
                            }
                            className={`px-2.5 py-1 rounded-lg border transition-colors ${
                              restrictions.avoidHighways
                                ? "bg-amber-500/20 border-amber-400/70 text-amber-200 font-semibold"
                                : "bg-slate-800/80 border-slate-700 text-slate-300 hover:text-white"
                            }`}
                          >
                            🛣️ Sin autopistas
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* BLOQUE 3 — Botón final Buscar (único disparador de red) */}
            {hasPendingChanges && activeCategoryOption && (
              <div className="text-[10px] text-amber-300 px-0.5 break-words">
                Parámetros modificados — pulsa Buscar para aplicar.
              </div>
            )}
            <div className="flex flex-wrap items-stretch gap-1.5 pt-0.5">
              <button
                type="button"
                disabled={isSearching || !activeCategoryOption}
                onClick={() => void executeUnifiedSearch(false)}
                className={`flex-1 min-w-[170px] py-2.5 px-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-1.5 text-center whitespace-normal break-words leading-snug shadow-sm transition-colors disabled:bg-slate-800 disabled:text-slate-500 ${
                  hasPendingChanges
                    ? "bg-amber-400 hover:bg-amber-300 text-slate-950 ring-2 ring-amber-300/60"
                    : "bg-emerald-500 hover:bg-emerald-400 text-slate-950"
                }`}
              >
                {isSearching ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                ) : (
                  <Search className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>
                  {activeCategoryOption
                    ? hasPendingChanges
                      ? `${activeCategoryOption.searchActionLabel} (${searchDistanceKm} km)`
                      : activeCategoryOption.searchActionLabel
                    : "Elige qué buscar arriba"}
                </span>
              </button>
              {activeCategoryOption && selectedCategoryHasResults && !hasPendingChanges && (
                <button
                  type="button"
                  disabled={isSearching}
                  onClick={() => void executeUnifiedSearch(true)}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-medium flex items-center justify-center gap-1 disabled:opacity-60 shrink-0"
                  title="Forzar consulta actualizada"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSearching ? "animate-spin" : ""}`} />
                  <span>Actualizar</span>
                </button>
              )}
            </div>

            {/* Ejemplos rápidos (solo rellenan Salida y Llegada, sin disparar red) */}
            {!hasAnyActiveSession && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5 text-[11px]">
                <span className="text-slate-400">Rellenar ejemplo:</span>
                <button
                  type="button"
                  onClick={() => void loadExampleRoute("burdeos_madrid")}
                  className="px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-sky-300 border border-slate-700"
                >
                  Burdeos → Irún → Madrid
                </button>
                <button
                  type="button"
                  onClick={() => void loadExampleRoute("madrid_lisboa")}
                  className="px-2 py-1 rounded-lg bg-slate-800/80 hover:bg-slate-700 text-sky-300 border border-slate-700"
                >
                  Madrid → Lisboa
                </button>
              </div>
            )}

            {showSaved && savedRoutes.length > 0 && (
              <div className="bg-slate-950/90 border border-slate-800 rounded-xl p-2 space-y-1 max-h-36 overflow-y-auto thin-scroll">
                <div className="text-[11px] font-medium text-slate-400 px-1">
                  Rutas guardadas (disponibles offline)
                </div>
                {savedRoutes.map((rec) => (
                  <div
                    key={rec.id}
                    className="flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg hover:bg-slate-800/80"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setShowSaved(false);
                        void openSavedRoute(rec);
                      }}
                      className="flex items-center gap-1.5 text-left min-w-0 flex-1 text-xs text-slate-200"
                    >
                      <Navigation className="w-3 h-3 text-emerald-400 shrink-0" />
                      <span className="truncate">{rec.name}</span>
                      <span className="text-[10px] text-slate-400 shrink-0">
                        ({formatKm(rec.computedRoute.totalDistanceM / 1000)})
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void deleteSavedRoute(rec.id)}
                      className="p-1 text-slate-500 hover:text-rose-400"
                      aria-label="Eliminar ruta guardada"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </header>
  );
}
