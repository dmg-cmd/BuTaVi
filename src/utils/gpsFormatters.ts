import type { StationCompact } from "../types/cdn";
import type { PoiCategory, RoutePoiPlace } from "../types/poi";
import type { RouteStationResult } from "../types/route";
import { formatEtaTime, formatKm, formatPricePerLiter } from "./formatters";

/** Formatea coordenadas en grados decimales con 5 decimales: "48.89420, 2.43810". */
export function formatDecimalCoords(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function toDmsComponent(value: number, posHem: string, negHem: string): string {
  const hem = value >= 0 ? posHem : negHem;
  const abs = Math.abs(value);
  const deg = Math.floor(abs);
  const minFloat = (abs - deg) * 60;
  const min = Math.floor(minFloat);
  const sec = (minFloat - min) * 60;
  return `${deg}°${String(min).padStart(2, "0")}'${sec.toFixed(1).padStart(4, "0")}"${hem}`;
}

/** Formatea coordenadas en sexagesimal (DMS): 48°53'39.1"N 2°26'17.2"E. */
export function formatDmsCoords(lat: number, lng: number): string {
  return `${toDmsComponent(lat, "N", "S")} ${toDmsComponent(lng, "E", "W")}`;
}

export interface StructuredPostalAddress {
  street: string;
  postalCode: string;
  locality: string;
  marginRef: string;
}

/**
 * Extrae vía/carretera, código postal, localidad y referencia de margen/acceso
 * desde la dirección normalizada de la estación (ES, FR y PT).
 */
export function parseStructuredAddress(station: StationCompact): StructuredPostalAddress {
  const raw = (station.addr || "").trim();
  const commaIdx = raw.lastIndexOf(",");
  let street = raw;
  let tail = "";
  if (commaIdx !== -1) {
    street = raw.slice(0, commaIdx).trim();
    tail = raw.slice(commaIdx + 1).trim();
  }

  let postalCode = "—";
  let locality = tail || "—";

  // Patrón Portugal (NNNN-NNN) o España/Francia (5 dígitos)
  const cpMatch = tail.match(/\b(\d{4}-\d{3}|\d{5})\b/);
  if (cpMatch) {
    postalCode = cpMatch[1];
    locality = tail.replace(cpMatch[0], "").trim() || "—";
  }

  let marginRef = "Carretera convencional";
  if (station.margin === "D") marginRef = "Margen derecho";
  else if (station.margin === "I") marginRef = "Margen izquierdo";
  else if (station.margin === "N") marginRef = "Acceso / rotonda";
  else if (station.hw) marginRef = "Área de autopista";

  if (station.hw && station.margin && station.margin !== "N") {
    marginRef = `${marginRef} (Autopista)`;
  }

  return {
    street: street || station.name,
    postalCode,
    locality,
    marginRef,
  };
}

/** Copia texto al portapapeles con fallback para WebView Android sin permisos Clipboard API. */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Continuar con fallback DOM
  }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export function buildSharePayload(item: RouteStationResult): {
  title: string;
  text: string;
  url: string;
} {
  const name = item.station.brand || item.station.name;
  const dec = formatDecimalCoords(item.station.lat, item.station.lng);
  const dms = formatDmsCoords(item.station.lat, item.station.lng);
  const structured = parseStructuredAddress(item.station);
  const url = `https://maps.google.com/?q=${item.station.lat.toFixed(6)},${item.station.lng.toFixed(6)}`;

  const distanceLine = item.isNearbyResult
    ? `A ${(item.kmFromMe ?? item.kmFromOrigin).toFixed(1).replace(".", ",")} km de tu ubicación`
    : `Km ${formatKm(item.kmFromOrigin)} · ETA ${formatEtaTime(item.etaIso)}`;

  const text = [
    `${name} (${item.station.cc}) — ${formatPricePerLiter(item.unitPriceEur)}`,
    distanceLine,
    `Vía: ${structured.street}`,
    `CP / Localidad: ${structured.postalCode} ${structured.locality} (${structured.marginRef})`,
    `GPS Decimal: ${dec}`,
    `GPS Sexagesimal: ${dms}`,
  ].join("\n");

  return {
    title: `Parada BuTaVi: ${name}`,
    text,
    url,
  };
}

