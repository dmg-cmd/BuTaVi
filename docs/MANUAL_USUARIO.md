# Manual de Usuario — BuTaVi (*Buscador Táctico para Viaje*)

**Versión documentada:** `0.5.5`

---

## 1. Introducción

**BuTaVi (*Buscador Táctico para Viaje*)** es una aplicación móvil (Android y PWA) diseñada para planificar viajes por carretera y tomar decisiones rápidas en ruta:

- **Carburantes más rentables** usando datos oficiales abiertos (*Open Data*) en euros en **España, Francia, Portugal, Italia, Eslovenia y Croacia**, calculando ahorro real, desvío y ventanas de repostaje según el perfil de tu vehículo.
- **Búsqueda de direcciones, rutas y POIs en 18 países de Europa Occidental y Central** (`PT, ES, AD, FR, MC, GB, IE, BE, NL, LU, DE, CH, LI, AT, IT, SM, SI, HR`) mediante Photon/Nominatim, Valhalla/OSRM y OpenStreetMap/Overpass.
- **Alojamientos, comida, paradas y atracciones** a lo largo de la ruta o alrededor de un punto concreto mediante OpenStreetMap / Overpass.
- **Funcionamiento offline parcial**, con instantánea local de precios de combustible, rutas guardadas y caché en el dispositivo.

---

## 2. Anatomía de la pantalla principal

La pantalla se organiza en tres zonas principales:

1. **Cabecera superior compacta**
   - **Título y versión (`BuTaVi v0.5.5`):** pulsa sobre la cabecera para **plegar o desplegar** el panel de planificación y ver más mapa.
   - **Botón `Borrar` / `Salir`:** limpia la ruta o búsqueda actual cuando hay una sesión activa.
   - **Botón `Aa` (tamaño de texto e interfaz):** abre un panel rápido con **`A-` / `A` / `A+`** y selección directa **`Normal` (100%)**, **`Grande` (115%)** y **`XL` (130%)**. La preferencia se guarda automáticamente y no altera el mapa MapLibre GL.
   - **Botón `GPX`:** importa un archivo `.gpx` desde el dispositivo para cargar un trayecto propio.

2. **Mapa interactivo (MapLibre GL)**
   - Muestra únicamente los pines de la categoría activa (**exclusividad de capas**) para mantener la pantalla limpia.
   - **Botón `🎯 Centrar GPS` / `Siguiendo GPS`:** centra el mapa en tu posición y activa o pausa el seguimiento continuo.
   - **Botón `🗺️ Ver ruta`:** aparece cuando hay una ruta activa y reencuadra el trayecto completo en pantalla.

3. **Hoja inferior de resultados**
   - Aparece tras ejecutar una búsqueda o abrir una ruta guardada.
   - Puede alternarse en tres alturas (**colapsada**, **media altura** y **expandida**) para priorizar el mapa o la lectura de tarjetas.

---

## 3. Cómo buscar paso a paso

BuTaVi usa un **flujo lineal en 3 bloques** sin disparos automáticos de red: cambiar categoría, distancia, combustible o direcciones **no** consume datos ni recarga nada hasta que pulsas el botón **`Buscar`**.

### Bloque 1 — Qué buscar y distancia

1. Abre el desplegable de **categoría principal**:
   - **`⛽ Gasolina`:** gasolineras, precios oficiales y paradas óptimas.
   - **`🏨 Hoteles`:** alojamientos en corredor o alrededor de un punto.
   - **`🏛️ Atracciones`:** museos, castillos, miradores, ruinas y monumentos.
   - **`🍔 Comida`:** restaurantes, comida rápida, cafeterías y panaderías.
   - **`🅿️ Paradas`:** áreas de servicio, descanso y picnic.
2. Elige la **distancia o radio de búsqueda**: `2 km`, `5 km`, `10 km`, `15 km` o `30 km`.
   - En **modo ruta**, se usa como margen lateral del corredor.
   - En **modo punto único**, se usa como radio alrededor del punto elegido.
3. Ajusta las **opciones contextuales** que aparecen debajo según la categoría:
   - **Gasolina:** selector de combustible (`Gasolina 95 (Auto E10/E5)`, `95 E5 / SP95`, `95 E10`, `95 Especial`, `98 / SP98`, `Diésel A / Gazole`, `Diésel Premium` o `GLP / GPLc`) y acceso directo al perfil del vehículo (botón con la capacidad del depósito, p. ej. `50L`).
   - **Hoteles:** estrellas mínimas (**`Todas`**, **`3★+`**, **`4★+`**).
   - **Atracciones:** una vez cargados los resultados, aparecen filtros locales instantáneos (**`Solo visitables ahora`** y **`Solo gratis`**).

