export function formatPricePerLiter(price: number): string {
  return `${price.toFixed(3).replace(".", ",")} €/L`;
}

export function formatEur(amount: number, withSign = false): string {
  const abs = Math.abs(amount).toFixed(2).replace(".", ",");
  if (!withSign) return `${abs} €`;
  return amount >= 0 ? `+${abs} €` : `-${abs} €`;
}

export function formatKm(km: number): string {
  if (km < 10) return `${km.toFixed(1).replace(".", ",")} km`;
  return `${Math.round(km)} km`;
}

/** Formatea la distancia desde la ubicación real siempre con 1 decimal en español. */
export function formatKmFromMe(km: number): string {
  return `${km.toFixed(1).replace(".", ",")} km`;
}

export function formatDurationMin(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem > 0 ? `${h} h ${rem} min` : `${h} h`;
}

export function formatEtaTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
}

export function formatFreshness(iso: string | null | undefined): { label: string; ageDays: number } {
  if (!iso) return { label: "Sin fecha", ageDays: 999 };
  const ts = new Date(iso).getTime();
  if (Number.isNaN(ts)) return { label: "Fecha desconocida", ageDays: 999 };
  const diffMin = Math.max(0, Math.round((Date.now() - ts) / 60000));
  const ageDays = diffMin / (60 * 24);
  if (diffMin < 60) return { label: `hace ${diffMin} min`, ageDays };
  const diffH = Math.round(diffMin / 60);
  if (diffH < 48) return { label: `hace ${diffH} h`, ageDays };
  const diffD = Math.floor(diffH / 24);
  return { label: `hace ${diffD} d`, ageDays };
}