/** Comparte destino con Web Share API o lo copia al portapapeles como respaldo. */
export async function shareDestination(
  item: RouteStationResult
): Promise<"shared" | "copied" | "failed"> {
  const payload = buildSharePayload(item);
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

const POI_CATEGORY_NAMES: Record<PoiCategory, string> = {
  fast_food: "Comida rápida",
  restaurant: "Restaurante",
  cafe_bakery: "Café / Panadería",
  rest_area: "Área de descanso",
  attraction: "Atracción",
};

/** Construye el mensaje y enlace para compartir un punto de interés o restaurante en ruta. */
export function buildPoiSharePayload(place: RoutePoiPlace): {
  title: string;
  text: string;
  url: string;
} {
  const titleName = place.brand && place.name !== place.brand ? `${place.brand} (${place.name})` : place.name;
  const dec = formatDecimalCoords(place.lat, place.lon);
  const dms = formatDmsCoords(place.lat, place.lon);
  const url = `https://maps.google.com/?q=${place.lat.toFixed(6)},${place.lon.toFixed(6)}`;

  const addrParts = [
    place.address.street || place.name,
    [place.address.postcode, place.address.city].filter(Boolean).join(" "),
  ].filter(Boolean);

  const tags: string[] = [POI_CATEGORY_NAMES[place.category]];
  if (place.driveThrough) tags.push("Drive");
  if (place.takeaway) tags.push("Para llevar");
  if (place.toilets) tags.push("Baños");
  if (place.wheelchair) tags.push("Accesible");

  const lines = [
    `${titleName} (${tags.join(" · ")}) — Km ${formatKm(place.kmFromOrigin)}`,
  ];
  if (place.nearbyStation) {
    lines.push(
      `Gasolinera cercana: ${place.nearbyStation.name} (${formatPricePerLiter(place.nearbyStation.unitPriceEur)}) a ${place.nearbyStation.distanceM} m`
    );
  }
  if (place.openingHours) {
    lines.push(`Horario: ${place.openingHours}`);
  }
  lines.push(
    `Dirección: ${addrParts.join(", ")}`,
    `GPS Decimal: ${dec}`,
    `GPS Sexagesimal: ${dms}`
  );

  return {
    title: `Parada BuTaVi: ${titleName}`,
    text: lines.join("\n"),
    url,
  };
}

/** Comparte destino POI con Web Share API o lo copia al portapapeles como respaldo. */
export async function sharePoiDestination(
  place: RoutePoiPlace
): Promise<"shared" | "copied" | "failed"> {
  const payload = buildPoiSharePayload(place);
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

export const buildFastFoodSharePayload = buildPoiSharePayload;
export const shareFastFoodDestination = sharePoiDestination;

/** Genera un resumen completo de la Hoja de Ruta (gasolineras + paradas) para compartir o copiar. */
export function buildRoadbookText(
  routeName: string,
  totalKm: number,
  stops: RouteStationResult[],
  pois: RoutePoiPlace[] = []
): string {
  type CombinedEntry =
    | { kind: "station"; km: number; item: RouteStationResult }
    | { kind: "poi"; km: number; item: RoutePoiPlace };

  const combined: CombinedEntry[] = [
    ...stops.map((st) => ({ kind: "station" as const, km: st.kmFromOrigin, item: st })),
    ...pois.map((p) => ({ kind: "poi" as const, km: p.kmFromOrigin, item: p })),
  ].sort((a, b) => a.km - b.km);

  const lines: string[] = [
    `Hoja de ruta BuTaVi: ${routeName} (${formatKm(totalKm)})`,
    `Paradas planificadas: ${combined.length}`,
    "",
  ];
  let prevKm = 0;
  combined.forEach((entry, idx) => {
    const legKm = Math.max(0, entry.km - prevKm);
    prevKm = entry.km;
    if (entry.kind === "station") {
      const st = entry.item;
      const dec = formatDecimalCoords(st.station.lat, st.station.lng);
      const dms = formatDmsCoords(st.station.lat, st.station.lng);
      const s = parseStructuredAddress(st.station);
      lines.push(
        `Parada ${idx + 1} [⛽ Gasolinera]: ${st.station.brand || st.station.name} (${formatPricePerLiter(st.unitPriceEur)})`,
        `  Km ${formatKm(st.kmFromOrigin)} (+${formatKm(legKm)} desde punto anterior) · ETA ${formatEtaTime(st.etaIso)}`,
        `  Dir: ${s.street}, ${s.postalCode} ${s.locality} [${s.marginRef}]`,
        `  Decimal: ${dec} | DMS: ${dms}`
      );
    } else {
      const p = entry.item;
      const dec = formatDecimalCoords(p.lat, p.lon);
      const dms = formatDmsCoords(p.lat, p.lon);
      const street = p.address.street || p.name;
      lines.push(
        `Parada ${idx + 1} [${POI_CATEGORY_NAMES[p.category]}]: ${p.brand || p.name}`,
        `  Km ${formatKm(p.kmFromOrigin)} (+${formatKm(legKm)} desde punto anterior)`,
        `  Dir: ${street}, ${p.address.postcode || "—"} ${p.address.city || "—"}`,
        `  Decimal: ${dec} | DMS: ${dms}`
      );
    }
  });
  return lines.join("\n");
}
