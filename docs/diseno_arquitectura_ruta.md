# Especificación Funcional, Algoritmos Geoespaciales y Arquitectura de Ruta (PWA Mobile-First)

- **Versión del documento:** `0.1.0`
- **Fecha:** `2026-12-15`
- **Documento de referencia:** [investigacion_carburantes_apis.md](investigacion_carburantes_apis.md)
- **Alcance:** Aplicación web progresiva (PWA instalable / híbrida) enfocada en la **búsqueda de carburante más barato a lo largo de una ruta definida** (`Punto A → Punto B`, paradas intermedias y archivos `.gpx`), diseñada para operar en corredores transfronterizos europeos (**España, Francia y Portugal** prioritarios; compatibilidad con **Italia, Alemania y Austria**).

---

## Resumen Ejecutivo

A diferencia de los comparadores radiales tradicionales (que muestran las estaciones cercanas a un punto fijo), el módulo central de **Nafta** resuelve el problema de **optimización económica en trayecto**: determinar en qué estación conviene repostar teniendo en cuenta el trazado real de la carretera, la autonomía restante del vehículo, las ventanas óptimas de repostaje, los horarios de apertura a la hora estimada de paso (**ETA**), el sentido de la circulación en autopistas y el **coste neto real del desvío** (combustible gastado en ida/vuelta más coste opcional de tiempo).

Para lograr respuestas fluidas (< 100 ms en filtrado local) con consumo mínimo de datos móviles en carretera, la arquitectura adopta el patrón definido en la Fase 1 de [investigacion_carburantes_apis.md](investigacion_carburantes_apis.md): un **pipeline ETL ligero** que publica snapshots particionados por celdas **H3 (resolución 5)** comprimidos con Brotli en un CDN, consumidos bajo demanda por una **PWA en React + TypeScript + MapLibre GL JS + Turf.js/RBush** ejecutada sobre Web Workers e IndexedDB.

---

## 1. Especificación Funcional y Experiencia de Usuario (UX Mobile-First)

### 1.1. Definición del Recorrido (Origen, Destino, Waypoints y GPX)

La pantalla principal prioriza la entrada rápida de ruta con una mano (zona inferior del pulgar) y soporta tres modos de definición del trayecto:

1. **Ruta clásica (`Origen → Destino`) con paradas intermedias:**
   - **Origen (Punto A):** Por defecto toma el **GPS actual** mediante la `Geolocation API` del navegador (con precisión configurable y botón de re-centrado), o permite búsqueda manual por dirección/ciudad/código postal mediante geocodificación con autocompletado (*debounce* de 300 ms).
   - **Destino (Punto B):** Campo de búsqueda con historial reciente almacenado en local (`IndexedDB`) y sugerencias de lugares frecuentes.
   - **Waypoints intermedios (Paradas):** Soporte para añadir hasta **8 puntos intermedios** reordenables mediante *drag-and-drop* o botones de desplazamiento. Caso de uso típico: viajes transfronterizos de larga distancia (ej. *Burdeos → Irún → Burgos → Salamanca → Lisboa*, cruzando Francia, España y Portugal con cambios de taxonomía de combustible y precios fiscales).

2. **Importación de archivo `.gpx` (Rutas planificadas):**
   - Selector de archivo local (`.gpx`) o recepción vía **Web Share Target API** (para abrir rutas compartidas desde apps de planificación como OsmAnd, Komoot, Kurviger o Google My Maps).
   - **Procesamiento 100% en cliente (`DOMParser`):**
     - Soporta **GPX 1.0 y 1.1**, priorizando en orden: `<trk>/<trkseg>/<trkpt>` (trazas), `<rte>/<rtept>` (rutas) y, como respaldo, `<wpt>` (waypoints secuenciales).
     - **Simplificación geométrica:** Si la traza supera los **2.000 puntos**, se aplica el algoritmo **Ramer-Douglas-Peucker** (tolerancia $\varepsilon = 15\text{ m}$) para mantener la fidelidad del corredor sin degradar el rendimiento móvil.
     - **Modo dual de tiempos:**
       - *Modo Geometría Directa (offline/instantáneo):* Calcula la distancia acumulada por Haversine y estima la ETA usando velocidades promedio configurables o timestamps `<time>` embebidos si existen.
       - *Modo Map-Matching (en línea, opcional):* Envía una submuestra de puntos al servicio de *map-matching* del motor de enrutamiento para ajustar la traza a la red viaria real, obtener tiempos precisos por segmento y detectar si el tramo discurre por autopista o vía convencional.

3. **Inversión y guardado de ruta:**
   - Acción rápida *"Invertir ruta"* (útil para el trayecto de vuelta) y persistencia en `IndexedDB` de rutas favoritas con sus celdas H3 asociadas para consulta en zonas de baja cobertura (túneles, pasos fronterizos o áreas rurales).

---

### 1.2. Parámetros del Vehículo, Autonomía y Corredor de Búsqueda

El perfil del vehículo condiciona tanto qué combustibles se muestran como **dónde** y **cuánto** se recomienda repostar.

#### A. Combustible Canónico y Compatibilidad Transfronteriza
El usuario selecciona su combustible principal usando el modelo normalizado definido en [investigacion_carburantes_apis.md](investigacion_carburantes_apis.md):
- `GASOLINE_95_E5` / `GASOLINE_95_E10` / `GASOLINE_95_PREMIUM`
- `GASOLINE_98_E5` / `GASOLINE_98_E10`
- `DIESEL_A` / `DIESEL_PREMIUM`
- `LPG` / `CNG`

> [!IMPORTANT]
> **Regla de compatibilidad transfronteriza automática:** En viajes largos por Europa, la disponibilidad de Gasolina 95 varía drásticamente por país (`SP95-E10` domina en Francia con 7.661 estaciones frente a 2.844 de `SP95`, mientras en España `Gasolina 95 E5` cubre 10.979 estaciones frente a solo 28 de `E10`, y Portugal/Italia unifican el estándar 95 en E5). Si el usuario activa el interruptor **"Mi vehículo acepta E10 (Gasolina 95)"**, el motor selecciona automáticamente el combustible óptimo según el país de cada tramo:
> - **Francia y Alemania:** Prioriza `GASOLINE_95_E10` (generalmente más económico) y usa `GASOLINE_95_E5` como respaldo si no hay stock (`e10_rupture_type`).
> - **España, Portugal, Italia y Austria:** Utiliza `GASOLINE_95_E5` (o `SUP` en Austria / `Benzina` en Italia).

