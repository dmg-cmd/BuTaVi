import { X, Fuel, Gauge, ShieldAlert } from "lucide-react";
import { useNaftaStore } from "../../app/store";
import { FUEL_LABELS, type FuelPreference } from "../../types/fuel";
import {
  TEXT_SCALE_FONT_SIZES,
  TEXT_SCALE_LABELS,
  TEXT_SCALE_ORDER,
} from "../../utils/textScale";

export function VehicleProfileSheet() {
  const open = useNaftaStore((s) => s.vehicleModalOpen);
  const setOpen = useNaftaStore((s) => s.setVehicleModalOpen);
  const vehicle = useNaftaStore((s) => s.vehicle);
  const setVehicle = useNaftaStore((s) => s.setVehicle);
  const filters = useNaftaStore((s) => s.filters);
  const setFilters = useNaftaStore((s) => s.setFilters);
  const textScale = useNaftaStore((s) => s.textScale);
  const setTextScale = useNaftaStore((s) => s.setTextScale);

  if (!open) return null;

  const fullRangeKm = Math.round((vehicle.tankLiters / Math.max(2, vehicle.consumptionL100)) * 100);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-t-2xl sm:rounded-2xl p-4 pb-6 max-h-[88vh] overflow-y-auto thin-scroll shadow-2xl">
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <Fuel className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-semibold text-white">Vehículo y Corredor</h2>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
            aria-label="Cerrar configuración"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 text-sm">
          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1.5">
              Combustible principal
            </label>
            <select
              value={vehicle.fuelPreference}
              onChange={(e) => setVehicle({ fuelPreference: e.target.value as FuelPreference })}
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2.5 text-slate-100 focus:outline-none focus:border-emerald-500"
            >
              {(Object.keys(FUEL_LABELS) as FuelPreference[]).map((k) => (
                <option key={k} value={k}>
                  {FUEL_LABELS[k]}
                </option>
              ))}
            </select>
            <p className="text-[11px] text-slate-400 mt-1">
              El modo Auto E10/E5 elige SP95-E10 en Francia y Gasolina 95 E5 en España, Portugal, Italia, Eslovenia y Croacia.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Depósito (litros)
              </label>
              <input
                type="number"
                min={15}
                max={150}
                value={vehicle.tankLiters}
                onChange={(e) => setVehicle({ tankLiters: Math.max(10, Number(e.target.value) || 50) })}
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Consumo (L/100 km)
              </label>
              <input
                type="number"
                min={2}
                max={25}
                step={0.1}
                value={vehicle.consumptionL100}
                onChange={(e) =>
                  setVehicle({ consumptionL100: Math.max(2, Number(e.target.value) || 6.5) })
                }
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Autonomía actual (km)
              </label>
              <input
                type="number"
                min={30}
                max={1500}
                step={10}
                value={vehicle.currentRangeKm}
                onChange={(e) =>
                  setVehicle({ currentRangeKm: Math.max(30, Number(e.target.value) || 300) })
                }
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-400 mb-1">
                Reserva mínima (km)
              </label>
              <input
                type="number"
                min={20}
                max={250}
                step={10}
                value={vehicle.reserveKm}
                onChange={(e) =>
                  setVehicle({ reserveKm: Math.max(20, Number(e.target.value) || 80) })
                }
                className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-800/70 border border-slate-700/70 p-2.5 flex items-center gap-2 text-xs text-slate-300">
            <Gauge className="w-4 h-4 text-sky-400 shrink-0" />
            <span>
              Autonomía con depósito lleno: <strong>{fullRangeKm} km</strong>
            </span>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-400 mb-1">
              Valoración de tu tiempo en desvíos (€/hora, 0 = solo ahorrar €)
            </label>
            <input
              type="number"
              min={0}
              max={100}
              step={1}
              value={vehicle.timeValueEurH}
              onChange={(e) =>
                setVehicle({ timeValueEurH: Math.max(0, Number(e.target.value) || 0) })
              }
              className="w-full bg-slate-800 border border-slate-700 rounded-xl px-3 py-2 text-slate-100"
            />
          </div>

          <div className="pt-2 border-t border-slate-800 space-y-2.5">
            <p className="text-xs font-medium text-slate-400 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
              Filtros de estaciones en ruta
            </p>
            <label className="flex items-center justify-between text-xs text-slate-200">
              <span>Solo acceso público (oculta cooperativas cerradas)</span>
              <input
                type="checkbox"
                checked={filters.onlyPublic}
                onChange={(e) => setFilters({ onlyPublic: e.target.checked })}
                className="w-4 h-4 accent-emerald-500"
              />
            </label>
            <label className="flex items-center justify-between text-xs text-slate-200 gap-2">
              <span>Excluir áreas de autopista (buscar solo en salidas)</span>
              <input
                type="checkbox"
                checked={filters.excludeHighway}
                onChange={(e) => setFilters({ excludeHighway: e.target.checked })}
                className="w-4 h-4 accent-emerald-500 shrink-0"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-400">
                Tamaño de texto e interfaz
              </p>
              <span className="text-[11px] font-mono text-emerald-300">
                {TEXT_SCALE_FONT_SIZES[textScale]}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {TEXT_SCALE_ORDER.map((sc) => {
                const active = textScale === sc;
                return (
                  <button
                    key={sc}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTextScale(sc)}
                    className={`py-2 px-2 rounded-xl border text-center leading-tight transition-colors ${
                      active
                        ? "bg-emerald-500/20 border-emerald-400/70 text-emerald-200 font-semibold"
                        : "bg-slate-800 border-slate-700 text-slate-300 hover:text-white"
                    }`}
                  >
                    <div className="text-xs">{TEXT_SCALE_LABELS[sc]}</div>
                    <div className="text-[10px] opacity-80">{TEXT_SCALE_FONT_SIZES[sc]}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setOpen(false)}
          className="mt-5 w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-sm"
        >
          Aplicar y recalcular
        </button>
      </div>
    </div>
  );
}
