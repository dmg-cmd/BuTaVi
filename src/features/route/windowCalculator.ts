import type { RefuelWindow, VehicleProfile } from "../../types/route";

/**
 * Calcula las ventanas óptimas de repostaje (intervalos de km desde el origen)
 * en función de la autonomía actual, reserva de seguridad y capacidad total del depósito.
 */
export function calculateRefuelWindows(
  totalDistanceKm: number,
  vehicle: VehicleProfile
): RefuelWindow[] {
  if (totalDistanceKm <= 0) return [];

  const fullTankRangeKm = (vehicle.tankLiters / Math.max(2, vehicle.consumptionL100)) * 100;
  const usableFullRangeKm = Math.max(50, fullTankRangeKm - vehicle.reserveKm);
  const critical1 = Math.max(20, vehicle.currentRangeKm - vehicle.reserveKm);

  // Si el vehículo llega al destino sin entrar en reserva, todo el recorrido es ventana opcional
  if (totalDistanceKm <= critical1) {
    return [
      {
        index: 1,
        startKm: 0,
        endKm: Math.round(totalDistanceKm),
        criticalMaxKm: Math.round(totalDistanceKm),
      },
    ];
  }

  const windows: RefuelWindow[] = [];
  let start1 = Math.max(0, vehicle.currentRangeKm - 0.65 * fullTankRangeKm);
  if (start1 >= critical1) start1 = Math.max(0, critical1 - 80);

  windows.push({
    index: 1,
    startKm: Math.round(start1),
    endKm: Math.round(Math.min(totalDistanceKm, critical1)),
    criticalMaxKm: Math.round(critical1),
  });

  // Simular paradas sucesivas desde el punto medio de la ventana anterior
  let prevRefuelKm = (windows[0].startKm + windows[0].endKm) / 2;
  let idx = 2;

  while (prevRefuelKm + usableFullRangeKm < totalDistanceKm && idx <= 10) {
    const nextStart = prevRefuelKm + 0.35 * fullTankRangeKm;
    const nextCritical = prevRefuelKm + usableFullRangeKm;
    const nextEnd = Math.min(totalDistanceKm, nextCritical);

    windows.push({
      index: idx,
      startKm: Math.round(nextStart),
      endKm: Math.round(nextEnd),
      criticalMaxKm: Math.round(nextCritical),
    });

    prevRefuelKm = (nextStart + nextEnd) / 2;
    idx++;
  }

  return windows;
}
