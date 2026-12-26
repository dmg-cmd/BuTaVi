# BuTaVi (*Buscador Táctico para Viaje*)

**Versión:** `0.5.1`

Aplicación multi-país de comparación de precios de carburantes en Europa (ES, FR, PT), optimizada sobre fuentes oficiales de datos abiertos (Open Data), con paradas de comida/descanso y hoteles en ruta.

## Documentación Técnica

| Documento | Descripción | Enlace |
| :--- | :--- | :--- |
| **Investigación de Arquitectura y APIs** | Análisis de la arquitectura de referencia (*Carburante más barato* / INSADCO GmbH), especificación verificada de APIs oficiales (ES, FR, PT, IT, DE, AT) y propuesta de arquitectura base. | [investigacion_carburantes_apis.md](docs/investigacion_carburantes_apis.md) |
| **Diseño Funcional y Arquitectura en Ruta** | Especificación UX mobile-first (`A → B`, waypoints y `.gpx`), algoritmos geoespaciales H3 + RBush/Turf.js, cálculo de desvío y coste neto, stack PWA/ETL y contratos JSON. | [diseno_arquitectura_ruta.md](docs/diseno_arquitectura_ruta.md) |
| **Historial de Cambios** | Registro cronológico de versiones y entregas del proyecto. | [HISTORIAL.md](docs/HISTORIAL.md) |

---

## Puesta en Marcha Rápida (v0.5.1)

### 1. Actualizar datos oficiales en vivo (FR, ES, PT)
Requiere Python 3.12+ con `requests`:
```bash
python etl/sync_snapshot.py
```
Genera `public/data/manifest.json` y `public/data/cells/*.json` particionados en GeoHash precisión 4.

### 2. Probar hoy en el móvil por Wi-Fi (Red Local)
```bash
npm install
npm run dev -- --host
```
1. Vite imprimirá la URL de red local (ej. `http://192.168.1.XX:5173`).
2. Abre esa URL desde el navegador de tu teléfono conectado al mismo Wi-Fi.
3. Puedes probar rutas escribiendo ciudades (Photon) o pulsando los botones rápidos (**Burdeos → Irún → Madrid**, **Madrid → Lisboa**) o importando un `.gpx`.

> [!NOTE]
> **Requisito de HTTPS para GPS e instalación PWA:** Por seguridad del navegador (Android/iOS), `navigator.geolocation` (botón **GPS**) y el *Service Worker* instalable de PWA solo se habilitan en `localhost` o bajo **HTTPS** (no en `http://192.168.x.x`).

### 3. Desplegar en HTTPS para probar mañana en carretera
Compila los archivos estáticos de producción:
```bash
npm run build
```
Esto genera la carpeta lista para publicar `dist/` (incluye `dist/sw.js`, `dist/manifest.webmanifest` y `dist/data/`). Opciones inmediatas con HTTPS gratuito:

- **Opción A — Túnel HTTPS instantáneo desde tu PC (sin subir nada):**
  ```bash
  npx cloudflared tunnel --url http://localhost:5173
  ```
  *(O usando `npm run preview -- --host` en el puerto `4173`).* Te entrega una URL `https://*.trycloudflare.com` válida al instante en el teléfono con GPS y PWA activos.
- **Opción B — Hosting estático gratuito (`dist/`):**
  - **Cloudflare Pages:** `npx wrangler pages deploy dist --project-name nafta`
  - **Netlify:** `npx netlify-cli deploy --prod --dir=dist`
  - **Vercel:** `npx vercel --prod` (con Output Directory `dist`)

### 4. Compilación e Instalación de la APK Android (Capacitor)
La versión `0.5.1` incorpora el workflow automático de GitHub Actions (`.github/workflows/release.yml`) para publicar **GitHub Releases** con el APK compilado (`BuTaVi-vX.Y.Z.apk`) y las notas de `docs/HISTORIAL.md` en cada nueva versión subida a `main`. Todo ello se suma al nuevo **icono oficial de BuTaVi** de `v0.5.0` (pin-brújula con carretera y gota dorada) en Android (Adaptive Icon + legacy + round) y PWA (`icon-192.png`, `icon-512.png` e `icon-maskable-512.png`), al ajuste persistente de **tamaño de texto / zoom de interfaz** de `v0.4.10` (**`Normal` 100% / `Grande` 115% / `XL` 130%**, botón discreto **`Aa`** con controles **`A-` / `A` / `A+`** en la cabecera y selector en el panel de ajustes, sin alterar el tamaño compacto por defecto ni afectar a MapLibre GL), al aviso explícito de respaldo OSRM (`v0.4.9`), la exclusividad de capas en el mapa (`v0.4.7`–`v0.4.8`), la corrección del crash de React #310 con `AppErrorBoundary` (`v0.4.6`), los **filtros locales para Atracciones** (`v0.4.4`), **Atracciones para visitar** (`v0.4.3`), la **búsqueda explícita bajo demanda** (`v0.4.2`), la **Fase 2 (`v0.4.1`)** (resiliencia Overpass, fallo parcial visible, caché Dexie v2 y pestaña *Todos* coherente), la **Fase 1 (`v0.4.0`)** (`nwr` + `out tags center;`, margen dinámico por latitud, chunking 110 km, `openingHoursEval.ts` y visibilidad de Waze en Android 11+), **envío directo a Google Maps en Android** (`v0.3.9`), **selección directa de Partida (A) y Llegada (B)** en mapa, **BuTaVi (*Buscador Táctico para Viaje*)**, **capa offline de Comida, paradas, atracciones y Hoteles**, **Hoja de ruta**, seguimiento GPS continuo, modo offline **"Cerca de mí"**, **restauración automática offline**, Safe Area Android 15/16 y **exclusión real de peajes vía Valhalla + fallback OSRM**:

```bash
# 1. Compilar la PWA con rutas relativas (base: "./") y sincronizar con Android
npm run cap:sync

# 2. Compilar APK Debug con Gradle (requiere JDK 17/21 y Android SDK)
cd android
./gradlew.bat assembleDebug
```

Para instalar y lanzar la APK directamente en un teléfono Android conectado con depuración USB activa:
```bash
adb install -r BuTaVi-v0.5.1.apk
adb shell monkey -p com.delm.nafta -c android.intent.category.LAUNCHER 1
```
