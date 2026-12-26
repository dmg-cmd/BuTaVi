import { useState } from "react";
import {
  AlertTriangle,
  Bookmark,
  Check,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  MapPin,
  Navigation,
  Route,
  Share2,
} from "lucide-react";
import { useNaftaStore } from "../../app/store";
import type { RouteStationResult } from "../../types/route";
import {
  formatDurationMin,
  formatEtaTime,
  formatEur,
  formatFreshness,
  formatKm,
  formatKmFromMe,
  formatPricePerLiter,
} from "../../utils/formatters";
import {
  copyToClipboard,
  formatDecimalCoords,
  formatDmsCoords,
  parseStructuredAddress,
  shareDestination,
} from "../../utils/gpsFormatters";
import {
  buildNavigationLinks,
  openExternalUrl,
  openInGoogleMaps,
} from "./navigationLinks";

const LIGHT_BADGE: Record<RouteStationResult["trafficLight"], string> = {
  GREEN: "bg-emerald-500/20 text-emerald-300 border-emerald-500/40",
  AMBER: "bg-amber-500/20 text-amber-300 border-amber-500/40",
  RED: "bg-rose-500/20 text-rose-300 border-rose-500/40",
  GRAY: "bg-slate-700/40 text-slate-300 border-slate-600/40",
};

const FUEL_SHORT: Record<string, string> = {
  GASOLINE_95_E5: "95 E5",
  GASOLINE_95_E10: "95 E10",
  GASOLINE_95_PREMIUM: "95+",
  GASOLINE_98_E5: "98",
  DIESEL_A: "Diésel",
  DIESEL_PREMIUM: "Diésel+",
  LPG: "GLP",
};

interface StationCardProps {
  item: RouteStationResult;
  selected: boolean;
  onSelect: () => void;
  /** Cuando es true (ej. en Hoja de ruta), mantiene visible el bloque GPS del auto. */
  roadbookMode?: boolean;
}