### Bloque 2 — Dónde buscar (Modo Ruta y Modo Punto Único)

- **Campos `Salida` y `Llegada`:** escribe al menos 2 caracteres para obtener sugerencias de autocompletado (Photon).
- **Botón `GPS` (en Salida):** rellena el origen con tu posición actual.
- **Botones `📍 Mapa`:** activa el modo de selección en el mapa para fijar **Partida (A)** o **Llegada (B)** tocando cualquier punto.
- **Pulsación larga (~500 ms) o clic derecho en el mapa:** abre un menú rápido en ese lugar con:
  - **`🟢 Fijar como Partida (A)`**
  - **`🔴 Fijar como Llegada (B)`**
- **Modo Punto Único (sin ruta):** pulsa **`= Salida`** en el campo de Llegada (o indica dos puntos separados por menos de `200 m`). La app omitirá el cálculo de ruta y buscará en un radio alrededor de ese punto.
- **Herramientas adicionales:**
  - **`+ Punto intermedio`:** añade paradas intermedias en tu trayecto.
  - **Invertir sentido (`↕`):** intercambia el orden de los puntos.
  - **`Guardadas`:** muestra las rutas guardadas previamente (disponibles offline).
  - **Ejemplos rápidos** *(sin sesión activa)*: rellenan **Burdeos → Irún → Madrid** o **Madrid → Lisboa** sin lanzar la búsqueda hasta que pulses `Buscar`.
  - **Archivo `.gpx`:** usa el botón **`GPX`** de la cabecera.

#### Preferencias de ruta (cuando hay trayecto `A → B`)

Despliega **`Preferencias de ruta`** para ajustar el trazado (se oculta automáticamente en modo punto único):

- **Modo:**
  - **`Más rápida`:** prioriza menor tiempo (Valhalla / OSRM).
  - **`Más corta`:** prioriza menor distancia (Valhalla `shortest` y respaldo OSRM eligiendo la alternativa más corta).
  - **`Ecológica`:** actualmente deshabilitada (*no disponible con el motor actual Valhalla + OSRM público*).
- **Evitar (Valhalla):**
  - **`🚫 Sin peaje`**
  - **`⛴️ Sin ferry`**
  - **`🛣️ Sin autopistas`**

> [!NOTE]
> **Aviso de respaldo OSRM:** si activaste exclusiones (`Sin peaje`, `Sin ferry` o `Sin autopistas`) y el servidor público de Valhalla no responde, la ruta se calcula con **OSRM** y verás un **banner ámbar explícito**: *"Valhalla no respondió: ruta calculada con OSRM, puede incluir peajes, ferris o autopistas."*

### Bloque 3 — Botón `Buscar` y `Actualizar`

- Pulsa el botón principal (**`Buscar gasolina`**, **`Buscar hoteles`**, **`Buscar atracciones`**, **`Buscar comida`** o **`Buscar paradas`**) para lanzar la consulta.
- **Indicador de cambios pendientes:** si modificas cualquier parámetro (categoría, distancia, combustible, puntos o preferencias) después de haber buscado, el botón principal se resalta en **color ámbar** mostrando la distancia seleccionada (p. ej. `Buscar gasolina (10 km)`).
- **Botón `Actualizar`:** aparece junto a `Buscar` cuando ya hay resultados para los parámetros actuales; permite forzar una consulta fresca omitiendo la caché local.

---

## 4. Uso de resultados, mapa y navegación

### Exclusividad de capas

Al cambiar entre **Gasolina**, **Hoteles**, **Atracciones**, **Comida** y **Paradas**, el mapa oculta los pines de las demás categorías y muestra únicamente los de la categoría activa, conservando tus datos en memoria sin repetir llamadas de red.

### Gasolina

- **Pestañas de orden y vista:**
  - **`En ruta`:** ordenadas por kilómetro del trayecto.
  - **`Más barata`:** menor precio por litro.
  - **`Mayor ahorro`:** mejor ahorro neto estimado considerando el desvío.
  - **`Menor desvío`:** estaciones más cercanas a la ruta.
  - **`Hoja de ruta`:** resumen de paradas planificadas listo para consultar o compartir.
- **Indicadores en cada tarjeta:**
  - **Semáforo de precio:** verde (muy recomendable), ámbar (intermedio), rojo (cara) y gris (sin referencia suficiente).
  - **Ventana de repostaje (`Ventana N`):** coincide con una zona sugerida de parada según tu autonomía actual y reserva mínima.
  - **Aviso `Carril op.`:** alerta de posible acceso en el sentido contrario de autopista.
  - **Parada planificada:** puedes marcar o desmarcar estaciones para guardarlas en la **Hoja de ruta**.
  - **Datos GPS para el navegador del coche:** al seleccionar una tarjeta (o en *Hoja de ruta*) puedes consultar y copiar coordenadas decimales, coordenadas DMS, dirección estructurada y compartir el destino.