#### B. Parámetros de Depósito, Consumo y Ventanas Óptimas de Repostaje
| Parámetro | Símbolo | Unidad | Valor por Defecto | Uso en el Algoritmo |
| :--- | :--- | :--- | :--- | :--- |
| Capacidad total del depósito | $V_{\text{dep}}$ | Litros (L) | `50 L` | Límite máximo de llenado |
| Consumo medio estimado | $C_{\text{medio}}$ | L/100 km | `6,5 L/100 km` | Cálculo de autonomía y coste del desvío |
| Autonomía / nivel actual al inicio | $R_{\text{actual}}$ (o $\%_{\text{ini}}$) | km (o %) | `350 km` (70%) | Determina cuándo hay que parar por primera vez |
| Reserva de seguridad | $R_{\text{reserva}}$ | km | `80 km` | Margen mínimo antes de entrar en zona crítica |
| Valor del tiempo (opcional) | $V_{\text{hora}}$ | €/h | `0 €/h` | Penalización económica por minutos de desvío |

**Cálculo de Ventanas Óptimas de Repostaje:**
1. **Primera ventana obligatoria ($W_1$):**
   Si la distancia total de ruta $D_{\text{ruta}}$ supera $(R_{\text{actual}} - R_{\text{reserva}})$, el usuario **debe** repostar antes del kilómetro límite:
   $$K_{\max, 1} = R_{\text{actual}} - R_{\text{reserva}}$$
   Se define una **ventana recomendada** entre el punto en que el depósito baja del ~45% de capacidad útil (para aprovechar un llenado significativo que amortice el desvío) y el límite de reserva:
   $$K_{\min, 1} = \max\left(0,\ R_{\text{actual}} - 0{,}65 \cdot R_{\text{total}}\right), \qquad K_{\max, 1} = R_{\text{actual}} - R_{\text{reserva}}$$
   donde $R_{\text{total}} = \frac{V_{\text{dep}}}{C_{\text{medio}}} \times 100$.
2. **Ventanas sucesivas ($W_2, W_3, \dots$):** Para rutas muy largas (ej. 1.400 km), tras simular una parada óptima en $k_{\text{parada}} \in W_1$ con depósito lleno ($R_{\text{total}}$), se proyecta iterativamente la siguiente ventana $[k_{\text{parada}} + 0{,}35 \cdot R_{\text{total}},\ k_{\text{parada}} + R_{\text{total}} - R_{\text{reserva}}]$.
3. **Caso de autonomía suficiente ($D_{\text{ruta}} \le R_{\text{actual}} - R_{\text{reserva}}$):** Todo el trayecto $[0, D_{\text{ruta}}]$ se trata como ventana opcional (útil para cruzar una frontera antes de un país más caro, ej. repostar en España antes de entrar en Francia o Portugal).

#### C. Ancho del Corredor de Búsqueda y Filtros Inteligentes
- **Buffer lateral configurable:** Selector táctil rápido con presets `500 m`, `1 km`, `2 km` *(por defecto)*, `3 km` y `5 km` medidos perpendicularmente al trazado de la ruta.
- **Filtros operativos alineados con las APIs oficiales:**
  - *Solo acceso público:* Excluye `is_public = false` (ej. cooperativas restringidas `Tipo Venta = "R"` en España).
  - *Abiertas a la hora estimada de paso (ETA):* Evalúa `opening_hours` contra $\text{HoraSalida} + \text{ETA}(k)$; permite activar *"Incluir 24h / autoservicio nocturno"* (`horaires_automate_24_24` en Francia, `wholeDay` en Alemania).
  - *Modalidad autoservicio (Italia):* Prioriza `is_self_service = true` (`isSelf = 1` en MIMIT) para no distorsionar la comparativa con precios *servito*.
  - *Excluir áreas de autopista:* Filtra `is_highway = true` para quienes buscan exclusivamente estaciones económicas en salidas urbanas/periurbanas.
  - *Control de frescura:* Oculta o marca en gris precios con `source_ts` anterior a un umbral configurable (por defecto `> 7 días`, crítico en registros antiguos de CSV de Italia o estaciones inactivas de Francia).

---

### 1.3. Visualización de Resultados en Ruta (UX Mobile-First)

#### A. Layout Mobile-First y Bottom Sheet de 3 Estados
El diseño evita menús complejos y organiza la interfaz en dos planos superpuestos:
1. **Plano superior (Mapa interactivo MapLibre GL JS):** Muestra la polilínea de ruta en azul, las **zonas de ventana óptima** resaltadas con un trazo paralelo verde suave, los marcadores de estaciones coloreados según su semáforo de ahorro neto (mostrando el precio en píldora para las top candidatas) y los hitos de frontera/waypoints.
2. **Plano inferior (Bottom Sheet deslizable con 3 alturas):**
   - *Colapsado (18% altura):* Resumen de la mejor estación recomendada ("Mejor parada: Km 184 · MOEVE · 1,514 €/L · Ahorras 6,80 €").
   - *Vista dividida (50% altura — por defecto al buscar):* Mapa visible arriba + **Perfil lineal de ruta** abajo.
   - *Expandido (90% altura):* Lista completa y comparador detallado ordenado por kilómetro desde el origen o por mayor ahorro neto.

