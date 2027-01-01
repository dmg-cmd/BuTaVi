import type {
  HotelColorCategory,
  HotelFilters,
  HotelPlace,
  HotelTourismType,
} from "../types/hotel";
import type { ComputedRoute, UserLocation } from "../types/route";
import { haversineMeters } from "./geohash";
import { copyToClipboard, formatDecimalCoords, formatDmsCoords } from "./gpsFormatters";
import { projectUserOnRoute } from "./userDistance";

export const HOTEL_TYPE_LABELS: Record<HotelTourismType, string> = {
  hotel: "Hotel",
  motel: "Motel",
  guest_house: "Casa de huéspedes",
  hostel: "Hostal / Albergue",
  apartment: "Apartamento",
};

/** Devuelve la etiqueta legible en español del tipo de alojamiento. */
export function getHotelTypeLabel(tourismType: HotelTourismType): string {
  return HOTEL_TYPE_LABELS[tourismType];
}

export interface HotelVisualStyle {
  category: HotelColorCategory;
  shortLabel: string;
  label: string;
  color: string;
  strokeColor: string;
  labelColor: string;
  badgeClass: string;
  activePillClass: string;
}

export const HOTEL_VISUAL_STYLES: Record<HotelColorCategory, HotelVisualStyle> = {
  stars_5: {
    category: "stars_5",
    shortLabel: "5★",
    label: "5★ Lujo",
    color: "#eab308",
    strokeColor: "#713f12",
    labelColor: "#fef08a",
    badgeClass: "bg-yellow-400/20 text-yellow-200 border-yellow-400/60",
    activePillClass:
      "bg-yellow-400/30 text-yellow-100 border-yellow-300 ring-1 ring-yellow-300/60 font-semibold",
  },
  stars_4: {
    category: "stars_4",
    shortLabel: "4★",
    label: "4★ Superior",
    color: "#a855f7",
    strokeColor: "#3b0764",
    labelColor: "#e9d5ff",
    badgeClass: "bg-purple-500/20 text-purple-200 border-purple-400/60",
    activePillClass:
      "bg-purple-500/35 text-purple-100 border-purple-300 ring-1 ring-purple-300/60 font-semibold",
  },
  stars_3: {
    category: "stars_3",
    shortLabel: "3★",
    label: "3★ Estándar",
    color: "#3b82f6",
    strokeColor: "#1e3a8a",
    labelColor: "#bfdbfe",
    badgeClass: "bg-blue-500/20 text-blue-200 border-blue-400/60",
    activePillClass:
      "bg-blue-500/35 text-blue-100 border-blue-300 ring-1 ring-blue-300/60 font-semibold",
  },
  stars_2: {
    category: "stars_2",
    shortLabel: "2★",
    label: "2★ Básico",
    color: "#10b981",
    strokeColor: "#064e3b",
    labelColor: "#a7f3d0",
    badgeClass: "bg-emerald-500/20 text-emerald-200 border-emerald-400/60",
    activePillClass:
      "bg-emerald-500/35 text-emerald-100 border-emerald-300 ring-1 ring-emerald-300/60 font-semibold",
  },
  stars_1: {
    category: "stars_1",
    shortLabel: "1★",
    label: "1★ Económico",
    color: "#f97316",
    strokeColor: "#7c2d12",
    labelColor: "#fed7aa",
    badgeClass: "bg-orange-500/20 text-orange-200 border-orange-400/60",
    activePillClass:
      "bg-orange-500/35 text-orange-100 border-orange-300 ring-1 ring-orange-300/60 font-semibold",
  },
  hotel_unrated: {
    category: "hotel_unrated",
    shortLabel: "Hotel s/★",
    label: "Hotel (sin ★)",
    color: "#94a3b8",
    strokeColor: "#1e293b",
    labelColor: "#e2e8f0",
    badgeClass: "bg-slate-400/20 text-slate-200 border-slate-400/50",
    activePillClass:
      "bg-slate-500/35 text-white border-slate-300 ring-1 ring-slate-300/60 font-semibold",
  },
  hostel_motel: {
    category: "hostel_motel",
    shortLabel: "Hostal / Motel",
    label: "Hostal / Motel",
    color: "#ec4899",
    strokeColor: "#831843",
    labelColor: "#fbcfe8",
    badgeClass: "bg-pink-500/20 text-pink-200 border-pink-400/60",
    activePillClass:
      "bg-pink-500/35 text-pink-100 border-pink-300 ring-1 ring-pink-300/60 font-semibold",
  },
  guest_apartment: {
    category: "guest_apartment",
    shortLabel: "Casa / Apto",
    label: "Casa / Apartamento",
    color: "#14b8a6",
    strokeColor: "#134e4a",
    labelColor: "#99f6e4",
    badgeClass: "bg-teal-500/20 text-teal-200 border-teal-400/60",
    activePillClass:
      "bg-teal-500/35 text-teal-100 border-teal-300 ring-1 ring-teal-300/60 font-semibold",
  },
};

