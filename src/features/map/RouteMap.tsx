import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { type GeoJSONSource, type StyleSpecification } from "maplibre-gl";
import { useNaftaStore } from "../../app/store";
import { getSingleGpsPosition } from "../../services/gps/gpsTracker";
import type { HotelColorCategory, HotelFilters, HotelPlace } from "../../types/hotel";
import type { PoiCategory, PoiFilters, RoutePoiPlace } from "../../types/poi";
import type { ComputedRoute, RouteStationResult, SortMode, UserLocation } from "../../types/route";
import {
  filterAndSortHotels,
  getHotelColorCategory,
  getHotelTypeLabel,
  getHotelVisualStyle,
  HOTEL_COLOR_LEGEND,
} from "../../utils/hotelHelpers";
import { buildAccuracyCirclePolygon, filterRoutePois } from "../../utils/userDistance";

const OPENFREEMAP_STYLE = "https://tiles.openfreemap.org/styles/liberty";

const EMPTY_FC = { type: "FeatureCollection" as const, features: [] };

const RASTER_FALLBACK_STYLE: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors © CARTO",
    },
  },
  layers: [
    {
      id: "osm-raster",
      type: "raster",
      source: "osm",
    },
  ],
};

const LIGHT_COLORS: Record<string, string> = {
  GREEN: "#10b981",
  AMBER: "#f59e0b",
  RED: "#ef4444",
  GRAY: "#64748b",
};

const POI_CATEGORY_EMOJI: Record<PoiCategory, string> = {
  fast_food: "🍔",
  restaurant: "🍽️",
  cafe_bakery: "🥐",
  rest_area: "🅿️",
  attraction: "🏛️",
};

const POI_CATEGORY_COLOR: Record<PoiCategory, string> = {
  fast_food: "#fb923c",
  restaurant: "#f59e0b",
  cafe_bakery: "#fbbf24",
  rest_area: "#38bdf8",
  attraction: "#c084fc",
};

type ActiveMapTab = "none" | "fuel" | "hotels" | "attractions" | "food" | "stops";

function resolveActiveMapTab(
  sortMode: SortMode,
  poiCategory: PoiFilters["category"]
): ActiveMapTab {
  if (sortMode === "none") return "none";
  if (sortMode === "hotels") return "hotels";
  if (sortMode === "pois") {
    if (poiCategory === "attraction") return "attractions";
    if (poiCategory === "rest_area") return "stops";
    return "food";
  }
  return "fuel";
}

function buildStationsGeoJson(
  results: RouteStationResult[],
  selectedUid: string | null,
  plannedStopUids: string[],
  visible: boolean
) {
  if (!visible || results.length === 0) return EMPTY_FC;
  return {
    type: "FeatureCollection" as const,
    features: results.map((r) => ({
      type: "Feature" as const,
      properties: {
        featureKind: "station",
        uid: r.station.uid,
        light: r.trafficLight,
        color: LIGHT_COLORS[r.trafficLight] ?? "#64748b",
        priceLabel: `${r.unitPriceEur.toFixed(3).replace(".", ",")}€`,
        selected: r.station.uid === selectedUid,
        planned: plannedStopUids.includes(r.station.uid),
      },
      geometry: {
        type: "Point" as const,
        coordinates: [r.station.lng, r.station.lat] as [number, number],
      },
    })),
  };
}

function buildPoisGeoJson(
  places: RoutePoiPlace[],
  filters: PoiFilters,
  showLayer: boolean,
  selectedId: string | null,
  plannedPoiIds: string[],
  route: ComputedRoute | null,
  activeTab: ActiveMapTab
) {
  if (activeTab !== "food" && activeTab !== "stops" && activeTab !== "attractions") {
    return EMPTY_FC;
  }
  const scopedPlaces =
    activeTab === "attractions"
      ? places.filter((p) => p.category === "attraction")
      : activeTab === "stops"
      ? places.filter((p) => p.category === "rest_area")
      : places.filter(
          (p) =>
            p.category === "fast_food" ||
            p.category === "restaurant" ||
            p.category === "cafe_bakery"
        );
  if ((!showLayer && !selectedId) || scopedPlaces.length === 0) return EMPTY_FC;
  const visible = showLayer ? filterRoutePois(scopedPlaces, filters, route) : [];
  if (selectedId && !visible.some((p) => p.id === selectedId)) {
    const extra = scopedPlaces.find((p) => p.id === selectedId);
    if (extra) visible.push(extra);
  }
  if (visible.length === 0) return EMPTY_FC;
  return {
    type: "FeatureCollection" as const,
    features: visible.map((p) => ({
      type: "Feature" as const,
      properties: {
        featureKind: "poi",
        id: p.id,
        category: p.category,
        color: POI_CATEGORY_COLOR[p.category] ?? "#fb923c",
        label: `${POI_CATEGORY_EMOJI[p.category] ?? "📍"} ${p.brand || p.name}`,
        selected: p.id === selectedId,
        planned: plannedPoiIds.includes(p.id),
        hasStation: Boolean(p.nearbyStation),
      },
      geometry: {
        type: "Point" as const,
        coordinates: [p.lon, p.lat] as [number, number],
      },
    })),
  };
}

function buildHotelsGeoJson(
  hotels: HotelPlace[],
  filters: HotelFilters,
  showLayer: boolean,
  selectedId: string | null,
  visible: boolean
) {
  if (!visible || (!showLayer && !selectedId) || hotels.length === 0) return EMPTY_FC;
  const visibleHotels = showLayer ? filterAndSortHotels(hotels, filters) : [];
  if (selectedId && !visibleHotels.some((h) => h.id === selectedId)) {
    const extra = hotels.find((h) => h.id === selectedId);
    if (extra) visibleHotels.push(extra);
  }
  if (visibleHotels.length === 0) return EMPTY_FC;
  return {
    type: "FeatureCollection" as const,
    features: visibleHotels.map((h) => {
      const visual = getHotelVisualStyle(h);
      const suffix = h.stars
        ? ` ${h.stars}★`
        : h.tourismType !== "hotel"
        ? ` (${getHotelTypeLabel(h.tourismType)})`
        : "";
      return {
        type: "Feature" as const,
        properties: {
          featureKind: "hotel",
          id: h.id,
          label: `🏨 ${h.name}${suffix}`,
          color: visual.color,
          strokeColor: visual.strokeColor,
          labelColor: visual.labelColor,
          hasStars: Boolean(h.stars),
          selected: h.id === selectedId,
        },
        geometry: {
          type: "Point" as const,
          coordinates: [h.lon, h.lat] as [number, number],
        },
      };
    }),
  };
}

