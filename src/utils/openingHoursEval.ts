const DAY_TOKEN_MAP: Record<string, number> = {
  MO: 0,
  TU: 1,
  WE: 2,
  TH: 3,
  FR: 4,
  SA: 5,
  SU: 6,
  // Abreviaturas en español usadas por MITECO
  L: 0,
  M: 1,
  X: 2,
  J: 3,
  V: 4,
  S: 5,
  D: 6,
};

const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6] as const;

interface TimeInterval {
  startMin: number;
  endMin: number;
}

type ParsedRule =
  | { days: number[]; kind: "open24" }
  | { days: number[]; kind: "closed" }
  | { days: number[]; kind: "intervals"; intervals: TimeInterval[] };

const GLOBAL_OPEN24_RE = /^(?:24\s*\/\s*7|24h|24\/24|00:00\s*[-–]\s*24:00)(?:\b|$)/i;
const FULL_WEEK_OPEN24_RE =
  /^(?:l\s*[-–]\s*d|mo\s*[-–]\s*su)\s*:?\s*(?:24\s*\/\s*7|24h|24\/24|00:00\s*[-–]\s*24:00)$/i;
const TIME_START_RE = /(?:\d{1,2}:\d{2}|\b(?:24\s*\/\s*7|24h|24\/24|off|closed)\b)/i;
const INTERVAL_RE = /^(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})$/;
const RULE_OPEN24_RE = /^(?:24\s*\/\s*7|24h|24\/24)$/i;
const RULE_CLOSED_RE = /^(?:off|closed)$/i;

function parseDaySpec(daySpecRaw: string): number[] | null {
  const cleaned = daySpecRaw.replace(/[:\s]+$/, "").trim();
  if (!cleaned) {
    return [...ALL_DAYS];
  }

  const daySet = new Set<number>();
  const parts = cleaned.split(",");

  for (const rawPart of parts) {
    const part = rawPart.trim().toUpperCase();
    if (!part) return null;

    const rangeMatch = part.split(/\s*[-–]\s*/);
    if (rangeMatch.length === 1) {
      const idx = DAY_TOKEN_MAP[rangeMatch[0]];
      if (idx === undefined) return null;
      daySet.add(idx);
    } else if (rangeMatch.length === 2) {
      const startIdx = DAY_TOKEN_MAP[rangeMatch[0]];
      const endIdx = DAY_TOKEN_MAP[rangeMatch[1]];
      if (startIdx === undefined || endIdx === undefined) return null;

      let cur = startIdx;
      for (let i = 0; i < 7; i++) {
        daySet.add(cur);
        if (cur === endIdx) break;
        cur = (cur + 1) % 7;
      }
    } else {
      return null;
    }
  }

  return Array.from(daySet);
}

function parseRule(rawRule: string): ParsedRule | null {
  const trimmed = rawRule.trim();
  if (!trimmed) return null;

  const startMatch = trimmed.match(TIME_START_RE);
  if (!startMatch || startMatch.index === undefined) {
    return null;
  }

  const daySpecRaw = trimmed.slice(0, startMatch.index);
  const timeSpecRaw = trimmed.slice(startMatch.index).trim();

  const days = parseDaySpec(daySpecRaw);
  if (!days || days.length === 0) {
    return null;
  }

  if (RULE_CLOSED_RE.test(timeSpecRaw)) {
    return { days, kind: "closed" };
  }

  if (RULE_OPEN24_RE.test(timeSpecRaw)) {
    return { days, kind: "open24" };
  }

  const intervalParts = timeSpecRaw.split(",");
  const intervals: TimeInterval[] = [];

  for (const rawInterval of intervalParts) {
    const token = rawInterval.trim();
    if (!token) return null;

    const match = token.match(INTERVAL_RE);
    if (!match) return null;

    const startH = Number(match[1]);
    const startM = Number(match[2]);
    const endH = Number(match[3]);
    const endM = Number(match[4]);

    if (
      startH < 0 ||
      startH > 23 ||
      startM < 0 ||
      startM > 59 ||
      endH < 0 ||
      endH > 24 ||
      endM < 0 ||
      endM > 59 ||
      (endH === 24 && endM !== 0)
    ) {
      return null;
    }

    const startMin = startH * 60 + startM;
    let endMin = endH * 60 + endM;
    if (endH === 0 && endM === 0) {
      endMin = 24 * 60;
    }

    intervals.push({ startMin, endMin });
  }

  if (intervals.length === 0) return null;
  return { days, kind: "intervals", intervals };
}

/**
 * Evaluador heurístico de apertura a la hora estimada de paso (ETA).
 * Soporta `24/7`, prefijos de días OSM (`Mo`, `Mo-Fr`, `Sa,Su`) y españoles (`L-D`),
 * múltiples intervalos separados por coma y cruces de medianoche.
 * Devuelve `UNKNOWN` cuando el formato no se puede interpretar con seguridad.
 */
export function evaluateOpeningAtEta(
  hoursStr: string | null,
  auto24: boolean,
  etaIso: string
): "OPEN" | "CLOSED" | "UNKNOWN" {
  if (auto24) return "OPEN";
  if (!hoursStr) return "UNKNOWN";

  const trimmed = hoursStr.trim();
  if (!trimmed) return "UNKNOWN";

  // Apertura continua global sin reglas adicionales separadas por ';'
  if (
    !trimmed.includes(";") &&
    (GLOBAL_OPEN24_RE.test(trimmed) || FULL_WEEK_OPEN24_RE.test(trimmed))
  ) {
    return "OPEN";
  }

  const eta = new Date(etaIso);
  if (Number.isNaN(eta.getTime())) return "UNKNOWN";

  const etaMin = eta.getHours() * 60 + eta.getMinutes();
  // Normalizar domingo=0..sábado=6 a lunes=0..domingo=6
  const etaDayIdx = (eta.getDay() + 6) % 7;
  const prevDayIdx = (etaDayIdx + 6) % 7;

  const rawRules = trimmed
    .split(";")
    .map((r) => r.trim())
    .filter(Boolean);
  if (rawRules.length === 0) return "UNKNOWN";

  const rules: ParsedRule[] = [];
  for (const rawRule of rawRules) {
    const parsed = parseRule(rawRule);
    if (!parsed) return "UNKNOWN";
    rules.push(parsed);
  }

  // En opening_hours de OSM, las reglas posteriores sobrescriben a las anteriores
  let todayRule: ParsedRule | null = null;
  let prevDayRule: ParsedRule | null = null;

  for (const rule of rules) {
    if (rule.days.includes(etaDayIdx)) todayRule = rule;
    if (rule.days.includes(prevDayIdx)) prevDayRule = rule;
  }

  if (todayRule) {
    if (todayRule.kind === "open24") return "OPEN";
    if (todayRule.kind === "intervals") {
      for (const { startMin, endMin } of todayRule.intervals) {
        if (startMin === endMin) return "OPEN";
        if (endMin > startMin) {
          if (etaMin >= startMin && etaMin <= endMin) return "OPEN";
        } else if (etaMin >= startMin) {
          // Intervalo que inicia hoy y cruza medianoche
          return "OPEN";
        }
      }
    }
  }

  if (prevDayRule && prevDayRule.kind === "intervals") {
    for (const { startMin, endMin } of prevDayRule.intervals) {
      if (endMin < startMin && etaMin <= endMin) {
        // Extensión tras medianoche proveniente del día anterior
        return "OPEN";
      }
    }
  }

  return "CLOSED";
}
