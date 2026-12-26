import { AppLauncher } from "@capacitor/app-launcher";
import { Capacitor } from "@capacitor/core";
import type { StationCompact } from "../../types/cdn";

export interface NavigationLinks {
  googleMapsWaypoint: string;
  googleMapsDirect: string;
  waze: string;
  geoUri: string;
  appleMaps: string;
}

export interface OpenInGoogleMapsOptions {
  lat: number;
  lng: number;
  label?: string;
  mode?: "view" | "navigate";
}

function openUrlInBrowser(url: string): void {
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win) {
    window.location.href = url;
  }
}

/**
 * Abre un destino directamente en la app nativa de Google Maps en Android/Capacitor
 * (`google.navigation:` o `geo:`) con respaldo automático a enlaces HTTPS en web.
 */
export async function openInGoogleMaps({
  lat,
  lng,
  label,
  mode = "navigate",
}: OpenInGoogleMapsOptions): Promise<boolean> {
  const sLat = lat.toFixed(6);
  const sLng = lng.toFixed(6);
  const encodedLabel = encodeURIComponent(label?.trim() || "Destino");

  const nativeNavigateUrl = `google.navigation:q=${sLat},${sLng}`;
  const nativeViewUrl = `geo:${sLat},${sLng}?q=${sLat},${sLng}(${encodedLabel})`;
  const webFallbackUrl =
    mode === "navigate"
      ? `https://www.google.com/maps/dir/?api=1&destination=${sLat},${sLng}`
      : `https://www.google.com/maps/search/?api=1&query=${sLat},${sLng}`;

  if (Capacitor.isNativePlatform()) {
    if (Capacitor.getPlatform() === "android") {
      const candidates =
        mode === "navigate"
          ? [nativeNavigateUrl, nativeViewUrl, webFallbackUrl]
          : [nativeViewUrl, webFallbackUrl];

      let pluginFailed = false;
      for (const url of candidates) {
        try {
          const res = await AppLauncher.openUrl({ url });
          if (res?.completed) {
            return true;
          }
        } catch {
          pluginFailed = true;
        }
      }

      if (pluginFailed) {
        const primaryNativeUrl = mode === "navigate" ? nativeNavigateUrl : nativeViewUrl;
        const sysWin = window.open(primaryNativeUrl, "_system");
        if (sysWin) {
          return true;
        }
      }

      openUrlInBrowser(webFallbackUrl);
      return false;
    }

    try {
      const res = await AppLauncher.openUrl({ url: webFallbackUrl });
      if (res?.completed) {
        return true;
      }
    } catch {
      // Continuar con respaldo en navegador
    }

    openUrlInBrowser(webFallbackUrl);
    return false;
  }

  openUrlInBrowser(webFallbackUrl);
  return true;
}

/**
 * Abre un enlace externo (como Waze) fuera del WebView mediante AppLauncher en nativo.
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await AppLauncher.openUrl({ url });
      if (res?.completed) {
        return;
      }
    } catch {
      // Continuar con respaldo en navegador
    }
  }
  openUrlInBrowser(url);
}

export function buildPointNavigationLinks(
  lat: number,
  lng: number,
  rawLabel: string,
  origin?: { lat: number; lng: number } | null,
  destination?: { lat: number; lng: number } | null
): NavigationLinks {
  const sLat = lat.toFixed(6);
  const sLng = lng.toFixed(6);
  const label = encodeURIComponent(rawLabel);

  const googleMapsDirect = `https://www.google.com/maps/dir/?api=1&destination=${sLat},${sLng}&travelmode=driving`;

  const googleMapsWaypoint =
    origin && destination
      ? `https://www.google.com/maps/dir/?api=1&origin=${origin.lat.toFixed(6)},${origin.lng.toFixed(6)}&destination=${destination.lat.toFixed(6)},${destination.lng.toFixed(6)}&waypoints=${sLat},${sLng}&travelmode=driving`
      : googleMapsDirect;

  return {
    googleMapsWaypoint,
    googleMapsDirect,
    waze: `https://waze.com/ul?ll=${sLat},${sLng}&navigate=yes`,
    geoUri: `geo:${sLat},${sLng}?q=${sLat},${sLng}(${label})`,
    appleMaps: `https://maps.apple.com/?daddr=${sLat},${sLng}&dirflg=d`,
  };
}

export function buildNavigationLinks(
  station: StationCompact,
  origin?: { lat: number; lng: number } | null,
  destination?: { lat: number; lng: number } | null
): NavigationLinks {
  const label = station.brand ? `${station.brand} - ${station.name}` : station.name;
  return buildPointNavigationLinks(station.lat, station.lng, label, origin, destination);
}