function buildUserLocationGeoJson(loc: UserLocation | null) {
  if (!loc) return EMPTY_FC;
  const accuracyPoly = buildAccuracyCirclePolygon(loc.lon, loc.lat, loc.accuracy);
  return {
    type: "FeatureCollection" as const,
    features: [
      {
        type: "Feature" as const,
        properties: { accuracy: loc.accuracy },
        geometry: accuracyPoly,
      },
      {
        type: "Feature" as const,
        properties: { heading: loc.heading, accuracy: loc.accuracy },
        geometry: {
          type: "Point" as const,
          coordinates: [loc.lon, loc.lat] as [number, number],
        },
      },
    ],
  };
}

function createRoutePinElement(letter: "A" | "B", bgColor: string): HTMLDivElement {
  const el = document.createElement("div");
  el.textContent = letter;
  el.style.width = "30px";
  el.style.height = "30px";
  el.style.borderRadius = "9999px";
  el.style.backgroundColor = bgColor;
  el.style.border = "3px solid #ffffff";
  el.style.boxShadow = "0 4px 12px rgba(2, 6, 23, 0.7)";
  el.style.color = "#ffffff";
  el.style.fontWeight = "800";
  el.style.fontSize = "13px";
  el.style.display = "flex";
  el.style.alignItems = "center";
  el.style.justifyContent = "center";
  el.style.cursor = "grab";
  el.style.userSelect = "none";
  el.title = letter === "A" ? "Partida (A) — Arrastra para mover" : "Llegada (B) — Arrastra para mover";
  return el;
}