```text
+------------------------------------------+
| [<] Paris -> Madrid (1.270 km)   [GPX]   |  <- Cabecera compacta + Boton GPX
| [Gasolina 95 E10/E5] [50L] [Buf: 2 km]   |  <- Chips rapidos de vehiculo y filtro
+------------------------------------------+
|                                          |
|      MAPA INTERACTIVO (MapLibre GL)      |
|    ---*----(1.879)-------*---(1.514)     |
|           [FR]    |   [ES]               |
+==========================================+  <- Tirador Bottom Sheet (50%)
| Ruta: [km] | [Mejor Ahorro] | [Precio]   |  <- Selector de ordenacion
|------------------------------------------|
| o Km 0    Salida (GPS) · 08:30           |
| |                                        |
| | [VENTANA OPTIMA 1: km 280 - km 410]    |  <- Franja destacada por autonomia
| * Km 342  (VERDE) E.Leclerc · 1,819 €/L  |  <- +0,8 km / +3 min | Neto: 74,20 €
| |         Ahorro: +4,90 € | Abierta ETA  |
| | --- Frontera FR -> ES (Km 780) ------- |  <- Hito fronterizo automatico
| * Km 815  (VERDE) Plenergy  · 1,469 €/L  |  <- +1,2 km / +4 min | Neto: 61,50 €
| * Km 842  (AMBAR) Repsol    · 1,539 €/L  |  <- +0,2 km / +1 min | Neto: 64,65 €
+------------------------------------------+
```

#### B. Perfil Lineal de Ruta y Semáforo de Ahorro Neto
- **Ordenación dual conmutada:** Por defecto, el perfil lineal ordena cronológicamente por **`km_desde_origen`** (de Punto A a Punto B) para mantener la coherencia espacial del viaje; un toque permite alternar a **"Top Ahorro Neto"** dentro de cada ventana.
- **Criterio de color (Semáforo relativo por ventana):**
  - **Verde:** Estaciones situadas en el **cuartil inferior de Coste Neto Total** (≤ percentil 25 de las candidatas válidas dentro de su ventana).
  - **Ámbar:** Estaciones entre el percentil 25 y el percentil 75.
  - **Rojo:** Estaciones en el cuartil superior (> percentil 75) o cuyo desvío anula el ahorro en el precio del surtidor.
  - **Gris:** Estación cerrada a la ETA, precio obsoleto (> umbral de frescura), en ruptura temporal (`TEMP_OUT`) o con precio oculto por ley (`HIDDEN_LAW` en posiciones 6–10 de Austria).

#### C. Ficha Detallada de Estación y Enlaces Profundos de Navegación
Al pulsar una estación en el mapa o en el perfil lineal se despliega su ficha con:
- Identificación: Marca/rótulo (o `"Estación independiente"` si falta marca en Francia sin enriquecimiento OSM), dirección completa, margen (`D`/`I`), bandera autopista y nivel de frescura (`"Actualizado hace 18 min"`).
- Métricas de ruta: `km_desde_origen`, **ETA estimada**, **desvío real ida/vuelta** (`+1,4 km · +4 min`), estado de apertura estimado a la ETA (`"Abierta (06:00–23:00)"` o `"24h Autoservicio"`).
- Desglose económico: Precio/L, litros estimados a repostar en ese kilómetro, coste del combustible extra del desvío, **Coste Neto Total** y **ahorro neto (€)** frente a la estación de referencia sobre la ruta.
- **Botón principal `"Navegar / Añadir parada"`:** Ofrece integración directa con navegadores externos mediante *Universal Links* / *URI Schemes*:

| Navegador Destino | URI / Universal Link Generado | Comportamiento |
| :--- | :--- | :--- |
| **Google Maps** | `https://www.google.com/maps/dir/?api=1&origin={A_lat},{A_lng}&destination={B_lat},{B_lng}&waypoints={S_lat},{S_lng}&travelmode=driving` | Añade la gasolinera como parada intermedia en la ruta completa (o `destination={S_lat},{S_lng}` si solo se navega a la estación) |
| **Waze** | `https://waze.com/ul?ll={S_lat},{S_lng}&navigate=yes` | Inicia guiado directo hacia la estación seleccionada |
| **OsmAnd** | `osmand.api://navigate?lat={S_lat}&lon={S_lng}&name={S_name}` | Inicia navegación offline/online en OsmAnd |
| **Magic Earth** | `magicearth://?drive_to&lat={S_lat}&lon={S_lng}` | Lanza guiado en Magic Earth |
| **Apple Maps (iOS)** | `https://maps.apple.com/?daddr={S_lat},{S_lng}&dirflg=d` | Abre Apple Maps en modo conducción |
| **Fallback Estándar** | `geo:{S_lat},{S_lng}?q={S_lat},{S_lng}({S_name})` | Selector nativo de apps de mapas en Android/PWA |

```mermaid
flowchart LR
    A["1. Definir Ruta (A->B, Waypoints o .gpx)"] --> B["2. Configurar Vehiculo (Combustible, L, C100, Buffer)"]
    B --> C["3. Obtener Polilinea + Celdas H3 del Corredor"]
    C --> D["4. Calcular Ventanas Optimas + Coste Neto en Worker"]
    D --> E["5. Explorar Perfil Lineal / Mapa con Semaforo"]
    E --> F{"Seleccionar Estacion"}
    F -->|"Ver detalle"| G["Ficha: Desvio, ETA, Ahorro Neto y Apertura"]
    G --> H["Navegar / Anadir Parada (GMaps, Waze, OsmAnd, Magic Earth)"]
```

---

## 2. Algoritmos Geoespaciales y Motor de Cálculo en Ruta

### 2.1. Integración con Motores de Enrutamiento Abiertos

Para evitar el bloqueo comercial de APIs propietarias de alto coste, la aplicación abstrae el enrutamiento tras una interfaz `RoutingProvider` intercambiable, diseñada para motores basados en OpenStreetMap:

| Motor Abierto | Fortalezas Clave para Nafta | Limitaciones | Uso Recomendado |
| :--- | :--- | :--- | :--- |
| **Valhalla** | Excelente `trace_route` (*map-matching* para GPX), cálculo nativo de `sources_to_targets` (matriz asimétrica), soporte de costes de giro/autopista y bajo consumo de RAM mediante *tiles* jerárquicos | Requiere instancia propia (Docker) para cobertura europea completa sin límites | **Motor principal en producción** (instancia europea autoalojada) |
| **OSRM** | Latencia mínima (< 20 ms en rutas largas), endpoints `route`, `match` y `table` muy estables | Mayor consumo de RAM en memoria para el grafo de Europa Occidental | **Alternativa válida / respaldo** (incluye servidor demo público solo para desarrollo) |
| **OpenRouteService (ORS)** | API gestionada gratuita con cuota diaria generosa, buen soporte de rutas y matrices pequeñas | Límites estrictos de peticiones/minuto y tamaño de polilínea en plan gratuito | **Ideal para MVP / pruebas iniciales** sin mantener infraestructura de enrutamiento |

