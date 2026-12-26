import type { OverpassSearchCategory } from "../../types/poi";

export const OVERPASS_MIRRORS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
] as const;

export const OVERPASS_FETCH_TIMEOUT_MS = 18_000;
const MAX_ATTEMPTS_PER_MIRROR = 2;
const BACKOFF_BASE_DELAYS_MS = [1_000, 3_000, 8_000] as const;
const MAX_RETRY_AFTER_MS = 30_000;
const CB_FAILURE_WINDOW_MS = 5 * 60 * 1000;
const CB_FAILURE_THRESHOLD = 3;
const CB_COOLDOWN_MS = 5 * 60 * 1000;

export interface OverpassElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

export interface OverpassResponse {
  elements?: OverpassElement[];
}

export interface OverpassBbox {
  minLat: number;
  minLon: number;
  maxLat: number;
  maxLon: number;
}

export class OverpassHttpError extends Error {
  readonly status: number;
  readonly endpoint: string;
  readonly retryAfterMs: number | null;
  readonly retryAfterRaw: string | null;

  constructor(
    status: number,
    endpoint: string,
    retryAfterMs: number | null = null,
    retryAfterRaw: string | null = null
  ) {
    super(`Overpass HTTP ${status} en ${endpoint}`);
    this.name = "OverpassHttpError";
    this.status = status;
    this.endpoint = endpoint;
    this.retryAfterMs = retryAfterMs;
    this.retryAfterRaw = retryAfterRaw;
  }
}

export class OverpassTimeoutError extends Error {
  readonly endpoint: string;

  constructor(endpoint: string) {
    super(`Timeout interno (${OVERPASS_FETCH_TIMEOUT_MS / 1000} s) en ${endpoint}`);
    this.name = "OverpassTimeoutError";
    this.endpoint = endpoint;
  }
}

export class OverpassAbortError extends Error {
  readonly isUserAbort = true;

  constructor(message = "Consulta Overpass cancelada por el usuario.") {
    super(message);
    this.name = "AbortError";
  }
}

export function isUserAbortError(err: unknown): boolean {
  return err instanceof OverpassAbortError;
}

/**
 * Interpreta la cabecera `Retry-After` en segundos o fecha HTTP, acotada a 30 s.
 */
export function parseRetryAfterMs(
  headerVal: string | null,
  nowMs: number = Date.now()
): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (!trimmed) return null;

  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const secs = Number(trimmed);
    if (!Number.isFinite(secs)) return null;
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, Math.round(secs * 1000)));
  }

  const parsedDate = Date.parse(trimmed);
  if (!Number.isNaN(parsedDate)) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, parsedDate - nowMs));
  }

  return null;
}

interface MirrorCircuitState {
  failureTimestamps: number[];
  cooldownUntil: number;
}

const mirrorCircuitMap = new Map<string, MirrorCircuitState>();

function getMirrorCircuit(endpoint: string): MirrorCircuitState {
  let state = mirrorCircuitMap.get(endpoint);
  if (!state) {
    state = { failureTimestamps: [], cooldownUntil: 0 };
    mirrorCircuitMap.set(endpoint, state);
  }
  return state;
}

function isMirrorInCooldown(endpoint: string, nowMs: number = Date.now()): boolean {
  const state = mirrorCircuitMap.get(endpoint);
  if (!state) return false;
  return state.cooldownUntil > nowMs;
}

function recordMirrorFailure(endpoint: string, nowMs: number = Date.now()): void {
  const state = getMirrorCircuit(endpoint);
  state.failureTimestamps = state.failureTimestamps.filter(
    (ts) => nowMs - ts <= CB_FAILURE_WINDOW_MS
  );
  state.failureTimestamps.push(nowMs);

  if (state.failureTimestamps.length >= CB_FAILURE_THRESHOLD) {
    state.cooldownUntil = nowMs + CB_COOLDOWN_MS;
    state.failureTimestamps = [];
    console.warn(
      `[Overpass] Circuit breaker abierto para ${endpoint} durante 5 minutos tras ${CB_FAILURE_THRESHOLD} fallos.`
    );
  }
}

function recordMirrorSuccess(endpoint: string): void {
  const state = mirrorCircuitMap.get(endpoint);
  if (!state) return;
  state.failureTimestamps = [];
  state.cooldownUntil = 0;
}

export function resetOverpassCircuitBreaker(): void {
  mirrorCircuitMap.clear();
}

