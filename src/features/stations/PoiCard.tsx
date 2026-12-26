import { useState } from "react";
import {
  Bookmark,
  Check,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  Globe,
  MapPin,
  Navigation,
  Share2,
} from "lucide-react";
import { useNaftaStore } from "../../app/store";
import type { PoiCategory, RoutePoiPlace } from "../../types/poi";
import { formatKm, formatKmFromMe, formatPricePerLiter } from "../../utils/formatters";
import {
  copyToClipboard,
  formatDecimalCoords,
  formatDmsCoords,
  sharePoiDestination,
} from "../../utils/gpsFormatters";
import { evaluateOpeningAtEta } from "../../utils/openingHoursEval";
import { estimatePoiEtaIso } from "../../utils/userDistance";
import {
  buildPointNavigationLinks,
  openExternalUrl,
  openInGoogleMaps,
} from "./navigationLinks";

const CATEGORY_META: Record<
  PoiCategory,
  { emoji: string; label: string; badgeClass: string }
> = {
  fast_food: {
    emoji: "🍔",
    label: "Comida rápida",
    badgeClass: "bg-orange-500/20 text-orange-200 border-orange-400/40",
  },
  restaurant: {
    emoji: "🍽️",
    label: "Restaurante",
    badgeClass: "bg-amber-500/20 text-amber-200 border-amber-400/40",
  },
  cafe_bakery: {
    emoji: "🥐",
    label: "Café / Panadería",
    badgeClass: "bg-yellow-500/20 text-yellow-200 border-yellow-400/40",
  },
  rest_area: {
    emoji: "🅿️",
    label: "Área descanso",
    badgeClass: "bg-sky-500/20 text-sky-200 border-sky-400/40",
  },
  attraction: {
    emoji: "🏛️",
    label: "Atracción",
    badgeClass: "bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/40",
  },
};

interface PoiCardProps {
  place: RoutePoiPlace;
  selected: boolean;
  onSelect: () => void;
  /** Cuando es true (ej. en Hoja de ruta), mantiene visible el bloque GPS del auto. */
  roadbookMode?: boolean;
}

function formatCuisineLabel(cuisine: string | null): string | null {
  if (!cuisine) return null;
  const parts = cuisine
    .split(";")
    .map((p) => p.trim().replace(/_/g, " "))
    .filter(Boolean)
    .slice(0, 2);
  return parts.length > 0 ? parts.join(", ") : null;
}

