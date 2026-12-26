import type { HotelFilters, HotelPlace } from "../types/hotel";
import type { ComputedRoute, UserLocation } from "../types/route";
import { haversineMeters } from "./geohash";
import { copyToClipboard, formatDecimalCoords, formatDmsCoords } from "./gpsFormatters";
import { projectUserOnRoute } from "./userDistance";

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