function computeBackoffDelayMs(
  retryIndex: number,
  retryAfterMs?: number | null
): number {
  if (retryAfterMs !== null && retryAfterMs !== undefined && retryAfterMs > 0) {
    return Math.min(MAX_RETRY_AFTER_MS, retryAfterMs + Math.round(Math.random() * 250));
  }
  const base =
    BACKOFF_BASE_DELAYS_MS[Math.min(retryIndex, BACKOFF_BASE_DELAYS_MS.length - 1)];
  return Math.round(base * (0.8 + Math.random() * 0.4));
}

function sleepWithSignal(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(new OverpassAbortError());
  }
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new OverpassAbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

let activeMirrorIdx = 0;

/**
 * Construye la consulta Overpass QL únicamente para la categoría seleccionada,
 * usando `nwr` con `out tags center;` y limitando el tiempo de ejecución en servidor a 15 segundos.
 */
export function buildOverpassQuery(
  category: OverpassSearchCategory,
  bbox: OverpassBbox
): string {
  const bboxStr = `${bbox.minLat},${bbox.minLon},${bbox.maxLat},${bbox.maxLon}`;
  let filtersBlock = "";

  switch (category) {
    case "comida":
      filtersBlock = [
        `  nwr["amenity"~"^(restaurant|fast_food|cafe|food_court)$"](${bboxStr});`,
        `  nwr["shop"="bakery"](${bboxStr});`,
      ].join("\n");
      break;
    case "paradas":
      filtersBlock = [
        `  nwr["highway"~"^(rest_area|services)$"](${bboxStr});`,
        `  nwr["tourism"="picnic_site"](${bboxStr});`,
      ].join("\n");
      break;
    case "gasolineras":
      filtersBlock = `  nwr["amenity"="fuel"](${bboxStr});`;
      break;
    case "hoteles":
      filtersBlock = `  nwr["tourism"~"^(hotel|motel|guest_house|hostel|apartment)$"](${bboxStr});`;
      break;
    case "atracciones":
      filtersBlock = [
        `  nwr["tourism"~"^(attraction|museum|gallery|viewpoint|zoo|theme_park)$"](${bboxStr});`,
        `  nwr["historic"~"^(castle|monument|ruins|archaeological_site|fort)$"](${bboxStr});`,
      ].join("\n");
      break;
  }

  return `[out:json][timeout:15];
(
${filtersBlock}
);
out tags center;`;
}

async function executeOverpassFetch(
  endpoint: string,
  query: string,
  externalSignal?: AbortSignal
): Promise<OverpassResponse> {
  if (externalSignal?.aborted) {
    throw new OverpassAbortError();
  }

  const internalController = new AbortController();
  let timedOut = false;

  const timer = setTimeout(() => {
    timedOut = true;
    internalController.abort();
  }, OVERPASS_FETCH_TIMEOUT_MS);

  const onExternalAbort = () => {
    internalController.abort();
  };

  externalSignal?.addEventListener("abort", onExternalAbort, { once: true });

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        Accept: "application/json",
      },
      body: `data=${encodeURIComponent(query)}`,
      signal: internalController.signal,
    });

    if (!res.ok) {
      const retryAfterRaw = res.headers.get("Retry-After");
      const retryAfterMs = parseRetryAfterMs(retryAfterRaw);
      throw new OverpassHttpError(res.status, endpoint, retryAfterMs, retryAfterRaw);
    }

    return (await res.json()) as OverpassResponse;
  } catch (err) {
    if (externalSignal?.aborted) {
      throw new OverpassAbortError();
    }
    if (timedOut) {
      throw new OverpassTimeoutError(endpoint);
    }
    throw err;
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener("abort", onExternalAbort);
  }
}

function classifyRetryableError(err: unknown): {
  retryable: boolean;
  reason: string;
  retryAfterMs: number | null;
} {
  if (err instanceof OverpassHttpError) {
    const retryable =
      err.status === 504 || err.status === 429 || (err.status >= 500 && err.status <= 599);
    const retryDetail = err.retryAfterRaw ? `, Retry-After: ${err.retryAfterRaw}` : "";
    return {
      retryable,
      reason: `HTTP ${err.status}${retryDetail}`,
      retryAfterMs: err.retryAfterMs,
    };
  }

  if (err instanceof OverpassTimeoutError) {
    return {
      retryable: true,
      reason: `timeout interno de ${OVERPASS_FETCH_TIMEOUT_MS / 1000} s`,
      retryAfterMs: null,
    };
  }

  if (err instanceof Error && err.name === "AbortError") {
    return {
      retryable: true,
      reason: `timeout de ${OVERPASS_FETCH_TIMEOUT_MS / 1000} s`,
      retryAfterMs: null,
    };
  }

  const msg = err instanceof Error ? err.message : String(err);
  return {
    retryable: true,
    reason: `error de red o respuesta inválida (${msg})`,
    retryAfterMs: null,
  };
}

