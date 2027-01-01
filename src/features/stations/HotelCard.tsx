import { useState } from "react";
import {
  Check,
  Compass,
  Copy,
  ExternalLink,
  Globe,
  MapPin,
  Navigation,
  Phone,
  Share2,
} from "lucide-react";
import { useNaftaStore } from "../../app/store";
import type { HotelPlace } from "../../types/hotel";
import { formatKm, formatKmFromMe } from "../../utils/formatters";
import {
  copyToClipboard,
  formatDecimalCoords,
  formatDmsCoords,
} from "../../utils/gpsFormatters";
import {
  buildHotelPriceLinks,
  getHotelTypeLabel,
  getHotelVisualStyle,
  shareHotelDestination,
} from "../../utils/hotelHelpers";
import {
  buildPointNavigationLinks,
  openExternalUrl,
  openInGoogleMaps,
} from "./navigationLinks";

interface HotelCardProps {
  hotel: HotelPlace;
  selected: boolean;
  onSelect: () => void;
  routeContext?: boolean;
}

export function HotelCard({
  hotel,
  selected,
  onSelect,
  routeContext = false,
}: HotelCardProps) {
  const waypoints = useNaftaStore((s) => s.waypoints);

  const [copiedField, setCopiedField] = useState<"dec" | "dms" | "addr" | "quickCoords" | null>(
    null
  );
  const [shareFeedback, setShareFeedback] = useState<"shared" | "copied" | null>(null);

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

  const navLinks = buildPointNavigationLinks(
    hotel.lat,
    hotel.lon,
    hotel.name,
    originCoord,
    destCoord
  );
  const priceLinks = buildHotelPriceLinks(hotel);

  const decimalCoords = formatDecimalCoords(hotel.lat, hotel.lon);
  const dmsCoords = formatDmsCoords(hotel.lat, hotel.lon);
  const streetText = hotel.address.street || hotel.name;
  const postcodeText = hotel.address.postcode || "—";
  const cityText = hotel.address.city || "—";
  const visual = getHotelVisualStyle(hotel);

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
    const res = await shareHotelDestination(hotel);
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
      style={{
        borderLeftColor: visual.color,
        ...(selected ? { borderColor: visual.color } : {}),
      }}
      className={`rounded-xl border border-l-4 p-3 transition-colors cursor-pointer ${
        selected
          ? "bg-slate-800 ring-1 ring-white/25 shadow-xl"
          : hotel.isBehindUser
          ? "bg-slate-900/65 border-slate-800/80 opacity-80 hover:opacity-100 hover:border-slate-700"
          : "bg-slate-900/90 border-slate-800 hover:border-slate-700"
      }`}
    >
      {/* Cabecera compacta */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span
              aria-hidden="true"
              title={visual.label}
              className="w-2.5 h-2.5 rounded-full shrink-0 border border-white/30"
              style={{ backgroundColor: visual.color }}
            />
            <span aria-hidden="true" className="text-xs">
              🏨
            </span>
            <span className="text-xs font-semibold text-white truncate">{hotel.name}</span>
            {hotel.stars ? (
              <span
                title={visual.label}
                className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${visual.badgeClass}`}
              >
                {"★".repeat(hotel.stars)} {hotel.stars}★
              </span>
            ) : (
              <span
                title={visual.label}
                className={`text-[10px] px-1.5 py-0.5 rounded border font-semibold ${visual.badgeClass}`}
              >
                {hotel.tourismType === "hotel"
                  ? "Hotel · Sin ★"
                  : getHotelTypeLabel(hotel.tourismType)}
              </span>
            )}
            {hotel.brand && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/20 text-purple-200 border border-purple-400/40">
                {hotel.brand}
              </span>
            )}
            {hotel.stars && hotel.tourismType !== "hotel" && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                {getHotelTypeLabel(hotel.tourismType)}
              </span>
            )}
            {hotel.parking && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700">
                🅿️ Parking
              </span>
            )}
            {hotel.wifi && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-200 border border-slate-700">
                📶 Wi-Fi
              </span>
            )}
            {hotel.wheelchair && (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                ♿ Accesible
              </span>
            )}
          </div>

          {(hotel.address.city || hotel.address.street) && (
            <div className="mt-0.5 text-[11px] text-slate-400 truncate">
              {[hotel.address.street, hotel.address.city].filter(Boolean).join(" · ")}
            </div>
          )}

          <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-400 flex-wrap">
            {routeContext && hotel.kmFromOrigin !== null && hotel.kmFromOrigin !== undefined ? (
              <>
                <span className="text-purple-300 font-medium">
                  Km {formatKm(hotel.kmFromOrigin)}
                </span>
                {hotel.perpendicularDistanceM !== null &&
                  hotel.perpendicularDistanceM !== undefined && (
                    <span>· a {hotel.perpendicularDistanceM} m de la ruta</span>
                  )}
              </>
            ) : (
              <span className="text-purple-300 font-medium">
                A {formatKmFromMe(hotel.kmFromTarget)} del punto
              </span>
            )}
            {hotel.kmFromMe !== undefined && hotel.kmFromMe !== null && (
              <span
                className={`px-1.5 py-0.5 rounded text-[10px] font-semibold border ${
                  hotel.isBehindUser
                    ? "bg-slate-800 text-slate-400 border-slate-700"
                    : "bg-sky-500/15 text-sky-300 border-sky-500/35"
                }`}
              >
                A {formatKmFromMe(hotel.kmFromMe)} de ti
                {hotel.isBehindUser ? " · Ya atrás" : ""}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Detalle expandido */}
      {selected && (
        <div
          className="mt-3 pt-3 border-t border-slate-700/80 space-y-2.5 text-xs"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Bloque destacado: Precios reales del día (check-in hoy / check-out mañana) */}
          <div className="rounded-xl bg-amber-500/10 border border-amber-400/40 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-bold text-amber-200 flex items-center gap-1">
                <span>💰 Ver precios de hoy</span>
              </div>
              <span className="text-[10px] text-amber-300/90 font-mono">
                {priceLinks.today} → {priceLinks.tomorrow}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <a
                href={priceLinks.googleHotels}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-slate-950 font-bold text-[11px] flex items-center justify-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Google Hotels</span>
              </a>
              <a
                href={priceLinks.booking}
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-2.5 rounded-xl bg-sky-500/25 hover:bg-sky-500/35 border border-sky-400/50 text-sky-100 font-bold text-[11px] flex items-center justify-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Booking.com</span>
              </a>
            </div>
          </div>

          {/* Teléfono clicable, Web y Compartir destino */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {hotel.phone && (
              <a
                href={`tel:${hotel.phone.replace(/\s+/g, "")}`}
                className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-300 font-semibold text-[11px] flex items-center gap-1"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>{hotel.phone}</span>
              </a>
            )}
            {hotel.website && (
              <a
                href={
                  hotel.website.startsWith("http")
                    ? hotel.website
                    : `https://${hotel.website}`
                }
                target="_blank"
                rel="noopener noreferrer"
                className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold text-[11px] flex items-center gap-1"
              >
                <Globe className="w-3.5 h-3.5 text-sky-400" />
                <span>Web</span>
              </a>
            )}
            <button
              type="button"
              onClick={handleShare}
              className="ml-auto py-2 px-3 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-200 font-semibold text-[11px] flex items-center justify-center gap-1.5 shrink-0"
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

          {/* Bloque destacado: Datos para GPS del auto */}
          <div className="rounded-xl bg-slate-950/90 border border-purple-500/35 p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-purple-300">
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

          {/* Botones de navegación externa */}
          <div className="space-y-1.5 pt-1">
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() =>
                  void openInGoogleMaps({
                    lat: hotel.lat,
                    lng: hotel.lon,
                    label: hotel.name,
                    mode: "navigate",
                  })
                }
                className="py-2 px-2 rounded-xl bg-purple-500 hover:bg-purple-400 text-slate-950 font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <Navigation className="w-3.5 h-3.5" />
                <span>Navegar en Maps</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void openInGoogleMaps({
                    lat: hotel.lat,
                    lng: hotel.lon,
                    label: hotel.name,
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
                  `${hotel.lat.toFixed(6)}, ${hotel.lon.toFixed(6)}`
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