#### Interfaz Abstracta `RoutingProvider` (TypeScript)
```typescript
export interface RouteSegmentTiming {
  cumulativeDistanceM: number[]; // Distancia acumulada por vértice de la polilínea
  cumulativeDurationS: number[]; // Tiempo acumulado (ETA) por vértice
  roadClasses: ("motorway" | "trunk" | "primary" | "other")[]; // Por segmento
}

export interface ComputedRoute {
  coordinates: [number, number][]; // [lng, lat]
  totalDistanceM: number;
  totalDurationS: number;
  timings: RouteSegmentTiming;
}

export interface RoutingProvider {
  calculateRoute(waypoints: [number, number][]): Promise<ComputedRoute>;
  matchGpxTrace(points: [number, number][]): Promise<ComputedRoute>;
  computeDetourMatrix(
    origins: [number, number][],
    destinations: [number, number][]
  ): Promise<{ distancesM: number[][]; durationsS: number[][] }>;
}
```

---

### 2.2. Algoritmo de Filtrado Espacial en Dos Etapas

#### Etapa 1: Pre-filtrado Espacial por Celdas H3 (Resolución 5) desde CDN
Se adopta **Uber H3 resolución 5** en lugar de GeoHash nivel 4 porque los hexágonos tienen vecindad uniforme sin distorsiones severas en esquinas diagonales ni cambios bruscos de proporción entre el sur de España (latitud ~36°) y el norte de Alemania (latitud ~54°). Cada hexágono H3 res. 5 tiene un área media de ~252,9 km² y una arista de ~8,54 km.

**Algoritmo de descarga selectiva:**
1. **Muestreo de la polilínea:** Se remuestrea la ruta a intervalos máximos de **2.000 m** (asegurando que ningún tramo cruce un hexágono sin generar al menos un punto de muestreo).
2. **Mapeo a índices H3 y expansión de anillo:**
   - Para cada punto muestreado $(lat_i, lng_i)$ se calcula `cell = latLngToCell(lat_i, lng_i, 5)`.
   - Para cubrir un buffer lateral $B \le 5\text{ km}$ sin perder estaciones al otro lado del borde hexagonal, se aplica `gridDisk(cell, 1)` (anillo de 1 salto: celda central + 6 vecinas, cubriendo un radio mínimo garantizado superior a 8 km alrededor de la ruta).
3. **Deduplicación y sincronización diferencial (Delta Sync):**
   - Se obtiene el conjunto único `Set<H3Index>`.
   - Se consulta `manifest.json` (cacheado con ETag/TTL de 5 minutos) y se comparan los hashes SHA-256 de cada celda requerida contra `IndexedDB` (`cells_cache`).
   - Solo se descargan por HTTPS (con compresión Brotli) las celdas inexistentes en local o cuyo `hash` haya cambiado, en lotes concurrentes de máximo 6 peticiones.
4. **Ahorro real de tráfico:** En un trayecto transfronterizo de ~625 km (*Madrid → Lisboa*), la ruta atraviesa ~22 celdas centrales y su anillo `k=1` suma ~55 celdas únicas. A un promedio de ~12–18 KB comprimidos por celda urbana/rural, la descarga total ronda **0,7–1,0 MB**, frente a los **> 12 MB** de descargar los snapshots completos de España y Portugal.

#### Etapa 2: Cálculo Geométrico Exacto en Cliente (Web Worker + Turf.js + RBush)
Para no bloquear el hilo principal de la UI (manteniendo 60 fps en el mapa), la carga procesada de celdas se envía a un **Web Worker** (`geo.worker.ts`):

1. **Indexación espacial de segmentos de ruta (`RBush`):**
   - Cada segmento $S_i = [P_i, P_{i+1}]$ de la polilínea se inserta en un árbol R-Tree `rbush` con su *bounding box* expandido por el ancho del buffer $B$ (en grados aproximados: $\Delta lat = B / 111320$, $\Delta lng = B / (111320 \cdot \cos(lat))$).
   - Esto reduce la complejidad de proyectar $M$ estaciones sobre $S$ segmentos de $O(M \times S)$ a $O(M \log S)$.
2. **Proyección exacta sobre segmento más cercano:**
   - Para cada estación candidata $E$ dentro del radio aproximado, se consultan únicamente los segmentos del `RBush` cuyo *bbox* contiene a $E$.
   - Se proyecta ortogonalmente $E$ sobre cada segmento candidato $S_i$ (equivalente a `nearestPointOnLine` de Turf.js, optimizado sobre los segmentos filtrados) calculando la fracción $u \in [0, 1]$ del punto proyectado $Q$:
     - **Distancia perpendicular:** $d_{\text{perp}} = \text{haversine}(E, Q)$. Si $d_{\text{perp}} > B$, la estación se descarta.
     - **Distancia acumulada desde Origen:**
       $$km_{\text{origen}} = \frac{D_{\text{acum}}[i] + u \cdot \text{longitud}(S_i)}{1000}$$
     - **ETA en el punto de paso:**
       $$\text{ETA}(E) = T_{\text{inicio}} + T_{\text{acum}}[i] + u \cdot \big(T_{\text{acum}}[i+1] - T_{\text{acum}}[i]\big)$$

#### Verificación de Sentido de Circulación (Carril Contrario en Autopistas)
En autovías y autopistas de doble calzada, una estación situada a apenas 40 metros en línea recta puede pertenecer al **sentido contrario** y exigir un desvío de varios kilómetros hasta el siguiente enlace. Se aplica una **regla combinada en 3 capas**:

