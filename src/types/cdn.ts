import type { CountryCode, FuelCode, StockStatus } from "./fuel";

export interface FuelPriceEntry {
  p: number | null;
  self: boolean;
  st: StockStatus;
  ts: string;
}

export interface StationCompact {
  uid: string;
  cc: CountryCode;
  brand: string | null;
  name: string;
  addr: string;
  lat: number;
  lng: number;
  hw: boolean;
  pub: boolean;
  margin: "D" | "I" | "N" | null;
  hours: string | null;
  auto24: boolean;
  prices: Partial<Record<FuelCode, FuelPriceEntry>>;
}

export interface CellPayloadV1 {
  cell: string;
  generated_at: string;
  stations: StationCompact[];
}

export interface SourceStatusMeta {
  status: string;
  last_ok: string | null;
  stations: number;
  stale: boolean;
  error?: string;
}

export interface ManifestCellMeta {
  hash: string;
  count: number;
  bytes: number;
}

export interface ManifestV1 {
  schema_version: string;
  grid_system: "geohash4" | "h3_res5";
  grid_precision: number;
  generated_at: string;
  total_stations: number;
  total_cells: number;
  sources: Partial<Record<CountryCode, SourceStatusMeta>>;
  cells: Record<string, ManifestCellMeta>;
}
