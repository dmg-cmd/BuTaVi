import { Capacitor } from "@capacitor/core";
import { Geolocation, type CallbackID, type Position } from "@capacitor/geolocation";
import type { UserLocation } from "../../types/route";

export type GpsTrackingStatus = "idle" | "watching" | "denied" | "error";

let nativeWatchId: CallbackID | null = null;
let webWatchId: number | null = null;
let startingPromise: Promise<boolean> | null = null;

function isValidNumber(val: unknown): val is number {
  return typeof val === "number" && Number.isFinite(val);
}

/** Normaliza la lectura de Capacitor o del navegador al contrato interno `UserLocation`. */
function normalizePosition(pos: Position | GeolocationPosition): UserLocation {
  const coords = pos.coords as Position["coords"];
  const rawHeading = isValidNumber(coords.heading) && coords.heading >= 0
    ? coords.heading
    : isValidNumber(coords.course) && coords.course >= 0
    ? coords.course
    : null;
  const rawSpeed = isValidNumber(coords.speed) && coords.speed >= 0 ? coords.speed : null;

  return {
    lat: Number(coords.latitude.toFixed(6)),
    lon: Number(coords.longitude.toFixed(6)),
    accuracy: isValidNumber(coords.accuracy) ? Math.round(coords.accuracy) : 25,
    heading: rawHeading !== null ? Math.round(rawHeading) : null,
    speed: rawSpeed !== null ? Number(rawSpeed.toFixed(2)) : null,
    timestamp: pos.timestamp || Date.now(),
  };
}

/** Comprueba y, si es necesario, solicita permisos nativos de ubicación fina en Android. */
export async function ensureNativeLocationPermission(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return true;

  try {
    const current = await Geolocation.checkPermissions();
    if (current.location === "granted" || current.coarseLocation === "granted") {
      return true;
    }
    const requested = await Geolocation.requestPermissions({
      permissions: ["location", "coarseLocation"],
    });
    return requested.location === "granted" || requested.coarseLocation === "granted";
  } catch {
    return false;
  }
}

/**
 * Inicia el seguimiento GPS continuo usando `FusedLocationProvider` (vía `@capacitor/geolocation`,
 * compatible con antena GPS de Android Auto) y respaldo automático en navegador web.
 */
export async function startGpsTracking(
  onUpdate: (loc: UserLocation) => void,
  onStatusChange?: (status: GpsTrackingStatus, errorMsg?: string) => void
): Promise<boolean> {
  if (nativeWatchId !== null || webWatchId !== null) {
    onStatusChange?.("watching");
    return true;
  }

  if (startingPromise) {
    return startingPromise;
  }

  startingPromise = (async () => {
    try {
      if (Capacitor.isNativePlatform()) {
        const granted = await ensureNativeLocationPermission();
        if (!granted) {
          onStatusChange?.(
            "denied",
            "Permiso de ubicación GPS denegado. Actívalo en Ajustes → Aplicaciones → Nafta → Permisos."
          );
          return false;
        }

        const watchId = await Geolocation.watchPosition(
          {
            enableHighAccuracy: true,
            timeout: 10000,
            maximumAge: 2000,
            interval: 2500,
            minimumUpdateInterval: 1500,
            enableLocationFallback: true,
          },
          (position, err) => {
            if (err) {
              const msg =
                typeof err === "object" && err !== null && "message" in err
                  ? String((err as { message: unknown }).message)
                  : "Error recibiendo señal GPS.";
              onStatusChange?.("error", msg);
              return;
            }
            if (position) {
              onStatusChange?.("watching");
              onUpdate(normalizePosition(position));
            }
          }
        );

        nativeWatchId = watchId;
        onStatusChange?.("watching");

        // Lectura rápida inicial en segundo plano para pintar la posición sin esperar al primer ciclo
        void Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 8000,
          maximumAge: 5000,
          enableLocationFallback: true,
        })
          .then((pos) => {
            onUpdate(normalizePosition(pos));
          })
          .catch(() => {
            // El watcher continuará intentando recibir señal
          });

        return true;
      }

      if (!("geolocation" in navigator)) {
        onStatusChange?.("error", "Este navegador no soporta geolocalización GPS.");
        return false;
      }

      const id = navigator.geolocation.watchPosition(
        (pos) => {
          onStatusChange?.("watching");
          onUpdate(normalizePosition(pos));
        },
        (err) => {
          if (err.code === err.PERMISSION_DENIED) {
            onStatusChange?.(
              "denied",
              "Permiso de ubicación denegado. En web móvil el GPS requiere HTTPS."
            );
          } else {
            onStatusChange?.("error", "No se pudo obtener actualización GPS.");
          }
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 2000,
        }
      );

      webWatchId = id;
      onStatusChange?.("watching");
      return true;
    } catch (err) {
      onStatusChange?.(
        "error",
        err instanceof Error ? err.message : "Error iniciando seguimiento GPS."
      );
      return false;
    } finally {
      startingPromise = null;
    }
  })();

  return startingPromise;
}

/** Detiene el watcher GPS activo si existe. */
export async function stopGpsTracking(): Promise<void> {
  if (nativeWatchId !== null) {
    const id = nativeWatchId;
    nativeWatchId = null;
    try {
      await Geolocation.clearWatch({ id });
    } catch {
      // ignorar
    }
  }
  if (webWatchId !== null) {
    navigator.geolocation.clearWatch(webWatchId);
    webWatchId = null;
  }
}

/** Obtiene una lectura puntual de alta precisión cuando aún no hay fix en vivo. */
export async function getSingleGpsPosition(): Promise<UserLocation> {
  if (Capacitor.isNativePlatform()) {
    const granted = await ensureNativeLocationPermission();
    if (!granted) {
      throw new Error(
        "Permiso de ubicación GPS denegado. Actívalo en Ajustes → Aplicaciones → Nafta → Permisos."
      );
    }
    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 2000,
      enableLocationFallback: true,
    });
    return normalizePosition(pos);
  }

  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Tu navegador no soporta geolocalización GPS."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve(normalizePosition(pos)),
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error("Permiso de ubicación denegado. En web móvil el GPS requiere HTTPS.")
          );
        } else {
          reject(new Error("No se pudo obtener la posición GPS actual."));
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 2000 }
    );
  });
}
