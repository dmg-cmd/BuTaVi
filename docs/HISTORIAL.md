# Historial de Cambios

Registro cronológico del proyecto **BuTaVi** (anteriormente *Nafta*) siguiendo el esquema de versionado decimal base-10 (`Mayor.Medio.Inferior`).

## `[0.5.5]` - 2026-12-31

### Agregado / Mejorado
- **Codificación por colores y leyenda interactiva de hoteles por estrellas y tipo (`src/types/hotel.ts`, `src/utils/hotelHelpers.ts`, `src/app/store.ts`, `src/features/map/RouteMap.tsx`, `src/features/stations/HotelCard.tsx`, `src/features/stations/RouteTimelineSheet.tsx`, `src/features/route/RoutePlannerBar.tsx`):**
  - Centralizada la paleta y etiquetas visuales en `HOTEL_VISUAL_STYLES` y `HOTEL_COLOR_LEGEND`: `5★ Lujo` (dorado), `4★ Superior` (morado), `3★ Estándar` (azul), `2★ Básico` (verde esmeralda), `1★ Económico` (naranja), `Hotel (sin ★)` (gris pizarra), `Hostal / Motel` (rosa) y `Casa / Apartamento` (turquesa).
  - Añadido el filtro local `category: HotelColorCategory | null` en `HotelFilters`, coordinado en `store.ts` con `minStars` sin disparar peticiones de red ni alterar la caché Dexie v2.
  - Los marcadores y etiquetas de la capa `hotels-src` en MapLibre GL usan el color de cada categoría (manteniéndolo al seleccionar un hotel con mayor radio y borde blanco), acompañados de una leyenda flotante plegable e interactiva en el mapa.
  - Actualizadas las tarjetas `HotelCard` (franja lateral, punto e insignia coloreados), el banner de hotel seleccionado y la leyenda interactiva con contadores en `RouteTimelineSheet`, más una referencia compacta de colores en `RoutePlannerBar`.
- **Versionado y documentación (`package.json`, `android/app/build.gradle`, `README.md`, `docs/MANUAL_USUARIO.md`, `docs/HISTORIAL.md`):**
  - Sincronizada la versión decimal base-10 a **`0.5.5`** (`versionCode 56`).

## `[0.5.4]` - 2026-12-27

### Corregido
- **Workflow de GitHub Releases (`.github/workflows/release.yml`):**
  - Reemplazado `android-actions/setup-android@v3` (que fallaba en runners con Node.js 24) por configuración bash nativa del Android SDK preinstalado en `ubuntu-latest` y aceptación automática de licencias.
  - Actualizadas las acciones oficiales a `actions/checkout@v7`, `actions/setup-node@v7` (`node-version: "22"`) y `actions/setup-java@v6` (Java 21), y añadido `--no-daemon` en `./gradlew assembleDebug` junto con verificación de tamaño del APK (`ls -lh`).
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/MANUAL_USUARIO.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión decimal base-10 a **`0.5.4`** (`versionCode 55`).

## `[0.5.3]` - 2026-12-26

### Agregado / Mejorado
- **Nuevos conectores oficiales de carburantes Open Data (`etl/sync_snapshot.py`, `src/types/fuel.ts`, `public/data/`):**
  - **Italia (`IT` — MIMIT *Osservaprezzi Carburanti*):** fusión de `anagrafica_impianti_attivi.csv` y `prezzo_alle_8.csv` (separador `|`), priorizando siempre precios de autoservicio (`isSelf=1`) sobre servido y marcando estaciones `Autostradale`.
  - **Eslovenia (`SI` — `goriva.si`):** ingesta paginada REST/JSON con resolución de marcas (`/api/v1/franchise/`) y precios en euros.
  - **Croacia (`HR` — MZOE `mzoe-gor.hr/data.gz`):** descompresión gzip, detección y corrección automática de coordenadas `lat`/`long` invertidas, filtrado de precios de cordura `[0.30, 5.00]` para excluir bombonas de gas y mapeo a `GASOLINE_95_E5`, `95_PREMIUM`, `98_E5`, `DIESEL_A`, `DIESEL_PREMIUM` y `LPG`.
  - Regenerado el snapshot `public/data/` con **46.664 estaciones en 3.001 celdas GeoHash4** (`FR`: 9.652, `ES`: 11.363, `PT`: 2.909, `IT`: 21.316, `SI`: 545, `HR`: 879).
- **Búsqueda de direcciones ampliada a toda Europa Occidental y Central (`src/services/geocoding/photonClient.ts`):**
  - Ampliado `bbox` de Photon a `[-10.8, 35.0, 20.5, 55.5]` con respaldo automático sin `bbox` para islas (Canarias, Madeira, Azores).
  - Ampliado `countrycodes` en Nominatim a 18 países: `fr,es,pt,it,si,hr,de,at,ch,be,nl,lu,gb,ie,ad,mc,sm,li`.
- **Textos, documentación y versionado (`VehicleProfileSheet.tsx`, `vite.config.ts`, `README.md`, `docs/MANUAL_USUARIO.md`, `package.json`, `android/app/build.gradle`, `docs/HISTORIAL.md`):**
  - Actualizada la cobertura documentada y sincronizada la versión decimal base-10 a **`0.5.3`** (`versionCode 54`).

## `[0.5.2]` - 2026-12-26

### Agregado / Mejorado
- **Manual de usuario (`docs/MANUAL_USUARIO.md`):**
  - Creada la guía completa de uso en español neutro fiel a la interfaz vigente: anatomía de la pantalla, flujo lineal de búsqueda en 3 bloques, modo ruta y modo punto único, preferencias reales de ruta (Valhalla + aviso de respaldo OSRM), exclusividad de capas, navegación directa a Google Maps y Waze, perfil del vehículo, tamaño de texto (`Aa`), funcionamiento offline y solución de problemas.
- **Portada e instalación (`README.md`):**
  - Renovado `README.md` con resumen de funcionalidades, enlace destacado al manual de usuario y guía paso a paso de instalación en Android (GitHub Releases y `adb`), PWA (red local, túnel HTTPS y hosting estático), compilación desde fuente y explicación del workflow automático de Releases.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión en esquema decimal base-10 de `0.5.1` a `0.5.2` (`versionCode 53`).

## `[0.5.1]` - 2026-12-26

### Agregado
- **Publicación automática en GitHub Releases (`.github/workflows/release.yml`):**
  - Añadido workflow idempotente de GitHub Actions que se ejecuta en cada `push` a `main` (y bajo demanda mediante `workflow_dispatch`).
  - Verifica si la Release `vX.Y.Z` correspondiente a `package.json` ya existe; si no existe, compila la web y el APK en Android (Node.js 20, Java 21, Android SDK), extrae las notas de cambio desde `docs/HISTORIAL.md` (con respaldo `--generate-notes`) y publica el GitHub Release adjuntando `BuTaVi-vX.Y.Z.apk`.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión en esquema decimal base-10 de `0.5.0` a `0.5.1` (`versionCode 52`).

## `[0.5.0]` - 2026-12-26

### Agregado / Actualizado
- **Nuevo icono oficial de BuTaVi en Android (`android/app/src/main/res/mipmap-*/`, `ic_launcher_background.xml`):**
  - Integrado el diseño pin-brújula con carretera y gota dorada (`Diseñar_icono_de_aplicación_BuTaVi_04412829.jpg`) en las cinco densidades (`mdpi`, `hdpi`, `xhdpi`, `xxhdpi`, `xxxhdpi`):
    - `ic_launcher_foreground.png` (`108` a `432` px): imagen completa *full-bleed* centrada en la zona segura de iconos adaptativos de Android.
    - `ic_launcher.png` (`48` a `192` px): recorte central del `78%` con máscara de esquinas redondeadas (`20%`).
    - `ic_launcher_round.png` (`48` a `192` px): recorte central del `78%` con máscara circular exacta.
  - Actualizado `ic_launcher_background.xml` de `#FFFFFF` a `#0F172A` para coincidir con la paleta oscura del icono.
