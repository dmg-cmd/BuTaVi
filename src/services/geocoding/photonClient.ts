import { Capacitor } from "@capacitor/core";
import { Geolocation } from "@capacitor/geolocation";
import { db, type GeocodeResultItem } from "../storage/db";

const CACHE_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 días

interface PhotonFeature {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    postcode?: string;
    city?: string;
    town?: string;
    village?: string;
    state?: string;
    country?: string;
  };
}

function formatPhotonFeature(f: PhotonFeature): GeocodeResultItem | null {
  const coords = f.geometry?.coordinates;
  if (!coords || coords.length < 2) return null;
  const p = f.properties ?? {};
  const locality = p.city || p.town || p.village || "";
  const streetLine = [p.street, p.housenumber].filter(Boolean).join(" ");
  const mainLabel = p.name || streetLine || locality || "Ubicación";
  const subParts = [
    mainLabel !== streetLine ? streetLine : "",
    p.postcode,
    mainLabel !== locality ? locality : "",
    p.state,
    p.country,
  ].filter(Boolean);

  return {
    label: mainLabel,
    sublabel: subParts.join(", "),
    lat: coords[1],
    lng: coords[0],
  };
}

function isBlockedGpsLiteral(text: string): boolean {
  const norm = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();
  return (
    norm.startsWith("mi ubicacion") ||
    norm.startsWith("ubicacion actual") ||
    norm.startsWith("gps")
  );
}

/**
 * Autocompletado de direcciones usando Photon (Komoot) sesgado a Europa Occidental y
 * Central (18 países) con respaldo sin bbox para islas, caché en IndexedDB y fallback a Nominatim.
 */
export async function searchLocations(query: string): Promise<GeocodeResultItem[]> {
  const q = query.trim();
  if (q.length < 2 || isBlockedGpsLiteral(q)) return [];
  const normalized = q.toLowerCase();

  const cached = await db.geocode_cache.get(normalized);
  if (cached && Date.now() - cached.cachedAt < CACHE_TTL_MS) {
    return cached.results;
  }

  try {
    // bbox cubre Europa Occidental y Central: PT, ES, AD, FR, MC, GB, IE, BE, NL, LU, DE, CH, LI, AT, IT, SM, SI, HR
    const bboxUrl = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lat=45.5&lon=5.0&bbox=-10.8,35.0,20.5,55.5`;
    const res = await fetch(bboxUrl);
    if (!res.ok) throw new Error(`Photon HTTP ${res.status}`);
    let data = (await res.json()) as { features?: PhotonFeature[] };
    let results = (data.features ?? [])
      .map(formatPhotonFeature)
      .filter((x): x is GeocodeResultItem => x !== null);

    // Respaldo sin bbox para islas y territorios fuera del rectángulo (Canarias, Madeira, Azores)
    if (results.length === 0) {
      const globalRes = await fetch(
        `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6`
      );
      if (globalRes.ok) {
        data = (await globalRes.json()) as { features?: PhotonFeature[] };
        results = (data.features ?? [])
          .map(formatPhotonFeature)
          .filter((x): x is GeocodeResultItem => x !== null);
      }
    }

    if (results.length > 0) {
      await db.geocode_cache.put({ query: normalized, results, cachedAt: Date.now() });
    }
    return results;
  } catch {
    try {
      const url = `https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=fr,es,pt,it,si,hr,de,at,ch,be,nl,lu,gb,ie,ad,mc,sm,li&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { "Accept-Language": "es" } });
      if (!res.ok) return [];
      const rows = (await res.json()) as Array<{
        display_name: string;
        lat: string;
        lon: string;
      }>;
      const results = rows.map((r) => {
        const parts = r.display_name.split(",");
        return {
          label: parts[0]?.trim() || r.display_name,
          sublabel: parts.slice(1, 4).join(",").trim(),
          lat: Number(r.lat),
          lng: Number(r.lon),
        };
      });
      if (results.length > 0) {
        await db.geocode_cache.put({ query: normalized, results, cachedAt: Date.now() });
      }
      return results;
    } catch {
      return cached?.results ?? [];
    }
  }
}

/** Geocodificación inversa rápida para etiquetar el origen GPS con el nombre de ciudad. */
export async function reverseGeocodeCity(lat: number, lng: number): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(
      `https://photon.komoot.io/reverse?lat=${lat.toFixed(5)}&lon=${lng.toFixed(5)}`,
      { signal: controller.signal }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as { features?: PhotonFeature[] };
    const props = data.features?.[0]?.properties;
    return props?.city || props?.town || props?.village || props?.name || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Obtiene la posición GPS real del dispositivo usando @capacitor/geolocation en Android
 * (con solicitud explícita de permisos nativos) o Geolocation API en navegador web.
 */
export async function getCurrentGpsPosition(): Promise<{ lat: number; lng: number }> {
  if (Capacitor.isNativePlatform()) {
    const perms = await Geolocation.requestPermissions();
    const granted = perms.location === "granted" || perms.coarseLocation === "granted";
    if (!granted) {
      throw new Error(
        "Permiso de ubicación GPS denegado. Actívalo en Ajustes → Aplicaciones → Nafta → Permisos."
      );
    }

    const pos = await Geolocation.getCurrentPosition({
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 15000,
    });
    return {
      lat: Number(pos.coords.latitude.toFixed(6)),
      lng: Number(pos.coords.longitude.toFixed(6)),
    };
  }

  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("Tu navegador no soporta geolocalización GPS."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        resolve({
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
        });
      },
      (err) => {
        if (err.code === err.PERMISSION_DENIED) {
          reject(
            new Error(
              "Permiso de ubicación denegado. Recuerda que en móvil el GPS web exige HTTPS."
            )
          );
        } else {
          reject(new Error("No se pudo obtener la señal GPS actual."));
        }
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 15000 }
    );
  });
}
