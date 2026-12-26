import type { ComputedRoute } from "../../types/route";
import { haversineMeters } from "../../utils/geohash";

/** Simplificación Ramer-Douglas-Peucker en grados aproximados para trazas GPX densas. */
function perpendicularDistDeg(
  pt: [number, number],
  lineStart: [number, number],
  lineEnd: [number, number]
): number {
  const dx = lineEnd[0] - lineStart[0];
  const dy = lineEnd[1] - lineStart[1];
  if (dx === 0 && dy === 0) {
    return Math.hypot(pt[0] - lineStart[0], pt[1] - lineStart[1]);
  }
  const t = ((pt[0] - lineStart[0]) * dx + (pt[1] - lineStart[1]) * dy) / (dx * dx + dy * dy);
  const clamped = Math.max(0, Math.min(1, t));
  const projX = lineStart[0] + clamped * dx;
  const projY = lineStart[1] + clamped * dy;
  return Math.hypot(pt[0] - projX, pt[1] - projY);
}

function simplifyDouglasPeucker(points: [number, number][], epsilonDeg: number): [number, number][] {
  if (points.length <= 2) return points;
  let maxDist = 0;
  let index = 0;
  const end = points.length - 1;

  for (let i = 1; i < end; i++) {
    const d = perpendicularDistDeg(points[i], points[0], points[end]);
    if (d > maxDist) {
      maxDist = d;
      index = i;
    }
  }

  if (maxDist > epsilonDeg) {
    const left = simplifyDouglasPeucker(points.slice(0, index + 1), epsilonDeg);
    const right = simplifyDouglasPeucker(points.slice(index), epsilonDeg);
    return [...left.slice(0, -1), ...right];
  }
  return [points[0], points[end]];
}

/**
 * Parsea un archivo .gpx (1.0 o 1.1) soportando <trkpt>, <rtept> y <wpt>.
 * Estima los tiempos acumulados a una velocidad media de carretera (85 km/h).
 */
export function parseGpxToRoute(gpxXml: string, fileName: string): ComputedRoute {
  const parser = new DOMParser();
  const doc = parser.parseFromString(gpxXml, "application/xml");
  if (doc.querySelector("parsererror")) {
    throw new Error("El archivo GPX no contiene XML válido.");
  }

  let nodes = Array.from(doc.getElementsByTagName("trkpt"));
  if (nodes.length < 2) nodes = Array.from(doc.getElementsByTagName("rtept"));
  if (nodes.length < 2) nodes = Array.from(doc.getElementsByTagName("wpt"));

  const rawCoords: [number, number][] = [];
  for (const node of nodes) {
    const lat = Number(node.getAttribute("lat"));
    const lon = Number(node.getAttribute("lon"));
    if (Number.isFinite(lat) && Number.isFinite(lon)) {
      rawCoords.push([lon, lat]);
    }
  }

  if (rawCoords.length < 2) {
    throw new Error("El archivo GPX debe contener al menos 2 puntos válidos.");
  }

  // Simplificar trazas muy densas (> 1500 puntos) con tolerancia ~18 m (~0.00016 grados)
  const coordinates =
    rawCoords.length > 1500 ? simplifyDouglasPeucker(rawCoords, 0.00016) : rawCoords;

  const n = coordinates.length;
  const cumulativeDistanceM = new Array<number>(n).fill(0);
  const cumulativeDurationS = new Array<number>(n).fill(0);
  const avgSpeedMs = (85 * 1000) / 3600; // 85 km/h por defecto

  for (let i = 1; i < n; i++) {
    const segM = haversineMeters(coordinates[i - 1], coordinates[i]);
    cumulativeDistanceM[i] = cumulativeDistanceM[i - 1] + segM;
    cumulativeDurationS[i] = cumulativeDistanceM[i] / avgSpeedMs;
  }

  const gpxName =
    doc.querySelector("metadata > name")?.textContent?.trim() ||
    doc.querySelector("trk > name")?.textContent?.trim() ||
    doc.querySelector("rte > name")?.textContent?.trim() ||
    fileName.replace(/\.gpx$/i, "");

  return {
    id: `gpx-${Date.now()}`,
    name: gpxName || "Ruta GPX",
    source: "GPX",
    coordinates,
    cumulativeDistanceM,
    cumulativeDurationS,
    totalDistanceM: cumulativeDistanceM[n - 1],
    totalDurationS: cumulativeDurationS[n - 1],
    departureIso: new Date().toISOString(),
  };
}