export const HOTEL_COLOR_LEGEND: HotelVisualStyle[] = [
  HOTEL_VISUAL_STYLES.stars_5,
  HOTEL_VISUAL_STYLES.stars_4,
  HOTEL_VISUAL_STYLES.stars_3,
  HOTEL_VISUAL_STYLES.stars_2,
  HOTEL_VISUAL_STYLES.stars_1,
  HOTEL_VISUAL_STYLES.hotel_unrated,
  HOTEL_VISUAL_STYLES.hostel_motel,
  HOTEL_VISUAL_STYLES.guest_apartment,
];

/** Determina la categoría visual (color) de un hotel según sus estrellas o tipo de alojamiento. */
export function getHotelColorCategory(
  hotel: Pick<HotelPlace, "stars" | "tourismType">
): HotelColorCategory {
  if (hotel.stars === 5) return "stars_5";
  if (hotel.stars === 4) return "stars_4";
  if (hotel.stars === 3) return "stars_3";
  if (hotel.stars === 2) return "stars_2";
  if (hotel.stars === 1) return "stars_1";
  if (hotel.tourismType === "hostel" || hotel.tourismType === "motel") {
    return "hostel_motel";
  }
  if (hotel.tourismType === "guest_house" || hotel.tourismType === "apartment") {
    return "guest_apartment";
  }
  return "hotel_unrated";
}