export function RouteMap() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const originMarkerRef = useRef<maplibregl.Marker | null>(null);
  const destMarkerRef = useRef<maplibregl.Marker | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartPtRef = useRef<{ x: number; y: number } | null>(null);
  const suppressClickUntilRef = useRef<number>(0);
  const fallbackAppliedRef = useRef(false);
  const lastNearbyFitKeyRef = useRef<string | null>(null);
  const lastHotelFitKeyRef = useRef<string | null>(null);
  const lastFittedRouteIdRef = useRef<string | null>(null);
  const didInitialGpsCenterRef = useRef(false);

  const [longPressMenu, setLongPressMenu] = useState<{
    lat: number;
    lng: number;
    x: number;
    y: number;
  } | null>(null);
  const [hotelLegendOpen, setHotelLegendOpen] = useState(true);

  const route = useNaftaStore((s) => s.route);
  const windows = useNaftaStore((s) => s.windows);
  const results = useNaftaStore((s) => s.results);
  const plannedStopUids = useNaftaStore((s) => s.plannedStopUids);
  const plannedPoiIds = useNaftaStore((s) => s.plannedPoiIds);
  const selectedUid = useNaftaStore((s) => s.selectedUid);
  const selectionSeq = useNaftaStore((s) => s.selectionSeq);
  const waypoints = useNaftaStore((s) => s.waypoints);
  const userLocation = useNaftaStore((s) => s.userLocation);
  const isFollowingUser = useNaftaStore((s) => s.isFollowingUser);
  const mapPickMode = useNaftaStore((s) => s.mapPickMode);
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
  const hotelFilters = useNaftaStore((s) => s.hotelFilters);
  const showHotelsLayer = useNaftaStore((s) => s.showHotelsLayer);
  const selectedHotelId = useNaftaStore((s) => s.selectedHotelId);
  const plannerExpanded = useNaftaStore((s) => s.plannerExpanded);
  const sheetMode = useNaftaStore((s) => s.sheetMode);
  const sortMode = useNaftaStore((s) => s.sortMode);
  const routePois = useNaftaStore((s) => s.routePois);
  const poiFilters = useNaftaStore((s) => s.poiFilters);
  const showPoiLayer = useNaftaStore((s) => s.showPoiLayer);
  const selectedPoiId = useNaftaStore((s) => s.selectedPoiId);
  const activeMapTab = resolveActiveMapTab(sortMode, poiFilters.category);
  const selectStationFromMap = useNaftaStore((s) => s.selectStationFromMap);
  const selectPoiFromMap = useNaftaStore((s) => s.selectPoiFromMap);
  const selectHotelFromMap = useNaftaStore((s) => s.selectHotelFromMap);
  const setHotelFilters = useNaftaStore((s) => s.setHotelFilters);

  // Elementos visibles en la leyenda flotante de colores de hoteles (solo categorías con resultados o seleccionada)
  const hotelLegendItems = useMemo(() => {
    const counts: Partial<Record<HotelColorCategory, number>> = {};
    for (const h of hotels) {
      const cat = getHotelColorCategory(h);
      counts[cat] = (counts[cat] ?? 0) + 1;
    }
    return HOTEL_COLOR_LEGEND.map((style) => ({
      ...style,
      count: counts[style.category] ?? 0,
    })).filter((item) => item.count > 0 || hotelFilters.category === item.category);
  }, [hotels, hotelFilters.category]);
  const setIsFollowingUser = useNaftaStore((s) => s.setIsFollowingUser);
  const setMapPickMode = useNaftaStore((s) => s.setMapPickMode);
  const setWaypointFromMap = useNaftaStore((s) => s.setWaypointFromMap);
  const setUserLocation = useNaftaStore((s) => s.setUserLocation);
  const startLiveGps = useNaftaStore((s) => s.startLiveGps);

  // Inicializar instancia única de MapLibre GL
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: OPENFREEMAP_STYLE,
      center: [-2.4, 41.8], // Centro Iberia + Sur de Francia
      zoom: 5.2,
      attributionControl: { compact: true },
    });

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "bottom-right");

    const initLayers = () => {
      if (!map.getSource("route-line")) {
        map.addSource("route-line", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "route-line-casing",
          type: "line",
          source: "route-line",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#0f172a", "line-width": 7, "line-opacity": 0.7 },
        });
        map.addLayer({
          id: "route-line-main",
          type: "line",
          source: "route-line",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#38bdf8", "line-width": 4.2 },
        });
      }

      if (!map.getSource("window-line")) {
        map.addSource("window-line", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "window-line-glow",
          type: "line",
          source: "window-line",
          layout: { "line-join": "round", "line-cap": "round" },
          paint: { "line-color": "#10b981", "line-width": 9, "line-opacity": 0.38 },
        });
      }

      if (!map.getSource("stations-src")) {
        map.addSource("stations-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        // Capa invisible amplia (radio 22 px) para capturar fácilmente toques en móvil
        map.addLayer({
          id: "stations-hit-area",
          type: "circle",
          source: "stations-src",
          paint: {
            "circle-radius": 22,
            "circle-color": "#000000",
            "circle-opacity": 0,
            "circle-stroke-opacity": 0,
          },
        });
        map.addLayer({
          id: "stations-circle",
          type: "circle",
          source: "stations-src",
          paint: {
            "circle-radius": [
              "case",
              ["==", ["get", "selected"], true],
              12,
              ["==", ["get", "planned"], true],
              10,
              ["==", ["get", "light"], "GREEN"],
              8.5,
              7,
            ],
            "circle-color": ["get", "color"],
            "circle-stroke-width": [
              "case",
              ["==", ["get", "selected"], true],
              3,
              ["==", ["get", "planned"], true],
              2.6,
              1.8,
            ],
            "circle-stroke-color": [
              "case",
              ["==", ["get", "selected"], true],
              "#ffffff",
              ["==", ["get", "planned"], true],
              "#facc15",
              "#0f172a",
            ],
          },
        });
        map.addLayer({
          id: "stations-price-label",
          type: "symbol",
          source: "stations-src",
          minzoom: 7.2,
          layout: {
            "text-field": ["get", "priceLabel"],
            "text-size": 11,
            "text-offset": [0, -1.45],
            "text-allow-overlap": false,
          },
          paint: {
            "text-color": "#f8fafc",
            "text-halo-color": "#020617",
            "text-halo-width": 1.6,
          },
        });

        map.on("mouseenter", "stations-hit-area", () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "stations-hit-area", () => {
          map.getCanvas().style.cursor = "";
        });
      }

      if (!map.getSource("poi-src")) {
        map.addSource("poi-src", {
          type: "geojson",
          data: EMPTY_FC,
        });
        map.addLayer({
          id: "poi-hit-area",
          type: "circle",
          source: "poi-src",
          paint: {
            "circle-radius": 22,
            "circle-color": "#000000",
            "circle-opacity": 0,
            "circle-stroke-opacity": 0,
          },
        });
        map.addLayer({
          id: "poi-circle",
          type: "circle",
          source: "poi-src",
          paint: {
            "circle-radius": [
              "case",
              ["==", ["get", "selected"], true],
              12,
              ["==", ["get", "planned"], true],
              10,
              ["==", ["get", "hasStation"], true],
              9,
              7.5,
            ],
            "circle-color": [
              "case",
              ["==", ["get", "selected"], true],
              "#ea580c",
              ["get", "color"],
            ],
            "circle-stroke-width": [
              "case",
              ["==", ["get", "selected"], true],
              3,
              ["==", ["get", "planned"], true],
              2.6,
              1.8,
            ],
            "circle-stroke-color": [
              "case",
              ["==", ["get", "selected"], true],
              "#ffffff",
              ["==", ["get", "planned"], true],
              "#facc15",
              "#431407",
            ],
          },
        });
        map.addLayer({
          id: "poi-label",
          type: "symbol",
          source: "poi-src",
          minzoom: 8.5,
          layout: {
            "text-field": ["get", "label"],
            "text-size": 10.5,
            "text-offset": [0, 1.35],
            "text-allow-overlap": false,
          },
          paint: {
            "text-color": "#fed7aa",
            "text-halo-color": "#020617",
            "text-halo-width": 1.6,
          },
        });

        map.on("mouseenter", "poi-hit-area", () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "poi-hit-area", () => {
          map.getCanvas().style.cursor = "";
        });
      }

      if (!map.getSource("hotels-src")) {
        map.addSource("hotels-src", {
          type: "geojson",
          data: EMPTY_FC,
        });
        map.addLayer({
          id: "hotels-hit-area",
          type: "circle",
          source: "hotels-src",
          paint: {
            "circle-radius": 22,
            "circle-color": "#000000",
            "circle-opacity": 0,
            "circle-stroke-opacity": 0,
          },
        });
        map.addLayer({
          id: "hotels-circle",
          type: "circle",
          source: "hotels-src",
          paint: {
            "circle-radius": [
              "case",
              ["==", ["get", "selected"], true],
              12.5,
              ["==", ["get", "hasStars"], true],
              8.5,
              7.5,
            ],
            "circle-color": ["get", "color"],
            "circle-stroke-width": [
              "case",
              ["==", ["get", "selected"], true],
              3,
              2,
            ],
            "circle-stroke-color": [
              "case",
              ["==", ["get", "selected"], true],
              "#ffffff",
              ["get", "strokeColor"],
            ],
          },
        });
        map.addLayer({
          id: "hotels-label",
          type: "symbol",
          source: "hotels-src",
          minzoom: 9,
          layout: {
            "text-field": ["get", "label"],
            "text-size": 10.5,
            "text-offset": [0, 1.35],
            "text-allow-overlap": false,
          },
          paint: {
            "text-color": ["get", "labelColor"],
            "text-halo-color": "#020617",
            "text-halo-width": 1.8,
          },
        });

        map.on("mouseenter", "hotels-hit-area", () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", "hotels-hit-area", () => {
          map.getCanvas().style.cursor = "";
        });
      }

      if (!map.getSource("waypoints-src")) {
        map.addSource("waypoints-src", {
          type: "geojson",
          data: { type: "FeatureCollection", features: [] },
        });
        map.addLayer({
          id: "waypoints-circle",
          type: "circle",
          source: "waypoints-src",
          paint: {
            "circle-radius": 8,
            "circle-color": ["get", "color"],
            "circle-stroke-width": 2.5,
            "circle-stroke-color": "#ffffff",
          },
        });
      }

      if (!map.getSource("user-location-source")) {
        map.addSource("user-location-source", {
          type: "geojson",
          data: EMPTY_FC,
        });
        map.addLayer({
          id: "user-location-accuracy-fill",
          type: "fill",
          source: "user-location-source",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "fill-color": "#3b82f6",
            "fill-opacity": 0.16,
          },
        });
        map.addLayer({
          id: "user-location-accuracy-line",
          type: "line",
          source: "user-location-source",
          filter: ["==", ["geometry-type"], "Polygon"],
          paint: {
            "line-color": "#60a5fa",
            "line-width": 1.2,
            "line-opacity": 0.5,
          },
        });
        map.addLayer({
          id: "user-location-halo",
          type: "circle",
          source: "user-location-source",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": 16,
            "circle-color": "#3b82f6",
            "circle-opacity": 0.25,
          },
        });
        map.addLayer({
          id: "user-location-dot",
          type: "circle",
          source: "user-location-source",
          filter: ["==", ["geometry-type"], "Point"],
          paint: {
            "circle-radius": 7.5,
            "circle-color": "#2563eb",
            "circle-stroke-width": 2.8,
            "circle-stroke-color": "#ffffff",
          },
        });
      }

      // Hidratación inmediata desde el store (clave en Modo Avión o tras cambio de estilo)
      const st = useNaftaStore.getState();
      const routeSrc = map.getSource("route-line") as GeoJSONSource | undefined;
      const winSrc = map.getSource("window-line") as GeoJSONSource | undefined;
      const wpSrc = map.getSource("waypoints-src") as GeoJSONSource | undefined;
      const stSrc = map.getSource("stations-src") as GeoJSONSource | undefined;

      if (routeSrc && st.route && st.route.coordinates.length >= 2) {
        routeSrc.setData({
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: st.route.coordinates },
        });
        if (winSrc) {
          const winFeatures = st.windows
            .map((w) => {
              const segCoords = st.route!.coordinates.filter((_, idx) => {
                const km = st.route!.cumulativeDistanceM[idx] / 1000;
                return km >= w.startKm && km <= w.endKm;
              });
              if (segCoords.length < 2) return null;
              return {
                type: "Feature" as const,
                properties: { index: w.index },
                geometry: { type: "LineString" as const, coordinates: segCoords },
              };
            })
            .filter((f): f is NonNullable<typeof f> => f !== null);
          winSrc.setData({ type: "FeatureCollection", features: winFeatures });
        }
        const bounds = new maplibregl.LngLatBounds();
        for (const c of st.route.coordinates) bounds.extend(c);
        map.fitBounds(bounds, {
          padding: { top: 130, bottom: 280, left: 32, right: 32 },
          duration: 0,
        });
      }

      if (wpSrc) {
        const intermediateWps = st.waypoints
          .slice(1, -1)
          .filter(
            (w): w is { id: string; label: string; lat: number; lng: number } =>
              w.lat !== null && w.lng !== null
          );
        wpSrc.setData({
          type: "FeatureCollection",
          features: intermediateWps.map((w) => ({
            type: "Feature",
            properties: {
              color: "#38bdf8",
            },
            geometry: { type: "Point", coordinates: [w.lng, w.lat] },
          })),
        });
      }

      const stActiveTab = resolveActiveMapTab(st.sortMode, st.poiFilters.category);

      if (stSrc) {
        stSrc.setData(
          buildStationsGeoJson(
            st.results,
            st.selectedUid,
            st.plannedStopUids,
            stActiveTab === "fuel"
          )
        );
      }

      const poiSrc = map.getSource("poi-src") as GeoJSONSource | undefined;
      if (poiSrc) {
        poiSrc.setData(
          buildPoisGeoJson(
            st.routePois,
            st.poiFilters,
            st.showPoiLayer,
            st.selectedPoiId,
            st.plannedPoiIds,
            st.route,
            stActiveTab
          )
        );
      }

      const hotelsSrc = map.getSource("hotels-src") as GeoJSONSource | undefined;
      if (hotelsSrc) {
        hotelsSrc.setData(
          buildHotelsGeoJson(
            st.hotels,
            st.hotelFilters,
            st.showHotelsLayer,
            st.selectedHotelId,
            stActiveTab === "hotels"
          )
        );
      }

      const userSrc = map.getSource("user-location-source") as GeoJSONSource | undefined;
      if (userSrc) {
        userSrc.setData(buildUserLocationGeoJson(st.userLocation));
      }
    };

    const clearLongPressTimer = () => {
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      touchStartPtRef.current = null;
    };

    // Captura táctil global: modo selección Partida/Llegada o selección de estación/parada/hotel
    map.on("click", (e) => {
      if (Date.now() < suppressClickUntilRef.current) return;
      setLongPressMenu(null);

      const currentPick = useNaftaStore.getState().mapPickMode;
      if (currentPick === "origin" || currentPick === "destination") {
        useNaftaStore
          .getState()
          .setWaypointFromMap(currentPick, e.lngLat.lat, e.lngLat.lng);
        return;
      }

      const candidateLayers = [
        "stations-hit-area",
        "stations-circle",
        "stations-price-label",
        "poi-hit-area",
        "poi-circle",
        "poi-label",
        "hotels-hit-area",
        "hotels-circle",
        "hotels-label",
      ].filter((id) => Boolean(map.getLayer(id)));
      if (candidateLayers.length === 0) return;

      const bbox: [maplibregl.PointLike, maplibregl.PointLike] = [
        [e.point.x - 22, e.point.y - 22],
        [e.point.x + 22, e.point.y + 22],
      ];
      const features = map.queryRenderedFeatures(bbox, { layers: candidateLayers });
      if (!features || features.length === 0) return;

      let bestKind: "station" | "poi" | "hotel" | null = null;
      let bestId: string | null = null;
      let bestDistSq = Infinity;

      for (const feat of features) {
        const fk = feat.properties?.featureKind as string | undefined;
        const kind: "station" | "poi" | "hotel" =
          fk === "hotel" ? "hotel" : fk === "poi" ? "poi" : "station";
        const itemId =
          kind === "station"
            ? (feat.properties?.uid as string | undefined)
            : (feat.properties?.id as string | undefined);
        if (!itemId) continue;

        if (feat.geometry.type === "Point") {
          const coords = feat.geometry.coordinates as [number, number];
          const px = map.project(coords);
          const dx = px.x - e.point.x;
          const dy = px.y - e.point.y;
          const dSq = dx * dx + dy * dy;
          if (dSq < bestDistSq) {
            bestDistSq = dSq;
            bestKind = kind;
            bestId = itemId;
          }
        } else if (!bestId) {
          bestKind = kind;
          bestId = itemId;
        }
      }

      if (bestId) {
        if (bestKind === "hotel") selectHotelFromMap(bestId);
        else if (bestKind === "poi") selectPoiFromMap(bestId);
        else selectStationFromMap(bestId);
      }
    });

    const stopUserFollow = (hasOriginalEvent: boolean) => {
      if (hasOriginalEvent && useNaftaStore.getState().isFollowingUser) {
        useNaftaStore.getState().setIsFollowingUser(false);
      }
    };

    map.on("contextmenu", (e) => {
      e.preventDefault();
      clearLongPressTimer();
      stopUserFollow(true);
      setLongPressMenu({
        lat: e.lngLat.lat,
        lng: e.lngLat.lng,
        x: e.point.x,
        y: e.point.y,
      });
    });

    map.on("dragstart", (e) => {
      clearLongPressTimer();
      setLongPressMenu(null);
      stopUserFollow(Boolean(e.originalEvent));
    });
    map.on("zoomstart", (e) => {
      clearLongPressTimer();
      setLongPressMenu(null);
      stopUserFollow(Boolean(e.originalEvent));
    });
    map.on("pitchstart", (e) => {
      clearLongPressTimer();
      stopUserFollow(Boolean(e.originalEvent));
    });
    map.on("touchstart", (e) => {
      stopUserFollow(true);
      clearLongPressTimer();
      if (useNaftaStore.getState().mapPickMode) return;
      if (e.points && e.points.length === 1) {
        const pt = { x: e.point.x, y: e.point.y };
        const lngLat = { lat: e.lngLat.lat, lng: e.lngLat.lng };
        touchStartPtRef.current = pt;
        longPressTimerRef.current = window.setTimeout(() => {
          longPressTimerRef.current = null;
          suppressClickUntilRef.current = Date.now() + 500;
          setLongPressMenu({
            lat: lngLat.lat,
            lng: lngLat.lng,
            x: pt.x,
            y: pt.y,
          });
        }, 500);
      }
    });
    map.on("touchmove", (e) => {
      if (longPressTimerRef.current === null || !touchStartPtRef.current) return;
      if (e.points && e.points.length > 1) {
        clearLongPressTimer();
        return;
      }
      const dx = e.point.x - touchStartPtRef.current.x;
      const dy = e.point.y - touchStartPtRef.current.y;
      if (dx * dx + dy * dy > 100) {
        clearLongPressTimer();
      }
    });
    map.on("touchend", clearLongPressTimer);
    map.on("touchcancel", clearLongPressTimer);

    map.on("load", initLayers);
    map.on("style.load", initLayers);
    map.on("error", () => {
      if (!fallbackAppliedRef.current) {
        fallbackAppliedRef.current = true;
        map.setStyle(RASTER_FALLBACK_STYLE);
      }
    });

    mapRef.current = map;
    return () => {
      clearLongPressTimer();
      originMarkerRef.current?.remove();
      originMarkerRef.current = null;
      destMarkerRef.current?.remove();
      destMarkerRef.current = null;
      map.remove();
      mapRef.current = null;
    };
  }, [selectStationFromMap, selectPoiFromMap, selectHotelFromMap]);

  // Cambiar cursor cuando está activo el modo de selección en mapa
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = mapPickMode ? "crosshair" : "";
  }, [mapPickMode]);

  // Actualizar polilínea de ruta y ventanas óptimas
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const routeSrc = map.getSource("route-line") as GeoJSONSource | undefined;
    const winSrc = map.getSource("window-line") as GeoJSONSource | undefined;
    if (!routeSrc || !winSrc) return;

    if (!route || route.coordinates.length < 2) {
      lastFittedRouteIdRef.current = null;
      routeSrc.setData(EMPTY_FC);
      winSrc.setData(EMPTY_FC);
      if (!useNaftaStore.getState().nearbyMode) {
        const stSrc = map.getSource("stations-src") as GeoJSONSource | undefined;
        if (stSrc) stSrc.setData(EMPTY_FC);
      }
      const poiSrc = map.getSource("poi-src") as GeoJSONSource | undefined;
      if (poiSrc) poiSrc.setData(EMPTY_FC);
      const wpSrc = map.getSource("waypoints-src") as GeoJSONSource | undefined;
      if (wpSrc) wpSrc.setData(EMPTY_FC);
      return;
    }

    routeSrc.setData({
      type: "Feature",
      properties: {},
      geometry: { type: "LineString", coordinates: route.coordinates },
    });

    const windowFeatures = windows
      .map((w) => {
        const segCoords = route.coordinates.filter((_, idx) => {
          const km = route.cumulativeDistanceM[idx] / 1000;
          return km >= w.startKm && km <= w.endKm;
        });
        if (segCoords.length < 2) return null;
        return {
          type: "Feature" as const,
          properties: { index: w.index },
          geometry: { type: "LineString" as const, coordinates: segCoords },
        };
      })
      .filter((f): f is NonNullable<typeof f> => f !== null);

    winSrc.setData({ type: "FeatureCollection", features: windowFeatures });

    // Encuadrar el trazado completo al cambiar de ruta y liberar seguimiento GPS
    if (lastFittedRouteIdRef.current !== route.id) {
      lastFittedRouteIdRef.current = route.id;
      if (useNaftaStore.getState().isFollowingUser) {
        setIsFollowingUser(false);
      }
      const bounds = new maplibregl.LngLatBounds();
      for (const c of route.coordinates) bounds.extend(c);
      map.fitBounds(bounds, {
        padding: { top: 130, bottom: 280, left: 32, right: 32 },
        duration: 650,
      });
    }
  }, [route, windows, setIsFollowingUser]);

  // Actualizar pines arrastrables A (Partida) y B (Llegada) y waypoints intermedios
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const originWp = waypoints[0];
    if (originWp && originWp.lat !== null && originWp.lng !== null) {
      if (!originMarkerRef.current) {
        const marker = new maplibregl.Marker({
          element: createRoutePinElement("A", "#16a34a"),
          draggable: true,
        })
          .setLngLat([originWp.lng, originWp.lat])
          .addTo(map);
        marker.on("dragstart", () => {
          if (useNaftaStore.getState().isFollowingUser) {
            useNaftaStore.getState().setIsFollowingUser(false);
          }
        });
        marker.on("dragend", () => {
          const pos = marker.getLngLat();
          useNaftaStore.getState().setWaypointFromMap("origin", pos.lat, pos.lng);
        });
        originMarkerRef.current = marker;
      } else {
        originMarkerRef.current.setLngLat([originWp.lng, originWp.lat]);
      }
    } else if (originMarkerRef.current) {
      originMarkerRef.current.remove();
      originMarkerRef.current = null;
    }

    const destWp = waypoints[waypoints.length - 1];
    if (waypoints.length >= 2 && destWp && destWp.lat !== null && destWp.lng !== null) {
      if (!destMarkerRef.current) {
        const marker = new maplibregl.Marker({
          element: createRoutePinElement("B", "#dc2626"),
          draggable: true,
        })
          .setLngLat([destWp.lng, destWp.lat])
          .addTo(map);
        marker.on("dragstart", () => {
          if (useNaftaStore.getState().isFollowingUser) {
            useNaftaStore.getState().setIsFollowingUser(false);
          }
        });
        marker.on("dragend", () => {
          const pos = marker.getLngLat();
          useNaftaStore.getState().setWaypointFromMap("destination", pos.lat, pos.lng);
        });
        destMarkerRef.current = marker;
      } else {
        destMarkerRef.current.setLngLat([destWp.lng, destWp.lat]);
      }
    } else if (destMarkerRef.current) {
      destMarkerRef.current.remove();
      destMarkerRef.current = null;
    }

    const src = map.getSource("waypoints-src") as GeoJSONSource | undefined;
    if (!src) return;

    const intermediateValid = waypoints
      .slice(1, -1)
      .filter(
        (w): w is { id: string; label: string; lat: number; lng: number } =>
          w.lat !== null && w.lng !== null
      );
    src.setData({
      type: "FeatureCollection",
      features: intermediateValid.map((w) => ({
        type: "Feature",
        properties: {
          color: "#38bdf8",
        },
        geometry: { type: "Point", coordinates: [w.lng, w.lat] },
      })),
    });
  }, [waypoints]);

  // Limpiar popups y menú contextual de MapLibre al cambiar de categoría visible
  useEffect(() => {
    setLongPressMenu(null);
    const popups = containerRef.current?.querySelectorAll(".maplibregl-popup");
    popups?.forEach((el) => el.remove());
  }, [activeMapTab]);

  // Actualizar estaciones en el mapa (exclusivas de la pestaña Gasolina)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("stations-src") as GeoJSONSource | undefined;
    if (!src) return;

    src.setData(
      buildStationsGeoJson(results, selectedUid, plannedStopUids, activeMapTab === "fuel")
    );
  }, [results, selectedUid, plannedStopUids, activeMapTab]);

  // Actualizar marcadores de comida, paradas o atracciones según la pestaña activa
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("poi-src") as GeoJSONSource | undefined;
    if (!src) return;

    src.setData(
      buildPoisGeoJson(
        routePois,
        poiFilters,
        showPoiLayer,
        selectedPoiId,
        plannedPoiIds,
        route,
        activeMapTab
      )
    );
  }, [routePois, poiFilters, showPoiLayer, selectedPoiId, plannedPoiIds, route, activeMapTab]);

  // Actualizar marcadores de hoteles (exclusivos de la pestaña Hoteles)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("hotels-src") as GeoJSONSource | undefined;
    if (!src) return;

    src.setData(
      buildHotelsGeoJson(
        hotels,
        hotelFilters,
        showHotelsLayer,
        selectedHotelId,
        activeMapTab === "hotels"
      )
    );
  }, [hotels, hotelFilters, showHotelsLayer, selectedHotelId, activeMapTab]);

  // Encuadrar búsqueda de punto único (Gasolina, Hoteles, Atracciones, Comida o Paradas)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !singlePointMode || !singlePointTarget) return;

    const coords: [number, number][] = [[singlePointTarget.lon, singlePointTarget.lat]];
    if (activeMapTab === "fuel") {
      for (const r of results.slice(0, 30)) coords.push([r.station.lng, r.station.lat]);
    } else if (activeMapTab === "hotels") {
      for (const h of hotels.slice(0, 30)) coords.push([h.lon, h.lat]);
    } else if (activeMapTab === "attractions") {
      for (const p of routePois.filter((x) => x.category === "attraction").slice(0, 30)) {
        coords.push([p.lon, p.lat]);
      }
    } else if (activeMapTab === "stops") {
      for (const p of routePois.filter((x) => x.category === "rest_area").slice(0, 30)) {
        coords.push([p.lon, p.lat]);
      }
    } else if (activeMapTab === "food") {
      for (const p of routePois
        .filter((x) => x.category !== "attraction" && x.category !== "rest_area")
        .slice(0, 30)) {
        coords.push([p.lon, p.lat]);
      }
    }

    if (coords.length === 1) {
      map.easeTo({
        center: coords[0],
        zoom: searchDistanceKm <= 2 ? 13.5 : searchDistanceKm <= 5 ? 12.5 : searchDistanceKm <= 15 ? 11.2 : 10,
        padding: { top: 110, bottom: 260, left: 24, right: 24 },
        duration: 450,
      });
      return;
    }

    const bounds = new maplibregl.LngLatBounds();
    for (const c of coords) bounds.extend(c);
    map.fitBounds(bounds, {
      padding: { top: 120, bottom: 280, left: 32, right: 32 },
      maxZoom: 14,
      duration: 500,
    });
  }, [singlePointMode, singlePointTarget, activeMapTab, searchDistanceKm, results, hotels, routePois]);

  // Encuadrar hoteles una sola vez por búsqueda de lugar/proximidad cuando no hay ruta activa
  useEffect(() => {
    const map = mapRef.current;
    if (!map || route || hotelSearchMode === "route" || !hotelTarget) {
      if (!hotelTarget) lastHotelFitKeyRef.current = null;
      return;
    }

    const fitKey = `${hotelSearchMode}-${hotelTarget.lat.toFixed(4)}-${hotelTarget.lon.toFixed(4)}-${hotelRadiusKm}-${hotels.length}`;
    if (lastHotelFitKeyRef.current === fitKey) return;
    lastHotelFitKeyRef.current = fitKey;

    if (useNaftaStore.getState().isFollowingUser) {
      setIsFollowingUser(false);
    }

    if (hotels.length === 0) {
      map.easeTo({
        center: [hotelTarget.lon, hotelTarget.lat],
        zoom: 12,
        padding: { top: 110, bottom: 260, left: 24, right: 24 },
        duration: 500,
      });
      return;
    }

    const bounds = new maplibregl.LngLatBounds();
    bounds.extend([hotelTarget.lon, hotelTarget.lat]);
    for (const h of hotels.slice(0, 25)) {
      bounds.extend([h.lon, h.lat]);
    }
    map.fitBounds(bounds, {
      padding: { top: 120, bottom: 280, left: 32, right: 32 },
      maxZoom: 14,
      duration: 550,
    });
  }, [route, hotelSearchMode, hotelTarget, hotelRadiusKm, hotels, setIsFollowingUser]);

  // Actualizar marcador azul GPS; solo mueve la cámara si isFollowingUser está activo o en la primera lectura sin ruta
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const src = map.getSource("user-location-source") as GeoJSONSource | undefined;
    if (src) {
      src.setData(buildUserLocationGeoJson(userLocation));
    }

    if (!userLocation) return;

    if (!didInitialGpsCenterRef.current) {
      didInitialGpsCenterRef.current = true;
      if (!route && !nearbyMode && !hotelsMode && !isFollowingUser) {
        map.easeTo({
          center: [userLocation.lon, userLocation.lat],
          zoom: Math.max(map.getZoom(), 12.2),
          duration: 500,
        });
        return;
      }
    }

    if (isFollowingUser) {
      const hasBottomSheet = Boolean(route || singlePointMode || nearbyMode || hotelsMode);
      map.easeTo({
        center: [userLocation.lon, userLocation.lat],
        zoom: Math.max(map.getZoom(), 13.5),
        padding: { top: 100, bottom: hasBottomSheet ? 260 : 40, left: 20, right: 20 },
        duration: 450,
      });
    }
  }, [userLocation, isFollowingUser, route, nearbyMode, hotelsMode]);

  // Encuadrar estaciones en modo "Cerca de mí" una sola vez por búsqueda o cambio de radio
  useEffect(() => {
    const map = mapRef.current;
    if (!nearbyMode) {
      lastNearbyFitKeyRef.current = null;
      return;
    }
    if (!map || !userLocation) return;

    const fitKey = `${nearbyRadiusKm}-${results.length}-${results[0]?.station.uid ?? "empty"}`;
    if (lastNearbyFitKeyRef.current === fitKey) return;
    lastNearbyFitKeyRef.current = fitKey;

    if (results.length === 0) {
      map.easeTo({
        center: [userLocation.lon, userLocation.lat],
        zoom: 11.5,
        padding: { top: 110, bottom: 260, left: 24, right: 24 },
        duration: 500,
      });
      return;
    }

    const bounds = new maplibregl.LngLatBounds();
    bounds.extend([userLocation.lon, userLocation.lat]);
    for (const r of results.slice(0, 20)) {
      bounds.extend([r.station.lng, r.station.lat]);
    }
    map.fitBounds(bounds, {
      padding: { top: 120, bottom: 280, left: 32, right: 32 },
      maxZoom: 13.5,
      duration: 550,
    });
  }, [nearbyMode, nearbyRadiusKm, results, userLocation]);

  // Centrar suavemente solo cuando el usuario cambia la selección de estación o parada (nunca en ticks GPS)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedUid) return;
    const found = useNaftaStore.getState().results.find((r) => r.station.uid === selectedUid);
    if (found) {
      map.easeTo({
        center: [found.station.lng, found.station.lat],
        zoom: Math.max(map.getZoom(), 10.5),
        padding: { top: 90, bottom: 300, left: 20, right: 20 },
        duration: 450,
      });
    }
  }, [selectedUid, selectionSeq]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedPoiId) return;
    const found = useNaftaStore.getState().routePois.find((p) => p.id === selectedPoiId);
    if (found) {
      map.easeTo({
        center: [found.lon, found.lat],
        zoom: Math.max(map.getZoom(), 11),
        padding: { top: 90, bottom: 300, left: 20, right: 20 },
        duration: 450,
      });
    }
  }, [selectedPoiId, selectionSeq]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selectedHotelId) return;
    const found = useNaftaStore.getState().hotels.find((h) => h.id === selectedHotelId);
    if (found) {
      map.easeTo({
        center: [found.lon, found.lat],
        zoom: Math.max(map.getZoom(), 12.5),
        padding: { top: 90, bottom: 300, left: 20, right: 20 },
        duration: 450,
      });
    }
  }, [selectedHotelId, selectionSeq]);

  const handleCenterGps = async () => {
    const map = mapRef.current;
    if (isFollowingUser) {
      setIsFollowingUser(false);
      return;
    }
    setIsFollowingUser(true);

    if (userLocation && map) {
      const hasBottomSheet = Boolean(route || singlePointMode || nearbyMode || hotelsMode);
      map.flyTo({
        center: [userLocation.lon, userLocation.lat],
        zoom: Math.max(map.getZoom(), 14),
        padding: { top: 100, bottom: hasBottomSheet ? 260 : 40, left: 20, right: 20 },
        duration: 650,
      });
      return;
    }

    try {
      const pos = await getSingleGpsPosition();
      setUserLocation(pos);
      void startLiveGps();
      if (map) {
        const hasBottomSheet = Boolean(route || singlePointMode || nearbyMode || hotelsMode);
        map.flyTo({
          center: [pos.lon, pos.lat],
          zoom: Math.max(map.getZoom(), 14),
          padding: { top: 100, bottom: hasBottomSheet ? 260 : 40, left: 20, right: 20 },
          duration: 650,
        });
      }
    } catch {
      void startLiveGps();
    }
  };

  const handleFitRoute = () => {
    const map = mapRef.current;
    if (!map || !route || route.coordinates.length < 2) return;
    setIsFollowingUser(false);
    const bounds = new maplibregl.LngLatBounds();
    for (const c of route.coordinates) bounds.extend(c);
    map.fitBounds(bounds, {
      padding: { top: 130, bottom: 280, left: 32, right: 32 },
      duration: 600,
    });
  };

  const hasSheet = Boolean(route || singlePointMode || nearbyMode || hotelsMode);
  const gpsBtnBottomClass =
    hasSheet && sheetMode === "expanded"
      ? "hidden"
      : hasSheet && sheetMode === "half"
      ? "bottom-[56vh]"
      : hasSheet
      ? "bottom-28"
      : "bottom-24";

  return (
    <>
      <div ref={containerRef} className="absolute inset-0 w-full h-full" />

      {/* Leyenda flotante interactiva de colores de hoteles en el mapa */}
      {activeMapTab === "hotels" &&
        hotels.length > 0 &&
        showHotelsLayer &&
        !plannerExpanded &&
        sheetMode !== "expanded" &&
        hotelLegendItems.length > 0 && (
          <div className="fixed right-2.5 top-[max(calc(env(safe-area-inset-top)+82px),98px)] z-20 max-w-[195px]">
            {hotelLegendOpen ? (
              <div className="bg-slate-950/90 backdrop-blur-md border border-slate-700/90 rounded-xl p-2 shadow-2xl space-y-1.5">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[10px] font-bold uppercase tracking-wide text-slate-200 leading-tight">
                    Colores de hoteles
                  </span>
                  <button
                    type="button"
                    onClick={() => setHotelLegendOpen(false)}
                    aria-label="Ocultar leyenda de colores"
                    title="Ocultar leyenda"
                    className="text-slate-400 hover:text-white text-xs leading-none px-1"
                  >
                    ×
                  </button>
                </div>
                <div className="space-y-1">
                  {hotelLegendItems.map((item) => {
                    const active = hotelFilters.category === item.category;
                    return (
                      <button
                        key={item.category}
                        type="button"
                        onClick={() =>
                          setHotelFilters({ category: active ? null : item.category })
                        }
                        aria-pressed={active}
                        className={`w-full flex items-center justify-between gap-2 px-1.5 py-1 rounded-lg border text-left transition-colors ${
                          active
                            ? item.activePillClass
                            : "border-transparent hover:bg-slate-800/80 text-slate-200"
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <span
                            aria-hidden="true"
                            className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="text-[10px] leading-tight break-words">
                            {item.label}
                          </span>
                        </span>
                        <span className="text-[10px] font-mono text-slate-300 shrink-0">
                          {item.count}
                        </span>
                      </button>
                    );
                  })}
                </div>
                {hotelFilters.category !== null && (
                  <button
                    type="button"
                    onClick={() => setHotelFilters({ category: null })}
                    className="w-full py-1 px-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[10px] font-semibold text-slate-100 text-center"
                  >
                    Mostrar todos
                  </button>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setHotelLegendOpen(true)}
                aria-label="Mostrar leyenda de colores de hoteles"
                className="px-2.5 py-1.5 rounded-xl bg-slate-950/90 hover:bg-slate-900 backdrop-blur-md border border-slate-700/90 text-[11px] font-semibold text-slate-100 shadow-2xl flex items-center gap-1"
              >
                <span aria-hidden="true">🎨</span>
                <span>Colores</span>
              </button>
            )}
          </div>
        )}

      {/* Banner flotante cuando está activo el modo de selección en el mapa */}
      {mapPickMode && (
        <div className="fixed top-24 inset-x-0 z-40 flex justify-center px-3 pointer-events-none">
          <div
            className={`pointer-events-auto flex items-center gap-2.5 px-3.5 py-2 rounded-2xl border shadow-2xl backdrop-blur-md text-xs font-semibold ${
              mapPickMode === "origin"
                ? "bg-emerald-950/95 border-emerald-400/70 text-emerald-100"
                : "bg-rose-950/95 border-rose-400/70 text-rose-100"
            }`}
          >
            <span>
              {mapPickMode === "origin"
                ? "📍 Toca el mapa para fijar Partida (A)"
                : "📍 Toca el mapa para fijar Llegada (B)"}
            </span>
            <button
              type="button"
              onClick={() => setMapPickMode(null)}
              className="px-2.5 py-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-medium"
            >
              Cancelar
            </button>
          </div>
        </div>
      )}

      {/* Menú rápido tras pulsación larga (~500 ms) o clic derecho en el mapa */}
      {longPressMenu && (
        <div
          style={{
            left: `${Math.max(12, Math.min(window.innerWidth - 210, longPressMenu.x - 95))}px`,
            top: `${Math.max(95, Math.min(window.innerHeight - 150, longPressMenu.y - 115))}px`,
          }}
          className="fixed z-40 w-48 bg-slate-900/95 backdrop-blur-md border border-slate-700 rounded-2xl p-2 shadow-2xl space-y-1.5"
        >
          <div className="flex items-center justify-between px-1">
            <span className="text-[10px] font-mono text-slate-400">
              {longPressMenu.lat.toFixed(4)}, {longPressMenu.lng.toFixed(4)}
            </span>
            <button
              type="button"
              onClick={() => setLongPressMenu(null)}
              className="text-slate-400 hover:text-white text-xs px-1"
              aria-label="Cerrar menú"
            >
              ×
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setWaypointFromMap("origin", longPressMenu.lat, longPressMenu.lng);
              setLongPressMenu(null);
            }}
            className="w-full py-1.5 px-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-xs font-semibold text-left"
          >
            🟢 Fijar como Partida (A)
          </button>
          <button
            type="button"
            onClick={() => {
              setWaypointFromMap("destination", longPressMenu.lat, longPressMenu.lng);
              setLongPressMenu(null);
            }}
            className="w-full py-1.5 px-2.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/50 text-rose-200 text-xs font-semibold text-left"
          >
            🔴 Fijar como Llegada (B)
          </button>
        </div>
      )}

      <div className={`fixed left-3 ${gpsBtnBottomClass} z-30 flex items-center gap-2`}>
        <button
          type="button"
          onClick={() => void handleCenterGps()}
          title={isFollowingUser ? "Seguimiento GPS activo (toca para pausar)" : "Centrar en mi GPS"}
          aria-label="Centrar en mi GPS"
          className={`px-3 py-2.5 rounded-full border shadow-2xl backdrop-blur-md transition-all flex items-center gap-1.5 text-xs font-semibold ${
            isFollowingUser
              ? "bg-blue-600/95 border-blue-300/80 text-white ring-2 ring-blue-400/50"
              : "bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-100"
          }`}
        >
          <span aria-hidden="true">🎯</span>
          <span>{isFollowingUser ? "Siguiendo GPS" : "Centrar GPS"}</span>
        </button>

        {route && route.coordinates.length >= 2 && (
          <button
            type="button"
            onClick={handleFitRoute}
            title="Encuadrar el trayecto completo en el mapa"
            aria-label="Ver ruta completa"
            className="px-3 py-2.5 rounded-full border border-slate-700 bg-slate-900/90 hover:bg-slate-800 text-slate-100 shadow-2xl backdrop-blur-md transition-all flex items-center gap-1.5 text-xs font-semibold"
          >
            <span aria-hidden="true">🗺️</span>
            <span>Ver ruta</span>
          </button>
        )}
      </div>
    </>
  );
}