export function PoiCard({
  place,
  selected,
  onSelect,
  roadbookMode = false,
}: PoiCardProps) {
  const waypoints = useNaftaStore((s) => s.waypoints);
  const route = useNaftaStore((s) => s.route);
  const plannedPoiIds = useNaftaStore((s) => s.plannedPoiIds);
  const togglePlannedPoi = useNaftaStore((s) => s.togglePlannedPoi);
  const selectStationFromMap = useNaftaStore((s) => s.selectStationFromMap);

  const [copiedField, setCopiedField] = useState<"dec" | "dms" | "addr" | "quickCoords" | null>(
    null
  );
  const [shareFeedback, setShareFeedback] = useState<"shared" | "copied" | null>(null);

  const isPlanned = plannedPoiIds.includes(place.id);
  const showDetails = selected || roadbookMode;
  const meta = CATEGORY_META[place.category];
  const categoryBadgeLabel =
    place.category === "attraction" && place.subtypeLabel
      ? place.subtypeLabel
      : meta.label;

  const attractionEtaIso =
    place.category === "attraction" ? estimatePoiEtaIso(place, route) : null;

  const attractionOpenStatus =
    place.category === "attraction" && attractionEtaIso
      ? evaluateOpeningAtEta(place.openingHours, false, attractionEtaIso)
      : null;

  const originWp = waypoints[0];
  const destWp = waypoints[waypoints.length - 1];
  const originCoord =
    originWp?.lat !== null && originWp?.lng !== null
      ? { lat: originWp.lat, lng: originWp.lng }
      : null;
  const destCoord =
    destWp?.lat !== null && destWp?.lng !== null
      ? { lat: destWp.lat, lng: destWp.lng }
      : null;

  const displayName = place.brand || place.name;
  const subtitleName = place.brand && place.name !== place.brand ? place.name : null;
  const cuisineLabel = formatCuisineLabel(place.cuisine);

  const navLinks = buildPointNavigationLinks(
    place.lat,
    place.lon,
    displayName,
    originCoord,
    destCoord
  );

  const decimalCoords = formatDecimalCoords(place.lat, place.lon);
  const dmsCoords = formatDmsCoords(place.lat, place.lon);
  const streetText = place.address.street || place.name;
  const postcodeText = place.address.postcode || "—";
  const cityText = place.address.city || "—";

  const handleCopy = async (
    e: React.MouseEvent,
    field: "dec" | "dms" | "addr" | "quickCoords",
    text: string
  ) => {
    e.stopPropagation();
    const ok = await copyToClipboard(text);
    if (ok) {
      setCopiedField(field);
      setTimeout(() => setCopiedField(null), 1800);
    }
  };

  const handleShare = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const res = await sharePoiDestination(place);
    if (res === "shared" || res === "copied") {
      setShareFeedback(res);
      setTimeout(() => setShareFeedback(null), 2000);
    }
  };

  return (
    <div
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === "Enter" && onSelect()}
      className={`rounded-xl border p-3 transition-colors cursor-pointer ${
        selected
          ? "bg-slate-800 border-orange-400 ring-2 ring-orange-400/75 shadow-xl shadow-orange-500/15"
          : isPlanned
          ? "bg-slate-900/95 border-amber-400/50"
          : place.isBehindUser
          ? "bg-slate-900/65 border-slate-800/80 opacity-80 hover:opacity-100 hover:border-slate-700"
          : "bg-slate-900/90 border-slate-800 hover:border-slate-700"
      }`}
    >
      {/* Fila resumen compacta */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span aria-hidden="true" className="text-xs">
              {meta.emoji}
            </span>
            <span className="text-xs font-semibold text-white truncate">{displayName}</span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded border ${meta.badgeClass}`}>
              {categoryBadgeLabel}
            </span>
            {place.category === "attraction" && attractionOpenStatus && (
              <span
                className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${
                  attractionOpenStatus === "OPEN"
                    ? "bg-emerald-500/20 text-emerald-200 border-emerald-400/45"
                    : attractionOpenStatus === "CLOSED"
                    ? "bg-rose-500/20 text-rose-200 border-rose-400/45"
                    : "bg-slate-800 text-slate-300 border-slate-700"
                }`}
              >
                {attractionOpenStatus === "OPEN"
                  ? "Abierto"
                  : attractionOpenStatus === "CLOSED"
                  ? "Cerrado"
                  : "Sin horario registrado"}
              </span>
            )}
            {place.category === "attraction" && place.visitable === "no" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 border border-rose-400/45 font-semibold">
                No visitable / Privado
              </span>
            )}
            {place.category === "attraction" && place.fee === "no" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-200 border border-emerald-400/45 font-semibold">
                Gratis
              </span>
            )}
            {place.category === "attraction" && place.fee === "yes" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/45 font-semibold">
                De pago
              </span>
            )}
            {isPlanned && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 border border-amber-400/40 font-semibold">
                Parada planificada
              </span>
            )}
            {place.driveThrough && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-200 border border-sky-400/40 font-semibold">
                🚗 Drive
              </span>
            )}
            {place.takeaway && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                🥡 Llevar
              </span>
            )}
            {(place.toilets || place.wheelchair) && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                {place.toilets ? "🚻 Baños" : "♿ Accesible"}
              </span>
            )}
            {place.nearbyStation && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  selectStationFromMap(place.nearbyStation!.uid);
                }}
                className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/45 font-medium"
                title="Abrir gasolinera cercana"
              >
                ⛽ {place.nearbyStation.isCheap ? "Gasolinera barata" : "Gasolinera"} a{" "}
                {place.nearbyStation.distanceM} m (
                {formatPricePerLiter(place.nearbyStation.unitPriceEur)})
              </button>
            )}
          </div>

          {(subtitleName || cuisineLabel || place.address.city) && (
            <div className="mt-0.5 text-[11px] text-slate-400 truncate">
              {[subtitleName, cuisineLabel, place.address.city].filter(Boolean).join(" · ")}
            </div>
          )}

          <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400 flex-wrap">
            <span className="text-orange-300 font-medium">Km {formatKm(place.kmFromOrigin)}</span>
            <span>· a {place.perpendicularDistanceM} m de la ruta</span>
            {place.kmFromMe !== undefined && place.kmFromMe !== null && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                  place.isBehindUser
                    ? "bg-slate-800 text-slate-400 border-slate-700"
                    : "bg-sky-500/15 text-sky-300 border-sky-500/35"
                }`}
              >
                A {formatKmFromMe(place.kmFromMe)} de ti
                {place.routeDeltaKm !== null && place.routeDeltaKm !== undefined
                  ? place.isBehindUser
                    ? " · Ya atrás"
                    : " · Por delante"
                  : ""}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Detalle expandido con Datos para GPS del auto */}
      {showDetails && (
        <div
          className="mt-3 pt-3 border-t border-slate-700/80 space-y-2.5 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Botón de Parada planificada + Compartir destino */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => togglePlannedPoi(place.id)}
              className={`flex-1 py-2 px-2.5 rounded-xl border font-semibold text-[11px] flex items-center justify-center gap-1.5 transition-colors ${
                isPlanned
                  ? "bg-amber-400/20 border-amber-400/60 text-amber-200"
                  : "bg-slate-800 hover:bg-slate-700 border-slate-700 text-slate-200"
              }`}
            >
              <Bookmark className={`w-3.5 h-3.5 ${isPlanned ? "fill-amber-300 text-amber-300" : ""}`} />
              <span>{isPlanned ? "Quitar parada planificada" : "Marcar parada planificada"}</span>
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="py-2 px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 shrink-0"
            >
              {shareFeedback ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Share2 className="w-3.5 h-3.5" />
              )}
              <span>
                {shareFeedback === "shared"
                  ? "Compartido"
                  : shareFeedback === "copied"
                  ? "Copiado"
                  : "Compartir destino"}
              </span>
            </button>
          </div>

          {place.nearbyStation && (
            <button
              type="button"
              onClick={() => selectStationFromMap(place.nearbyStation!.uid)}
              className="w-full py-2 px-2.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-200 font-semibold text-[11px] truncate text-left"
            >
              ⛽ Gasolinera junto a esta parada: {place.nearbyStation.name} (
              {place.nearbyStation.distanceM} m ·{" "}
              {formatPricePerLiter(place.nearbyStation.unitPriceEur)})
            </button>
          )}

          {/* Bloque destacado: Datos para GPS del auto */}
          <div className="rounded-xl bg-slate-950/90 border border-orange-500/35 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-orange-300">
                <Compass className="w-3.5 h-3.5" />
                <span>Datos para GPS del auto</span>
              </div>
              <button
                type="button"
                onClick={(e) =>
                  handleCopy(e, "addr", `${streetText}, ${postcodeText} ${cityText}`.trim())
                }
                className="text-[10px] text-slate-400 hover:text-white flex items-center gap-1"
              >
                {copiedField === "addr" ? (
                  <>
                    <Check className="w-3 h-3 text-emerald-400" />
                    <span className="text-emerald-400">Dirección copiada</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3 h-3" />
                    <span>Copiar dir.</span>
                  </>
                )}
              </button>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 bg-slate-900 rounded-lg px-2.5 py-1.5 border border-slate-800">
                <div className="min-w-0">
                  <div className="text-[10px] text-slate-400">Decimal</div>
                  <div className="font-mono text-xs font-semibold text-white select-all truncate">
                    {decimalCoords}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleCopy(e, "dec", decimalCoords)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 flex items-center gap-1 shrink-0"
                >
                  {copiedField === "dec" ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400">Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 bg-slate-900 rounded-lg px-2.5 py-1.5 border border-slate-800">
                <div className="min-w-0">
                  <div className="text-[10px] text-slate-400">Sexagesimal (DMS)</div>
                  <div className="font-mono text-xs font-semibold text-amber-200 select-all truncate">
                    {dmsCoords}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleCopy(e, "dms", dmsCoords)}
                  className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 flex items-center gap-1 shrink-0"
                >
                  {copiedField === "dms" ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-400" />
                      <span className="text-emerald-400">Copiado</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Copiar</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Dirección postal estructurada */}
            <div className="grid grid-cols-2 gap-1.5 text-[11px] pt-0.5">
              <div className="bg-slate-900/70 rounded-lg px-2 py-1 border border-slate-800/80">
                <span className="block text-[9px] uppercase text-slate-500">Vía / Dirección</span>
                <span className="text-slate-200 font-medium break-words">{streetText}</span>
              </div>
              <div className="bg-slate-900/70 rounded-lg px-2 py-1 border border-slate-800/80">
                <span className="block text-[9px] uppercase text-slate-500">C.P. y Localidad</span>
                <span className="text-slate-200 font-medium break-words">
                  {postcodeText} · {cityText}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 gap-2">
            <span className="flex items-center gap-1 truncate">
              <Clock className="w-3 h-3 shrink-0" />
              {place.openingHours || "Horario no informado"}
            </span>
            <span className="text-orange-300/90 font-medium whitespace-nowrap">
              OSM offline ✓
            </span>
          </div>

          {place.website && (
            <button
              type="button"
              onClick={() => void openExternalUrl(place.website!)}
              className="w-full py-1.5 px-2.5 rounded-lg bg-fuchsia-500/15 hover:bg-fuchsia-500/25 border border-fuchsia-400/40 text-fuchsia-200 text-[11px] font-medium flex items-center justify-center gap-1.5"
            >
              <Globe className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Web oficial</span>
            </button>
          )}

          {/* Botones de navegación externa */}
          <div className="space-y-1.5 pt-1">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void openInGoogleMaps({
                    lat: place.lat,
                    lng: place.lon,
                    label: displayName,
                    mode: "navigate",
                  })
                }
                className="py-2 px-2 rounded-xl bg-orange-500 hover:bg-orange-400 text-slate-950 font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Navegar en Maps</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void openInGoogleMaps({
                    lat: place.lat,
                    lng: place.lon,
                    label: displayName,
                    mode: "view",
                  })
                }
                className="py-2 px-2 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <MapPin className="w-3.5 h-3.5" />
                <span>Ver en Maps</span>
              </button>
              <button
                type="button"
                onClick={() => void openExternalUrl(navLinks.waze)}
                className="py-2 px-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Waze</span>
              </button>
            </div>
            <button
              type="button"
              onClick={(e) =>
                handleCopy(
                  e,
                  "quickCoords",
                  `${place.lat.toFixed(6)}, ${place.lon.toFixed(6)}`
                )
              }
              className="w-full py-1.5 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 text-[11px] font-medium flex items-center justify-center gap-1.5"
            >
              {copiedField === "quickCoords" ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400">Copiado</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copiar coordenadas</span>
                </>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