/** Devuelve el estilo visual completo (colores y etiquetas) correspondiente al hotel. */
export function getHotelVisualStyle(
  hotel: Pick<HotelPlace, "stars" | "tourismType">
): HotelVisualStyle {
  return HOTEL_VISUAL_STYLES[getHotelColorCategory(hotel)];
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function toLocalIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** Devuelve las fechas locales de entrada (hoy) y salida (mañana) en formato YYYY-MM-DD. */
export function getTodayTomorrowIso(): { today: string; tomorrow: string } {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return {
    today: toLocalIsoDate(now),
    tomorrow: toLocalIsoDate(next),
  };
}

/** Genera enlaces directos con fechas check-in hoy y check-out mañana en Google Hotels y Booking. */
export function buildHotelPriceLinks(hotel: HotelPlace): {
  googleHotels: string;
  booking: string;
  today: string;
  tomorrow: string;
} {
  const { today, tomorrow } = getTodayTomorrowIso();
  const query = [hotel.name, hotel.address.city].filter(Boolean).join(" ").trim();
  const encoded = encodeURIComponent(query);

  return {
    googleHotels: `https://www.google.com/travel/hotels?q=${encoded}&checkin=${today}&checkout=${tomorrow}`,
    booking: `https://www.booking.com/searchresults.html?ss=${encoded}&checkin=${today}&checkout=${tomorrow}`,
    today,
    tomorrow,
  };
}

/** Enriquece la lista de hoteles con `kmFromMe` e `isBehindUser` respecto a la ruta y GPS actual. */
export function enrichHotelsWithUserLocation(
  hotels: HotelPlace[],
  route: ComputedRoute | null,
  userLocation: UserLocation | null
): HotelPlace[] {
  if (!userLocation || hotels.length === 0) return hotels;

  let userKmOnRoute = 0;
  let onRoute = false;

  if (route && route.coordinates.length >= 2) {
    const proj = projectUserOnRoute(route, userLocation);
    userKmOnRoute = proj.userKmOnRoute;
    onRoute = proj.distToRouteM <= 15000;
  }

  return hotels.map((h) => {
    const distM = haversineMeters([userLocation.lon, userLocation.lat], [h.lon, h.lat]);
    const kmFromMe = Number((distM / 1000).toFixed(1));
    const isBehindUser =
      route && onRoute && h.kmFromOrigin !== null && h.kmFromOrigin !== undefined
        ? h.kmFromOrigin - userKmOnRoute < -0.3
        : false;
    return {
      ...h,
      kmFromMe,
      isBehindUser,
    };
  });
}

function normalizeText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Filtra y ordena hoteles según texto, estrellas, parking/wifi, cadena y criterio elegido. */
export function filterAndSortHotels(
  hotels: HotelPlace[],
  filters: HotelFilters
): HotelPlace[] {
  const normQuery = normalizeText(filters.query);
  const normBrand = filters.brand ? normalizeText(filters.brand) : null;

  const filtered = hotels.filter((h) => {
    if (filters.minStars > 0 && (h.stars ?? 0) < filters.minStars) return false;
    if (filters.category && getHotelColorCategory(h) !== filters.category) return false;
    if (filters.onlyParking && !h.parking) return false;
    if (filters.onlyWifi && !h.wifi) return false;
    if (normBrand) {
      const hBrand = h.brand ? normalizeText(h.brand) : "";
      if (hBrand !== normBrand) return false;
    }
    if (normQuery) {
      const haystack = normalizeText(
        [
          h.name,
          h.brand ?? "",
          h.address.city,
          h.address.postcode,
          h.address.street,
        ].join(" ")
      );
      if (!haystack.includes(normQuery)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  if (filters.sortBy === "stars") {
    sorted.sort((a, b) => {
      const diff = (b.stars ?? 0) - (a.stars ?? 0);
      return diff !== 0 ? diff : a.kmFromTarget - b.kmFromTarget;
    });
  } else if (filters.sortBy === "route") {
    sorted.sort(
      (a, b) =>
        (a.kmFromOrigin ?? a.kmFromTarget) - (b.kmFromOrigin ?? b.kmFromTarget)
    );
  } else {
    sorted.sort((a, b) => a.kmFromTarget - b.kmFromTarget);
  }
  return sorted;
}

/** Comparte un hotel (coordenadas Decimal/DMS, dirección y enlace Google Hotels) o lo copia. */
export async function shareHotelDestination(
  hotel: HotelPlace
): Promise<"shared" | "copied" | "failed"> {
  const dec = formatDecimalCoords(hotel.lat, hotel.lon);
  const dms = formatDmsCoords(hotel.lat, hotel.lon);
  const { googleHotels, today, tomorrow } = buildHotelPriceLinks(hotel);
  const mapsUrl = `https://maps.google.com/?q=${hotel.lat.toFixed(6)},${hotel.lon.toFixed(6)}`;
  const addrParts = [
    hotel.address.street || hotel.name,
    [hotel.address.postcode, hotel.address.city].filter(Boolean).join(" "),
  ].filter(Boolean);

  const lines = [
    `${hotel.name}${hotel.stars ? ` (${hotel.stars}★)` : ""}`,
    `Dirección: ${addrParts.join(", ")}`,
    hotel.phone ? `Tel: ${hotel.phone}` : null,
    `GPS Decimal: ${dec}`,
    `GPS Sexagesimal: ${dms}`,
    `Precios (${today} → ${tomorrow}): ${googleHotels}`,
  ].filter((x): x is string => Boolean(x));

  const payload = {
    title: `Hotel BuTaVi: ${hotel.name}`,
    text: lines.join("\n"),
    url: mapsUrl,
  };

  if (typeof navigator.share === "function") {
    try {
      await navigator.share(payload);
      return "shared";
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        return "failed";
      }
    }
  }
  const copied = await copyToClipboard(`${payload.text}\n${payload.url}`);
  return copied ? "copied" : "failed";
}