function selectMirrorOrder(nowMs: number): number[] {
  const total = OVERPASS_MIRRORS.length;
  const startIdx = activeMirrorIdx % total;
  const orderedIndices = Array.from({ length: total }, (_, offset) => (startIdx + offset) % total);

  const healthy = orderedIndices.filter((idx) => !isMirrorInCooldown(OVERPASS_MIRRORS[idx], nowMs));
  if (healthy.length > 0) {
    return healthy;
  }

  // Si todos los mirrors están en cooldown, elegir el que venza antes para permitir reintentos manuales
  let soonestIdx = orderedIndices[0];
  let soonestUntil = getMirrorCircuit(OVERPASS_MIRRORS[soonestIdx]).cooldownUntil;
  for (const idx of orderedIndices) {
    const until = getMirrorCircuit(OVERPASS_MIRRORS[idx]).cooldownUntil;
    if (until < soonestUntil) {
      soonestUntil = until;
      soonestIdx = idx;
    }
  }
  return [soonestIdx];
}

/**
 * Ejecuta una consulta Overpass con backoff exponencial + jitter, soporte de `Retry-After`,
 * circuit breaker en memoria por mirror (3 fallos / 5 min → cooldown 5 min),
 * rotación automática de servidores espejo y cancelación explícita mediante `AbortSignal`.
 */
export async function queryOverpassWithMirrors(
  query: string,
  signal?: AbortSignal
): Promise<OverpassElement[]> {
  if (signal?.aborted) {
    throw new OverpassAbortError();
  }

  const candidates = selectMirrorOrder(Date.now());
  let lastError: unknown = null;
  let globalRetryIdx = 0;

  for (let cIdx = 0; cIdx < candidates.length; cIdx++) {
    const mirrorIdx = candidates[cIdx];
    const endpoint = OVERPASS_MIRRORS[mirrorIdx];

    for (let attempt = 0; attempt < MAX_ATTEMPTS_PER_MIRROR; attempt++) {
      if (signal?.aborted) {
        throw new OverpassAbortError();
      }

      try {
        const data = await executeOverpassFetch(endpoint, query, signal);
        recordMirrorSuccess(endpoint);
        activeMirrorIdx = mirrorIdx;
        return data.elements ?? [];
      } catch (err) {
        // Cancelación explícita del usuario: no reintentar, no rotar y no penalizar circuit breaker
        if (isUserAbortError(err) || signal?.aborted) {
          throw new OverpassAbortError();
        }

        lastError = err;
        const { retryable, reason, retryAfterMs } = classifyRetryableError(err);

        if (!retryable) {
          throw err;
        }

        recordMirrorFailure(endpoint);

        const canRetrySameMirror =
          attempt + 1 < MAX_ATTEMPTS_PER_MIRROR && !isMirrorInCooldown(endpoint);

        if (canRetrySameMirror) {
          const delayMs = computeBackoffDelayMs(globalRetryIdx++, retryAfterMs);
          console.warn(
            `[Overpass] Fallo en ${endpoint} (${reason}). Reintento ${attempt + 2}/${MAX_ATTEMPTS_PER_MIRROR} en ${delayMs} ms.`
          );
          await sleepWithSignal(delayMs, signal);
          continue;
        }

        const hasNextMirror = cIdx + 1 < candidates.length;
        if (hasNextMirror) {
          const nextEndpoint = OVERPASS_MIRRORS[candidates[cIdx + 1]];
          const delayMs = computeBackoffDelayMs(globalRetryIdx++, null);
          activeMirrorIdx = candidates[cIdx + 1];
          console.warn(
            `[Overpass] Fallo en ${endpoint} (${reason}). Rotando a ${nextEndpoint} en ${delayMs} ms.`
          );
          await sleepWithSignal(delayMs, signal);
        } else {
          console.warn(
            `[Overpass] Fallo en el último mirror ${endpoint} (${reason}). Se agotaron los servidores espejo.`
          );
        }
        break;
      }
    }
  }

  const detail = lastError instanceof Error ? lastError.message : "Error desconocido";
  throw new Error(
    `No se pudo consultar Overpass API tras intentar los servidores espejo (${detail}).`
  );
}

/**
 * Construye y ejecuta una consulta Overpass separada por categoría sobre un bounding box.
 */
export async function fetchOverpassCategoryBbox(
  category: OverpassSearchCategory,
  bbox: OverpassBbox,
  signal?: AbortSignal
): Promise<OverpassElement[]> {
  const query = buildOverpassQuery(category, bbox);
  return queryOverpassWithMirrors(query, signal);
}