- **Nuevo icono oficial en la PWA (`public/icons/`, `index.html`, `vite.config.ts`):**
  - Actualizados `public/icons/icon-192.png` (`192×192`, recorte central `82%`) y `public/icons/icon-512.png` (`512×512`, recorte central `82%`), y añadido `public/icons/icon-maskable-512.png` (`512×512`, imagen completa *full-bleed*).
  - Actualizados el favicon en `index.html` y `includeAssets` / `manifest.icons` en `vite.config.ts` diferenciando `purpose: "any"` y `purpose: "maskable"`. Se preserva `public/icons/icon.svg` sin eliminarlo.
- **Exclusión de borradores locales (`.gitignore`):**
  - Añadida `docs/imageens/` a `.gitignore` para evitar subir borradores de imágenes/iconos a GitHub sin excluir la documentación técnica de `docs/`.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión en esquema decimal base-10 de `0.4.10` a `0.5.0` (`versionCode 51`).

## `[0.4.10]` - 2026-12-21

### Agregado
- **Preferencia persistente de tamaño de texto / zoom de interfaz (`src/utils/textScale.ts`, `src/app/store.ts`, `src/main.tsx`, `src/app/App.tsx`):**
  - Nuevo estado `textScale: "normal" | "large" | "xlarge"` (`100%`, `115%`, `130%`) persistido en `localStorage` bajo la clave `butavi_text_scale`, con valor por defecto `"normal"` (`100%`).
  - Nueva acción `setTextScale(scale)` que actualiza el estado, guarda la preferencia en `localStorage` y aplica `document.documentElement.style.fontSize` y `data-text-scale`.
  - Arranque inmediato en `main.tsx` antes del primer render de React para evitar parpadeo visual, y sincronización reactiva en `App.tsx`.
- **Escalado proporcional y protección del mapa (`src/index.css`):**
  - Reglas scoped bajo `html[data-text-scale="large"]` y `html[data-text-scale="xlarge"]` para que las clases compactas (`text-[9px]`, `text-[10px]`, `text-[11px]`) escalen proporcionalmente en `rem` sin alterar el diseño por defecto en `"normal"`.
  - Regla `.maplibregl-map { font-size: 12px; }` para evitar que el `font-size` raíz distorsione el canvas o los controles de MapLibre GL sin modificar `RouteMap.tsx`.
- **Control discreto y adaptación responsive (`src/features/route/RoutePlannerBar.tsx`, `src/features/stations/RouteTimelineSheet.tsx`, `src/features/vehicle/VehicleProfileSheet.tsx`):**
  - Botón compacto **`Aa`** en la cabecera con popover de controles rápidos **`A-` / `A` / `A+`** y selección directa **`Normal` / `Grande` / `XL`**, además de un selector equivalente dentro del panel de ajustes (`VehicleProfileSheet.tsx`).
  - Ajustes de `flex-wrap`, `break-words`, `min-h-0` y `overflow-y-auto` en la cabecera, paneles contextuales, desplegables de categorías y botón **`Buscar`** para evitar recortes o desbordamientos horizontales en el Pixel 9 Pro XL con texto ampliado.
