import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Database,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Share2,
  SlidersHorizontal,
  Trash2,
  WifiOff,
  X,
} from "lucide-react";
import { useNaftaStore } from "../../app/store";
import { searchLocations } from "../../services/geocoding/photonClient";
import type { GeocodeResultItem } from "../../services/storage/db";
import { FUEL_LABELS, type FuelPreference } from "../../types/fuel";
import type { HotelColorCategory, HotelRadiusKm } from "../../types/hotel";
import type { PoiCategory, RoutePoiPlace } from "../../types/poi";
import type { RouteStationResult, SortMode } from "../../types/route";
import {
  buildSearchParamsSignature,
  SEARCH_CATEGORY_OPTIONS,
  SEARCH_DISTANCE_OPTIONS,
  type SearchCategoryId,
  type SearchCategoryOption,
  type SearchDistanceKm,
} from "../../types/search";
import { formatDurationMin, formatEur, formatKm, formatKmFromMe, formatPricePerLiter } from "../../utils/formatters";
import { buildRoadbookText, copyToClipboard } from "../../utils/gpsFormatters";
import {
  filterAndSortHotels,
  getHotelColorCategory,
  getHotelTypeLabel,
  getHotelVisualStyle,
  HOTEL_COLOR_LEGEND,
} from "../../utils/hotelHelpers";
import { filterRoutePois } from "../../utils/userDistance";
import { HotelCard } from "./HotelCard";
import { PoiCard } from "./PoiCard";
import { StationCard } from "./StationCard";

const FOOD_SUBTYPE_TABS: Array<{ id: "all" | PoiCategory; label: string }> = [
  { id: "all", label: "Todos" },
  { id: "fast_food", label: "🍔 Comida rápida" },
  { id: "restaurant", label: "🍽️ Restaurantes" },
  { id: "cafe_bakery", label: "🥐 Café / Panadería" },
];

const SORT_TABS: Array<{ id: SortMode; label: string }> = [
  { id: "route", label: "En ruta" },
  { id: "price", label: "Más barata" },
  { id: "savings", label: "Mayor ahorro" },
  { id: "detour", label: "Menor desvío" },
  { id: "roadbook", label: "Hoja de ruta" },
];