1. **Capa de metadatos de vía y origen:**
   - Se comprueba si el segmento proyectado $S_i$ es vía dividida (`roadClass === "motorway" | "trunk"`) o si la estación tiene marca de autopista (`is_highway = true`, como `pop="A"` en Francia o `Auto-estrada` en Portugal).
   - En España, si el campo `Margen` es `"D"` (Derecho) o `"I"` (Izquierdo), sirve como señal auxiliar informativa del sentido en que fue declarada respecto al kilometraje de la vía.
2. **Capa geométrica (Producto cruzado 2D en circulación por la derecha):**
   - Sea $\vec{t} = (P_{i+1}.\text{lng} - P_i.\text{lng},\ P_{i+1}.\text{lat} - P_i.\text{lat})$ el vector dirección del avance en ruta (escalado en metros locales $\cos(lat)$) y $\vec{v} = (E.\text{lng} - Q.\text{lng},\ E.\text{lat} - Q.\text{lat})$ el vector desde el punto proyectado hacia la estación.
   - El determinante $z = \vec{t}_x \cdot \vec{v}_y - \vec{t}_y \cdot \vec{v}_x$ determina la lateralidad:
     - $z < 0$: La estación se encuentra a la **derecha** del sentido de marcha (lado natural de acceso en Europa continental).
     - $z > 0$: La estación se encuentra a la **izquierda** del sentido de marcha.
   - Si el segmento es `motorway` (o `is_highway = true`) y $z > 0$ con $d_{\text{perp}} > 20\text{ m}$, la estación recibe la etiqueta preventiva **`OPPOSITE_LANE_RISK`** y se penaliza su heurística inicial de desvío salvo que exista paso inferior/enlace confirmado en la Capa 3.
3. **Capa definitiva (Validación por desvío real en Top-N):**
   - Cuando se solicita la matriz de enrutamiento real (`P_entrada → Estación → P_salida`), si la estación está en la calzada opuesta sin acceso directo, el motor de enrutamiento (Valhalla/OSRM) calculará automáticamente la distancia real hasta el próximo cambio de sentido, revelando el desvío verdadero (ej. `+8,4 km / +7 min`) y desplazando la estación hacia rojo o descartándola.

---

### 2.3. Cálculo de Desvío Real y Rentabilidad (Coste Neto)

#### Fórmula Matemática de Coste Total y Ahorro Neto
Para cada estación candidata $E$ situada en $km_{\text{origen}}$:

1. **Litros a repostar ($L_{\text{repostar}}$):**
   Se estima el combustible consumido desde el origen hasta el punto de paso de la estación:
   $$L_{\text{consumidos}} = \frac{km_{\text{origen}}}{100} \times C_{\text{medio}}$$
   El volumen disponible para llenar el depósito al paso por $E$ es:
   $$L_{\text{repostar}}(E) = \min\Big(V_{\text{dep}},\ \max\big(0,\ V_{\text{dep}} - L_{\text{inicial}} + L_{\text{consumidos}}\big)\Big)$$
   *(Opcionalmente, el usuario puede fijar un repostaje manual fijo, ej. `35 L`).*

2. **Coste Total del Repostaje con Desvío:**
   $$\text{Coste Total} = \big(L_{\text{repostar}} \times P_{\text{litro}}\big) + \left(\frac{D_{\text{desvío\_ida\_vuelta}}}{100} \times C_{\text{medio}} \times P_{\text{litro}}\right) + \text{Valor\_Tiempo}$$
   donde:
   - $P_{\text{litro}}$: Precio del combustible seleccionado en la estación $E$ (€/L).
   - $D_{\text{desvío\_ida\_vuelta}}$: Kilómetros totales adicionales respecto a seguir recto por la ruta base.
   - $\text{Valor\_Tiempo} = \frac{T_{\text{extra\_min}}}{60} \times V_{\text{hora}}$: Coste de oportunidad del tiempo adicional de desvío (0 € si $V_{\text{hora}} = 0$).

3. **Coste Equivalente por Litro Efectivo ($P_{\text{efectivo}}$) y Ahorro Neto:**
   Para poder comparar estaciones que están a distinto kilómetro de la ruta (con ligero distinto $L_{\text{repostar}}$), se calcula tanto el **precio efectivo por litro** como el **ahorro neto frente a la referencia**:
   $$P_{\text{efectivo}}(E) = \frac{\text{Coste Total}(E)}{L_{\text{repostar}}(E)}$$
   $$\text{Ahorro Neto}(E) = \big(P_{\text{ref\_ventana}} - P_{\text{efectivo}}(E)\big) \times L_{\text{repostar}}(E)$$
   donde $P_{\text{ref\_ventana}}$ es la mediana (o el promedio) del precio de las estaciones directamente adyacentes a la vía dentro de esa misma ventana de repostaje. Un **Ahorro Neto positivo** garantiza que el ahorro en surtidor supera tanto el combustible extra gastado en desviarse como el valor del tiempo configurado.

#### Estrategia de Desvío en Dos Niveles (Sin Saturar la API de Enrutamiento)
Consultar el desvío real en carretera para 400 estaciones de un corredor saturaría cualquier motor de enrutamiento y dispararía la latencia. Se implementa un esquema en dos niveles:

- **Nivel 1 — Heurística geométrica instantánea (todas las estaciones dentro del buffer):**
  Se estima el desvío ida y vuelta en el Web Worker usando un factor de tortuosidad vial $f_{\text{circuito}}$:
  $$D_{\text{desvío\_est}} = 2 \times \frac{d_{\text{perp}}}{1000} \times f_{\text{circuito}}$$
  - Vía convencional / urbana: $f_{\text{circuito}} = 1{,}35$.
  - Vía dividida / autopista (o etiqueta `OPPOSITE_LANE_RISK`): $f_{\text{circuito}} = 1{,}85$ (o penalización adicional de $+4\text{ km}$ si es carril contrario en autopista).
  - Tiempo extra heurístico: $T_{\text{extra\_est}} = \left(\frac{D_{\text{desvío\_est}}}{v_{\text{acceso}}}\right) \times 60 + t_{\text{enlace}}$ (con $v_{\text{acceso}} = 45\text{ km/h}$ y $t_{\text{enlace}} = 1{,}5\text{ min}$ por salidas/rotondas).

