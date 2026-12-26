# Auditoría Técnica — BuTaVi v0.4.8 (`versionCode 48`)

Actúa como un arquitecto senior de React, TypeScript y Capacitor/Android. Necesito que revises el diseño y los cambios recientes de mi app **BuTaVi v0.4.8 (`versionCode 48`)** —un asistente de ruta y búsqueda de puntos de interés (Gasolina, Hoteles, Atracciones, Comida y Paradas) que usa:
- **Frontend:** React + TypeScript + Vite + Tailwind + Zustand (`store.ts`)
- **Mapa:** MapLibre GL (`RouteMap.tsx`)
- **Datos y caché:** Overpass API (OpenStreetMap) + Dexie v2 (`db.ts`, TTL 14 días en `poi_cache`)
- **Ruteo:** Híbrido Valhalla público (`valhalla1.openstreetmap.de/route`) + respaldo OSRM público (`router.project-osrm.org`)
- **Móvil:** Capacitor Android (probado en Pixel 9 Pro XL, JVM JBR 21)

## Qué se cambió (de v0.4.2 a v0.4.8)
1. **Flujo lineal sin auto-disparos (`RoutePlannerBar.tsx` + `store.ts` + `RouteTimelineSheet.tsx`):**
   - Bloque 1: desplegable escalable `SEARCH_CATEGORY_OPTIONS` (`Gasolina`, `Hoteles`, `Atracciones`, `Comida`, `Paradas`) + desplegable de distancia/radio `SEARCH_DISTANCE_OPTIONS` (`2, 5, 10, 15, 30 km`).
   - Panel contextual: el selector de combustible (`Gasolina 95/98`, `Diésel`, `GLP`) solo aparece al elegir `Gasolina`. En `Atracciones` aparecen los filtros 100% locales `Solo visitables ahora` y `Solo gratis` (usando `evaluateOpeningAtEta` y `estimatePoiEtaIso`).
   - Bloque 2: campos de `Salida` y `Llegada`. Botón **`= Salida`**: si ambos puntos coinciden (< 200 m, `detectSinglePointFromWaypoints`), se activa `singlePointMode = true`, se ocultan las preferencias de ruta y se busca **alrededor de ese punto** por radio sin calcular ruta.
   - Bloque 3: único disparador de red explícito `executeUnifiedSearch` (`Buscar [categoría]` / `Actualizar`). Se eliminaron auto-disparos en `setRestrictions` y `loadExampleRoute`.

2. **Ruteo (`routingAdapter.ts`):**
   - `fastest`: Valhalla (`shortest: false`) y OSRM.
   - `shortest`: Valhalla (`shortest: true`) y respaldo OSRM con `&alternatives=true` eligiendo la ruta de menor `distance`.
   - `avoidTolls` (`use_tolls: 0`, `toll_booth_penalty: 10000`, `toll_booth_cost: 10000`), `avoidFerries` (`use_ferry: 0`), `avoidHighways` (`use_highways: 0`) en Valhalla.
   - `Ecológica`: deshabilitada explícitamente con aviso (no soportada por los motores públicos).

3. **Mapa (`RouteMap.tsx`) y Workers (`geo.worker.ts`):**
   - Exclusividad estricta de capas: cada una de las 5 categorías muestra solo sus propios pines devolviendo `EMPTY_FC` para las demás (sin borrar datos del store ni repetir llamadas de red).
   - `geo.worker.ts`: soporte de `targetPoint` en `processNearbyStations` (se corrigió `entryCoord` usando `center`).
   - Se corrigió un crash previo de React #310 (dos `useMemo` estaban después de un `return null` en `RouteTimelineSheet.tsx`) y se agregó un `AppErrorBoundary` en `App.tsx`.

4. **Clientes y caché (`poiRouteClient.ts`, `hotelClient.ts`):**
   - Corredor configurable (`corridorM`) y soporte de punto único (`readCachedPoisAroundPoint`, `fetchPoisAroundPoint`) reutilizando `poi_cache` en Dexie v2.

## Qué necesito que revises y me devuelvas
1. **Riesgos y casos borde:**
   - ¿Qué problemas podrían aparecer al cambiar entre `singlePointMode` (radio) y modo ruta (corredor) con las claves de caché en Dexie v2 (`poi_cache`)?
   - ¿Puede haber colisiones o falsos positivos/negativos entre los filtros `avoidTolls` / `avoidFerries` / `avoidHighways` de Valhalla y el respaldo de OSRM cuando Valhalla falla? (Por ejemplo, si Valhalla cae y OSRM devuelve una ruta CON peajes aunque el usuario marcó `Sin peaje`).
   - ¿Ves algún riesgo en `geo.worker.ts` con `targetPoint` o en `RouteMap.tsx` al usar `EMPTY_FC` (p. ej. popups abiertos, estado de selección o encuadre de cámara)?
   - ¿Qué puede fallar si el usuario cambia la distancia de `5 km` a `30 km` en `SEARCH_DISTANCE_OPTIONS` sin pulsar `Buscar` y luego pulsa `Actualizar`?
2. **Mejoras concretas (priorizadas por impacto):**
   - Dame una lista corta (máximo 5 puntos) de mejoras de alto impacto / bajo esfuerzo para `v0.4.9`, indicando archivo exacto y qué debería verificar antes de tocar código.
3. **Checklist de pruebas reales en ruta (Pixel 9 Pro XL):**
   - Dime 5 pruebas manuales rápidas para validar esta `v0.4.8` en la calle sin depender de datos simulados.
