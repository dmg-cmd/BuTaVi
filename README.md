# BuTaVi (*Buscador Táctico para Viaje*)

**Versión:** `0.5.5`

Aplicación móvil (**Android** y **PWA**) de planificación de viajes por carretera en **Europa Occidental y Central** (búsqueda de direcciones, rutas y POIs en 18 países) que compara precios oficiales de carburantes *Open Data* en **6 países (`ES, FR, PT, IT, SI, HR`)** y localiza **hoteles, atracciones, comida y paradas de descanso** en ruta o alrededor de un punto, con soporte offline parcial.

## Características principales

- **Comparativa oficial de carburantes (ES, FR, PT, IT, SI, HR):** instantánea *Open Data* en euros particionada por GeoHash con modo automático **Gasolina 95 (Auto E10/E5)**, semáforo de precios, cálculo de desvío y ventanas de repostaje según tu vehículo.
- **5 categorías en flujo lineal sin auto-disparos:** `Gasolina`, `Hoteles`, `Atracciones`, `Comida` y `Paradas`, con distancia/radio configurable (`2` a `30 km`) y exclusividad de capas en el mapa.
- **Modo Ruta (`A → B`) y Modo Punto Único:** autocompletado Photon, selección directa en mapa (**`📍 Mapa`** y pulsación larga), importación **`.gpx`**, rutas guardadas offline y preferencias reales con **Valhalla + respaldo OSRM** (`Más rápida`, `Más corta`, `Sin peaje`, `Sin ferry`, `Sin autopistas`).
- **Navegación directa y accesibilidad:** apertura nativa de **Google Maps** y **Waze** en Android, hoja de ruta con datos GPS y ajuste persistente de tamaño de texto (**`Aa`**: `100%` / `115%` / `130%`).

---

## Documentación

| Documento | Descripción | Enlace |
| :--- | :--- | :--- |
| **Manual de Usuario** | Guía completa de uso: búsqueda en 3 bloques, mapa, modo ruta/punto único, perfil de vehículo, navegación, tamaño de texto, modo offline y solución de problemas. | [MANUAL_USUARIO.md](docs/MANUAL_USUARIO.md) |
| **Investigación de Arquitectura y APIs** | Análisis de referencia, especificación de APIs oficiales (ES, FR, PT, IT, DE, AT) y propuesta de arquitectura base. | [investigacion_carburantes_apis.md](docs/investigacion_carburantes_apis.md) |
| **Diseño Funcional y Arquitectura en Ruta** | Especificación UX mobile-first, algoritmos geoespaciales, cálculo de desvío y coste neto, stack PWA/ETL y contratos JSON. | [diseno_arquitectura_ruta.md](docs/diseno_arquitectura_ruta.md) |
| **Historial de Cambios** | Registro cronológico de versiones y entregas del proyecto. | [HISTORIAL.md](docs/HISTORIAL.md) |

---

## Cómo instalar BuTaVi

### Opción 1 — Android (APK desde GitHub Releases — recomendado)

1. Abre la última versión publicada en **[GitHub Releases](https://github.com/dmg-cmd/BuTaVi/releases/latest)**.
2. Descarga el archivo **`BuTaVi-vX.Y.Z.apk`** en tu teléfono Android.
3. Abre el APK descargado; si Android lo solicita, autoriza *"Instalar aplicaciones de orígenes desconocidos"* para tu navegador o gestor de archivos.
4. Confirma la instalación y abre **BuTaVi**.

### Opción 2 — Android desde PC por USB (`adb`)

Con *Depuración por USB* activada en el teléfono y el APK descargado o compilado en tu equipo:

```bash
adb install -r BuTaVi-v0.5.5.apk
adb shell monkey -p com.delm.nafta -c android.intent.category.LAUNCHER 1
```

### Opción 3 — Aplicación Web / PWA (móvil o escritorio)

Requiere Node.js 20+:

```bash
npm install
npm run dev -- --host
```

1. Abre la URL de red local que muestra Vite (ej. `http://192.168.1.XX:5173`).
2. Para habilitar **GPS** e instalación como **PWA** en pantalla de inicio desde Chrome/Safari, usa **HTTPS**:
   - **Túnel HTTPS instantáneo:**
     ```bash
     npx cloudflared tunnel --url http://localhost:5173
     ```
     *(O con `npm run preview -- --host` apuntando al puerto `4173`.)*
   - **Hosting estático gratuito (`dist/` tras `npm run build`):**
     - **Cloudflare Pages:** `npx wrangler pages deploy dist --project-name nafta`
     - **Netlify:** `npx netlify-cli deploy --prod --dir=dist`
     - **Vercel:** `npx vercel --prod` (Output Directory: `dist`)

> [!NOTE]
> Por seguridad del navegador (Android/iOS), la geolocalización (`GPS`) y el *Service Worker* instalable de la PWA solo funcionan en `localhost` o bajo **HTTPS**.

### Opción 4 — Compilar desde el código fuente

**Requisitos:**
- **Node.js 20+** y `npm`
- **JDK 21** y **Android SDK** (para compilar el APK Android)
- **Python 3.12+** con `requests` *(opcional, solo para actualizar la instantánea oficial de carburantes)*

```bash
# 1. Clonar el repositorio e instalar dependencias
git clone https://github.com/dmg-cmd/BuTaVi.git
cd BuTaVi
npm install

# 2. (Opcional) Actualizar datos oficiales de carburantes (ES, FR, PT, IT, SI, HR)
python etl/sync_snapshot.py

# 3. Compilar la web y sincronizar con Capacitor Android
npm run cap:sync

# 4. Compilar el APK Debug
cd android
./gradlew assembleDebug        # Linux / macOS
# .\gradlew.bat assembleDebug  # Windows (PowerShell, con JAVA_HOME en JDK 21)
```

El APK generado se guarda en `android/app/build/outputs/apk/debug/app-debug.apk`.

---

## Publicación automática en GitHub Releases

El repositorio incluye el workflow de GitHub Actions [`.github/workflows/release.yml`](.github/workflows/release.yml). Cada vez que se sube una nueva versión a `main` (o se ejecuta manualmente vía `workflow_dispatch`), el workflow:

1. Lee la versión de `package.json` y comprueba si ya existe el Release `vX.Y.Z` (sin duplicar).
2. Compila la app web y el APK Android (`BuTaVi-vX.Y.Z.apk`) con Node.js 22, Java 21 y el Android SDK preinstalado.
3. Extrae las notas de cambio desde [`docs/HISTORIAL.md`](docs/HISTORIAL.md) (con respaldo de notas automáticas de GitHub).
4. Crea y publica el **GitHub Release** con el APK adjunto.