- **Nivel 2 — Refinamiento real bajo demanda (Top $N$ candidatas, $N = 10$ por ventana):**
  Solo para las **10 mejores candidatas** por $P_{\text{efectivo}}$ heurístico dentro de cada ventana activa (y para cualquier estación que el usuario toque manualmente para ver su ficha):
  1. Se toman en la polilínea un punto de entrada $P_{\text{in}}$ (a $-4\text{ km}$ antes de $Q$) y un punto de salida $P_{\text{out}}$ (a $+4\text{ km}$ después de $Q$), evitando recalcular toda la ruta de 1.000 km.
  2. Se conoce el tramo base $(D_{\text{base}}, T_{\text{base}})$ entre $P_{\text{in}}$ y $P_{\text{out}}$ directamente desde `timings`.
  3. Se consulta una matriz/lote compacto `computeDetourMatrix` para $P_{\text{in}} \to E_j$ y $E_j \to P_{\text{out}}$ ($j = 1 \dots N$).
  4. El desvío real es:
     $$D_{\text{desvío\_real}}(E_j) = \big(d(P_{\text{in}}, E_j) + d(E_j, P_{\text{out}})\big) - D_{\text{base}}$$
     $$T_{\text{extra\_real}}(E_j) = \big(t(P_{\text{in}}, E_j) + t(E_j, P_{\text{out}})\big) - T_{\text{base}}$$
  5. Se recalculan $\text{Coste Total}$, $P_{\text{efectivo}}$ y el semáforo de la lista con precisión real de conducción en una sola llamada de red ligera.

```mermaid
flowchart TB
    R["Polilinea de Ruta + Tiempos por Segmento"] --> S1["Etapa 1: Muestreo 2 km -> H3 Res 5 + gridDisk(k=1)"]
    S1 --> M["Comparar hashes vs manifest.json e IndexedDB"]
    M -->|"Celdas faltantes o expiradas"| CDN["Descargar celdas .json.br desde CDN"]
    M -->|"En cache"| IDB["Leer de IndexedDB"]
    CDN & IDB --> W["Etapa 2 (Web Worker): Indice RBush sobre segmentos"]
    W --> P["Proyeccion exacta: d_perp <= B, km_origen, ETA, producto cruzado"]
    P --> F["Filtrado: is_public, frescura, apertura a ETA, stock"]
    F --> H["Nivel 1: Heuristica de desvio + Coste Neto (todas las candidatas)"]
    H --> TOP["Seleccionar Top N=10 por Ventana Optima"]
    TOP --> MAT["Nivel 2: Matriz local (P_in -> Estacion -> P_out) en Valhalla/OSRM"]
    MAT --> UI["Renderizar Mapa + Perfil Lineal + Semaforo Definitivo"]
```

---

## 3. Stack Tecnológico, Estructura del Proyecto y Contratos de Datos

### 3.1. Stack Tecnológico Recomendado

#### A. Frontend PWA (Instalable / Híbrida)
| Capa | Tecnología | Justificación Técnica |
| :--- | :--- | :--- |
| **Framework UI** | **React 19 + TypeScript + Vite** | Tipado estricto de contratos geoespaciales, *code-splitting* ligero y ecosistema maduro |
| **Capacidades PWA** | **`vite-plugin-pwa` (Workbox)** | Precaché del shell de la app, soporte instalable en Android/iOS, Web Share Target para `.gpx` y caché de tiles/celdas offline |
| **Estilos Mobile-First** | **Tailwind CSS v4** | Diseño responsivo rápido, modo oscuro automático para conducción nocturna y tamaño mínimo de CSS |
| **Cartografía** | **MapLibre GL JS** | Renderizado WebGL a 60 fps, soporte de teselas vectoriales abiertas (OpenFreeMap / Protomaps PMTiles) sin costes por carga de mapa |
| **Geometría en Cliente** | **`h3-js` + `@turf/*` (modular) + `rbush`** | Cálculo de índices H3 en cliente, proyección sobre segmentos y búsqueda espacial R-Tree dentro de Web Workers |
| **Estado y Persistencia** | **Zustand + Dexie.js (IndexedDB)** | Estado reactivo ligero y almacenamiento estructurado offline de celdas H3, rutas guardadas, vehículos y caché de geocodificación |
| **Geocodificación** | **Photon (Komoot) / Nominatim** | Autocompletado de direcciones gratuito basado en OSM con interfaz intercambiable |
| **Empaquetado Nativo (Opcional)** | **Capacitor** | Permite publicar en Google Play / App Store manteniendo el mismo código web si se requiere GPS en segundo plano avanzado |

#### B. Pipeline ETL y Distribución Estática (Fase 1)
| Componente | Tecnología | Justificación Técnica |
| :--- | :--- | :--- |
| **Lenguaje ETL** | **Python 3.12+** | Excelente ecosistema para parseo heterogéneo (`httpx`, `lxml` para XML ISO-8859-1 francés y WCF español, `polars` para CSV italiano, `pydantic` v2 para validación estricta) |
| **Indexación Espacial** | **`h3` (Python bindings)** | Misma librería H3 que en frontend garantizando coincidencia exacta de celdas `res 5` |
| **Compresión** | **Brotli (`.json.br`) + Gzip fallback** | Reduce cada celda JSON entre un 75% y 85% |
| **Orquestación** | **GitHub Actions (Cron) / Worker Programado** | Ejecución cada **15 minutos** para fuentes dinámicas (ES, FR, PT, DE, AT) y diaria para CSV de Italia + enriquecimiento semanal de marcas francesas desde OpenStreetMap (Overpass / Geofabrik) |
| **Almacenamiento y Entrega** | **Cloudflare R2 (o AWS S3 + CloudFront)** | Sin coste de transferencia de salida (*egress* gratuito en R2), cabeceras `Cache-Control` y `ETag` nativas |

---

### 3.2. Estructura de Carpetas del Código Fuente (`src/` y `etl/`)