### Comida, Atracciones, Paradas y Hoteles

- **Comida:** incluye subfiltros locales **`Todos`**, **`🍔 Comida rápida`**, **`🍽️ Restaurantes`** y **`🥐 Café / Panadería`**.
- **Atracciones:** admite filtrado local instantáneo por **`Solo visitables ahora`** y **`Solo gratis`**.
- **Hoteles:** los marcadores del mapa, las tarjetas y el banner de selección se codifican por colores según sus estrellas (**`5★` Lujo** dorado, **`4★` Superior** morado, **`3★` Estándar** azul, **`2★` Básico** verde esmeralda, **`1★` Económico** naranja) o tipo de alojamiento sin estrellas (**Hotel sin ★** gris pizarra, **Hostal / Motel** rosa, **Casa / Apartamento** turquesa). Incluye una leyenda interactiva tanto en el mapa como en la lista para identificar cada color y filtrar con un toque.
- **Avisos de fallo parcial:** en rutas largas, BuTaVi divide las consultas a Overpass por tramos; si algún tramo no responde, muestra los resultados obtenidos junto con un aviso visible.

### Enviar al navegador externo (Android y Web)

Desde cualquier tarjeta seleccionada puedes abrir el destino en:

- **Google Maps:** en la app Android usa enlaces nativos (`google.navigation:` o `geo:`) para abrir directamente la app de Google Maps; en web abre `google.com/maps`.
- **Waze:** abre la app externa de Waze en Android (con respaldo en navegador web).

---

## 5. Configuración del vehículo y accesibilidad

Abre **`Vehículo y Corredor`** desde el botón con la capacidad del depósito (dentro de la categoría **Gasolina**) o desde la hoja de resultados:

- **Combustible principal:** el modo **`Gasolina 95 (Auto E10/E5)`** selecciona automáticamente **SP95-E10 en Francia** y **Gasolina 95 E5 en España, Portugal, Italia, Eslovenia y Croacia**.
- **Depósito (litros)** y **Consumo (L/100 km):** usados para calcular la autonomía con depósito lleno y estimar el coste del desvío.
- **Autonomía actual (km)** y **Reserva mínima (km):** determinan las ventanas sugeridas de repostaje en ruta.
- **Valoración del tiempo en desvíos (`€/hora`):** déjalo en `0` si solo te interesa ahorrar dinero.
- **Filtros de estaciones en ruta:**
  - *Solo acceso público* (oculta cooperativas cerradas o estaciones restringidas).
  - *Excluir áreas de autopista* (busca solo en salidas).
- **Tamaño de texto e interfaz:** **`Normal` (100%)**, **`Grande` (115%)** o **`XL` (130%)**. También accesible en todo momento desde el botón **`Aa`** de la cabecera.

---

## 6. Funcionamiento sin conexión (Offline) y caché

- **Instantánea local de carburantes:** la app incluye celdas GeoHash (`public/data/cells/*.json`) para consultar precios de ES, FR, PT, IT, SI y HR incluso sin cobertura.
- **Rutas guardadas:** accesibles desde el botón **`Guardadas`** en el planificador.
- **Caché local (Dexie):** guarda resultados de hoteles y POIs diferenciando modo ruta vs. modo punto único y la distancia/radio elegidos, evitando colisiones y ahorrando peticiones repetidas.

---

## 7. Solución de problemas frecuentes

| Situación | Causa probable | Qué hacer |
| :--- | :--- | :--- |
| El botón **`GPS`** no obtiene ubicación en navegador web | El navegador solo permite geolocalización en `localhost` o bajo **HTTPS** | Usa la app Android (`.apk`), un túnel HTTPS (`cloudflared`) o publica `dist/` en un hosting HTTPS. |
| Aparece aviso *"Valhalla no respondió: ruta calculada con OSRM..."* | El servidor público de Valhalla falló temporalmente | Reintenta más tarde pulsando **`Actualizar`** o revisa el trayecto sabiendo que puede incluir peajes, ferris o autopistas. |
| Faltan resultados de Comida, Paradas, Atracciones u Hoteles en un tramo | Tiempo de espera o saturación en un servidor público de Overpass | Espera unos segundos y pulsa **`Actualizar`**, o reduce temporalmente la distancia de búsqueda. |
| Cambié filtros o distancia y no cambió la lista | Por diseño, no hay búsquedas automáticas | Pulsa el botón ámbar **`Buscar ...`** para aplicar los nuevos parámetros. |
| El texto resulta pequeño o muy grande | Ajuste de escala de interfaz | Pulsa **`Aa`** en la cabecera y elige `Normal`, `Grande` o `XL`. |