export function RouteTimelineSheet() {
  const route = useNaftaStore((s) => s.route);
  const waypoints = useNaftaStore((s) => s.waypoints);
  const restrictions = useNaftaStore((s) => s.restrictions);
  const lastSearchSignature = useNaftaStore((s) => s.lastSearchSignature);
  const vehicle = useNaftaStore((s) => s.vehicle);
  const windows = useNaftaStore((s) => s.windows);
  const results = useNaftaStore((s) => s.results);
  const fuelHasLoaded = useNaftaStore((s) => s.fuelHasLoaded);
  const fuelLoading = useNaftaStore((s) => s.fuelLoading);
  const fuelError = useNaftaStore((s) => s.fuelError);
  const plannedStopUids = useNaftaStore((s) => s.plannedStopUids);
  const plannedPoiIds = useNaftaStore((s) => s.plannedPoiIds);
  const filters = useNaftaStore((s) => s.filters);
  const sortMode = useNaftaStore((s) => s.sortMode);
  const selectedUid = useNaftaStore((s) => s.selectedUid);
  const selectionSource = useNaftaStore((s) => s.selectionSource);
  const selectionSeq = useNaftaStore((s) => s.selectionSeq);
  const sheetMode = useNaftaStore((s) => s.sheetMode);
  const syncStats = useNaftaStore((s) => s.syncStats);
  const userLocation = useNaftaStore((s) => s.userLocation);
  const nearbyMode = useNaftaStore((s) => s.nearbyMode);
  const nearbyRadiusKm = useNaftaStore((s) => s.nearbyRadiusKm);
  const singlePointMode = useNaftaStore((s) => s.singlePointMode);
  const singlePointTarget = useNaftaStore((s) => s.singlePointTarget);
  const searchDistanceKm = useNaftaStore((s) => s.searchDistanceKm);
  const hotelsMode = useNaftaStore((s) => s.hotelsMode);
  const hotelSearchMode = useNaftaStore((s) => s.hotelSearchMode);
  const hotelTarget = useNaftaStore((s) => s.hotelTarget);
  const hotelRadiusKm = useNaftaStore((s) => s.hotelRadiusKm);
  const hotels = useNaftaStore((s) => s.hotels);
  const hotelsLoading = useNaftaStore((s) => s.hotelsLoading);
  const hotelsError = useNaftaStore((s) => s.hotelsError);
  const hotelsPartialWarning = useNaftaStore((s) => s.hotelsPartialWarning);
  const hotelsFromCache = useNaftaStore((s) => s.hotelsFromCache);
  const hotelsOfflineCache = useNaftaStore((s) => s.hotelsOfflineCache);
  const hotelsHasLoaded = useNaftaStore((s) => s.hotelsHasLoaded);
  const hotelFilters = useNaftaStore((s) => s.hotelFilters);
  const showHotelsLayer = useNaftaStore((s) => s.showHotelsLayer);
  const selectedHotelId = useNaftaStore((s) => s.selectedHotelId);
  const routePois = useNaftaStore((s) => s.routePois);
  const loadedPoiCategories = useNaftaStore((s) => s.loadedPoiCategories);
  const poisLoading = useNaftaStore((s) => s.poisLoading);
  const poisError = useNaftaStore((s) => s.poisError);
  const poisPartialWarning = useNaftaStore((s) => s.poisPartialWarning);
  const poisFromCache = useNaftaStore((s) => s.poisFromCache);
  const poisOfflineCache = useNaftaStore((s) => s.poisOfflineCache);
  const poiFilters = useNaftaStore((s) => s.poiFilters);
  const showPoiLayer = useNaftaStore((s) => s.showPoiLayer);
  const selectedPoiId = useNaftaStore((s) => s.selectedPoiId);

  const setFilters = useNaftaStore((s) => s.setFilters);
  const setSortMode = useNaftaStore((s) => s.setSortMode);
  const setSelectedUid = useNaftaStore((s) => s.setSelectedUid);
  const setSelectedPoiId = useNaftaStore((s) => s.setSelectedPoiId);
  const setPoiFilters = useNaftaStore((s) => s.setPoiFilters);
  const togglePoiLayer = useNaftaStore((s) => s.togglePoiLayer);
  const setHotelSearchSelection = useNaftaStore((s) => s.setHotelSearchSelection);
  const searchHotelsAtPlace = useNaftaStore((s) => s.searchHotelsAtPlace);
  const searchHotelsNearby = useNaftaStore((s) => s.searchHotelsNearby);
  const searchHotelsAlongRoute = useNaftaStore((s) => s.searchHotelsAlongRoute);
  const setHotelRadiusKm = useNaftaStore((s) => s.setHotelRadiusKm);
  const toggleHotelsLayer = useNaftaStore((s) => s.toggleHotelsLayer);
  const setHotelFilters = useNaftaStore((s) => s.setHotelFilters);
  const resetHotelFilters = useNaftaStore((s) => s.resetHotelFilters);
  const setSelectedHotelId = useNaftaStore((s) => s.setSelectedHotelId);
  const setSheetMode = useNaftaStore((s) => s.setSheetMode);
  const setPlannerExpanded = useNaftaStore((s) => s.setPlannerExpanded);
  const clearPlannedStops = useNaftaStore((s) => s.clearPlannedStops);
  const searchNearbyStations = useNaftaStore((s) => s.searchNearbyStations);
  const setVehicle = useNaftaStore((s) => s.setVehicle);
  const setVehicleModalOpen = useNaftaStore((s) => s.setVehicleModalOpen);
  const setSelectedCategory = useNaftaStore((s) => s.setSelectedCategory);
  const setSearchDistanceKm = useNaftaStore((s) => s.setSearchDistanceKm);
  const executeUnifiedSearch = useNaftaStore((s) => s.executeUnifiedSearch);

  const [roadbookCopied, setRoadbookCopied] = useState(false);
  const [hotelPlaceInput, setHotelPlaceInput] = useState("");
  const [hotelPlaceSuggestions, setHotelPlaceSuggestions] = useState<GeocodeResultItem[]>([]);
  const [categoryMenuOpen, setCategoryMenuOpen] = useState(false);
  const categoryMenuRef = useRef<HTMLDivElement | null>(null);
  const lastFuelSortRef = useRef<SortMode>("route");
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const poiRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const hotelRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  const scrollToStationCard = (uid: string) => {
    const el = cardRefs.current.get(uid);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const scrollToPoiCard = (id: string) => {
    const el = poiRefs.current.get(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const scrollToHotelCard = (id: string) => {
    const el = hotelRefs.current.get(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  useEffect(() => {
    const q = hotelPlaceInput.trim();
    if (q.length < 2 || (hotelTarget && hotelTarget.label === q)) {
      setHotelPlaceSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      const items = await searchLocations(q);
      setHotelPlaceSuggestions(items);
    }, 280);
    return () => clearTimeout(timer);
  }, [hotelPlaceInput, hotelTarget]);

  useEffect(() => {
    if (selectionSource !== "map" || sheetMode === "collapsed") return;
    if (selectedHotelId && sortMode === "hotels") {
      const timer = setTimeout(() => {
        scrollToHotelCard(selectedHotelId);
      }, 180);
      return () => clearTimeout(timer);
    }
    if (selectedPoiId && sortMode === "pois") {
      const timer = setTimeout(() => {
        scrollToPoiCard(selectedPoiId);
      }, 180);
      return () => clearTimeout(timer);
    }
    if (selectedUid) {
      const timer = setTimeout(() => {
        scrollToStationCard(selectedUid);
      }, 180);
      return () => clearTimeout(timer);
    }
  }, [selectedUid, selectedPoiId, selectedHotelId, selectionSeq, selectionSource, sheetMode, sortMode]);

  const plannedStops = useMemo(() => {
    if (plannedStopUids.length === 0) return [];
    const uidSet = new Set(plannedStopUids);
    return results
      .filter((r) => uidSet.has(r.station.uid))
      .sort((a, b) => a.kmFromOrigin - b.kmFromOrigin);
  }, [results, plannedStopUids]);

  const plannedPois = useMemo(() => {
    if (plannedPoiIds.length === 0) return [];
    const idSet = new Set(plannedPoiIds);
    return routePois
      .filter((p) => idSet.has(p.id))
      .sort((a, b) => a.kmFromOrigin - b.kmFromOrigin);
  }, [routePois, plannedPoiIds]);

  const combinedRoadbook = useMemo(() => {
    type RoadbookEntry =
      | { kind: "station"; key: string; km: number; station: RouteStationResult }
      | { kind: "poi"; key: string; km: number; poi: RoutePoiPlace };
    const items: RoadbookEntry[] = [
      ...plannedStops.map((s) => ({
        kind: "station" as const,
        key: `st:${s.station.uid}`,
        km: s.kmFromOrigin,
        station: s,
      })),
      ...plannedPois.map((p) => ({
        kind: "poi" as const,
        key: `poi:${p.id}`,
        km: p.kmFromOrigin,
        poi: p,
      })),
    ];
    items.sort((a, b) => a.km - b.km);
    return items;
  }, [plannedStops, plannedPois]);

  useEffect(() => {
    if (sortMode !== "none" && sortMode !== "pois" && sortMode !== "hotels") {
      lastFuelSortRef.current = sortMode;
    }
  }, [sortMode]);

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

  const fuelSortTabs = useMemo(() => {
    if (nearbyMode) {
      return [
        { id: "distance" as SortMode, label: "Más cercana" },
        { id: "price" as SortMode, label: "Más barata" },
        { id: "savings" as SortMode, label: "Mayor ahorro" },
        { id: "roadbook" as SortMode, label: "Hoja de ruta" },
      ];
    }
    return SORT_TABS.flatMap((t) => {
      if (t.id === "route" && userLocation) {
        return [t, { id: "distance" as SortMode, label: "Más cercana" }];
      }
      return [t];
    });
  }, [nearbyMode, userLocation]);

  const filteredHotels = useMemo(
    () => filterAndSortHotels(hotels, hotelFilters),
    [hotels, hotelFilters]
  );

  const hotelCategoryCounts = useMemo(() => {
    const counts: Record<HotelColorCategory, number> = {
      stars_5: 0,
      stars_4: 0,
      stars_3: 0,
      stars_2: 0,
      stars_1: 0,
      hotel_unrated: 0,
      hostel_motel: 0,
      guest_apartment: 0,
    };
    for (const h of hotels) {
      counts[getHotelColorCategory(h)] += 1;
    }
    return counts;
  }, [hotels]);

  const topHotelBrands = useMemo(() => {
    const counts = new Map<string, number>();
    for (const h of hotels) {
      if (!h.brand) continue;
      counts.set(h.brand, (counts.get(h.brand) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([brand, count]) => ({ brand, count }));
  }, [hotels]);

  const filteredPois = useMemo(
    () => filterRoutePois(routePois, poiFilters, route),
    [routePois, poiFilters, route]
  );

  // Declarar antes de cualquier retorno condicional para respetar las Reglas de los Hooks
  const visibleFoodPois = useMemo(
    () =>
      filteredPois.filter(
        (p) =>
          p.category === "fast_food" ||
          p.category === "restaurant" ||
          p.category === "cafe_bakery"
      ),
    [filteredPois]
  );

  const visibleStopPois = useMemo(
    () => filteredPois.filter((p) => p.category === "rest_area"),
    [filteredPois]
  );

  const visibleAttractionPois = useMemo(
    () => filteredPois.filter((p) => p.category === "attraction"),
    [filteredPois]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<"all" | PoiCategory, number> = {
      all: routePois.length,
      fast_food: 0,
      restaurant: 0,
      cafe_bakery: 0,
      rest_area: 0,
      attraction: 0,
    };
    for (const p of routePois) {
      counts[p.category] += 1;
    }
    return counts;
  }, [routePois]);

  const topBrands = useMemo(() => {
    const counts = new Map<string, number>();
    for (const place of routePois) {
      if (!place.brand) continue;
      if (
        place.category !== "fast_food" &&
        place.category !== "restaurant" &&
        place.category !== "cafe_bakery"
      ) {
        continue;
      }
      if (
        poiFilters.category !== "all" &&
        poiFilters.category !== "attraction" &&
        poiFilters.category !== "rest_area" &&
        place.category !== poiFilters.category
      ) {
        continue;
      }
      counts.set(place.brand, (counts.get(place.brand) ?? 0) + 1);
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 8)
      .map(([brand, count]) => ({ brand, count }));
  }, [routePois, poiFilters.category]);

  const sortedResults = useMemo(() => {
    if (sortMode === "roadbook") return plannedStops;
    const copy = [...results];
    switch (sortMode) {
      case "distance":
        copy.sort((a, b) => {
          const da = a.kmFromMe ?? Number.POSITIVE_INFINITY;
          const db = b.kmFromMe ?? Number.POSITIVE_INFINITY;
          return da !== db ? da - db : a.unitPriceEur - b.unitPriceEur;
        });
        break;
      case "price":
        copy.sort((a, b) => a.unitPriceEur - b.unitPriceEur);
        break;
      case "savings":
        copy.sort((a, b) => b.netSavingsEur - a.netSavingsEur);
        break;
      case "detour":
        copy.sort((a, b) => a.detourKm - b.detourKm);
        break;
      case "route":
      default:
        copy.sort((a, b) => a.kmFromOrigin - b.kmFromOrigin);
        break;
    }
    return copy;
  }, [results, plannedStops, sortMode]);

  const bestStation = useMemo(() => {
    if (results.length === 0) return null;
    if (nearbyMode) {
      return results.reduce((best, cur) =>
        cur.unitPriceEur < best.unitPriceEur ? cur : best
      );
    }
    return results.reduce((best, cur) =>
      cur.netSavingsEur > best.netSavingsEur ? cur : best
    );
  }, [results, nearbyMode]);

  const selectedStation = useMemo(() => {
    if (!selectedUid) return null;
    return results.find((r) => r.station.uid === selectedUid) ?? null;
  }, [results, selectedUid]);

  const selectedPoi = useMemo(() => {
    if (!selectedPoiId) return null;
    return routePois.find((p) => p.id === selectedPoiId) ?? null;
  }, [routePois, selectedPoiId]);

  const selectedHotel = useMemo(() => {
    if (!selectedHotelId) return null;
    return hotels.find((h) => h.id === selectedHotelId) ?? null;
  }, [hotels, selectedHotelId]);

  if (!route && !singlePointMode && !nearbyMode && !hotelsMode) return null;

  const tripName = route
    ? route.name
    : singlePointMode && singlePointTarget
    ? `${singlePointTarget.label} (radio ${searchDistanceKm} km)`
    : nearbyMode
    ? `Cerca de mí (${nearbyRadiusKm} km)`
    : hotelTarget
    ? `Hoteles · ${hotelTarget.label}`
    : "Buscador de Hoteles";
  const totalRouteKm = route ? route.totalDistanceM / 1000 : singlePointMode ? searchDistanceKm : nearbyRadiusKm;
  const heightClass =
    sheetMode === "collapsed"
      ? "min-h-24 h-auto max-h-[28vh]"
      : sheetMode === "half"
      ? selectedStation || selectedPoi || selectedHotel
        ? "h-[54vh]"
        : "h-[46vh]"
      : "h-[84vh]";

  const cycleSheet = () => {
    if (sheetMode === "collapsed") setSheetMode("half");
    else if (sheetMode === "half") setSheetMode("expanded");
    else setSheetMode("collapsed");
  };

  const handleShareRoadbook = async () => {
    const text = buildRoadbookText(tripName, totalRouteKm, plannedStops, plannedPois);
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: `Hoja de ruta: ${tripName}`, text });
        return;
      } catch {
        // Fallback a portapapeles
      }
    }
    const ok = await copyToClipboard(text);
    if (ok) {
      setRoadbookCopied(true);
      setTimeout(() => setRoadbookCopied(false), 2000);
    }
  };

  const activeCategory: SearchCategoryId | null =
    sortMode === "none"
      ? null
      : sortMode === "hotels"
      ? "hotels"
      : sortMode === "pois" && poiFilters.category === "attraction"
      ? "attractions"
      : sortMode === "pois" && poiFilters.category === "rest_area"
      ? "stops"
      : sortMode === "pois"
      ? "food"
      : "fuel";

  const foodCount =
    categoryCounts.fast_food + categoryCounts.restaurant + categoryCounts.cafe_bakery;
  const stopsCount = categoryCounts.rest_area;
  const foodLoaded = loadedPoiCategories.includes("comida");
  const stopsLoaded = loadedPoiCategories.includes("paradas");
  const attractionsLoaded = loadedPoiCategories.includes("atracciones");

  const availableCategoryOptions: readonly SearchCategoryOption[] =
    !route && !nearbyMode && hotelsMode
      ? SEARCH_CATEGORY_OPTIONS.filter((opt) => opt.id === "hotels")
      : nearbyMode
      ? SEARCH_CATEGORY_OPTIONS.filter((opt) => opt.id === "fuel" || opt.id === "hotels")
      : SEARCH_CATEGORY_OPTIONS;

  const activeCategoryOption =
    activeCategory !== null
      ? availableCategoryOptions.find((opt) => opt.id === activeCategory) ?? null
      : null;

  const getCategoryCount = (id: SearchCategoryId): number | null => {
    switch (id) {
      case "fuel":
        return fuelHasLoaded || nearbyMode ? results.length : null;
      case "hotels":
        return hotelsHasLoaded || hotels.length > 0 ? hotels.length : null;
      case "attractions":
        return attractionsLoaded
          ? activeCategory === "attractions"
            ? visibleAttractionPois.length
            : categoryCounts.attraction
          : null;
      case "food":
        return foodLoaded ? foodCount : null;
      case "stops":
        return stopsLoaded ? stopsCount : null;
    }
  };

  const handleSelectCategory = (id: SearchCategoryId) => {
    setCategoryMenuOpen(false);
    setSelectedCategory(id);
    if (id === "hotels" && route && !singlePointMode && hotels.length === 0 && !hotelsHasLoaded) {
      setHotelSearchSelection("route");
    }
  };

  const activeCategoryCount =
    activeCategory !== null ? getCategoryCount(activeCategory) : null;

  const activeCategoryAccent =
    activeCategory === "fuel"
      ? "bg-emerald-500/20 border-emerald-400/60 text-emerald-100"
      : activeCategory === "hotels"
      ? "bg-purple-500/20 border-purple-400/60 text-purple-100"
      : activeCategory === "attractions"
      ? "bg-fuchsia-500/20 border-fuchsia-400/60 text-fuchsia-100"
      : activeCategory === "food"
      ? "bg-orange-500/20 border-orange-400/60 text-orange-100"
      : activeCategory === "stops"
      ? "bg-sky-500/20 border-sky-400/60 text-sky-100"
      : "bg-slate-900 border-slate-700 text-slate-100";

  const hotelSearchButtonLabel =
    hotelSearchMode === "route"
      ? "Buscar hoteles"
      : hotelSearchMode === "nearby"
      ? "Buscar hoteles cercanos"
      : hotelTarget
      ? `Buscar en ${hotelTarget.label}`
      : "Buscar hoteles";

  const totalPlanned = combinedRoadbook.length;

  const showOsrmFallbackWarning = Boolean(
    route &&
      route.provider === "osrm-fallback" &&
      route.restrictionsHonored === false
  );

  const currentSearchSignature = buildSearchParamsSignature({
    category: activeCategory,
    searchDistanceKm,
    fuelPreference: vehicle.fuelPreference,
    waypoints,
    restrictions,
  });

  const hasPendingChanges = Boolean(
    lastSearchSignature &&
      activeCategory &&
      currentSearchSignature !== lastSearchSignature
  );

  return (
    <section
      className={`fixed bottom-0 inset-x-0 z-20 transition-all duration-300 ${heightClass}`}
    >
      <div className="max-w-xl mx-auto h-full bg-slate-950/95 backdrop-blur-md border-t border-x border-slate-800 rounded-t-2xl shadow-2xl flex flex-col">
        {/* Tirador y barra resumen */}
        <div
          onClick={cycleSheet}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => e.key === "Enter" && cycleSheet()}
          className="px-3 pt-2 pb-2 cursor-pointer border-b border-slate-800/80 shrink-0"
        >
          <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto mb-2" />
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white flex items-center gap-1.5 flex-wrap">
                {!route && !nearbyMode && hotelsMode ? (
                  <span>
                    {hotels.length} hoteles{hotelTarget ? ` en ${hotelTarget.label}` : ""}
                  </span>
                ) : nearbyMode ? (
                  <span>{results.length} estaciones cerca de ti</span>
                ) : singlePointMode && singlePointTarget ? (
                  <>
                    <span className="truncate">{singlePointTarget.label}</span>
                    <span className="text-sky-300 font-normal">
                      · Radio {searchDistanceKm} km
                    </span>
                  </>
                ) : activeCategory === "fuel" && fuelHasLoaded && results.length > 0 ? (
                  <>
                    <span>{results.length} estaciones en ruta</span>
                    <span className="text-slate-400 font-normal">
                      · {formatKm(totalRouteKm)} ·{" "}
                      {formatDurationMin((route?.totalDurationS ?? 0) / 60)}
                    </span>
                  </>
                ) : (
                  <>
                    <span className="truncate">{tripName}</span>
                    <span className="text-slate-400 font-normal">
                      · {formatKm(totalRouteKm)} ·{" "}
                      {formatDurationMin((route?.totalDurationS ?? 0) / 60)}
                    </span>
                  </>
                )}
                {syncStats?.offlineFallback && (
                  <span className="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">
                    <WifiOff className="w-3 h-3" /> Offline
                  </span>
                )}
              </div>
              {activeCategory === "fuel" && bestStation && (
                <div className="text-[11px] text-emerald-400 truncate mt-0.5">
                  {nearbyMode ? (
                    <>
                      Más barata: {bestStation.station.brand || bestStation.station.name} (
                      {formatPricePerLiter(bestStation.unitPriceEur)}, a{" "}
                      {formatKmFromMe(bestStation.kmFromMe ?? bestStation.kmFromOrigin)} de ti)
                    </>
                  ) : (
                    <>
                      Mejor opción: Km {formatKm(bestStation.kmFromOrigin)} ·{" "}
                      {bestStation.station.brand || bestStation.station.name} (
                      {formatPricePerLiter(bestStation.unitPriceEur)}, ahorro{" "}
                      {formatEur(bestStation.netSavingsEur, true)})
                    </>
                  )}
                </div>
              )}
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setPlannerExpanded(true);
                }}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-medium text-slate-200 border border-slate-700"
                title="Abrir filtros y formulario de búsqueda"
              >
                Filtros / Ruta
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  cycleSheet();
                }}
                className="p-1.5 rounded-lg bg-slate-800 text-slate-300 shrink-0"
                aria-label="Cambiar altura del panel"
              >
                {sheetMode === "expanded" ? (
                  <ChevronDown className="w-4 h-4" />
                ) : (
                  <ChevronUp className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </div>

        {sheetMode !== "collapsed" && (
          <>
            {showOsrmFallbackWarning && (
              <div className="mx-3 mt-2 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/50 text-[11px] text-amber-200 leading-snug break-words shrink-0">
                Valhalla no respondió: ruta calculada con OSRM, puede incluir peajes, ferris o autopistas.
              </div>
            )}

            {/* Nivel 1 — Selector desplegable escalable de categoría + distancia */}
            <div className="px-3 pt-2 pb-2 border-b border-slate-900 shrink-0">
              <div className="flex flex-wrap items-stretch gap-1.5">
              <div ref={categoryMenuRef} className="relative flex-1 min-w-[170px]">
                <button
                  type="button"
                  aria-haspopup="listbox"
                  aria-expanded={categoryMenuOpen}
                  onClick={() => setCategoryMenuOpen((open) => !open)}
                  className={`w-full px-3 py-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 text-left transition-colors ${activeCategoryAccent}`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {activeCategoryOption ? (
                      <>
                        <span aria-hidden="true" className="text-sm leading-none shrink-0">
                          {activeCategoryOption.icon}
                        </span>
                        <span className="font-semibold truncate">
                          {activeCategoryOption.label}
                        </span>
                        {activeCategoryCount !== null && (
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-950/50 text-[10px] font-semibold shrink-0">
                            {activeCategoryCount}
                          </span>
                        )}
                      </>
                    ) : (
                      <>
                        <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span className="font-medium text-slate-200 truncate">
                          Qué buscar en la ruta
                        </span>
                      </>
                    )}
                  </div>
                  <ChevronDown
                    className={`w-4 h-4 shrink-0 transition-transform ${
                      categoryMenuOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {categoryMenuOpen && (
                  <div
                    role="listbox"
                    aria-label="Categorías de búsqueda en ruta"
                    className="absolute left-0 right-0 top-full mt-1.5 z-30 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl overflow-hidden divide-y divide-slate-800/80 max-h-[40vh] overflow-y-auto thin-scroll"
                  >
                    {availableCategoryOptions.map((opt) => {
                      const isSelected = activeCategory === opt.id;
                      const count = getCategoryCount(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          onClick={() => handleSelectCategory(opt.id)}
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
                              <div className="text-xs font-semibold flex flex-wrap items-center gap-1.5">
                                <span className="break-words whitespace-normal">{opt.label}</span>
                                {count !== null && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-slate-950/70 text-[10px] text-slate-300 font-medium shrink-0">
                                    {count}
                                  </span>
                                )}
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
                className="min-w-[5.25rem] w-auto shrink-0 bg-slate-950 border border-slate-700 focus:border-sky-400 rounded-xl px-1.5 py-2 text-xs font-semibold text-sky-200 focus:outline-none"
              >
                {SEARCH_DISTANCE_OPTIONS.map((km) => (
                  <option key={km} value={km}>
                    {km} km
                  </option>
                ))}
              </select>
              </div>
            </div>

            {/* Nivel 2 — Panel contextual dependiente de la categoría seleccionada */}
            {activeCategory !== null && (
            <div className="px-3 py-2 border-b border-slate-900 bg-slate-900/45 shrink-0 max-h-[28vh] overflow-y-auto thin-scroll text-[11px]">
              {activeCategory === "fuel" && (
                <div className="space-y-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <select
                      aria-label="Tipo de combustible"
                      value={vehicle.fuelPreference}
                      onChange={(e) =>
                        setVehicle({ fuelPreference: e.target.value as FuelPreference })
                      }
                      className="flex-1 min-w-[140px] bg-slate-950 border border-slate-700 focus:border-emerald-400 rounded-lg px-2 py-1 text-[11px] text-emerald-200 focus:outline-none"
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
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 whitespace-nowrap shrink-0"
                    >
                      <SlidersHorizontal className="w-3 h-3 text-emerald-400" />
                      <span>{vehicle.tankLiters}L</span>
                    </button>
                    {!nearbyMode &&
                      (fuelHasLoaded && !hasPendingChanges ? (
                        <button
                          type="button"
                          disabled={fuelLoading}
                          onClick={() => void executeUnifiedSearch(true)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 disabled:opacity-60 whitespace-nowrap shrink-0"
                        >
                          <RefreshCw
                            className={`w-3 h-3 ${fuelLoading ? "animate-spin text-emerald-400" : ""}`}
                          />
                          <span>Actualizar</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={fuelLoading}
                          onClick={() => void executeUnifiedSearch(false)}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-slate-950 font-semibold disabled:opacity-60 whitespace-nowrap shrink-0 ${
                            hasPendingChanges
                              ? "bg-amber-400 hover:bg-amber-300 ring-1 ring-amber-200/70"
                              : "bg-emerald-500 hover:bg-emerald-400"
                          }`}
                        >
                          {fuelLoading ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <Search className="w-3 h-3" />
                          )}
                          <span>
                            {hasPendingChanges
                              ? `Buscar (${searchDistanceKm} km)`
                              : "Buscar gasolina"}
                          </span>
                        </button>
                      ))}
                  </div>
                  {(fuelHasLoaded || nearbyMode) && (
                    <div className="flex items-center gap-1.5 overflow-x-auto">
                      {fuelSortTabs.map((t) => {
                        const isRoadbook = t.id === "roadbook";
                        const label = isRoadbook ? `${t.label} (${totalPlanned})` : t.label;
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() => setSortMode(t.id)}
                            className={`px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0 transition-colors flex items-center gap-1 border ${
                              sortMode === t.id
                                ? isRoadbook
                                  ? "bg-amber-400 text-slate-950 border-amber-300 font-semibold"
                                  : "bg-emerald-500/25 text-emerald-200 border-emerald-400/60 font-semibold"
                                : isRoadbook && totalPlanned > 0
                                ? "bg-amber-400/15 text-amber-300 border-amber-400/40"
                                : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                            }`}
                          >
                            {isRoadbook && <Bookmark className="w-3 h-3" />}
                            <span>{label}</span>
                          </button>
                        );
                      })}
                      {nearbyMode && (
                        <div className="inline-flex items-center gap-1 shrink-0 pl-1 border-l border-slate-800">
                          {([15, 30] as const).map((rad) => (
                            <button
                              key={rad}
                              type="button"
                              onClick={() => void searchNearbyStations(rad)}
                              className={`px-2 py-1 rounded-lg border whitespace-nowrap ${
                                nearbyRadiusKm === rad
                                  ? "bg-sky-500/25 text-sky-200 border-sky-400/60 font-semibold"
                                  : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                              }`}
                            >
                              Radio {rad} km
                            </button>
                          ))}
                        </div>
                      )}
                      {!nearbyMode && sortMode !== "roadbook" && windows.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setFilters({ onlyInOptimalWindow: !filters.onlyInOptimalWindow })
                          }
                          className={`px-2.5 py-1 rounded-lg whitespace-nowrap shrink-0 border ${
                            filters.onlyInOptimalWindow
                              ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/50 font-semibold"
                              : "bg-slate-900 text-slate-400 border-slate-800"
                          }`}
                        >
                          Solo ventana óptima
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}

              {activeCategory === "food" && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-slate-400 break-words">
                    {foodLoaded
                      ? `${foodCount} locales de comida encontrados`
                      : "Restaurantes, comida rápida, cafés y panaderías"}
                  </span>
                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    {foodLoaded && !hasPendingChanges ? (
                      <button
                        type="button"
                        disabled={poisLoading}
                        onClick={() => void executeUnifiedSearch(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${poisLoading ? "animate-spin text-orange-300" : ""}`}
                        />
                        <span>Actualizar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={poisLoading}
                        onClick={() => void executeUnifiedSearch(false)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-slate-950 font-semibold disabled:opacity-60 ${
                          hasPendingChanges
                            ? "bg-amber-400 hover:bg-amber-300 ring-1 ring-amber-200/70"
                            : "bg-orange-400 hover:bg-orange-300"
                        }`}
                      >
                        {poisLoading ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Search className="w-3 h-3" />
                        )}
                        <span>
                          {hasPendingChanges
                            ? `Buscar (${searchDistanceKm} km)`
                            : "Buscar comida"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeCategory === "stops" && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {stopsLoaded && stopsCount > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={togglePoiLayer}
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            showPoiLayer
                              ? "bg-sky-500/25 text-sky-200 border-sky-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          {showPoiLayer ? "🗺️ Mapa" : "🗺️ Mostrar"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              onlyAccessibleOrToilets: !poiFilters.onlyAccessibleOrToilets,
                            })
                          }
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            poiFilters.onlyAccessibleOrToilets
                              ? "bg-teal-500/25 text-teal-200 border-teal-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          🚻 Baños / Accesible
                        </button>
                      </>
                    ) : (
                      <span className="text-slate-400 break-words">
                        Áreas de servicio, descanso y picnic
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    {stopsLoaded && !hasPendingChanges ? (
                      <button
                        type="button"
                        disabled={poisLoading}
                        onClick={() => void executeUnifiedSearch(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${poisLoading ? "animate-spin text-sky-300" : ""}`}
                        />
                        <span>Actualizar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={poisLoading}
                        onClick={() => void executeUnifiedSearch(false)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-slate-950 font-semibold disabled:opacity-60 ${
                          hasPendingChanges
                            ? "bg-amber-400 hover:bg-amber-300 ring-1 ring-amber-200/70"
                            : "bg-sky-400 hover:bg-sky-300"
                        }`}
                      >
                        {poisLoading ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Search className="w-3 h-3" />
                        )}
                        <span>
                          {hasPendingChanges
                            ? `Buscar (${searchDistanceKm} km)`
                            : "Buscar paradas"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeCategory === "attractions" && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {attractionsLoaded && categoryCounts.attraction > 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              onlyVisitableNow: !poiFilters.onlyVisitableNow,
                            })
                          }
                          className={`px-2.5 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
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
                          className={`px-2.5 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            poiFilters.onlyFree
                              ? "bg-emerald-400 text-slate-950 border-emerald-300 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          Solo gratis
                        </button>
                        <button
                          type="button"
                          onClick={togglePoiLayer}
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            showPoiLayer
                              ? "bg-fuchsia-500/25 text-fuchsia-200 border-fuchsia-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          {showPoiLayer ? "🗺️ Mapa" : "🗺️ Mostrar"}
                        </button>
                      </>
                    ) : (
                      <span className="text-slate-400 break-words">
                        Museos, castillos, miradores y monumentos
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    {attractionsLoaded && !hasPendingChanges ? (
                      <button
                        type="button"
                        disabled={poisLoading}
                        onClick={() => void executeUnifiedSearch(true)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${poisLoading ? "animate-spin text-fuchsia-300" : ""}`}
                        />
                        <span>Actualizar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={poisLoading}
                        onClick={() => void executeUnifiedSearch(false)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-slate-950 font-semibold disabled:opacity-60 ${
                          hasPendingChanges
                            ? "bg-amber-400 hover:bg-amber-300 ring-1 ring-amber-200/70"
                            : "bg-fuchsia-400 hover:bg-fuchsia-300"
                        }`}
                      >
                        {poisLoading ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Search className="w-3 h-3" />
                        )}
                        <span>
                          {hasPendingChanges
                            ? `Buscar (${searchDistanceKm} km)`
                            : "Buscar atracciones"}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {activeCategory === "hotels" && (
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-1.5 overflow-x-auto">
                    {route && (
                      <button
                        type="button"
                        onClick={() => setHotelSearchSelection("route")}
                        className={`px-2.5 py-1 rounded-lg border whitespace-nowrap shrink-0 ${
                          hotelSearchMode === "route"
                            ? "bg-purple-400 text-slate-950 border-purple-300 font-semibold"
                            : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                        }`}
                      >
                        🛣️ En ruta
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setHotelSearchSelection("nearby")}
                      className={`px-2.5 py-1 rounded-lg border whitespace-nowrap shrink-0 ${
                        hotelSearchMode === "nearby"
                          ? "bg-purple-400 text-slate-950 border-purple-300 font-semibold"
                          : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                      }`}
                    >
                      🎯 Cerca de mí
                    </button>
                    <button
                      type="button"
                      onClick={() => setHotelSearchSelection("place")}
                      className={`px-2.5 py-1 rounded-lg border whitespace-nowrap shrink-0 ${
                        hotelSearchMode === "place"
                          ? "bg-purple-400 text-slate-950 border-purple-300 font-semibold"
                          : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                      }`}
                    >
                      📍 Lugar específico
                    </button>
                  </div>
                  <div className="flex items-center gap-1.5 ml-auto shrink-0">
                    {(hotelsHasLoaded || hotels.length > 0) && !hasPendingChanges ? (
                      <button
                        type="button"
                        disabled={hotelsLoading}
                        onClick={() => {
                          if (hotelSearchMode === "route") void searchHotelsAlongRoute(true);
                          else if (hotelSearchMode === "nearby")
                            void searchHotelsNearby(searchDistanceKm, true);
                          else if (hotelTarget)
                            void searchHotelsAtPlace(hotelTarget, searchDistanceKm, true);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${hotelsLoading ? "animate-spin text-purple-300" : ""}`}
                        />
                        <span>Actualizar</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={
                          hotelsLoading ||
                          (!route && !singlePointMode && hotelSearchMode === "place" && !hotelTarget)
                        }
                        onClick={() => {
                          if (route || singlePointMode) {
                            void executeUnifiedSearch(false);
                          } else if (hotelSearchMode === "nearby") {
                            void searchHotelsNearby(searchDistanceKm, false);
                          } else if (hotelTarget) {
                            void searchHotelsAtPlace(hotelTarget, searchDistanceKm, false);
                          }
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 font-semibold ${
                          hasPendingChanges
                            ? "bg-amber-400 hover:bg-amber-300 ring-1 ring-amber-200/70"
                            : "bg-purple-400 hover:bg-purple-300"
                        }`}
                      >
                        {hotelsLoading ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Search className="w-3 h-3" />
                        )}
                        <span className="truncate max-w-[150px]">
                          {hasPendingChanges
                            ? `Buscar (${searchDistanceKm} km)`
                            : hotelSearchButtonLabel}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
            )}

            {/* Banner fijado cuando hay una estación seleccionada desde el mapa o lista */}
            {selectedStation && activeCategory === "fuel" && sortMode !== "roadbook" && (
              <div className="mx-3 mt-2 px-2.5 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/45 flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => scrollToStationCard(selectedStation.station.uid)}
                  className="min-w-0 flex-1 text-left flex items-center gap-2"
                >
                  <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-emerald-200 truncate">
                      Estación seleccionada ·{" "}
                      {nearbyMode
                        ? `A ${formatKmFromMe(selectedStation.kmFromMe ?? selectedStation.kmFromOrigin)} de ti`
                        : `Km ${formatKm(selectedStation.kmFromOrigin)}`}{" "}
                      · {selectedStation.station.brand || selectedStation.station.name}
                    </div>
                    <div className="text-[10px] text-emerald-300/90">
                      {formatPricePerLiter(selectedStation.unitPriceEur)} · Toca para centrar tarjeta
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedUid(null)}
                  className="p-1 rounded-lg text-emerald-200/80 hover:text-white shrink-0"
                  aria-label="Quitar selección"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Banner fijado cuando hay un local/parada seleccionado */}
            {selectedPoi && sortMode === "pois" && (
              <div className="mx-3 mt-2 px-2.5 py-2 rounded-xl bg-orange-500/15 border border-orange-500/45 flex items-center justify-between gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => scrollToPoiCard(selectedPoi.id)}
                  className="min-w-0 flex-1 text-left flex items-center gap-2"
                >
                  <MapPin className="w-3.5 h-3.5 text-orange-400 shrink-0" />
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-orange-200 truncate">
                      Parada seleccionada · Km {formatKm(selectedPoi.kmFromOrigin)} ·{" "}
                      {selectedPoi.brand || selectedPoi.name}
                    </div>
                    <div className="text-[10px] text-orange-300/90">
                      {selectedPoi.driveThrough ? "Con Drive · " : ""}
                      Toca para centrar tarjeta
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedPoiId(null)}
                  className="p-1 rounded-lg text-orange-200/80 hover:text-white shrink-0"
                  aria-label="Quitar selección"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Banner fijado cuando hay un hotel seleccionado */}
            {selectedHotel && sortMode === "hotels" && (() => {
              const selectedVisual = getHotelVisualStyle(selectedHotel);
              const categoryText = selectedHotel.stars
                ? `${selectedHotel.stars}★`
                : selectedHotel.tourismType === "hotel"
                ? "Sin ★"
                : getHotelTypeLabel(selectedHotel.tourismType);
              return (
                <div
                  style={{ borderColor: selectedVisual.color }}
                  className="mx-3 mt-2 px-2.5 py-2 rounded-xl bg-slate-900/90 border flex items-center justify-between gap-2 shrink-0"
                >
                  <button
                    type="button"
                    onClick={() => scrollToHotelCard(selectedHotel.id)}
                    className="min-w-0 flex-1 text-left flex items-center gap-2"
                  >
                    <span
                      aria-hidden="true"
                      className="w-3 h-3 rounded-full shrink-0 border border-white/40"
                      style={{ backgroundColor: selectedVisual.color }}
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-white truncate">
                        Hotel seleccionado · {selectedHotel.name} ({categoryText})
                      </div>
                      <div className="text-[10px] text-slate-300 truncate">
                        {selectedVisual.label} · {selectedHotel.address.city || "Toca para ver precios de hoy y GPS"}
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedHotelId(null)}
                    className="p-1 rounded-lg text-slate-300 hover:text-white shrink-0"
                    aria-label="Quitar selección"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })()}

            {/* Lista cronológica / Hoja de ruta / Comida / Paradas / Atracciones / Hoteles */}
            <div className="flex-1 min-h-0 overflow-y-auto thin-scroll p-3 space-y-2 pb-6">
              {activeCategory === null ? (
                <div className="py-6 px-3 text-center space-y-3">
                  <div className="text-xs font-semibold text-white">
                    ¿Qué quieres buscar en esta ruta?
                  </div>
                  <p className="text-[11px] text-slate-400 max-w-xs mx-auto">
                    Elige una categoría en el desplegable superior. No se lanzará ninguna consulta hasta que pulses Buscar.
                  </p>
                  <button
                    type="button"
                    onClick={() => setCategoryMenuOpen(true)}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-100"
                  >
                    <Search className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Qué buscar en la ruta ▾</span>
                  </button>
                </div>
              ) : activeCategory === "hotels" ? (
                <>
                  {/* Configuración secundaria y filtros locales de hoteles */}
                  {(hotelSearchMode !== "route" || hotels.length > 0) && (
                    <div className="space-y-2 bg-slate-900/85 border border-slate-800 rounded-xl p-2.5">
                      {hotelSearchMode === "place" && (
                        <div className="space-y-1.5">
                          <div className="relative flex items-center">
                            <Search className="w-3.5 h-3.5 text-purple-300 absolute left-2.5 pointer-events-none" />
                            <input
                              type="text"
                              value={hotelPlaceInput}
                              onChange={(e) => setHotelPlaceInput(e.target.value)}
                              placeholder="Ciudad, pueblo o dirección (ej. Bayona, Burgos...)"
                              className="w-full bg-slate-950 border border-slate-700 focus:border-purple-400 rounded-xl pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                            />
                            {hotelPlaceInput && (
                              <button
                                type="button"
                                onClick={() => {
                                  setHotelPlaceInput("");
                                  setHotelPlaceSuggestions([]);
                                  setHotelSearchSelection("place", null);
                                }}
                                aria-label="Limpiar lugar"
                                className="absolute right-2 p-0.5 rounded-full text-slate-400 hover:text-white"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                          {hotelPlaceSuggestions.length > 0 && (
                            <ul className="bg-slate-950 border border-slate-700 rounded-xl divide-y divide-slate-800 max-h-36 overflow-y-auto thin-scroll">
                              {hotelPlaceSuggestions.map((s, idx) => (
                                <li key={`${s.lat}-${s.lng}-${idx}`}>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const label = s.sublabel
                                        ? `${s.label}, ${s.sublabel}`
                                        : s.label;
                                      setHotelPlaceInput(label);
                                      setHotelPlaceSuggestions([]);
                                      setHotelSearchSelection("place", {
                                        label: s.label,
                                        lat: s.lat,
                                        lon: s.lng,
                                      });
                                    }}
                                    className="w-full text-left px-3 py-1.5 hover:bg-slate-800/80"
                                  >
                                    <div className="text-xs font-medium text-slate-100 truncate">
                                      {s.label}
                                    </div>
                                    {s.sublabel && (
                                      <div className="text-[10px] text-slate-400 truncate">
                                        {s.sublabel}
                                      </div>
                                    )}
                                  </button>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                      )}

                      {hotelSearchMode !== "route" && (
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="text-slate-400">Radio de búsqueda:</span>
                          <div className="flex items-center gap-1">
                            {([5, 15, 30] as HotelRadiusKm[]).map((rad) => (
                              <button
                                key={rad}
                                type="button"
                                onClick={() => setHotelRadiusKm(rad)}
                                className={`px-2 py-0.5 rounded-lg border ${
                                  hotelRadiusKm === rad
                                    ? "bg-purple-500/25 text-purple-200 border-purple-400/60 font-semibold"
                                    : "bg-slate-800 text-slate-300 border-slate-700"
                                }`}
                              >
                                {rad} km
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {hotels.length > 0 && (
                        <>
                          {/* Leyenda interactiva de colores por estrellas y tipo de alojamiento */}
                          <div className="space-y-1.5 pt-1 border-t border-slate-800/80">
                            <div className="flex flex-wrap items-center justify-between gap-1.5">
                              <span className="text-[10px] font-semibold text-slate-300 break-words">
                                Colores por estrellas y tipo (toca para filtrar)
                              </span>
                              {hotelFilters.category !== null && (
                                <button
                                  type="button"
                                  onClick={() => setHotelFilters({ category: null })}
                                  className="text-[10px] text-sky-300 hover:text-sky-200 font-semibold shrink-0"
                                >
                                  Ver todos
                                </button>
                              )}
                            </div>
                            <div className="flex flex-wrap gap-1.5 text-[10px]">
                              {HOTEL_COLOR_LEGEND.map((item) => {
                                const count = hotelCategoryCounts[item.category];
                                const active = hotelFilters.category === item.category;
                                const isDisabled = count === 0 && !active;
                                return (
                                  <button
                                    key={item.category}
                                    type="button"
                                    disabled={isDisabled}
                                    aria-pressed={active}
                                    onClick={() =>
                                      setHotelFilters({
                                        category: active ? null : item.category,
                                      })
                                    }
                                    className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border transition-colors break-words ${
                                      active
                                        ? item.activePillClass
                                        : isDisabled
                                        ? "bg-slate-950/60 border-slate-800/80 text-slate-500 opacity-45 cursor-default"
                                        : "bg-slate-950/80 border-slate-700 text-slate-200 hover:border-slate-500"
                                    }`}
                                  >
                                    <span
                                      aria-hidden="true"
                                      className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/25"
                                      style={{ backgroundColor: item.color }}
                                    />
                                    <span>{item.label}</span>
                                    {count > 0 && (
                                      <span className="font-mono text-slate-300">({count})</span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          <div className="relative flex items-center pt-1 border-t border-slate-800/80">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                            <input
                              type="text"
                              value={hotelFilters.query}
                              onChange={(e) => setHotelFilters({ query: e.target.value })}
                              placeholder="Filtrar nombre o cadena (Ibis, B&B, Campanile...)"
                              className="w-full bg-slate-950 border border-slate-700 focus:border-purple-400 rounded-xl pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                            />
                            {hotelFilters.query && (
                              <button
                                type="button"
                                onClick={() => setHotelFilters({ query: "" })}
                                aria-label="Limpiar filtro"
                                className="absolute right-2 p-0.5 rounded-full text-slate-400 hover:text-white"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
                            <button
                              type="button"
                              onClick={toggleHotelsLayer}
                              className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 ${
                                showHotelsLayer
                                  ? "bg-purple-500/25 text-purple-200 border-purple-400/60 font-semibold"
                                  : "bg-slate-800 text-slate-300 border-slate-700"
                              }`}
                            >
                              {showHotelsLayer ? "🗺️ Visible en mapa" : "🗺️ Mostrar en mapa"}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                setHotelFilters({
                                  sortBy:
                                    hotelFilters.sortBy === "stars" ? "distance" : "stars",
                                })
                              }
                              className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 ${
                                hotelFilters.sortBy === "stars"
                                  ? "bg-amber-400/25 text-amber-200 border-amber-400/60 font-semibold"
                                  : "bg-slate-800 text-slate-300 border-slate-700"
                              }`}
                            >
                              {hotelFilters.sortBy === "stars"
                                ? "Orden: ★ Estrellas"
                                : "Orden: Distancia"}
                            </button>

                            {[0, 2, 3, 4].map((st) => (
                              <button
                                key={st}
                                type="button"
                                onClick={() => setHotelFilters({ minStars: st })}
                                className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 ${
                                  hotelFilters.minStars === st
                                    ? "bg-amber-400/25 text-amber-200 border-amber-400/60 font-semibold"
                                    : "bg-slate-800 text-slate-300 border-slate-700"
                                }`}
                              >
                                {st === 0 ? "★ Todas" : `★ ${st}+`}
                              </button>
                            ))}

                            <button
                              type="button"
                              onClick={() =>
                                setHotelFilters({ onlyParking: !hotelFilters.onlyParking })
                              }
                              className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 ${
                                hotelFilters.onlyParking
                                  ? "bg-sky-500/25 text-sky-200 border-sky-400/60 font-semibold"
                                  : "bg-slate-800 text-slate-300 border-slate-700"
                              }`}
                            >
                              🅿️ Parking
                            </button>

                            <button
                              type="button"
                              onClick={() => setHotelFilters({ onlyWifi: !hotelFilters.onlyWifi })}
                              className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 ${
                                hotelFilters.onlyWifi
                                  ? "bg-emerald-500/25 text-emerald-200 border-emerald-400/60 font-semibold"
                                  : "bg-slate-800 text-slate-300 border-slate-700"
                              }`}
                            >
                              📶 Wi-Fi
                            </button>

                            {topHotelBrands.map((item) => {
                              const active = hotelFilters.brand === item.brand;
                              return (
                                <button
                                  key={item.brand}
                                  type="button"
                                  onClick={() =>
                                    setHotelFilters({ brand: active ? null : item.brand })
                                  }
                                  className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 ${
                                    active
                                      ? "bg-purple-400/25 text-purple-200 border-purple-400/60 font-semibold"
                                      : "bg-slate-800 text-slate-300 border-slate-700"
                                  }`}
                                >
                                  {item.brand} ({item.count})
                                </button>
                              );
                            })}
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {(hotelsOfflineCache || hotelsFromCache || hotelsPartialWarning) &&
                    (hotelsHasLoaded || hotels.length > 0) && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {hotelsOfflineCache ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-400/40 text-sky-200 text-[11px]">
                            <WifiOff className="w-3 h-3" />
                            <span>Guardado sin conexión</span>
                          </span>
                        ) : hotelsFromCache ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px]">
                            <Database className="w-3 h-3 text-purple-300" />
                            <span>En caché</span>
                          </span>
                        ) : null}
                        {hotelsPartialWarning && (
                          <div className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/45 text-[11px] text-amber-200">
                            <span>{hotelsPartialWarning}</span>
                            <button
                              type="button"
                              onClick={() => {
                                if (hotelSearchMode === "route") void searchHotelsAlongRoute(true);
                                else if (hotelSearchMode === "nearby")
                                  void searchHotelsNearby(hotelRadiusKm, true);
                                else if (hotelTarget)
                                  void searchHotelsAtPlace(hotelTarget, hotelRadiusKm, true);
                              }}
                              className="px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 font-semibold shrink-0"
                            >
                              Reintentar
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                  {hotelsLoading && hotels.length === 0 ? (
                    <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-300">
                      <Loader2 className="w-5 h-5 text-purple-400 animate-spin" />
                      <span>Buscando hoteles en OpenStreetMap...</span>
                    </div>
                  ) : hotelsError && hotels.length === 0 ? (
                    <div className="text-center py-6 px-4 space-y-2">
                      <div className="text-xs text-amber-300">{hotelsError}</div>
                      <button
                        type="button"
                        onClick={() => {
                          if (hotelSearchMode === "route") void searchHotelsAlongRoute(true);
                          else if (hotelSearchMode === "nearby")
                            void searchHotelsNearby(hotelRadiusKm, true);
                          else if (hotelTarget)
                            void searchHotelsAtPlace(hotelTarget, hotelRadiusKm, true);
                        }}
                        className="px-3 py-1.5 rounded-lg bg-purple-500 hover:bg-purple-400 text-slate-950 text-xs font-semibold"
                      >
                        Reintentar
                      </button>
                    </div>
                  ) : !hotelsHasLoaded && hotels.length === 0 ? (
                    <div className="text-center py-6 px-4 text-xs text-slate-400">
                      {hotelSearchMode === "place" && !hotelTarget
                        ? "Escribe y selecciona una ciudad o dirección arriba, luego pulsa Buscar en el panel superior."
                        : hotelSearchMode === "route"
                        ? "Pulsa «Buscar hoteles» arriba para consultar alojamientos a lo largo de la ruta."
                        : `Pulsa «${hotelSearchButtonLabel}» arriba para consultar alojamientos disponibles.`}
                    </div>
                  ) : hotels.length === 0 ? (
                    <div className="text-center py-6 px-4 space-y-2 text-xs text-slate-400">
                      <div>No se encontraron hoteles en esta selección.</div>
                    </div>
                  ) : filteredHotels.length === 0 ? (
                    <div className="text-center py-8 px-4 space-y-2 text-xs text-slate-400">
                      <div>Ningún hotel coincide con los filtros actuales.</div>
                      <button
                        type="button"
                        onClick={resetHotelFilters}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-purple-300 border border-slate-700 text-xs font-medium"
                      >
                        Limpiar filtros
                      </button>
                    </div>
                  ) : (
                    filteredHotels.map((hotel) => (
                      <div
                        key={hotel.id}
                        ref={(el) => {
                          if (el) hotelRefs.current.set(hotel.id, el);
                          else hotelRefs.current.delete(hotel.id);
                        }}
                        className="scroll-mt-2"
                      >
                        <HotelCard
                          hotel={hotel}
                          selected={selectedHotelId === hotel.id}
                          routeContext={hotelSearchMode === "route"}
                          onSelect={() =>
                            setSelectedHotelId(
                              selectedHotelId === hotel.id ? null : hotel.id
                            )
                          }
                        />
                      </div>
                    ))
                  )}
                </>
              ) : activeCategory === "attractions" ? (
                <>
                  {attractionsLoaded && categoryCounts.attraction > 0 && (
                    <div className="bg-slate-900/85 border border-slate-800 rounded-xl p-2">
                      <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-fuchsia-300 absolute left-2.5 pointer-events-none" />
                        <input
                          type="text"
                          value={poiFilters.query}
                          onChange={(e) => setPoiFilters({ query: e.target.value })}
                          placeholder="Filtrar museo, castillo, mirador, localidad..."
                          className="w-full bg-slate-950 border border-slate-700 focus:border-fuchsia-400 rounded-xl pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                        />
                        {poiFilters.query && (
                          <button
                            type="button"
                            onClick={() => setPoiFilters({ query: "" })}
                            aria-label="Limpiar búsqueda"
                            className="absolute right-2 p-0.5 rounded-full text-slate-400 hover:text-white"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {(poisOfflineCache || poisFromCache || poisPartialWarning) &&
                    attractionsLoaded && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {poisOfflineCache ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-400/40 text-sky-200 text-[11px]">
                            <WifiOff className="w-3 h-3" />
                            <span>Guardado sin conexión</span>
                          </span>
                        ) : poisFromCache ? (
                          <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px]">
                            <Database className="w-3 h-3 text-fuchsia-300" />
                            <span>En caché</span>
                          </span>
                        ) : null}
                        {poisPartialWarning && (
                          <div className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/45 text-[11px] text-amber-200">
                            <span>{poisPartialWarning}</span>
                            <button
                              type="button"
                              onClick={() =>
                                void executeUnifiedSearch(true)
                              }
                              className="px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 font-semibold shrink-0"
                            >
                              Reintentar
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                  {poisLoading && !attractionsLoaded ? (
                    <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-300">
                      <Loader2 className="w-5 h-5 text-fuchsia-400 animate-spin" />
                      <span>Descargando atracciones para visitar en ruta (Overpass)...</span>
                    </div>
                  ) : poisError && visibleAttractionPois.length === 0 ? (
                    <div className="text-center py-6 px-4 space-y-2">
                      <div className="text-xs text-amber-300">{poisError}</div>
                      <button
                        type="button"
                        onClick={() => void executeUnifiedSearch(true)}
                        className="px-3 py-1.5 rounded-lg bg-fuchsia-400 hover:bg-fuchsia-300 text-slate-950 text-xs font-semibold"
                      >
                        Reintentar
                      </button>
                    </div>
                  ) : !attractionsLoaded ? (
                    <div className="text-center py-6 px-4 text-xs text-slate-400">
                      Pulsa <strong className="text-fuchsia-300">Buscar atracciones</strong> arriba para consultar museos, castillos, miradores y monumentos en esta ruta.
                    </div>
                  ) : visibleAttractionPois.length === 0 ? (
                    <div className="text-center py-8 px-4 space-y-2 text-xs text-slate-400">
                      <div>
                        {categoryCounts.attraction === 0
                          ? "No se detectaron atracciones ni monumentos en el corredor de 1,6 km de esta ruta."
                          : "No hay atracciones que coincidan con estos filtros"}
                      </div>
                      {categoryCounts.attraction > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              query: "",
                              onlyDriveThrough: false,
                              onlyNearStation: false,
                              onlyTakeaway: false,
                              onlyAccessibleOrToilets: false,
                              onlyAheadOfUser: false,
                              onlyVisitableNow: false,
                              onlyFree: false,
                              brand: null,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-fuchsia-300 border border-slate-700 text-xs font-medium"
                        >
                          Quitar filtros
                        </button>
                      )}
                    </div>
                  ) : (
                    visibleAttractionPois.map((place) => (
                      <div
                        key={place.id}
                        ref={(el) => {
                          if (el) poiRefs.current.set(place.id, el);
                          else poiRefs.current.delete(place.id);
                        }}
                        className="scroll-mt-2"
                      >
                        <PoiCard
                          place={place}
                          selected={selectedPoiId === place.id}
                          onSelect={() =>
                            setSelectedPoiId(
                              selectedPoiId === place.id ? null : place.id
                            )
                          }
                        />
                      </div>
                    ))
                  )}
                </>
              ) : activeCategory === "food" ? (
                <>
                  {foodLoaded && foodCount > 0 && (
                    <div className="space-y-2 bg-slate-900/85 border border-slate-800 rounded-xl p-2.5">
                      <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                        <input
                          type="text"
                          value={poiFilters.query}
                          onChange={(e) => setPoiFilters({ query: e.target.value })}
                          placeholder="Buscar McDonald, Burger, pizza, boulangerie, CP..."
                          className="w-full bg-slate-950 border border-slate-700 focus:border-orange-400 rounded-xl pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                        />
                        {poiFilters.query && (
                          <button
                            type="button"
                            onClick={() => setPoiFilters({ query: "" })}
                            aria-label="Limpiar búsqueda"
                            className="absolute right-2 p-0.5 rounded-full text-slate-400 hover:text-white"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
                        {FOOD_SUBTYPE_TABS.map((cat) => {
                          const active = poiFilters.category === cat.id;
                          const count = cat.id === "all" ? foodCount : categoryCounts[cat.id];
                          return (
                            <button
                              key={cat.id}
                              type="button"
                              onClick={() =>
                                setPoiFilters({
                                  category: cat.id,
                                  brand: null,
                                })
                              }
                              className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                                active
                                  ? "bg-orange-400 text-slate-950 border-orange-300 font-semibold"
                                  : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                              }`}
                            >
                              {cat.label} ({count})
                            </button>
                          );
                        })}
                      </div>

                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={togglePoiLayer}
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            showPoiLayer
                              ? "bg-orange-500/25 text-orange-200 border-orange-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          {showPoiLayer ? "🗺️ Visible en mapa" : "🗺️ Mostrar en mapa"}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              onlyDriveThrough: !poiFilters.onlyDriveThrough,
                            })
                          }
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            poiFilters.onlyDriveThrough
                              ? "bg-sky-500/25 text-sky-200 border-sky-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          🚗 Drive / Autoservicio
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              onlyNearStation: !poiFilters.onlyNearStation,
                            })
                          }
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            poiFilters.onlyNearStation
                              ? "bg-emerald-500/25 text-emerald-200 border-emerald-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          ⛽ Junto a gasolinera
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              onlyTakeaway: !poiFilters.onlyTakeaway,
                            })
                          }
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            poiFilters.onlyTakeaway
                              ? "bg-violet-500/25 text-violet-200 border-violet-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          🥡 Para llevar
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              onlyAccessibleOrToilets: !poiFilters.onlyAccessibleOrToilets,
                            })
                          }
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            poiFilters.onlyAccessibleOrToilets
                              ? "bg-teal-500/25 text-teal-200 border-teal-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          🚻 Baños / Accesible
                        </button>

                        {userLocation && (
                          <button
                            type="button"
                            onClick={() =>
                              setPoiFilters({
                                onlyAheadOfUser: !poiFilters.onlyAheadOfUser,
                              })
                            }
                            className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                              poiFilters.onlyAheadOfUser
                                ? "bg-sky-500/25 text-sky-200 border-sky-400/60 font-semibold"
                                : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                            }`}
                          >
                            Por delante (GPS)
                          </button>
                        )}

                        {topBrands.map((item) => {
                          const active = poiFilters.brand === item.brand;
                          return (
                            <button
                              key={item.brand}
                              type="button"
                              onClick={() =>
                                setPoiFilters({ brand: active ? null : item.brand })
                              }
                              className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                                active
                                  ? "bg-amber-400/25 text-amber-200 border-amber-400/60 font-semibold"
                                  : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                              }`}
                            >
                              {item.brand} ({item.count})
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {(poisOfflineCache || poisFromCache || poisPartialWarning) && foodLoaded && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {poisOfflineCache ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-400/40 text-sky-200 text-[11px]">
                          <WifiOff className="w-3 h-3" />
                          <span>Guardado sin conexión</span>
                        </span>
                      ) : poisFromCache ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px]">
                          <Database className="w-3 h-3 text-orange-300" />
                          <span>En caché</span>
                        </span>
                      ) : null}
                      {poisPartialWarning && (
                        <div className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/45 text-[11px] text-amber-200">
                          <span>{poisPartialWarning}</span>
                          <button
                            type="button"
                            onClick={() => void executeUnifiedSearch(true)}
                            className="px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 font-semibold shrink-0"
                          >
                            Reintentar
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {poisLoading && !foodLoaded ? (
                    <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-300">
                      <Loader2 className="w-5 h-5 text-orange-400 animate-spin" />
                      <span>Descargando restaurantes y cafeterías (Overpass)...</span>
                    </div>
                  ) : poisError && visibleFoodPois.length === 0 ? (
                    <div className="text-center py-6 px-4 space-y-2">
                      <div className="text-xs text-amber-300">{poisError}</div>
                      <button
                        type="button"
                        onClick={() => void executeUnifiedSearch(true)}
                        className="px-3 py-1.5 rounded-lg bg-orange-500 hover:bg-orange-400 text-slate-950 text-xs font-semibold"
                      >
                        Reintentar
                      </button>
                    </div>
                  ) : !foodLoaded ? (
                    <div className="text-center py-6 px-4 text-xs text-slate-400">
                      Pulsa <strong className="text-orange-300">Buscar comida</strong> arriba para consultar restaurantes, comida rápida, cafeterías y panaderías en esta ruta.
                    </div>
                  ) : visibleFoodPois.length === 0 ? (
                    <div className="text-center py-8 px-4 space-y-2 text-xs text-slate-400">
                      <div>
                        {foodCount === 0
                          ? "No se detectaron restaurantes ni cafeterías en el corredor de 1,6 km de esta ruta."
                          : "Ningún local de comida coincide con los filtros actuales."}
                      </div>
                      {foodCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              query: "",
                              category: "all",
                              onlyDriveThrough: false,
                              onlyNearStation: false,
                              onlyTakeaway: false,
                              onlyAccessibleOrToilets: false,
                              onlyAheadOfUser: false,
                              brand: null,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-orange-300 border border-slate-700 text-xs font-medium"
                        >
                          Limpiar filtros
                        </button>
                      )}
                    </div>
                  ) : (
                    visibleFoodPois.map((place) => (
                      <div
                        key={place.id}
                        ref={(el) => {
                          if (el) poiRefs.current.set(place.id, el);
                          else poiRefs.current.delete(place.id);
                        }}
                        className="scroll-mt-2"
                      >
                        <PoiCard
                          place={place}
                          selected={selectedPoiId === place.id}
                          onSelect={() =>
                            setSelectedPoiId(
                              selectedPoiId === place.id ? null : place.id
                            )
                          }
                        />
                      </div>
                    ))
                  )}
                </>
              ) : activeCategory === "stops" ? (
                <>
                  {stopsLoaded && stopsCount > 0 && (
                    <div className="space-y-2 bg-slate-900/85 border border-slate-800 rounded-xl p-2.5">
                      <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
                        <input
                          type="text"
                          value={poiFilters.query}
                          onChange={(e) => setPoiFilters({ query: e.target.value })}
                          placeholder="Buscar área de servicio, descanso, picnic..."
                          className="w-full bg-slate-950 border border-slate-700 focus:border-sky-400 rounded-xl pl-8 pr-8 py-1.5 text-xs text-slate-100 placeholder-slate-500 focus:outline-none"
                        />
                        {poiFilters.query && (
                          <button
                            type="button"
                            onClick={() => setPoiFilters({ query: "" })}
                            aria-label="Limpiar búsqueda"
                            className="absolute right-2 p-0.5 rounded-full text-slate-400 hover:text-white"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px]">
                        <button
                          type="button"
                          onClick={togglePoiLayer}
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            showPoiLayer
                              ? "bg-sky-500/25 text-sky-200 border-sky-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          {showPoiLayer ? "🗺️ Visible en mapa" : "🗺️ Mostrar en mapa"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              onlyNearStation: !poiFilters.onlyNearStation,
                            })
                          }
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            poiFilters.onlyNearStation
                              ? "bg-emerald-500/25 text-emerald-200 border-emerald-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          ⛽ Junto a gasolinera
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              onlyAccessibleOrToilets: !poiFilters.onlyAccessibleOrToilets,
                            })
                          }
                          className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                            poiFilters.onlyAccessibleOrToilets
                              ? "bg-teal-500/25 text-teal-200 border-teal-400/60 font-semibold"
                              : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                          }`}
                        >
                          🚻 Baños / Accesible
                        </button>
                        {userLocation && (
                          <button
                            type="button"
                            onClick={() =>
                              setPoiFilters({
                                onlyAheadOfUser: !poiFilters.onlyAheadOfUser,
                              })
                            }
                            className={`px-2 py-1 rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                              poiFilters.onlyAheadOfUser
                                ? "bg-sky-500/25 text-sky-200 border-sky-400/60 font-semibold"
                                : "bg-slate-800 text-slate-300 border-slate-700 hover:text-white"
                            }`}
                          >
                            Por delante (GPS)
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {(poisOfflineCache || poisFromCache || poisPartialWarning) && stopsLoaded && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {poisOfflineCache ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/15 border border-sky-400/40 text-sky-200 text-[11px]">
                          <WifiOff className="w-3 h-3" />
                          <span>Guardado sin conexión</span>
                        </span>
                      ) : poisFromCache ? (
                        <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 text-[11px]">
                          <Database className="w-3 h-3 text-sky-300" />
                          <span>En caché</span>
                        </span>
                      ) : null}
                      {poisPartialWarning && (
                        <div className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/45 text-[11px] text-amber-200">
                          <span>{poisPartialWarning}</span>
                          <button
                            type="button"
                            onClick={() => void executeUnifiedSearch(true)}
                            className="px-2 py-0.5 rounded-lg bg-amber-400 text-slate-950 font-semibold shrink-0"
                          >
                            Reintentar
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {poisLoading && !stopsLoaded ? (
                    <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-slate-300">
                      <Loader2 className="w-5 h-5 text-sky-400 animate-spin" />
                      <span>Descargando paradas y áreas de picnic (Overpass)...</span>
                    </div>
                  ) : poisError && visibleStopPois.length === 0 ? (
                    <div className="text-center py-6 px-4 space-y-2">
                      <div className="text-xs text-amber-300">{poisError}</div>
                      <button
                        type="button"
                        onClick={() => void executeUnifiedSearch(true)}
                        className="px-3 py-1.5 rounded-lg bg-sky-400 hover:bg-sky-300 text-slate-950 text-xs font-semibold"
                      >
                        Reintentar
                      </button>
                    </div>
                  ) : !stopsLoaded ? (
                    <div className="text-center py-6 px-4 text-xs text-slate-400">
                      Pulsa <strong className="text-sky-300">Buscar paradas</strong> arriba para consultar áreas de servicio, descanso y picnic en esta ruta.
                    </div>
                  ) : visibleStopPois.length === 0 ? (
                    <div className="text-center py-8 px-4 space-y-2 text-xs text-slate-400">
                      <div>
                        {stopsCount === 0
                          ? "No se detectaron paradas ni áreas de descanso en el corredor de 1,6 km de esta ruta."
                          : "Ninguna parada coincide con los filtros actuales."}
                      </div>
                      {stopsCount > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setPoiFilters({
                              query: "",
                              category: "rest_area",
                              onlyNearStation: false,
                              onlyAccessibleOrToilets: false,
                              onlyAheadOfUser: false,
                              brand: null,
                            })
                          }
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 border border-slate-700 text-xs font-medium"
                        >
                          Limpiar filtros
                        </button>
                      )}
                    </div>
                  ) : (
                    visibleStopPois.map((place) => (
                      <div
                        key={place.id}
                        ref={(el) => {
                          if (el) poiRefs.current.set(place.id, el);
                          else poiRefs.current.delete(place.id);
                        }}
                        className="scroll-mt-2"
                      >
                        <PoiCard
                          place={place}
                          selected={selectedPoiId === place.id}
                          onSelect={() =>
                            setSelectedPoiId(
                              selectedPoiId === place.id ? null : place.id
                            )
                          }
                        />
                      </div>
                    ))
                  )}
                </>
              ) : sortMode === "roadbook" ? (
                <>
                  {combinedRoadbook.length === 0 ? (
                    <div className="text-center py-8 px-4 space-y-2">
                      <Bookmark className="w-7 h-7 text-amber-400/70 mx-auto" />
                      <div className="text-xs font-semibold text-slate-200">
                        Tu Hoja de ruta está vacía
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Pulsa sobre cualquier gasolinera o parada de la ruta y elige{" "}
                        <strong className="text-amber-300">"Marcar parada planificada"</strong> para
                        tener aquí sus coordenadas Decimal/Sexagesimal y dirección listas para el GPS
                        del coche.
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2 bg-slate-900/90 border border-amber-400/30 rounded-xl px-3 py-2">
                        <div className="text-[11px] text-slate-300">
                          <strong className="text-amber-300">{combinedRoadbook.length} paradas</strong>{" "}
                          en {formatKm(totalRouteKm)}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={handleShareRoadbook}
                            className="px-2.5 py-1 rounded-lg bg-sky-500/20 border border-sky-500/40 text-sky-200 text-[11px] font-medium flex items-center gap-1"
                          >
                            {roadbookCopied ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span className="text-emerald-300">Copiada</span>
                              </>
                            ) : (
                              <>
                                <Share2 className="w-3 h-3" />
                                <span>Compartir hoja</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={clearPlannedStops}
                            title="Vaciar hoja de ruta"
                            className="p-1.5 rounded-lg bg-slate-800 text-slate-400 hover:text-rose-400"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {combinedRoadbook.map((entry, idx) => {
                        const prevKm = idx === 0 ? 0 : combinedRoadbook[idx - 1].km;
                        const legKm = Math.max(0, entry.km - prevKm);
                        return (
                          <div
                            key={entry.key}
                            ref={(el) => {
                              if (entry.kind === "station") {
                                if (el) cardRefs.current.set(entry.station.station.uid, el);
                                else cardRefs.current.delete(entry.station.station.uid);
                              } else {
                                if (el) poiRefs.current.set(entry.poi.id, el);
                                else poiRefs.current.delete(entry.poi.id);
                              }
                            }}
                            className="space-y-1.5 scroll-mt-2"
                          >
                            <div className="flex items-center justify-between text-[11px] px-1 text-slate-400">
                              <span className="font-semibold text-amber-300">
                                Parada {idx + 1} · Km {formatKm(entry.km)}
                              </span>
                              <span>
                                Tramo: +{formatKm(legKm)} desde{" "}
                                {idx === 0 ? "origen" : `parada ${idx}`}
                              </span>
                            </div>
                            {entry.kind === "station" ? (
                              <StationCard
                                item={entry.station}
                                selected={selectedUid === entry.station.station.uid}
                                roadbookMode
                                onSelect={() => setSelectedUid(entry.station.station.uid)}
                              />
                            ) : (
                              <PoiCard
                                place={entry.poi}
                                selected={selectedPoiId === entry.poi.id}
                                roadbookMode
                                onSelect={() => setSelectedPoiId(entry.poi.id)}
                              />
                            )}
                          </div>
                        );
                      })}

                      {route && (
                        <div className="text-center text-[11px] text-slate-400 pt-1">
                          Tramo final hasta destino:{" "}
                          <strong className="text-slate-200">
                            +{formatKm(
                              Math.max(
                                0,
                                totalRouteKm - combinedRoadbook[combinedRoadbook.length - 1].km
                              )
                            )}
                          </strong>{" "}
                          (Total {formatKm(totalRouteKm)})
                        </div>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  {fuelLoading ? (
                    <div className="text-center py-8 px-4 space-y-2">
                      <Loader2 className="w-6 h-6 text-emerald-400 animate-spin mx-auto" />
                      <div className="text-xs font-semibold text-slate-200">
                        Buscando gasolineras en la ruta...
                      </div>
                    </div>
                  ) : fuelError ? (
                    <div className="bg-rose-950/50 border border-rose-500/40 rounded-xl p-3 text-center space-y-2">
                      <div className="text-xs text-rose-200">{fuelError}</div>
                      <button
                        type="button"
                        onClick={() => void executeUnifiedSearch(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-100 text-xs font-semibold"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Reintentar</span>
                      </button>
                    </div>
                  ) : !fuelHasLoaded && !nearbyMode ? (
                    <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-4 text-center space-y-2.5">
                      <div className="text-xs font-semibold text-white">
                        Buscar gasolineras en esta ruta
                      </div>
                      <p className="text-[11px] text-slate-400">
                        Combustible:{" "}
                        <strong className="text-emerald-300">
                          {FUEL_LABELS[vehicle.fuelPreference]}
                        </strong>{" "}
                        · Corredor:{" "}
                        <strong className="text-sky-300">
                          ±{filters.bufferMeters >= 1000
                            ? `${filters.bufferMeters / 1000} km`
                            : `${filters.bufferMeters} m`}
                        </strong>
                      </p>
                      <button
                        type="button"
                        onClick={() => void executeUnifiedSearch(false)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-semibold"
                      >
                        <Search className="w-3.5 h-3.5" />
                        <span>Buscar gasolineras</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      {windows.length > 0 && (
                        <div className="text-[11px] text-slate-400 bg-slate-900/70 border border-slate-800 rounded-xl px-2.5 py-1.5">
                          Ventanas recomendadas por autonomía:{" "}
                          {windows.map((w, i) => (
                            <span key={w.index} className="text-emerald-300 font-medium">
                              {i > 0 ? " · " : ""}V{w.index}: km {w.startKm}–{w.endKm}
                            </span>
                          ))}
                        </div>
                      )}

                      {sortedResults.length === 0 ? (
                        <div className="text-center py-8 text-xs text-slate-400">
                          {nearbyMode
                            ? `No hay gasolineras disponibles en un radio de ${nearbyRadiusKm} km con los filtros actuales. Prueba a ampliar a 30 km.`
                            : 'No hay estaciones que cumplan los filtros actuales. Prueba a ampliar el buffer a ±5 km o desactivar "Solo ventana óptima".'}
                        </div>
                      ) : (
                        sortedResults.map((item, idx) => {
                          const prev = idx > 0 ? sortedResults[idx - 1] : null;
                          const borderCrossed =
                            sortMode === "route" && prev && prev.station.cc !== item.station.cc;

                          return (
                            <div
                              key={item.station.uid}
                              ref={(el) => {
                                if (el) cardRefs.current.set(item.station.uid, el);
                                else cardRefs.current.delete(item.station.uid);
                              }}
                              className="space-y-2 scroll-mt-2"
                            >
                              {borderCrossed && (
                                <div className="flex items-center gap-2 py-1 text-[11px] font-semibold text-sky-300">
                                  <div className="flex-1 h-px bg-sky-500/30" />
                                  <span>
                                    Cruce de frontera: {prev.station.cc} → {item.station.cc}
                                  </span>
                                  <div className="flex-1 h-px bg-sky-500/30" />
                                </div>
                              )}
                              <StationCard
                                item={item}
                                selected={selectedUid === item.station.uid}
                                onSelect={() =>
                                  setSelectedUid(
                                    selectedUid === item.station.uid ? null : item.station.uid
                                  )
                                }
                              />
                            </div>
                          );
                        })
                      )}
                    </>
                  )}
                </>
              )}

              {syncStats && (
                <div className="pt-2 text-[10px] text-center text-slate-500">
                  Celdas corredor: {syncStats.totalCellsNeeded} ({syncStats.cellsFromCache} caché,{" "}
                  {syncStats.cellsDownloaded} descargadas) · Motor local: {syncStats.elapsedMs} ms
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