```text
nafta/
├── docs/
│   ├── HISTORIAL.md
│   ├── investigacion_carburantes_apis.md
│   └── diseno_arquitectura_ruta.md
├── etl/                                    # Pipeline de ingesta y normalización (Python)
│   ├── pyproject.toml
│   ├── config/
│   │   └── countries.yaml                  # URLs, TTL, timeouts y circuit-breakers
│   ├── connectors/                         # Descarga cruda y validación HTTP/esquema
│   │   ├── base.py
│   │   ├── es_miteco.py
│   │   ├── fr_dgccrf.py
│   │   ├── pt_dgeg.py
│   │   ├── it_mimit.py
│   │   ├── de_tankerkoenig.py
│   │   └── at_econtrol.py
│   ├── normalizers/                        # Limpieza de comas, WGS84, taxonomía FuelCode
│   │   ├── canonical.py
│   │   └── opening_hours.py
│   ├── enrichment/                         # Cruce de marcas francesas con OSM
│   │   └── fr_osm_brands.py
│   ├── exporters/                          # Particionado H3 res 5 + Brotli + manifest.json
│   │   ├── h3_partitioner.py
│   │   └── r2_publisher.py
│   └── tests/
│       └── test_normalizers.py
├── src/                                    # Frontend PWA (React + TypeScript + Vite)
│   ├── main.tsx
│   ├── app/
│   │   ├── App.tsx
│   │   └── store.ts                        # Estado global Zustand (ruta, vehículo, filtros)
│   ├── types/
│   │   ├── fuel.ts                         # FuelCode, StockStatus, CountryCode
│   │   ├── cdn.ts                          # ManifestV1, CellPayloadV1, StationCompact
│   │   └── route.ts                        # ComputedRoute, RefuelWindow, RouteStationResult
│   ├── services/
│   │   ├── cdn/
│   │   │   └── cellSyncService.ts          # Descarga diferencial contra manifest.json
│   │   ├── routing/
│   │   │   ├── routingProvider.ts          # Interfaz común RoutingProvider
│   │   │   ├── valhallaAdapter.ts
│   │   │   ├── osrmAdapter.ts
│   │   │   └── orsAdapter.ts
│   │   ├── geocoding/
│   │   │   └── photonClient.ts             # Autocompletado de direcciones
│   │   └── storage/
│   │       └── db.ts                       # Esquema Dexie.js (IndexedDB)
│   ├── workers/
│   │   └── geo.worker.ts                   # RBush + proyección Turf + cruce sentido + Nivel 1
│   ├── features/
│   │   ├── route/
│   │   │   ├── RoutePlannerBar.tsx         # Inputs A->B, waypoints reordenables
│   │   │   ├── gpxParser.ts                # Parseo GPX 1.0/1.1 + Douglas-Peucker
│   │   │   └── windowCalculator.ts         # Ventanas óptimas de repostaje
│   │   ├── vehicle/
│   │   │   ├── VehicleProfileSheet.tsx     # Combustible, depósito, consumo, compat. E10
│   │   │   └── costCalculator.ts           # Fórmula Coste Neto y Ahorro Neto
│   │   ├── map/
│   │   │   └── RouteMap.tsx                # MapLibre GL JS + marcadores semáforo
│   │   └── stations/
│   │       ├── RouteTimelineSheet.tsx      # Bottom sheet 3 estados + perfil lineal
│   │       ├── StationCard.tsx             # Ficha en ruta (ETA, desvío, frescura)
│   │       └── navigationLinks.ts          # Generador Universal Links (GMaps, Waze, OsmAnd...)
│   └── utils/
│       ├── openingHoursEval.ts             # Evaluador de estado abierto/cerrado a ETA
│       └── formatters.ts                   # Moneda, distancias, frescura
└── public/
    ├── manifest.webmanifest                # Configuración PWA + share_target (.gpx)
    └── icons/
```

---

### 3.3. Contratos de Datos JSON (ETL ↔ PWA) y Almacenamiento Offline

Para minimizar el tamaño de descarga en redes móviles, los payloads de celdas utilizan claves compactas documentadas mediante interfaces TypeScript.

#### A. Contrato de `manifest.json` (Índice Global de Snapshots)
Publicado en la raíz del CDN (`https://cdn.nafta.app/v1/manifest.json`), con `Cache-Control: public, max-age=120`:

```json
{
  "schema_version": "1.0",
  "generated_at": "2026-12-15T22:30:00Z",
  "h3_resolution": 5,
  "sources": {
    "ES": { "status": "OK", "last_ok": "2026-12-15T22:25:35Z", "stations": 11550, "stale": false },
    "FR": { "status": "OK", "last_ok": "2026-12-15T22:28:10Z", "stations": 9841, "stale": false },
    "PT": { "status": "OK", "last_ok": "2026-12-15T22:15:00Z", "stations": 3108, "stale": false },
    "IT": { "status": "OK", "last_ok": "2026-12-15T08:05:00Z", "stations": 24002, "stale": false }
  },
  "cells": {
    "85390ca3fffffff": { "hash": "a94f1c2e", "count": 48, "bytes_br": 6420 },
    "851fb467fffffff": { "hash": "7b02d811", "count": 63, "bytes_br": 8310 }
  }
}
```
*Nota de resiliencia:* Si una fuente oficial falla (como ocurrió con `sedeaplicaciones.minetur.gob.es` devolviendo HTTP 503), el ETL conserva las celdas previas de ese país en el `manifest.json` marcando `"status": "FALLBACK", "stale": true` para que la app muestre una advertencia no bloqueante sin dejar al usuario sin servicio.

#### B. Contrato de `cells/{h3_index}.json` (Basado en Registros Reales Verificados)
Cada celda agrupa todas las estaciones contenidas en ese hexágono H3 res. 5, normalizando los campos verificados de `ES:3119`, `ES:3434` y `FR:92230008`:

```json
{
  "h3": "85390ca3fffffff",
  "generated_at": "2026-12-15T22:30:00Z",
  "stations": [
    {
      "uid": "ES:3119",
      "cc": "ES",
      "brand": "REPSOL",
      "name": "REPSOL AJALVIR",
      "addr": "CARRETERA M-114 KM. 0,7, 28864 Ajalvir",
      "lat": 40.528028,
      "lng": -3.480944,
      "hw": false,
      "pub": true,
      "margin": "I",
      "hours": "L-D: 06:00-00:00",
      "auto24": false,
      "prices": {
        "GASOLINE_95_E5": { "p": 1.505, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T22:25:35Z" },
        "GASOLINE_98_E5": { "p": 1.665, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T22:25:35Z" },
        "DIESEL_A":       { "p": 1.729, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T22:25:35Z" },
        "LPG":            { "p": 1.215, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T22:25:35Z" }
      }
    },
    {
      "uid": "ES:3434",
      "cc": "ES",
      "brand": "MOEVE",
      "name": "MOEVE TORREVIEJA",
      "addr": "CARRETERA N-332 KM. 63,3, 03180 Torrevieja",
      "lat": 38.023167,
      "lng": -0.656889,
      "hw": false,
      "pub": true,
      "margin": "D",
      "hours": "L-D: 06:00-23:00",
      "auto24": false,
      "prices": {
        "GASOLINE_95_E5":  { "p": 1.514, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T22:25:35Z" },
        "GASOLINE_95_E10": { "p": 1.579, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T22:25:35Z" },
        "DIESEL_A":        { "p": 1.689, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T22:25:35Z" }
      }
    },
    {
      "uid": "FR:92230008",
      "cc": "FR",
      "brand": null,
      "brand_source": "UNMAPPED",
      "name": "Station Gennevilliers",
      "addr": "192 Avenue Louis Roche, 92230 Gennevilliers",
      "lat": 48.9327,
      "lng": 2.3044,
      "hw": false,
      "pub": true,
      "margin": null,
      "hours": null,
      "auto24": false,
      "prices": {
        "GASOLINE_95_E5":  { "p": 1.999, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T10:34:08Z" },
        "GASOLINE_95_E10": { "p": 1.949, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T10:34:08Z" },
        "DIESEL_A":        { "p": 1.999, "self": true, "st": "AVAILABLE", "ts": "2026-12-15T10:34:08Z" }
      }
    }
  ]
}
```
*Nota sobre Italia (`isSelf = 0` vs `1`):* Cuando una estación italiana publica dos tarifas distintas para el mismo carburante (`servito` y `self`), el ETL almacena la tarifa más representativa por modalidad en `"prices"` o añade `"alt_serviced_p"` para mantener la clave única por `FuelCode` sin duplicar estaciones en el mapa.

#### C. Contratos TypeScript en Frontend (`src/types/`)
```typescript
export type FuelCode =
  | "GASOLINE_95_E5"
  | "GASOLINE_95_E10"
  | "GASOLINE_95_PREMIUM"
  | "GASOLINE_98_E5"
  | "DIESEL_A"
  | "DIESEL_PREMIUM"
  | "LPG";

export type StockStatus = "AVAILABLE" | "TEMP_OUT" | "PERM_OUT" | "HIDDEN_LAW";

export interface FuelPriceEntry {
  p: number | null; // Precio en EUR/L
  self: boolean;
  st: StockStatus;
  ts: string; // ISO-8601 UTC
}

export interface StationCompact {
  uid: string;
  cc: "ES" | "FR" | "PT" | "IT" | "DE" | "AT";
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

export interface RouteStationResult {
  station: StationCompact;
  resolvedFuel: FuelCode;
  kmFromOrigin: number;
  etaIso: string;
  perpendicularDistanceM: number;
  oppositeLaneRisk: boolean;
  detourKm: number;
  detourMin: number;
  detourSource: "HEURISTIC" | "MATRIX_REAL";
  litersToRefuel: number;
  netTotalCostEur: number;
  effectivePricePerLiter: number;
  netSavingsEur: number;
  trafficLight: "GREEN" | "AMBER" | "RED" | "GRAY";
  openAtEta: "OPEN" | "CLOSED" | "UNKNOWN";
  windowIndex: number | null;
}
```

#### D. Almacenamiento Offline en IndexedDB (Dexie.js)
La base local del navegador (`NaftaOfflineDB`) define 4 almacenes de objetos con limpieza automática por TTL:

| Tabla IndexedDB | Clave Primaria | Contenido | Política de Expiración / Caché |
| :--- | :--- | :--- | :--- |
| `cells_cache` | `h3` | `{ h3, hash, stations, cachedAt }` | Invalidación inmediata si cambia `hash` en `manifest.json`; evicción LRU si supera 150 celdas |
| `saved_routes` | `routeId` | `{ routeId, name, waypoints, gpxRaw?, computedRoute, updatedAt }` | Persistente hasta borrado manual del usuario (permite uso sin cobertura) |
| `vehicle_profiles` | `profileId` | `{ profileId, name, fuel, acceptsE10, tankL, consumptionL100, reserveKm, timeValueEurH }` | Persistente en dispositivo |
| `geocode_cache` | `queryNormalized` | `{ queryNormalized, results, cachedAt }` | TTL de 30 días para reducir llamadas a Photon/Nominatim |

---

### 3.4. Hoja de Ruta Incremental Sugerida

| Versión Objetivo | Hito | Entregables Principales |
| :--- | :--- | :--- |
| **`0.2.0`** | **Pipeline ETL Base (ES, FR, PT)** | Conectores Python, normalizador canónico, particionador H3 res. 5 + Brotli y tests unitarios |
| **`0.3.0`** | **Shell PWA y Mapa Interactivo** | Proyecto Vite + React + MapLibre GL JS + Dexie.js + sincronización diferencial desde CDN |
| **`0.4.0`** | **Motor en Ruta + GPX + Coste Neto** | `geo.worker.ts` (RBush/Turf), parseador `.gpx`, ventanas de repostaje, heurística de desvío y perfil lineal |
| **`0.5.0`** | **Enriquecimiento y Refinamiento Real** | Cruce de marcas francesas con OSM, refinamiento Top-N con Valhalla/OSRM y enlaces profundos de navegación |
| **`0.6.0+`** | **Cobertura Extendida (IT, DE, AT) y Offline** | Conectores secundarios, soporte de restricción top-5 en Austria y modo offline completo para rutas guardadas |