- **Versionado e integridad (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.10` (`versionCode 50`) sin agregar dependencias ni modificar `RouteMap.tsx`, `db.ts` (Dexie v2), `overpassClient.ts` ni el flujo lineal sin auto-disparos.

## `[0.4.9]` - 2026-12-19

### Mejorado (5 mejoras de alto impacto de la auditoría técnica de v0.4.8)
- **Aviso explícito de respaldo OSRM (`src/types/route.ts`, `src/services/routing/routingAdapter.ts`, `src/features/route/RoutePlannerBar.tsx`, `src/features/stations/RouteTimelineSheet.tsx`):**
  - Añadidos `provider?: "valhalla" | "osrm" | "osrm-fallback" | "gpx"` y `restrictionsHonored?: boolean` en `ComputedRoute`.
  - Si Valhalla falla con restricciones de exclusión (`avoidTolls`, `avoidFerries` o `avoidHighways`) y entra el respaldo OSRM, se muestra un banner ámbar explícito en pantalla: *"Valhalla no respondió: ruta calculada con OSRM, puede incluir peajes, ferris o autopistas."*
- **Limpieza de popups y selección al cambiar de categoría (`src/app/store.ts`, `src/features/map/RouteMap.tsx`):**
  - `setSelectedCategory` limpia `selectedUid`, `selectedPoiId`, `selectedHotelId` y `selectionSource` al cambiar a otra categoría, sin afectar a `selectPoiFromMap`, `selectStationFromMap` ni `selectHotelFromMap`.
  - `RouteMap.tsx` cierra `longPressMenu` y elimina cualquier `.maplibregl-popup` abierto al cambiar `activeMapTab`, evitando popups huérfanos sobre capas vacías (`EMPTY_FC`).
- **Aislamiento estricto de claves en caché Dexie v2 (`src/services/poi/poiRouteClient.ts`, `src/services/poi/hotelClient.ts`):**
  - Prefijos explícitos por modo y distancia/radio sin tocar el esquema de `db.ts` (TTL de 14 días / 7 días intacto): `rt:${corridorM}m:${category}` para corredor en ruta y `pt:${radiusKm}km:${category}` para punto único por radio (evitando colisiones entre `5 km` y `30 km` o entre ruta y punto único).
- **Indicador de parámetros modificados y lectura fresca en `Actualizar` (`src/types/search.ts`, `src/app/store.ts`, `RoutePlannerBar.tsx`, `RouteTimelineSheet.tsx`):**
  - Añadido `buildSearchParamsSignature` (`category + searchDistanceKm + fuel + waypoints + restrictions`) comparado contra `lastSearchSignature`.
  - Si el usuario cambia cualquier parámetro sin pulsar **Buscar**, el botón principal se resalta en ámbar con la etiqueta **`Buscar [categoría] (${searchDistanceKm} km)`** / **`Buscar (${searchDistanceKm} km)`**; `Actualizar` (`force = true`) lee siempre el `searchDistanceKm` vigente del store.
- **Guard de coordenadas en el worker (`src/workers/geo.worker.ts`):**
  - `processNearbyStations` valida `Number.isFinite(lat) && Number.isFinite(lon)` y rangos `[-90, 90]` / `[-180, 180]` sobre `targetPoint` / `center` y `userLocation` antes de calcular distancias o `entryCoord`, devolviendo lista vacía de forma segura si llegan coordenadas inválidas o incompletas.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.9` (`versionCode 49`), manteniendo intactos `db.ts` (Dexie v2), `overpassClient.ts` y las dependencias actuales.

## `[0.4.8]` - 2026-12-19

### Mejorado (Flujo lineal escalable, punto único y preferencias de ruta reales)
- **Barra superior limpia y flujo lineal de 3 bloques (`src/features/route/RoutePlannerBar.tsx`, `src/types/search.ts`):**
  - Eliminados los botones sueltos **`Hoteles`** y **`Cerca de mí`**, la etiqueta fija `Gasolina 95` y la barra duplicada de chips.
  - **Bloque 1 — Qué buscar y distancia:** configuración extensible `SEARCH_CATEGORY_OPTIONS` (`Gasolina`, `Hoteles`, `Atracciones`, `Comida`, `Paradas`) en desplegable táctil + desplegable de distancia (`2 km`, `5 km`, `10 km`, `15 km`, `30 km`) y panel contextual (selector de combustible `Gasolina 95` / `98` / `Diésel` / `GLP` dentro de **Gasolina**, estrellas mínimas en **Hoteles**, filtros locales `Solo visitables ahora` / `Solo gratis` en **Atracciones** cuando ya hay resultados).
  - **Bloque 2 — Dónde buscar:** campos de **Salida** y **Llegada** (con botón `= Salida` para punto único en un toque) y sección desplegable **Preferencias de ruta** (se oculta automáticamente cuando Salida y Llegada coinciden a `< 200 m`).
  - **Bloque 3 — Botón final `Buscar [categoría]`:** único disparador de red (`executeUnifiedSearch`), conservando **`Actualizar`** (`force = true`) cuando ya hay resultados. Cero auto-disparos al cambiar categoría, distancia, combustible, salida/llegada o preferencias.
- **Auditoría e implementación real del motor de ruteo (`src/services/routing/routingAdapter.ts`):**
  - Motor real híbrido **Valhalla público + OSRM público**.
  - Preferencias activas reales: **`Más rápida`** (Valhalla + OSRM), **`Más corta`** (Valhalla `shortest: true` + respaldo OSRM con `alternatives=true` eligiendo la menor distancia), **`Sin peaje`**, **`Sin ferry`** y **`Sin autopistas`** (nativas en Valhalla).
  - **`Ecológica`** se muestra deshabilitada con aviso explícito *"no disponible con el motor actual (Valhalla + OSRM público)"* sin simularla.
- **Soporte completo de punto único y distancia configurable (`src/app/store.ts`, `src/services/poi/poiRouteClient.ts`, `src/services/poi/hotelClient.ts`, `src/workers/geo.worker.ts`, `src/types/hotel.ts`, `src/types/route.ts`):**
  - Cuando **Salida y Llegada coinciden (`< 200 m`)**, no se calcula ruta: **Gasolina**, **Hoteles**, **Atracciones**, **Comida** y **Paradas** se consultan por radio alrededor de ese punto reutilizando la caché Dexie v2.
  - Cuando son distintas, se aplica el valor del desplegable de distancia como margen del corredor en todos los módulos.
- **Hoja de resultados y exclusividad de 5 capas en el mapa (`src/features/stations/RouteTimelineSheet.tsx`, `src/features/map/RouteMap.tsx`):**
  - Compartida `SEARCH_CATEGORY_OPTIONS` y `SEARCH_DISTANCE_OPTIONS` entre la pantalla principal y la hoja de resultados, con botón **`Filtros / Ruta`**, encuadre automático en modo punto único y aislamiento estricto de capas (`EMPTY_FC` en fuentes inactivas: **Gasolina**, **Hoteles**, **Atracciones**, **Comida**, **Paradas**).
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Versión sincronizada en `0.4.8` (`versionCode 48`), manteniendo intactos `db.ts` (Dexie v2), `overpassClient.ts` y las dependencias actuales.

## `[0.4.7]` - 2026-12-19

### Mejorado (Exclusividad de capas en el mapa)
- **Aislamiento de capas visibles por pestaña principal (`src/features/map/RouteMap.tsx`):**
  - Añadido `resolveActiveMapTab` y `buildStationsGeoJson` para unificar la hidratación en `style.load` y los `useEffect` reactivos de `stations-src`, `poi-src` y `hotels-src`.
  - Al cambiar a **Comida**, **Atracciones** o **Hoteles**, las gasolineras se ocultan devolviendo `EMPTY_FC` sin borrar `results` del store ni repetir llamadas de red; al volver a **Gasolina**, reaparecen intactas.
  - Cada pestaña muestra exclusivamente su propia categoría: solo gasolineras en **Gasolina**, solo comida/paradas (`category !== "attraction"`) en **Comida**, solo atracciones (`category === "attraction"`) en **Atracciones** y solo hoteles en **Hoteles**.
  - Los popups, `queryRenderedFeatures` y la selección de pines desde el mapa se mantienen intactos y sin toques fantasma sobre capas ocultas.
- **Sincronización de visibilidad de capa (`src/app/store.ts`):**
  - Activado automáticamente `showPoiLayer: true` al cargar o hidratar POIs desde caché (`hydrateCachedPoisForActiveRoute` y `loadPoisForActiveRoute`) y `showHotelsLayer: true` en `hydrateCachedHotels`, manteniendo intacto el disparador manual (sin auto-disparos a Overpass).
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.7` (`versionCode 47`), manteniendo intactos `db.ts` (Dexie v2), `overpassClient.ts` y las dependencias actuales.

## `[0.4.6]` - 2026-12-19

### Corregido
- **Crash de pantalla en negro al calcular una ruta (`RouteTimelineSheet.tsx`):**
  - Movidos los hooks `useMemo` `visibleFoodPois` y `visibleAttractionPois` por encima de `if (!route && !nearbyMode && !hotelsMode) return null;` para corregir la violación de las Reglas de los Hooks (**React Error #310**) introducida en `v0.4.5`.
- **Protección visual ante errores de renderizado (`App.tsx`):**
  - Añadido `AppErrorBoundary` alrededor del árbol principal para capturar errores inesperados de React y mostrar un panel legible en español con el detalle del error y los botones **`Reintentar`** y **`Recargar app`**.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.6` (`versionCode 46`), manteniendo intactos `db.ts` (Dexie v2), `overpassClient.ts` y las dependencias actuales.

## `[0.4.5]` - 2026-12-19

### Mejorado (Jerarquía visual en 2 niveles)
- **Reorganización de cabecera en `RouteTimelineSheet.tsx` y sincronización en `store.ts`:**
  - **Nivel 1 (fila superior fija):** cuadrícula compacta sin scroll horizontal con únicamente 4 pestañas principales (**Gasolina 95 / combustible configurado**, **Comida**, **Atracciones** y **Hoteles**), eliminando selectores de distancia y opciones duplicadas (`Paradas`, `Todos`).
  - **Nivel 2 (panel contextual según pestaña activa):**
    - **Gasolina:** criterios propios de combustible (*En ruta*, *Más cercana*, *Más barata*, *Mayor ahorro*, *Menor desvío*, *Hoja de ruta*, *Solo ventana óptima* o *Radio 15/30 km* en modo cercano).
    - **Comida:** chips **`Comida`**, **`Paradas`** y **`Todos`** junto con el disparador manual (**`Buscar comida`** / **`Buscar paradas`** / **`Buscar todo`** o **`Actualizar`**).
    - **Atracciones:** disparador manual (**`Buscar atracciones`** o **`Actualizar`**) y, cuando ya hay resultados cargados, los chips locales **`Solo visitables ahora`**, **`Solo gratis`** y **`Mapa`**.
    - **Hoteles:** chips **`En ruta`**, **`Cerca de mí`** y **`Lugar específico`** junto con el disparador manual (**`Buscar hoteles...`** o **`Actualizar`**); selector de ciudad y radio secundario en el cuerpo del panel.
  - Eliminado el antiguo selector duplicado *"¿Qué quieres buscar en esta ruta?"*; cambiar pestañas o sub-opciones solo hidrata caché local sin auto-disparar Overpass.
  - `selectPoiFromMap` sincroniza automáticamente la pestaña principal (**Atracciones** vs. **Comida**) al tocar un marcador del mapa.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.5` (`versionCode 45`), manteniendo intactos `db.ts` (Dexie v2), `overpassClient.ts` y las dependencias actuales.

## `[0.4.4]` - 2026-12-19

### Agregado
- **Filtros rápidos locales para "Atracciones" (`poi.ts`, `userDistance.ts`, `store.ts`, `PoiCard.tsx`, `RouteMap.tsx`, `RouteTimelineSheet.tsx`):**
  - Añadidos `onlyVisitableNow?: boolean` y `onlyFree?: boolean` en `PoiFilters` (inicializados en `false` en `DEFAULT_POI_FILTERS` y limpiados automáticamente al cambiar a otra categoría distinta de `attraction`).
  - Nuevo helper compartido `estimatePoiEtaIso` reutilizado entre `filterRoutePois` y `PoiCard.tsx` para mantener coherencia entre el filtro y el badge de horario.
  - `onlyVisitableNow`: excluye atracciones con `visitable === "no"` y las evaluadas como `"CLOSED"` por `evaluateOpeningAtEta`, manteniendo `"OPEN"` y `"UNKNOWN"` (sin horario registrado).
  - `onlyFree`: filtra exclusivamente atracciones con `fee === "no"`.
  - Fila compacta de chips conmutables **`Solo visitables ahora`** y **`Solo gratis`** en `RouteTimelineSheet.tsx`, conteo dinámico en el chip de Atracciones y aviso *"No hay atracciones que coincidan con estos filtros"* con botón rápido **`Quitar filtros`**.
  - Los filtros también se reflejan en los marcadores de `RouteMap.tsx` sin realizar peticiones a Overpass ni tocar `src/services/storage/db.ts`.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.4` (`versionCode 44`) sin añadir dependencias de runtime.

## `[0.4.3]` - 2026-12-19

### Agregado
- **Búsqueda manual de "Atracciones para visitar" en ruta (`overpassClient.ts`, `poi.ts`, `poiRouteClient.ts`, `store.ts`, `RouteMap.tsx`, `RouteTimelineSheet.tsx`, `PoiCard.tsx`, `gpsFormatters.ts`, `userDistance.ts`):**
  - Añadida la categoría `atracciones` en `OverpassSearchCategory`, `PoiSearchGroup` y `PoiSearchSelection`, y el tipo `attraction` en `PoiCategory`.
  - Consulta Overpass con regex ancladas (`nwr`, `out tags center;`, `[out:json][timeout:15];`): `tourism` (`attraction|museum|gallery|viewpoint|zoo|theme_park`) e `historic` (`castle|monument|ruins|archaeological_site|fort`), reutilizando automáticamente la caché persistente Dexie v2 (`poi_cache`, TTL 14 días).
  - Normalización de subtipo legible en español (`Museo`, `Galería`, `Mirador`, `Zoológico`, `Parque temático`, `Castillo`, `Monumento`, `Ruinas`, `Sitio arqueológico`, `Fuerte`, `Atracción`), `openingHours`, `access` → `visitable` (`"no"` para `no`/`private`/`customers`), `fee` (`"yes"` / `"no"` / `undefined`) y `website` (`contact:website || website`).
  - Añadido chip **"Atracciones"** en el selector manual "¿Qué quieres buscar en esta ruta?" y botón explícito **`Buscar atracciones`** sin auto-disparos.
  - En `PoiCard.tsx`: badges claros de estado de visita/horario usando `evaluateOpeningAtEta` (**`Abierto`**, **`Cerrado`**, **`Sin horario registrado`**), **`No visitable / Privado`** si `access` es restringido, **`Gratis`** / **`De pago`** según `fee`, botón opcional **Web oficial** y conservación de **Navegar en Maps**, **Ver en Maps**, **Waze** y **Copiar coordenadas**.
  - Marcadores `🏛️` en color fucsia (`#c084fc`) en `RouteMap.tsx` y búsqueda textual por subtipo en `filterRoutePois`.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.3` (`versionCode 43`) sin añadir dependencias de runtime.

## `[0.4.2]` - 2026-12-19

### Mejorado (UX de búsqueda bajo demanda)
- **Eliminación de auto-disparos hacia Overpass (`store.ts`, `RouteTimelineSheet.tsx`):**
  - Abrir el panel, alternar capas (`setShowPoiLayer`, `setShowHotelsLayer`), cambiar pestañas (`Comida y paradas`, `Hoteles`), cambiar radio de hoteles (`setHotelRadiusKm`), elegir lugar/modo de hoteles (`setHotelSearchSelection`) o cambiar chips de categoría **ya no dispara peticiones automáticas a Overpass**.
  - Nuevas acciones de solo lectura local `hydrateCachedPoisForActiveRoute` y `hydrateCachedHotels`: si existen resultados en memoria o en caché de IndexedDB (Dexie v2), se muestran de inmediato sin red, con badge **`En caché`** o **`Guardado sin conexión`**.
- **Selector explícito y botón "Actualizar" (`RouteTimelineSheet.tsx`):**
  - Cuando aún no hay resultados para la selección activa, se muestra la tarjeta compacta **"¿Qué quieres buscar en esta ruta?"** (con opciones seleccionables **Comida**, **Paradas**, **Comida + Paradas (Todos)** y **Hoteles**) y el botón explícito **`Buscar comida`**, **`Buscar paradas`**, **`Buscar todo`**, **`Buscar hoteles`**, **`Buscar hoteles cercanos`** o **`Buscar hoteles en [lugar]`**.
  - Antes de pulsar el botón, los estados de carga permanecen en `false` y sin errores.
  - Cuando ya hay resultados cargados, se muestra un botón discreto **`Actualizar`** para forzar una nueva consulta (`force = true`) cuando el usuario lo decida, además de conservar **`Reintentar`** ante errores o fallos parciales.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.2` (`versionCode 42`), manteniendo intactos `db.ts` (Dexie v2), `overpassClient.ts` (A4) y las dependencias actuales.

## `[0.4.1]` - 2026-12-19

### Agregado y Mejorado
- **Resiliencia avanzada de Overpass API (`overpassClient.ts`) — A4:**
  - `OverpassHttpError` adjunta `status`, `retryAfterMs` y `retryAfterRaw` leyendo `res.headers.get("Retry-After")` (soporte en segundos y fecha HTTP, acotado a 30 s).
  - Backoff exponencial con jitter (base 1 s, 3 s, 8 s; máx. 2 intentos por mirror) respetando `Retry-After` en el mirror correspondiente.
  - Circuit breaker en memoria por mirror: tras 3 fallos dentro de 5 minutos, el servidor entra en cooldown de 5 minutos (con fallback al que venza antes si todos están en cooldown).
  - Soporte de `AbortSignal` externo distinguido del timeout interno de 18 s (`OverpassAbortError` vs. `OverpassTimeoutError`): ante cancelación del usuario no se reintenta, no se rota de mirror ni se penaliza el circuit breaker.
- **Fallo parcial visible en consultas por tramos (`poiRouteClient.ts`, `hotelClient.ts`, `store.ts`, `RouteTimelineSheet.tsx`):**
  - `fetchAllBboxes` (y `fetchHotelsAlongRoute`) devuelven `{ elements/hotels, partial, failedChunks, totalChunks, fromCache, staleCache }` en lugar de ocultar fallos parciales.
  - Banner ámbar visible en la UI cuando falla algún tramo (*"Resultados parciales: no se pudo consultar algún tramo"*) con botón **Reintentar**.
- **Caché persistente de POIs y hoteles en IndexedDB (`db.ts`, `poiRouteClient.ts`, `hotelClient.ts`, `store.ts`, `RouteTimelineSheet.tsx`) — A5:**
  - Migración aditiva Dexie **v2** en `nafta_offline_db` añadiendo `poi_cache` (`key, fetchedAt, expiresAt`) y `hotel_cache` (`key, fetchedAt, expiresAt`) sin alterar `cells_cache`, `meta` (`ActiveTripSnapshot`), `saved_routes`, `vehicle_profiles` ni `geocode_cache`.
  - Claves deterministas `${category}|${bboxKey}|v1` redondeadas a 3 decimales, TTL de 14 días (POIs) y 7 días (hoteles), y poda LRU simple (máx. 200 registros por tabla).
  - Estrategia *stale-while-revalidate* en `store.ts`: sin conexión muestra caché disponible con aviso **"Guardado sin conexión"**; sin conexión ni caché muestra mensaje claro con botón **Reintentar**.
- **Cancelación limpia, spinners y pestaña "Todos" coherente (`poi.ts`, `store.ts`, `RouteTimelineSheet.tsx`) — A7:**
  - Controladores `AbortController` dedicados y secuencias independientes (`poiLoadSeq`, `hotelLoadSeq`) con bloques `finally` que aseguran `poisLoading` / `hotelsLoading` en `false` tras cancelaciones o respuestas obsoletas.
  - Nuevo helper `resolvePoiSearchGroups`: al seleccionar **"Todos"** se cargan secuencialmente tanto `comida` como `paradas` (concurrencia 1, reutilizando caché), reflejando la unión real en lista y contador.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.1` (`versionCode 41`) sin añadir dependencias de runtime.

## `[0.4.0]` - 2026-12-19

### Corregido y Mejorado
- **Overpass `nwr` + `out tags center;` y cobertura ampliada de tags (`overpassClient.ts`, `poiRouteClient.ts`, `hotelClient.ts`, `hotel.ts`, `HotelCard.tsx`) — A1 + A2:**
  - Consultas Overpass migradas de `node` a `nwr` con salida `out tags center;` para recuperar también `way` y `relation` con coordenadas de centroide.
  - Expresiones regulares ancladas (`^...$`) y cobertura ampliada: `comida` (`restaurant`, `fast_food`, `cafe`, `food_court` y `shop=bakery`), `paradas` (`rest_area`, `services` y `picnic_site`) y `hoteles` (`hotel`, `motel`, `guest_house`, `hostel` y `apartment`).
  - Mapeo de `amenity=food_court` a `fast_food` (nombre por defecto `"Zona de comidas"`), verificación de `shop=bakery` como `cafe_bakery` y fallback de dirección con `addr:place` sin duplicar calle/ciudad en POIs y hoteles.
  - Tipo `HotelTourismType` y etiquetas de `HotelCard.tsx` ampliados para `hostel` (*Hostal / Albergue*) y `apartment` (*Apartamento*).
- **Margen dinámico del bbox por latitud y chunking a 110 km (`poiRouteClient.ts`, `hotelClient.ts`) — A3:**
  - Reemplazado `BBOX_MARGIN_DEG = 0.02` por cálculo en metros dependiente de la latitud (`marginLat = corridorM / 111_320 + 0.0015`, `marginLon = corridorM / (111_320 * cosLat) + 0.0015`).
  - Unificado `buildRouteBboxes(route, corridorM)` entre POIs (1.600 m) y hoteles (2.500 m) para cubrir el corredor completo a latitudes europeas.
  - Reducido `SEGMENT_CHUNK_LENGTH_M` a `110_000` (110 km) con respaldo de particionado por índice cuando no hay distancias acumuladas válidas.
- **Evaluador de horarios `openingHoursEval.ts` — A8:**
  - Reconocimiento explícito de `24/7`, además de `24H`, `24/24` y `00:00-24:00`.
  - Soporte para prefijos de días OSM (`Mo`..`Su`, rangos como `Mo-Fr` o circulares, listas como `Sa,Su`) y abreviaturas españolas (`L`..`D`), reglas separadas por `;` (`off`/`closed`) y evaluación de múltiples intervalos separados por coma en el mismo día.
  - Devuelve `UNKNOWN` (nunca `CLOSED`) cuando el formato no se puede interpretar con seguridad (por ejemplo `PH` o formatos no estándar).
- **Waze en Android 11+ (`android/app/src/main/AndroidManifest.xml`) — M7:**
  - Añadido `<package android:name="com.waze" />` dentro del bloque `<queries>`.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.4.0` (`versionCode 40`), manteniendo intacto el esquema de IndexedDB (`ActiveTripSnapshot`) y sin añadir dependencias de runtime.

## `[0.3.9]` - 2026-12-17

### Agregado y Mejorado
- **Envío directo a la app nativa de Google Maps en Android (`navigationLinks.ts`, `AndroidManifest.xml`, `StationCard.tsx`, `PoiCard.tsx`, `HotelCard.tsx`):**
  - Instalado el plugin `@capacitor/app-launcher` e implementado el helper centralizado `openInGoogleMaps` (junto con `openExternalUrl`) en `src/features/stations/navigationLinks.ts`: en Android/Capacitor lanza primero los esquemas nativos `google.navigation:q=lat,lng` (`mode: "navigate"`) y `geo:lat,lng?q=lat,lng(label)` (`mode: "view"`) mediante `AppLauncher.openUrl` (con respaldo `window.open(..., "_system")`), haciendo fallback automático a URLs HTTPS de Google Maps en navegador web.
  - Añadido el bloque `<queries>` en `android/app/src/main/AndroidManifest.xml` para declarar `com.google.android.apps.maps` y las intenciones `ACTION_VIEW` de los esquemas `geo` y `google.navigation` en Android 11+.
  - Actualizados los botones de navegación en `StationCard.tsx`, `PoiCard.tsx` (y `FastFoodCard.tsx`) y `HotelCard.tsx` con **`Navegar en Maps`**, **`Ver en Maps`**, **`Waze`** (vía `openExternalUrl`) y el botón secundario **`Copiar coordenadas`** (`lat, lng`) con confirmación visual **`Copiado`**, manteniendo intacta la lógica de Overpass y el esquema de IndexedDB (`ActiveTripSnapshot`).
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.3.9` (`versionCode 39`).
- **Compilación y despliegue directo (`BuTaVi-v0.3.9.apk`):**
  - Compilada APK Debug (`versionCode 39`) con JBR 21 (`jetbrains_s_r_o_-21-amd64-windows.2`) tras sincronización Capacitor (`npx cap sync android`) e instalada vía ADB en Pixel 9 Pro XL (`48201FDAS001L5`).

## `[0.3.8]` - 2026-12-17

### Corregido y Mejorado
- **Corrección de errores 504 (Gateway Timeout) en consultas Overpass API (`overpassClient.ts`, `poiRouteClient.ts`, `hotelClient.ts`, `store.ts`, `RouteTimelineSheet.tsx`, `poi.ts`):**
  1. **Consultas separadas por categoría y prioridad `node`:** Eliminadas las peticiones combinadas con `nwr`. El nuevo cliente centralizado `src/services/poi/overpassClient.ts` (`buildOverpassQuery`) construye exclusivamente los filtros de la categoría activa: `comida` (`node["amenity"~"restaurant|fast_food|cafe"]`), `paradas` (`node["highway"~"rest_area|services"]` y `node["tourism"="picnic_site"]`), `gasolineras` (`node["amenity"="fuel"]`) y `hoteles` (`node["tourism"~"hotel|motel|guest_house"]`), cargando bajo demanda en `store.ts` y `RouteTimelineSheet.tsx` únicamente la categoría seleccionada sin alterar `ActiveTripSnapshot` en IndexedDB.
  2. **Timeouts ajustados:** Establecido `[out:json][timeout:15];` en todas las consultas Overpass y `AbortController` en `fetch` con límite de `18000` ms (`18` segundos).
  3. **Rotación automática de servidores espejo y reintento:** Definidos los 3 mirrors (`overpass-api.de`, `overpass.kumi.systems`, `maps.mail.ru`). Ante HTTP `504`, `429`, `5xx`, error de red o timeout del `AbortController`, se registra `console.warn`, se rota al siguiente servidor de la lista y se reintenta la misma consulta completa, propagando el error únicamente si todos los servidores fallan.
- **Versionado (`package.json`, `android/app/build.gradle`, `README.md`, `docs/HISTORIAL.md`):**
  - Actualizada la versión a `0.3.8` (`versionCode 38`).
- **Compilación y despliegue directo (`BuTaVi-v0.3.8.apk`):**
  - Compilada APK Debug (`versionCode 38`) con JBR 21 (`jetbrains_s_r_o_-21-amd64-windows.2`) tras sincronización Capacitor (`npm run cap:sync`) e instalada vía ADB en Pixel 9 Pro XL (`48201FDAS001L5`).

## `[0.3.7]` - 2026-12-16

### Agregado
- **Selección directa de Partida (A) y Llegada (B) en el mapa (`store.ts`, `RoutePlannerBar.tsx`, `RouteMap.tsx`):**
  - Nuevo estado `mapPickMode` (`"origin" | "destination" | null`) activable desde los botones **`📍 Mapa`** junto a Origen y Destino en `RoutePlannerBar.tsx`, liberando `isFollowingUser` y mostrando un banner compacto sobre el mapa con botón **`Cancelar`**.
  - Al tocar el mapa con `mapPickMode` activo, `setWaypointFromMap` fija las coordenadas al instante y resuelve la localidad en segundo plano vía `reverseGeocodeCity` (con respaldo en coordenadas `lat, lng` si no hay conexión).
  - Menú rápido en pulsación larga (~500 ms) o `contextmenu` sobre cualquier punto del mapa con las opciones **`Fijar como Partida (A)`** y **`Fijar como Llegada (B)`**.
  - Marcadores visibles y arrastrables de **Partida (`A`, verde)** y **Llegada (`B`, rojo)** sobre el mapa antes y después de calcular la ruta.
- **Renombre visible a BuTaVi (*Buscador Táctico para Viaje*):**
  - Actualizada la marca visible a **BuTaVi** en `RoutePlannerBar.tsx` (`BuTaVi v0.3.7`), `index.html`, `vite.config.ts`, `capacitor.config.ts`, `android/app/src/main/res/values/strings.xml`, mensajes de compartir y documentación, manteniendo `applicationId` (`com.delm.nafta`) y almacenamiento IndexedDB (`nafta_offline_db`) para preservar rutas y caché al actualizar.
- **Compilación y despliegue directo (`BuTaVi-v0.3.7.apk`):**
  - Actualizada versión a `0.3.7` (`versionCode 37`), compilada APK Debug con JBR 21 e instalada vía ADB en Pixel 9 Pro XL (`48201FDAS001L5`).

## `[0.3.6]` - 2026-12-16

### Agregado
- **Sección y capa de Hoteles en lugar específico, cerca de mí o en ruta (`hotelClient.ts`, `hotel.ts`, `hotelHelpers.ts`, `HotelCard.tsx`, `RouteMap.tsx`, `RoutePlannerBar.tsx`, `RouteTimelineSheet.tsx`):**
  - Nuevo cliente `src/services/poi/hotelClient.ts` que consulta Overpass API (`nwr["tourism"~"^(hotel|motel|guest_house)$"]` con respaldo en 3 servidores espejo) en dos modos: alrededor de una ciudad/dirección geocodificada con Photon o GPS actual (radios 5 / 15 / 30 km), o a lo largo del corredor de la ruta activa (`RBush` + `buildRouteBboxes`, guardado en `ActiveTripSnapshot`).
  - Extracción de `id`, `tourismType`, `name`, `brand` (Ibis, Novotel, Mercure, Campanile, B&B Hotels, Parador, NH, Meliá, etc.), `stars`, `phone`, `website`, `wheelchair`, `parking`, `wifi`, dirección estructurada, `kmFromTarget` y `kmFromMe`.
  - Nueva pestaña **`🏨 Hoteles`** y capa morada activable en el mapa (`hotels-src`), con buscador por nombre/cadena, filtro por estrellas (`Todas`, `★ 2+`, `★ 3+`, `★ 4+`), parking/Wi-Fi y orden por distancia o estrellas.
  - Ficha `HotelCard.tsx` con bloque **"💰 Ver precios de hoy"** pre-rellenado con fechas locales check-in hoy / check-out mañana (`YYYY-MM-DD`) hacia **Google Hotels** y **Booking.com**, teléfono clicable, **Compartir destino** y bloque **"Datos para GPS del auto"** (Decimal y Sexagesimal copiables).
- **Actualización de versión y despliegue (`Nafta-v0.3.6.apk`):**
  - Actualizada versión a `0.3.6` (`versionCode 36`) en `package.json`, `android/app/build.gradle`, [README.md](../README.md) y cabecera (`v0.3.6`), compilada e instalada vía ADB en Pixel 9 Pro XL (`48201FDAS001L5`).

## `[0.3.5]` - 2026-12-16

### Mejorado
- **Consulta ultrarrápida de Comida y Paradas por Bounding Box (`poiRouteClient.ts`):**
  - Reemplazo de las múltiples cláusulas `around:` en Overpass API por consultas `nwr` con `[timeout:12]` sobre **Bounding Box (`bbox`)** con margen `0.02°` (`buildRouteBboxes`), manteniendo una petición única para rutas de hasta 250 km y dividiendo en tramos consecutivos de 150 km cuando el recorrido supera los 250 km.
  - Ejecución en paralelo acotada (máx. 2 tramos simultáneos), 3 servidores Overpass espejo (`overpass-api.de`, `overpass.kumi.systems` y `maps.mail.ru`) con memoria del último endpoint exitoso y tolerancia parcial entre tramos.
  - Filtrado espacial instantáneo en cliente mediante índice `RBush` al corredor exacto de 1,6 km de la polilínea completa (`fetchPoisAlongRoute`).
- **Actualización de versión y despliegue (`Nafta-v0.3.5.apk`):**
  - Actualizada versión a `0.3.5` (`versionCode 35`) en `package.json`, `android/app/build.gradle`, [README.md](../README.md) y cabecera automática (`v0.3.5`), compilada e instalada vía ADB en Pixel 9 Pro XL (`48201FDAS001L5`).

## `[0.3.2]` - 2026-12-16

### Corregido
- **Corrección crítica de cámara GPS (`RouteMap.tsx`, `store.ts`):**
  - Separación entre el rastreo continuo de `userLocation` (punto azul + cálculo en vivo de `kmFromMe`) y el centrado de cámara (`isFollowingUser`, inicialmente `false`), eliminando las re-ubicaciones automáticas en cada actualización GPS o de resultados.
  - Cancelación inmediata de `isFollowingUser` ante cualquier interacción del usuario (`dragstart`, `zoomstart`, `pitchstart` con `originalEvent`, y `touchstart`), así como al encuadrar una ruta (`fitBounds`) o seleccionar marcadores.
  - Nuevo botón flotante **`🗺️ Ver ruta`** junto a **`🎯 Centrar GPS`** / **`🎯 Siguiendo GPS`** para re-encuadrar el trayecto completo en cualquier momento.

### Agregado
- **Etiqueta de versión automática en cabecera (`vite.config.ts`, `RoutePlannerBar.tsx`):**
  - Inyección de `__APP_VERSION__` desde `package.json` en `vite.config.ts` e insignia visible `v0.3.2` junto al título **Nafta** en la barra superior.
- **Capa offline de Comida, Cafés y Áreas en ruta (`poiRouteClient.ts`, `poi.ts`, `db.ts`, `store.ts`):**
  - Nuevo cliente `src/services/poi/poiRouteClient.ts` que simplifica la polilínea activa a un máximo de 35 puntos mediante Douglas-Peucker y consulta Overpass API en una única petición ligera (`around:1500` para `amenity=fast_food|restaurant|cafe`, `shop=bakery` y `highway=rest_area|services` con `out center tags;`, fallback en `overpass.kumi.systems`).
  - Normalización de `id`, `category`, `name`, `brand`, `cuisine`, `driveThrough`, `takeaway`, `wheelchair`, `toilets`, `openingHours`, `lat`, `lon`, dirección estructurada (`addr:street`, `addr:postcode`, `addr:city`), `kmFromOrigin`, `kmFromMe` e `isBehindUser`, guardando `routePois` y `plannedPoiIds` en `ActiveTripSnapshot` dentro de IndexedDB para disponibilidad 100 % offline.
- **Cruce con gasolineras, capa en mapa, filtros avanzados y Hoja de ruta (`geo.worker.ts`, `RouteMap.tsx`, `RoutePlannerBar.tsx`, `RouteTimelineSheet.tsx`, `StationCard.tsx`, `PoiCard.tsx`):**
  - Cruce espacial con RBush en `geo.worker.ts` dentro de un radio menor a 400 m: insignia `🍔 [Marca] a XXX m` / `🍽️ [Restaurante] a XXX m` en cada gasolinera y `⛽ Gasolinera [barata] a XXX m` en cada parada, con navegación cruzada.
  - Botón toggle **`🍔 Comida / Paradas`** en `RoutePlannerBar.tsx` para mostrar u ocultar la capa naranja/ámbar en `RouteMap.tsx`.
  - Nueva pestaña **`🍔 Comida y paradas`** en `RouteTimelineSheet.tsx` con buscador instantáneo (`name`, `brand`, `cuisine`, localidad, código postal), chips de categoría (*Todos*, *Comida rápida*, *Restaurantes*, *Café / Panadería*, *Área descanso*), chips de servicios (*Drive / Autoservicio*, *Junto a gasolinera*, *Para llevar*, *Baños / Accesible*, *Por delante GPS* y marcas detectadas), tarjetas `PoiCard.tsx` con **"Datos para GPS del auto"** (Decimal, Sexagesimal DMS, dirección postal, **Compartir destino**) y soporte para añadir paradas a la **Hoja de ruta** unificada.
- **Compilación y despliegue directo (`Nafta-v0.3.2.apk`):**
  - Actualizada versión a `0.3.2` (`versionCode 32`), compilada APK Debug con JBR 21 e instalada vía ADB en Pixel 9 Pro XL (`48201FDAS001L5`).

## `[0.3.1]` - 2026-12-16

### Agregado
- **Seguimiento GPS continuo en tiempo real (`gpsTracker.ts`, `store.ts`, `App.tsx`, `RouteMap.tsx`):**
  - Nuevo servicio `src/services/gps/gpsTracker.ts` con `Geolocation.watchPosition({ enableHighAccuracy: true, timeout: 10000, maximumAge: 2000 })` sobre `FusedLocationProvider` (compatible con antena GPS de Android Auto) y respaldo automático `navigator.geolocation.watchPosition` en web.
  - Inicio automático al arrancar la aplicación tras verificar/solicitar `ACCESS_FINE_LOCATION` y `ACCESS_COARSE_LOCATION`, actualizando `userLocation` (`lat`, `lon`, `accuracy`, `heading`, `speed`, `timestamp`).
  - Nueva capa `user-location-source` en MapLibre GL por encima de la ruta y marcadores, con polígono translúcido de precisión y punto azul central, además de botón flotante **"Centrar GPS" (`🎯`)** con seguimiento automático.
- **Distancia real desde mi ubicación y Modo offline "Cerca de mí" (`geohash.ts`, `userDistance.ts`, `cellSyncService.ts`, `geo.worker.ts`, `RoutePlannerBar.tsx`, `RouteTimelineSheet.tsx`, `StationCard.tsx`):**
  - Con ruta activa: cálculo de `kmFromMe` y proyección sobre polilínea en `geo.worker.ts` y `userDistance.ts` para mostrar en cada `StationCard` **"A X,X km de ti"** junto con el indicador **Por delante** o **Ya atrás** y pestaña de ordenación **Más cercana**.
  - Sin ruta activa: botón rápido **"Cerca de mí ahora"** en `RoutePlannerBar.tsx` que lee de forma 100 % offline las celdas GeoHash4 empaquetadas en un radio de **15 km** o **30 km** alrededor de `userLocation` y muestra las estaciones más cercanas y económicas con sus **Datos para GPS del auto** listos para copiar.
- **Compilación y despliegue directo (`Nafta-v0.3.1.apk`):**
  - Actualizada versión a `0.3.1` (`versionCode 31`), compilada APK Debug con JBR 21 e instalada vía ADB en Pixel 9 Pro XL.

## `[0.3.0]` - 2026-12-16

### Agregado
- **Restricciones de trayecto y exclusión real de peajes (`routingAdapter.ts`, `route.ts`, `db.ts`, `store.ts`, `RoutePlannerBar.tsx`):**
  - Nuevo tipo `RouteRestrictions` (`avoidTolls`, `avoidHighways`, `avoidFerries`, `optimizeMode: "fastest" | "shortest"`) persistido en `localStorage` y en `ActiveTripSnapshot`.
  - Nuevo motor híbrido `calculateSmartRoute` y `fetchRealDetour` en `src/services/routing/routingAdapter.ts`: cuando hay restricciones activas, consulta primero **Valhalla** (`https://valhalla1.openstreetmap.de/route`, decodificando polilínea precisión 6 con `use_tolls=0` y `toll_booth_penalty/cost=10000` para excluir peajes en Francia/España/Portugal) y utiliza **OSRM** con `&exclude=` como respaldo automático.
  - Chips táctiles en `RoutePlannerBar.tsx` (`🚫 Sin peajes`, `🛣️ Sin autopistas`, `⛴️ Sin ferris`, `📏 Más corta`) con recálculo automático en un toque y aviso visual **"Ruta sin peajes"** en la cabecera.
  - Compilación e instalación de `Nafta-v0.3.0.apk` (`versionCode 30`) vía ADB en Pixel 9 Pro XL.

## `[0.2.5]` - 2026-12-15

### Corregido
- **Reseteo total de ruta y marcadores al pulsar "Borrar ruta" (`store.ts`, `RouteMap.tsx`):**
  - `startNewRoute()` ahora incrementa `tripSessionSeq` (invalidando respuestas tardías de workers), limpia `plannedStopUids` en estado y `localStorage`, resetea síncronamente `route`, `windows`, `rawStations`, `results`, `selectedUid` y `waypoints`, y borra el snapshot activo en IndexedDB (`clearActiveTripSnapshot()`).
  - Eliminada la guarda `map.isStyleLoaded()` en los efectos de `RouteMap.tsx` para garantizar que `stations-src`, `route-line`, `window-line` y `waypoints-src` llamen siempre a `setData({ type: "FeatureCollection", features: [] })` de inmediato al limpiar la ruta.
  - Compilación e instalación de `Nafta-v0.2.5.apk` (`versionCode 25`) vía ADB en Pixel 9 Pro XL.

## `[0.2.4]` - 2026-12-15

### Corregido y Mejorado
- **Safe Area y Edge-to-Edge en Android 15/16 (`styles.xml`, `MainActivity.java`, `RoutePlannerBar.tsx`):**
  - Configurado `windowOptOutEdgeToEdgeEnforcement` (API 35+) en `AppTheme.NoActionBar` y listener nativo `ViewCompat.setOnApplyWindowInsetsListener` en `MainActivity.java` aplicando `systemBars() | displayCutout()` como padding del contenedor raíz, además de `pt-[max(env(safe-area-inset-top),28px)]` en la barra superior.
- **Borrado rápido de campos y ruta (`RoutePlannerBar.tsx`):**
  - Botón interno `×` dentro de cada campo (Origen, Destino y Waypoints) para vaciarlo con un toque.
  - Botón rojo destacado **"Borrar ruta"** siempre visible en cabecera cuando hay un recorrido cargado (`startNewRoute()`).
- **Geolocalización nativa Android (`@capacitor/geolocation` en `photonClient.ts`):**
  - Uso de `Geolocation.requestPermissions()` y `Geolocation.getCurrentPosition()` nativo en Android, geocodificación inversa `reverseGeocodeCity()` para mostrar el nombre real de la ciudad actual, bloqueo de búsquedas literales `"Mi ubicación"` / `"GPS"` y sesgo geográfico `bbox` a Europa Occidental.
  - Compilación e instalación de `Nafta-v0.2.4.apk` (`versionCode 24`) vía ADB en Pixel 9 Pro XL.

## `[0.2.3]` - 2026-12-15

### Agregado
- **Persistencia automática de la última instantánea de viaje (`db.ts`, `store.ts`, `App.tsx`, `RoutePlannerBar.tsx`, `RouteMap.tsx`):**
  - Guardado automático en IndexedDB (`active_trip_snapshot_v1`) de la ruta calculada o importada (waypoints, polilínea, ventanas óptimas, filtros, estaciones filtradas con precios/distancias y paradas planificadas).
  - Restauración automática instantánea al abrir la app sin conexión ni Modo Avión (`restoreLastTripSnapshot`), sin realizar llamadas a OSRM ni mostrar errores de red, e hidratación directa de capas en `RouteMap.tsx` tras cualquier cambio de estilo.
  - Etiqueta discreta en cabecera *"Ruta guardada offline: [Origen] → [Destino]"* y botón **"Nueva ruta"** (`startNewRoute`) para limpiar la instantánea y planificar otro viaje.
  - Compilación e instalación de `Nafta-v0.2.3.apk` (`versionCode 23`) en dispositivo Android vía ADB.

## `[0.2.2]` - 2026-12-15

### Corregido
- **Sincronización táctil Mapa ↔ Panel inferior (`RouteMap.tsx`, `RouteTimelineSheet.tsx`, `StationCard.tsx`, `store.ts`):**
  - Añadida capa invisible de objetivo táctil (`stations-hit-area`, radio 22 px) y consulta de píxeles en caja 44×44 px (`queryRenderedFeatures`) en `RouteMap.tsx` para capturar toques en móvil con precisión y seleccionar el marcador más cercano al toque.
  - Nueva acción `selectStationFromMap` en `store.ts` que expande automáticamente el panel inferior si estaba colapsado, cambia de *Hoja de ruta* a *En ruta* cuando aplica y centra el mapa manteniendo el pin visible sobre el panel.
  - Auto-scroll suave (`scrollIntoView`) hacia la tarjeta seleccionada con resaltado visual, bloque **"Datos para GPS del auto"** visible de inmediato y banner fijado `"Estación seleccionada"` en la cabecera del panel.
  - Compilación e instalación directa de `Nafta-v0.2.2.apk` en dispositivo Android vía ADB.

## `[0.2.1]` - 2026-12-15

### Agregado
- **Interfaz para GPS integrado del vehículo (`src/utils/gpsFormatters.ts`, `StationCard.tsx`, `RouteTimelineSheet.tsx`):**
  - Bloque destacado **"Datos para GPS del auto"** con coordenadas **Decimal** (`lat, lng`) y **Sexagesimal (DMS)** con botones individuales de copiado al portapapeles, dirección postal estructurada (Vía/Carretera, Código Postal, Localidad y referencia de margen/acceso) y botón **"Compartir destino"** vía Web Share API (`navigator.share`).
  - Marcado de estaciones como **"Parada planificada"** (resaltadas en el mapa y persistidas en local) y nueva pestaña **"Hoja de ruta"** con distancia acumulada, tramos parciales entre paradas y exportación/compartición completa del itinerario.
- **Empaquetado Android con Capacitor (`capacitor.config.ts`, `android/`):**
  - Configuración `appId: "com.delm.nafta"`, `appName: "Nafta"`, `webDir: "dist"` con permisos de ubicación GPS en `AndroidManifest.xml`.
  - Ajuste de rutas relativas (`base: "./"` en `vite.config.ts`, `./data/...` en `cellSyncService.ts`, `./icons/...` en `index.html`) y desactivación del Service Worker en WebView nativo de Capacitor.
  - Compilación de `Nafta-v0.2.1.apk` e instalación/despliegue en dispositivo Android vía ADB.

### Actualizado
- Incremento de versión a `0.2.1` en `package.json`, `android/app/build.gradle`, [README.md](../README.md) y `docs/HISTORIAL.md`.

## `[0.2.0]` - 2026-12-15

### Agregado
- **Pipeline ETL en vivo (`etl/sync_snapshot.py`):** Descarga y normaliza al esquema canónico las fuentes oficiales de Francia (DGCCRF XML instantáneo), España (MITECO JSON) y Portugal (DGEG JSON), particionando **24.211 estaciones** reales en **2.169 celdas GeoHash4** dentro de `public/data/`.
- **Aplicación móvil PWA (`src/`):**
  - Enrutamiento sin claves mediante **OSRM público**, autocompletado de ubicaciones con **Photon** (fallback Nominatim), soporte de waypoints intermedios, geolocalización GPS e importación local de archivos **`.gpx`**.
  - Motor geoespacial en Web Worker (`src/workers/geo.worker.ts`) con índice **RBush**, proyección perpendicular sobre segmentos, cálculo de `km_desde_origen`, ETA, detección de riesgo de carril contrario en autopistas, ventanas óptimas de repostaje y cálculo de **Coste Total / Ahorro Neto**.
  - Sincronización diferencial de celdas GeoHash4 y almacenamiento offline en **IndexedDB (Dexie.js)** junto con Service Worker instalable (`vite-plugin-pwa`).
  - Interfaz mobile-first sobre **MapLibre GL JS** (OpenFreeMap + fallback Carto raster), panel inferior con ordenación (*En ruta*, *Más barata*, *Mayor ahorro*, *Menor desvío*) y enlaces directos a **Google Maps**, **Waze** y **OsmAnd / `geo:`**.

### Actualizado
- Incremento de versión a `0.2.0` en `package.json`, [README.md](../README.md) (añadidas instrucciones de arranque Wi-Fi y despliegue HTTPS) y `docs/HISTORIAL.md`.

## `[0.1.0]` - 2026-12-15

### Agregado
- Publicación del documento de diseño técnico y funcional [diseno_arquitectura_ruta.md](diseno_arquitectura_ruta.md):
  - Especificación UX mobile-first para búsqueda en ruta (`Punto A → Punto B`, waypoints transfronterizos e importación `.gpx`), parámetros del vehículo, ventanas óptimas de repostaje, perfil lineal y enlaces profundos de navegación (Google Maps, Waze, OsmAnd, Magic Earth, Apple Maps).
  - Diseño del motor geoespacial en dos etapas (particionado H3 resolución 5 + Web Worker con RBush/Turf.js), verificación de sentido de circulación en autopistas y cálculo de desvío real en dos niveles con fórmula de Coste Neto.
  - Definición del stack tecnológico (PWA React/Vite/MapLibre GL JS/Dexie.js + ETL Python/Brotli en CDN), estructura de carpetas (`src/` y `etl/`), contratos JSON (`manifest.json` y `cells/{h3}.json`) y almacenamiento offline en IndexedDB.

### Actualizado
- Incremento de versión a `0.1.0` en [README.md](../README.md) y enlace al nuevo documento de diseño en ruta.

## `[0.0.1]` - 2026-12-15

### Agregado
- Creación de la estructura inicial de documentación en `docs/` y portada en [README.md](../README.md).
- Publicación del informe técnico [investigacion_carburantes_apis.md](investigacion_carburantes_apis.md) con:
  - Análisis arquitectónico y funcional de *Carburante más barato* (INSADCO GmbH).
  - Verificación empírica en vivo y documentación de campos de las fuentes oficiales Open Data de **España (MITECO)**, **Francia (DGCCRF / Opendatasoft / roulez-eco)**, **Portugal (DGEG)**, **Italia (MIMIT)**, **Alemania (MTS-K / Tankerkönig)** y **Austria (E-Control)**.
  - Análisis de desafíos de normalización, esquema canónico SQL, propuesta de arquitectura en dos fases y ejemplos reales de peticiones (`curl`, `fetch`) y respuestas JSON/XML.
