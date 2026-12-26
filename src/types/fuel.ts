export type CountryCode = "FR" | "ES" | "PT" | "IT" | "SI" | "HR";

export type FuelCode =
  | "GASOLINE_95_E5"
  | "GASOLINE_95_E10"
  | "GASOLINE_95_PREMIUM"
  | "GASOLINE_98_E5"
  | "DIESEL_A"
  | "DIESEL_PREMIUM"
  | "LPG";

/**
 * Preferencia de combustible seleccionada por el usuario.
 * GASOLINE_95_AUTO selecciona automáticamente E10 en Francia y E5 en España/Portugal.
 */
export type FuelPreference = "GASOLINE_95_AUTO" | FuelCode;

export type StockStatus = "AVAILABLE" | "TEMP_OUT" | "PERM_OUT" | "HIDDEN_LAW";

export const FUEL_LABELS: Record<FuelPreference, string> = {
  GASOLINE_95_AUTO: "Gasolina 95 (Auto E10/E5)",
  GASOLINE_95_E5: "Gasolina 95 E5 / SP95",
  GASOLINE_95_E10: "Gasolina 95 E10",
  GASOLINE_95_PREMIUM: "Gasolina 95 Especial",
  GASOLINE_98_E5: "Gasolina 98 / SP98",
  DIESEL_A: "Diésel A / Gazole",
  DIESEL_PREMIUM: "Diésel Premium",
  LPG: "GLP / GPLc",
};

/** Resuelve el combustible óptimo para una estación según su país y preferencia. */
export function resolveFuelForStation(
  pref: FuelPreference,
  country: CountryCode,
  availablePrices: Partial<Record<FuelCode, { p: number | null; st: StockStatus }>>
): FuelCode | null {
  const hasPrice = (fc: FuelCode) => {
    const entry = availablePrices[fc];
    return entry && entry.p !== null && entry.st === "AVAILABLE";
  };

  if (pref === "GASOLINE_95_AUTO") {
    const order: FuelCode[] =
      country === "FR"
        ? ["GASOLINE_95_E10", "GASOLINE_95_E5"]
        : ["GASOLINE_95_E5", "GASOLINE_95_E10"];
    for (const candidate of order) {
      if (hasPrice(candidate)) return candidate;
    }
    return null;
  }

  return hasPrice(pref) ? pref : null;
}