export function StationCard({
  item,
  selected,
  onSelect,
  roadbookMode = false,
}: StationCardProps) {
  const waypoints = useNaftaStore((s) => s.waypoints);
  const plannedStopUids = useNaftaStore((s) => s.plannedStopUids);
  const togglePlannedStop = useNaftaStore((s) => s.togglePlannedStop);
  const refineStationDetour = useNaftaStore((s) => s.refineStationDetour);
  const selectPoiFromMap = useNaftaStore((s) => s.selectPoiFromMap);

  const [refining, setRefining] = useState(false);
  const [copiedField, setCopiedField] = useState<"dec" | "dms" | "addr" | "quickCoords" | null>(
    null
  );
  const [shareFeedback, setShareFeedback] = useState<"shared" | "copied" | null>(null);

  const isPlanned = plannedStopUids.includes(item.station.uid);
  const showDetails = selected || roadbookMode;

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

  const navLinks = buildNavigationLinks(item.station, originCoord, destCoord);
  const priceMeta = item.station.prices[item.resolvedFuel];
  const freshness = formatFreshness(priceMeta?.ts);

  const decimalCoords = formatDecimalCoords(item.station.lat, item.station.lng);
  const dmsCoords = formatDmsCoords(item.station.lat, item.station.lng);
  const structuredAddr = parseStructuredAddress(item.station);

  const handleRefine = async (e: React.MouseEvent) => {
    e.stopPropagation();
    setRefining(true);
    await refineStationDetour(item.station.uid);
    setRefining(false);
  };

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
    const res = await shareDestination(item);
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
          ? "bg-slate-800 border-emerald-400 ring-2 ring-emerald-400/75 shadow-xl shadow-emerald-500/15"
          : isPlanned
          ? "bg-slate-900/95 border-amber-400/50"
          : item.isBehindUser
          ? "bg-slate-900/65 border-slate-800/80 opacity-80 hover:opacity-100 hover:border-slate-700"
          : "bg-slate-900/90 border-slate-800 hover:border-slate-700"
      }`}
    >
      {/* Fila resumen compacta */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
              {item.station.cc}
            </span>
            <span className="text-xs font-semibold text-white truncate">
              {item.station.brand || item.station.name}
            </span>
            {isPlanned && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-300 border border-amber-400/40 font-semibold">
                Parada planificada
              </span>
            )}
            {item.windowIndex !== null && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                Ventana {item.windowIndex}
              </span>
            )}
            {item.oppositeLaneRisk && (
              <span
                title="Posible carril contrario en autopista"
                className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 flex items-center gap-0.5"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                Carril op.
              </span>
            )}
            {item.nearbyPoi && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  selectPoiFromMap(item.nearbyPoi!.id);
                }}
                title="Ver restaurante o comida rápida cercana"
                className="text-[10px] px-1.5 py-0.5 rounded bg-orange-500/20 hover:bg-orange-500/30 text-orange-200 border border-orange-400/45 font-medium"
              >
                {item.nearbyPoi.category === "restaurant" ? "🍽️" : "🍔"}{" "}
                {item.nearbyPoi.name} a {item.nearbyPoi.distanceM} m
                {item.nearbyPoi.driveThrough ? " 🚗" : ""}
              </button>
            )}
          </div>

          <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400 flex-wrap">
            {item.isNearbyResult ? (
              <>
                <span className="text-sky-300 font-semibold">
                  A {formatKmFromMe(item.kmFromMe ?? item.kmFromOrigin)} de ti
                </span>
                <span>· ~{formatDurationMin(item.detourMin)}</span>
                {structuredAddr.locality !== "—" && (
                  <span className="truncate">· {structuredAddr.locality}</span>
                )}
              </>
            ) : (
              <>
                <span className="text-sky-300 font-medium">Km {formatKm(item.kmFromOrigin)}</span>
                <span>· ETA {formatEtaTime(item.etaIso)}</span>
                <span>
                  · +{formatKm(item.detourKm)} ({formatDurationMin(item.detourMin)})
                </span>
                {item.kmFromMe !== undefined && item.kmFromMe !== null && (
                  <span
                    className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                      item.isBehindUser
                        ? "bg-slate-800 text-slate-400 border-slate-700"
                        : "bg-sky-500/15 text-sky-300 border-sky-500/35"
                    }`}
                  >
                    A {formatKmFromMe(item.kmFromMe)} de ti
                    {item.routeDeltaKm !== null && item.routeDeltaKm !== undefined
                      ? item.isBehindUser
                        ? " · Ya atrás"
                        : " · Por delante"
                      : ""}
                  </span>
                )}
              </>
            )}
          </div>
        </div>

        <div className="text-right shrink-0">
          <div
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg border text-sm font-bold ${
              LIGHT_BADGE[item.trafficLight]
            }`}
          >
            {formatPricePerLiter(item.unitPriceEur)}
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            {FUEL_SHORT[item.resolvedFuel] ?? item.resolvedFuel} ·{" "}
            <span
              className={
                item.netSavingsEur >= 0 ? "text-emerald-400 font-semibold" : "text-rose-400"
              }
            >
              Ahorro {formatEur(item.netSavingsEur, true)}
            </span>
          </div>
        </div>
      </div>

      {/* Detalle expandido (o siempre visible en Hoja de ruta) */}
      {showDetails && (
        <div
          className="mt-3 pt-3 border-t border-slate-700/80 space-y-2.5 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Botón de Parada planificada + Compartir destino */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => togglePlannedStop(item.station.uid)}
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
              {shareFeedback ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Share2 className="w-3.5 h-3.5" />}
              <span>
                {shareFeedback === "shared"
                  ? "Compartido"
                  : shareFeedback === "copied"
                  ? "Copiado"
                  : "Compartir destino"}
              </span>
            </button>
          </div>

          {/* Bloque destacado: Datos para GPS del auto (Peugeot) */}
          <div className="rounded-xl bg-slate-950/90 border border-sky-500/35 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                <Compass className="w-3.5 h-3.5" />
                <span>Datos para GPS del auto</span>
              </div>
              <button
                type="button"
                onClick={(e) =>
                  handleCopy(
                    e,
                    "addr",
                    `${structuredAddr.street}, ${structuredAddr.postalCode} ${structuredAddr.locality}`
                  )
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

            {/* Coordenadas Decimal y Sexagesimal */}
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
                <span className="block text-[9px] uppercase text-slate-500">Vía / Carretera</span>
                <span className="text-slate-200 font-medium break-words">
                  {structuredAddr.street}
                </span>
              </div>
              <div className="bg-slate-900/70 rounded-lg px-2 py-1 border border-slate-800/80">
                <span className="block text-[9px] uppercase text-slate-500">C.P. y Localidad</span>
                <span className="text-slate-200 font-medium break-words">
                  {structuredAddr.postalCode} · {structuredAddr.locality}
                </span>
              </div>
              <div className="col-span-2 bg-slate-900/70 rounded-lg px-2 py-1 border border-slate-800/80 flex items-center justify-between">
                <span className="text-[10px] text-slate-400">Margen / Acceso:</span>
                <span className="text-slate-200 font-medium">{structuredAddr.marginRef}</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 bg-slate-950/70 rounded-xl p-2 text-center">
            <div>
              <div className="text-[10px] text-slate-400">Repostaje ({item.litersToRefuel} L)</div>
              <div className="font-semibold text-white">{formatEur(item.netTotalCostEur)}</div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Precio efectivo</div>
              <div className="font-semibold text-sky-300">
                {formatPricePerLiter(item.effectivePricePerLiter)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400">Estado a ETA</div>
              <div
                className={`font-semibold ${
                  item.openAtEta === "OPEN"
                    ? "text-emerald-400"
                    : item.openAtEta === "CLOSED"
                    ? "text-rose-400"
                    : "text-slate-300"
                }`}
              >
                {item.openAtEta === "OPEN"
                  ? "Abierta"
                  : item.openAtEta === "CLOSED"
                  ? "Cerrada"
                  : "Sin horario"}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] text-slate-400 gap-2">
            <span className="flex items-center gap-1 truncate">
              <Clock className="w-3 h-3 shrink-0" />
              {item.station.hours || "Horario no informado"} · {freshness.label}
            </span>
            {item.isNearbyResult ? (
              <span className="text-sky-400 font-medium whitespace-nowrap">
                Celdas locales offline ✓
              </span>
            ) : item.detourSource === "HEURISTIC" ? (
              <button
                type="button"
                disabled={refining}
                onClick={handleRefine}
                className="text-sky-400 hover:text-sky-300 font-medium whitespace-nowrap flex items-center gap-1"
              >
                <Route className="w-3 h-3" />
                {refining ? "Calculando..." : "Desvío real"}
              </button>
            ) : (
              <span className="text-emerald-400 font-medium whitespace-nowrap">
                {item.detourSource === "VALHALLA_REAL"
                  ? "Desvío real Valhalla ✓"
                  : "Desvío real OSRM ✓"}
              </span>
            )}
          </div>

          {/* Botones de navegación externa */}
          <div className="space-y-1.5 pt-1">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void openInGoogleMaps({
                    lat: item.station.lat,
                    lng: item.station.lng,
                    label: item.station.brand || item.station.name,
                    mode: "navigate",
                  })
                }
                className="py-2 px-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Navegar en Maps</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void openInGoogleMaps({
                    lat: item.station.lat,
                    lng: item.station.lng,
                    label: item.station.brand || item.station.name,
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
                  `${item.station.lat.toFixed(6)}, ${item.station.lng.toFixed(6)}`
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
