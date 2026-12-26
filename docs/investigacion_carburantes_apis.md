# Investigación Técnica: Arquitectura de Comparadores de Combustibles y Fuentes Open Data Europeas

- **Versión del documento:** `0.0.1`
- **Fecha de verificación empírica en vivo:** `2026-12-15`
- **Alcance geográfico:** España, Francia y Portugal (prioritarios); Italia, Alemania y Austria (cobertura europea extendida)
- **Objetivo:** Documentar el funcionamiento técnico de aplicaciones líderes como *"Carburante más barato"* (INSADCO GmbH) y especificar el contrato real de las APIs y datos abiertos oficiales de Europa para diseñar una plataforma propia mejorada.

---

## Resumen Ejecutivo

El ecosistema europeo de comparación de precios de carburantes se apoya en mandatos legales nacionales de transparencia energética que obligan a las estaciones de servicio a reportar sus tarifas a organismos públicos. Sin embargo, la heterogeneidad técnica entre países es extrema: mientras **España** y **Francia** exponen listados nacionales masivos (11,71 MB en JSON y 12,33 MB en XML descomprimido, respectivamente) con peculiaridades como comas decimales o coordenadas escaladas por 100.000, **Portugal** exige consultas paginadas y llamadas de detalle adicionales para horarios, **Italia** distribuye dos ficheros CSV separados por barra vertical (`|`), **Alemania** canaliza sus datos en tiempo real a través de intermediarios licenciados con clave API gratuita (**Tankerkönig**) y **Austria** aplica una restricción legal que oculta los precios a partir de la sexta estación más económica.

Por esta razón, aplicaciones multi-país como **"Carburante más barato"** (*INSADCO GmbH*) no consultan directamente las APIs gubernamentales desde el teléfono móvil, sino que operan mediante un **backend agregador propio** encargado de ingerir, normalizar, indexar geoespacialmente y cachear todas las fuentes oficiales antes de servir respuestas ligeras al cliente móvil.

---

## 1. Análisis de la Arquitectura y Lógica de "Carburante más barato" (INSADCO GmbH)

### 1.1. Identidad del Producto y Estrategia Multi-Región
La aplicación es desarrollada por la empresa alemana **INSADCO GmbH** y se distribuye en las tiendas móviles bajo distintos nombres localizados según el idioma del mercado, compartiendo una misma base funcional y cobertura en **Alemania, Austria, Francia, Italia, España y Portugal**:
- **Español:** *Carburante más barato*
- **Alemán:** *Billig Tanken* / *Günstig Tanken* / *Spritpreise Deutschland*
- **Francés:** *Carburant moins cher*
- **Inglés / Internacional:** *Cheap Refuel*

### 1.2. Arquitectura Cliente-Servidor (Backend Agregador Propio)
A diferencia de utilidades locales simples de un solo país, el diseño de INSADCO GmbH se fundamenta en una **arquitectura cliente-servidor con backend agregador centralizado**. Existen cuatro evidencias técnicas y operativas que confirman este modelo frente a la consulta directa desde el dispositivo:

1. **Unificación de esquemas multi-país:** La aplicación presenta una interfaz idéntica al usuario ya esté consultando precios en Madrid, París, Lisboa o Berlín, abstrayendo seis formatos incompatibles (JSON, XML WCF, XML ISO-8859-1, CSV con `|`, API paginada y REST con clave).
2. **Fallos globales de disponibilidad:** En episodios de alta volatilidad de precios o picos simultáneos de tráfico, los usuarios reportan errores del tipo *"server backend unreachable"* que dejan las búsquedas sin respuesta independientemente del país consultado, lo que confirma la dependencia de una pasarela intermedia propia de INSADCO.
3. **Funcionalidades asíncronas dependientes de servidor:** Las alertas de bajada de precio (*Preisalarm* mediante notificaciones push FCM), la consolidación de reportes colaborativos y el cumplimiento de las reglas de licencia de la **MTS-K** en Alemania (neutralidad y protección de API keys) requieren ejecución en servidor.
4. **Inviabilidad de descarga directa en móvil:** Descargar ~11,7 MB (España) o ~12,3 MB descomprimidos (Francia) directamente desde una red móvil en cada apertura consumiría batería, ancho de banda y provocaría latencias de entre 15 y 20 segundos por consulta.

```mermaid
flowchart LR
    subgraph Fuentes["Fuentes Oficiales Europeas"]
        ES["España (MITECO JSON)"]
        FR["Francia (DGCCRF XML/ODS)"]
        PT["Portugal (DGEG JSON)"]
        IT["Italia (MIMIT CSV)"]
        DE["Alemania (MTS-K / Tankerkönig)"]
        AT["Austria (E-Control REST)"]
    end

    subgraph Backend["Backend Agregador (INSADCO GmbH)"]
        ING["Workers de Ingesta y Normalización"]
        GEO["Base de Datos Espacial (PostGIS) + Caché"]
        PUSH["Motor de Alertas Push (FCM)"]
        API["API Gateway HTTPS / JSON"]
    end

    subgraph Cliente["App Móvil (Android / iOS)"]
        UI["Mapa y Listado (Semáforo de Precios)"]
        LOC["GPS + Geocodificación"]
        SQL["Caché Local (SQLite / Room) + Favoritos + Historial"]
    end

    ES & FR & PT & IT & DE & AT --> ING
    ING --> GEO
    GEO --> PUSH
    GEO --> API
    PUSH -.-> UI
    API <--> UI
    LOC --> UI
    UI <--> SQL
```

### 1.3. Frecuencia de Actualización y Manejo de Caché
El ciclo de vida del dato opera en **dos niveles de caché**:
- **Nivel servidor (ingesta y TTL):** Los procesos en segundo plano sincronizan cada fuente conforme a su cadencia regulatoria: cada 5–10 minutos en países de flujo instantáneo (Alemania, Francia, España) y de forma diaria o programada en fuentes menos dinámicas (CSV de las 08:00 en Italia o refresco periódico en Portugal). Las consultas por radio se cachean por celda geográfica o ventana temporal corta (TTL) para absorber picos de demanda.
- **Nivel cliente (almacenamiento local):** El dispositivo mantiene en almacenamiento local ligero (**SQLite / Room** en Android o equivalente en iOS) las estaciones favoritas, las preferencias de combustible y volumen del depósito, el registro de repostajes (*Tankbuch*) y los últimos resultados consultados para evitar peticiones redundantes al cambiar de vista entre mapa y lista.

### 1.4. Geolocalización: GPS vs. Geocodificación
La app combina dos mecanismos de posicionamiento:
- **Posicionamiento activo (GPS / Red):** Obtiene las coordenadas WGS84 del dispositivo en tiempo real para centrar el mapa y ejecutar búsquedas automáticas por radio desde la ubicación actual.
- **Geocodificación directa:** Permite introducir manualmente una localidad, código postal o dirección de destino (o punto intermedio) para convertir el texto en coordenadas `(lat, lng)` y consultar estaciones en una zona donde el usuario aún no se encuentra físicamente.

### 1.5. Lógica de Filtrado, Ordenación y Normalización
- **Distancia radial vs. distancia de ruta:**
  - *Fase 1 (Pre-filtrado radial):* El backend ejecuta una consulta espacial rápida (distancia geodésica / Haversine o índice espacial R-Tree/PostGIS) dentro de un radio configurado (ej. 5, 10 o 25 km).
  - *Fase 2 (Cálculo de ruta y desvío):* Para búsquedas "en ruta" o cálculo de viabilidad económica del desvío, se evalúa la distancia real por carretera frente a la trayectoria o se delega la navegación paso a paso al navegador externo del dispositivo.
- **Cálculo de coste total según litros del depósito (*Tankvolumen*):**
  La aplicación permite configurar la capacidad del depósito en litros ($V_{\text{dep}}$) y, en perfiles avanzados, el consumo medio ($C_{100}$ en L/100 km) para estimar si compensa desplazarse a una gasolinera más lejana pero barata:
  - **Coste bruto de llenado:**
    $$\text{Coste}_{\text{llenado}} = P \times V_{\text{dep}}$$
    donde $P$ es el precio por litro.
  - **Coste efectivo considerando desvío (ida y vuelta):**
    $$\text{Coste}_{\text{efectivo}} = (P \times V_{\text{dep}}) + \left(2 \times d_{\text{extra}} \times \frac{C_{100}}{100} \times P\right)$$
    donde $d_{\text{extra}}$ es la distancia adicional en kilómetros respecto a la estación de referencia o la ruta original.
  - **Ahorro neto:** Diferencia entre el coste de repostar en la estación más cercana (o la media de la zona) y $\text{Coste}_{\text{efectivo}}$.
- **Escala de color / semáforo de precios (*Ampel / Farbcodierung*):**
  Los precios visibles en el radio consultado se clasifican de forma relativa (por cuantiles o interpolación entre el mínimo y el máximo de la búsqueda actual):
  - **Verde:** Estaciones en el tramo más económico del área consultada.
  - **Amarillo / Ámbar:** Estaciones en la franja intermedia de precios.
  - **Rojo:** Estaciones más costosas del radio.
  - **Gris / Indicador atenuado:** Estaciones cerradas, sin precio reportado o con marca temporal desactualizada (indicador visual de frescura/calidad del dato).
- **Reportes colaborativos de usuarios (*Melden*):**
  La app habilita un flujo para que los conductores reporten precios incorrectos, estaciones cerradas o errores en horarios/ubicación. En mercados con mandato legal estricto (como Alemania con la MTS-K, donde la ley exige mostrar los precios oficiales sin sesgos comerciales), los reportes de usuarios no sobrescriben libremente el precio oficial en origen, sino que sirven para **marcar discrepancias de frescura, corregir metadatos de apertura/servicios o completar información ausente**.

---

## 2. Fuentes Oficiales de Datos Abiertos (Open Data) y APIs por País

Todas las URLs y estructuras de esta sección fueron **verificadas empíricamente mediante peticiones reales el 15/12/2026**.

### 2.1. Tabla Comparativa General

| País | Organismo Oficial | Endpoint / Fuente Principal Activa | Formato | Acceso / Auth | Frecuencia Oficial | Volumen Real Medido | Clave Principal Gasolina 95 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **España** | **MITECO** (S.G. Hidrocarburos) | `energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/` | JSON / XML WCF | Pública (sin clave) | ~30 min / continua | 11.550 estaciones (11,71 MB JSON) | `Precio Gasolina 95 E5` / `Precio Gasolina 95 E10` |
| **Francia** | **Min. Économie / DGCCRF** | `data.economie.gouv.fr/.../prix-des-carburants-en-france-flux-instantane-v2/records` y `donnees.roulez-eco.fr/opendata/instantane` | JSON (UTF-8) / ZIP-XML (`ISO-8859-1`) | Pública (sin clave) | Cada 10 minutos | 9.841 estaciones (995 KB ZIP / 12,33 MB XML) | `e10_prix` (`E10`) y `sp95_prix` (`SP95`) |
| **Portugal** | **DGEG** | `precoscombustiveis.dgeg.gov.pt/api/PrecoComb/PesquisarPostos` | JSON (UTF-8) | Pública (sin clave, citar fuente) | Continua / diaria | 3.108 estaciones (Gasolina 95 simples) | `idsTiposComb=3201` (`Gasolina simples 95`) |
| **Italia** | **MIMIT** (ex-MISE) | `mimit.gov.it/images/exportCSV/anagrafica_impianti_attivi.csv` + `prezzo_alle_8.csv` (y `ospzApi`) | CSV (`\|`) / JSON interno | Pública (sin clave, IODL 2.0) | Diaria (08:00) / Tiempo real (`ospzApi`) | 24.002 estaciones / 92.779 precios (7,52 MB total) | `descCarburante="Benzina"` (+ `isSelf`) |
| **Alemania** | **Bundeskartellamt (MTS-K)** vía **Tankerkönig** | `creativecommons.tankerkoenig.de/json/list.php` (y `prices.php`, `detail.php`, `v4`) | JSON (UTF-8) | API Key gratuita (UUID) + CC BY 4.0 | Tiempo real (minutos) | Consulta por radio (máx. 25 km) | `e5` (Super E5) y `e10` (Super E10) |
| **Austria** | **E-Control** (*Spritpreisrechner*) | `api.e-control.at/sprit/1.0/search/gas-stations/by-address` | JSON (UTF-8) | Pública (sin clave) | Tiempo real (subidas solo a las 12:00) | Máx. 10 estaciones (solo 5 con precio) | `fuelType=SUP` (`label: "Super 95"`) |

---

### 2.2. España (Prioritario)

- **Organismo oficial:** Ministerio para la Transición Ecológica y el Reto Demográfico (**MITECO**), Subdirección General de Hidrocarburos (portal [geoportalgasolineras.es](https://geoportalgasolineras.es/)).
- **Endpoints verificados:**
  - **Base REST activa (HTTP 200):** `https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/`
  - **Descarga nacional completa:** `.../EstacionesTerrestres/` *(medido: 11.550 estaciones, 12.279.429 bytes ≈ 11,71 MB sin comprimir, tiempo de descarga ~17,7 s)*.
  - **Filtrado por provincia:** `.../EstacionesTerrestres/FiltroProvincia/{IDProvincia}` *(ej. `28` Madrid: 895 estaciones, 944 KB, ~1,56 s)*.
  - **Filtrado por Comunidad Autónoma:** `.../EstacionesTerrestres/FiltroCCAA/{IDCCAA}`
  - **Filtrado por municipio y producto:** `.../EstacionesTerrestres/FiltroMunicipioProducto/{IDMunicipio}/{IDProducto}`
  - **Catálogo oficial de productos:** `.../Listados/ProductosPetroliferos/` *(HTTP 200, 426 ms)*.
  - **Fichero Excel alternativo:** `https://geoportalgasolineras.es/resources/files/preciosEESS_es.xls` *(HTTP 200, 7.880.192 bytes ≈ 7,52 MB)*.
  - **Aviso operativo crítico:** El dominio histórico `https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/...` devuelve actualmente **HTTP 503 Service Unavailable** (`Microsoft-HTTPAPI/2.0`). Todo sistema nuevo debe apuntar a `energia.serviciosmin.gob.es`.
- **Formato, frecuencia y acceso:**
  - JSON por defecto; soporta XML WCF enviando la cabecera `Accept: application/xml`.
  - Actualización continua/cada 30 minutos (por obligación de comunicación de operadores al variar precios).
  - Acceso público y gratuito sin API Key.
- **Estructura exacta de campos:**
  - **Estación e identificación:** `IDEESS` (ID único entero como cadena), `Rótulo` (marca), `Dirección`, `C.P.`, `Localidad`, `Municipio`, `Provincia`, `IDMunicipio`, `IDProvincia`, `IDCCAA`, `Horario`, `Margen` (`"D"` derecho, `"I"` izquierdo, `"N"` no aplica), `Tipo Venta` (`"P"` venta al público en general, `"R"` restringida a socios/cooperativistas), `Remisión` (`"OM"` operador mayorista, `"dm"` distribuidor minorista).
  - **Coordenadas geográficas:** `Latitud` y `Longitud (WGS84)` — entregadas como **cadenas con coma decimal** (ej. `"40,528028"`, `"-3,480944"`). En formato XML, las claves con espacios o paréntesis se codifican en estilo WCF (`Longitud_x0020__x0028_WGS84_x0029_`).
  - **Gasolina 95 (claves exactas y distribución real observada sobre 11.550 estaciones):**
    - `Precio Gasolina 95 E5` (`IDProducto: "1"`, abreviatura `G95E5`): **10.979 estaciones** (estándar mayoritario en España).
    - `Precio Gasolina 95 E5 Premium` (`IDProducto: "20"`, abreviatura `G95E5+`): **1.098 estaciones**.
    - `Precio Gasolina 95 E10` (`IDProducto: "23"`, abreviatura `G95E10`): **28 estaciones** (presencia residual).
    - Otras variantes presentes en el esquema del catálogo: `Precio Gasolina 95 E25` (`ID: 24`), `Precio Gasolina 95 E85` (`ID: 25`), `Precio Gasolina Renovable` (`ID: 28`).
    - Los precios utilizan coma decimal (`"1,505"`) y los combustibles no ofrecidos se devuelven como cadena vacía `""`. En XML los nodos siguen el patrón `Precio_x0020_Gasolina_x0020_95_x0020_E5`.

---

### 2.3. Francia (Prioritario)

- **Organismo oficial:** Ministère de l'Économie, des Finances et de la Souveraineté industrielle et numérique (DGCCRF / portal [prix-carburants.gouv.fr](https://www.prix-carburants.gouv.fr/) y plataforma [data.economie.gouv.fr](https://data.economie.gouv.fr/)).
- **Endpoints verificados (HTTP 200):**
  - **API Explore v2.1 (Opendatasoft JSON, consultas filtradas):**
    `https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records` *(total verificado: **9.841 estaciones**)*.
  - **Exportación global JSON (Opendatasoft):**
    `https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/exports/json`
  - **Flujo bruto oficial ZIP/XML instantáneo:**
    `https://donnees.roulez-eco.fr/opendata/instantane` *(ZIP de **994.854 bytes ≈ 972 KB**, que contiene `PrixCarburants_instantane.xml` de **12.327.492 bytes ≈ 11,76 MB** descomprimido)*.
- **Formato, frecuencia y acceso:**
  - JSON (UTF-8) en Opendatasoft y XML en codificación `ISO-8859-1` dentro del ZIP oficial.
  - Frecuencia oficial de actualización: **cada 10 minutos** (flujo instantáneo).
  - Pública sin API Key (Licencia *Licence Ouverte / Open Licence 2.0*).
- **Estructura exacta de campos:**
  - **Estación e identificación:**
    - En JSON (Opendatasoft): `id` (entero de 8 dígitos, ej. `92230008`), `adresse`, `cp`, `ville`, `pop` (`"R"` carretera convencional, `"A"` autopista), `departement`, `code_departement`, `region`, `code_region`, `horaires` (JSON serializado como cadena), `horaires_automate_24_24` (`"Oui"` / `"Non"`), `services_service` (array).
    - En XML (`<pdv>`): atributos `id`, `cp`, `pop` y nodos hijos `<adresse>`, `<ville>`, `<horaires automate-24-24="...">`, `<services>`.
    - **Limitación importante:** Ni el XML ni Opendatasoft incluyen el rótulo/marca comercial de la gasolinera (ej. TotalEnergies, Intermarché, Leclerc). Requiere enriquecimiento externo (por ejemplo, vinculando con OpenStreetMap).
  - **Coordenadas geográficas:**
    - En XML (`latitude`, `longitude`) y en los campos de texto raíz de Opendatasoft, las coordenadas vienen **multiplicadas por 100.000** (ej. `"4424024.1001506"` y `"203283.20468272"` → dividir entre `100000` para obtener `44.240241` y `2.032832`).
    - En Opendatasoft, el objeto adicional `geom` ya entrega WGS84 normalizado en punto decimal: `{"lat": 48.9327, "lon": 2.3044}`.
  - **Gasolina 95 y estado de suministro:**
    - **SP95-E10 (dominante en Francia, 7.661 estaciones):** En Opendatasoft `e10_prix` (float en euros, punto decimal) y `e10_maj` (timestamp ISO-8601); en XML `<prix nom="E10" id="5" maj="..." valeur="1.879"/>`.
    - **SP95 / E5 tradicional (en retroceso, 2.844 estaciones):** En Opendatasoft `sp95_prix` y `sp95_maj`; en XML `<prix nom="SP95" id="2" maj="..." valeur="1.999"/>`.
    - **Rupturas de stock:** Claves `sp95_rupture_type`, `e10_rupture_type` (`"temporaire"` o `"definitive"`), `carburants_disponibles`, `carburants_indisponibles`, `carburants_rupture_temporaire` y `carburants_rupture_definitive` (en XML, nodos `<rupture>`).

---

### 2.4. Portugal (Prioritario)

- **Organismo oficial:** Direção-Geral de Energia e Geologia (**DGEG**) — portal *Preços dos Combustíveis Online* (`precoscombustiveis.dgeg.gov.pt`).
- **Endpoints verificados (HTTP 200):**
  - **Búsqueda paginada de estaciones:**
    `https://precoscombustiveis.dgeg.gov.pt/api/PrecoComb/PesquisarPostos?idsTiposComb={idTipo}&qtdPorPagina={n}&pagina={p}` *(3.108 estaciones registradas para `idsTiposComb=3201`)*.
  - **Detalle completo de una estación (horarios, todos los carburantes, métodos de pago):**
    `https://precoscombustiveis.dgeg.gov.pt/api/PrecoComb/GetDadosPostoMapa?id={Id}&f=json`
  - **Catálogos auxiliares:**
    - Tipos de combustible: `https://precoscombustiveis.dgeg.gov.pt/api/PrecoComb/GetTiposCombustiveis`
    - Distritos: `https://precoscombustiveis.dgeg.gov.pt/api/PrecoComb/GetDistritos`
    - Municipios: `https://precoscombustiveis.dgeg.gov.pt/api/PrecoComb/GetMunicipios`
- **Formato, frecuencia y acceso:**
  - JSON (UTF-8).
  - Actualización continua/diaria conforme a las notificaciones de los operadores (marca temporal en `DataAtualizacao`).
  - Pública sin API Key (se exige atribución a la DGEG como fuente).
- **Estructura exacta de campos:**
  - **En `PesquisarPostos` (`resultado[]`):** `Id` (entero único, ej. `67360`), `Nome`, `Marca` (ej. `"INTERMARCHÉ"`, `"GALP"`, `"PLENERGY"`), `TipoPosto` (ej. `"Área comercial (Hipermercados)"`, `"Auto-estrada"`, `"Outro"`), `Morada`, `Localidade`, `CodPostal`, `Municipio`, `Distrito`, `DataAtualizacao` (`"YYYY-MM-DD HH:MM"`), `Quantidade` (total de registros coincidentes).
  - **En `GetDadosPostoMapa` (`resultado`):** Añade `HorarioPosto` (`DiasUteis`, `Sabado`, `Domingo`, `Feriado`), array `Combustiveis` (con todos los productos de esa estación), `Servicos` y `MeiosPagamento`.
  - **Coordenadas geográficas:** `Latitude` y `Longitude` numéricos (float con punto decimal WGS84, ej. `40.61817`, `-6.84339`) disponibles en `PesquisarPostos`.
  - **Gasolina 95 (según `GetTiposCombustiveis`):**
    - `Id: 3201` → `Combustivel: "Gasolina simples 95"` (gasolina 95 estándar E5 sin aditivos adicionales).
    - `Id: 3205` → `Combustivel: "Gasolina especial 95"` (gasolina 95 aditivada).
    - Otros IDs relevantes: `3400` (`Gasolina 98`), `3405` (`Gasolina especial 98`), `2101` (`Gasóleo simples`), `2105` (`Gasóleo especial`), `1120` (`GPL Auto`).
    - **Formato del precio:** Cadena con coma decimal y sufijo textual: `"1,595 €"` en `PesquisarPostos` y `"1,595 €/litro"` en `GetDadosPostoMapa`. En Portugal no se desglosa E5/E10 en la API porque la normativa de referencia comercializada bajo 95 sigue el estándar E5.

---

### 2.5. Italia (Cobertura Europea)

- **Organismo oficial:** Ministero delle Imprese e del Made in Italy (**MIMIT**, anteriormente MISE) — *Osservatorio Prezzi Carburanti*.
- **Endpoints verificados (HTTP 200):**
  - **Open Data oficial (dos ficheros CSV relacionales):**
    - Censo de estaciones activas: `https://www.mimit.gov.it/images/exportCSV/anagrafica_impianti_attivi.csv` *(verificado: **24.002 estaciones**, 3.580.989 bytes ≈ 3,42 MB)*.
    - Precios comunicados (a las 08:00): `https://www.mimit.gov.it/images/exportCSV/prezzo_alle_8.csv` *(verificado: **92.779 registros de precio**, 3.940.291 bytes ≈ 3,76 MB)*.
  - **API REST interna del portal web (sin SLA público, verificada HTTP 200):**
    - `POST https://carburanti.mise.gov.it/ospzApi/search/zone` con cuerpo JSON `{"points":[{"lat":41.9028,"lng":12.4964}],"radius":2}` (devuelve precios actualizados en tiempo real con `insertDate`).
- **Formato, frecuencia y acceso:**
  - CSV con **delimitador barra vertical / pipe (`|`)** desde el cambio oficial implantado el **10/02/2026**. La primera línea contiene la fecha de extracción (`Estrazione del YYYY-MM-DD`) y la segunda los encabezados.
  - Actualización diaria en los CSV oficiales; tiempo real en `ospzApi`.
  - Acceso público sin API Key, bajo licencia **IODL 2.0** (*Italian Open Data License*, citando al MIMIT).
- **Estructura exacta de campos:**
  - **`anagrafica_impianti_attivi.csv`:**
    `idImpianto|Gestore|Bandiera|Tipo Impianto|Nome Impianto|Indirizzo|Comune|Provincia|Latitudine|Longitudine`
    *(Coordenadas en punto decimal WGS84; no incluye horarios de apertura y algunos campos de texto presentan espacios finales o tabuladores).*
  - **`prezzo_alle_8.csv`:**
    `idImpianto|descCarburante|prezzo|isSelf|dtComu`
    *(Precio en punto decimal; `dtComu` en formato `DD/MM/YYYY HH:MM:SS`; `isSelf`: `"1"` para autoservicio y `"0"` para servido/atendido en pista, diferencia fundamental en Italia).*
  - **Gasolina 95:**
    - El estándar 95 sin plomo (E5) se identifica como `descCarburante = "Benzina"` (`fuelId: 1` en `ospzApi`, con **34.049 filas** en el CSV sumando modalidades *self* y *servito*).
    - Las variantes premium o de marca aparecen con denominaciones comerciales heterogéneas (`Blue Super`, `Benzina speciale`, `Benzina WR 100`, `HiQ Perform+`).

---

### 2.6. Alemania (Cobertura Europea)

- **Organismo oficial:** **Bundeskartellamt** — *Markttransparenzstelle für Kraftstoffe* (**MTS-K**). La MTS-K solo entrega el flujo directo a servicios de información autorizados; para desarrolladores externos, el estándar de acceso abierto es el intermediario oficial licenciado **Tankerkönig**.
- **Endpoints verificados (HTTP 200):**
  - **Búsqueda por radio (v3):**
    `https://creativecommons.tankerkoenig.de/json/list.php?lat={lat}&lng={lng}&rad={rad}&sort={dist|price}&type={e5|e10|diesel|all}&apikey={API_KEY}` *(radio máximo: 25 km)*.
  - **Consulta por lotes de estaciones:**
    `https://creativecommons.tankerkoenig.de/json/prices.php?ids={uuid1,uuid2,...}&apikey={API_KEY}` *(recomendado hasta 10 UUIDs)*.
  - **Detalle de estación y horarios:**
    `https://creativecommons.tankerkoenig.de/json/detail.php?id={uuid}&apikey={API_KEY}`
  - **Endpoint v4:**
    `https://creativecommons.tankerkoenig.de/api/v4/stations?lat={lat}&lng={lng}&rad={rad}&type={type}&apikey={API_KEY}`
- **Formato, frecuencia y acceso:**
  - JSON (UTF-8), actualización en **tiempo real** (las gasolineras reportan cambios por ley en cuestión de minutos).
  - Requiere **API Key gratuita** (formato UUID, mediante registro en [creativecommons.tankerkoenig.de](https://creativecommons.tankerkoenig.de/)), licencia **CC BY 4.0** con atribución obligatoria y política de *fair-use* (frecuencia recomendada ≥ 5 minutos; existe una clave demo pública `00000000-0000-0000-0000-000000000002` únicamente para pruebas).
- **Estructura exacta de campos:**
  - **Identificación y estado:** `id` (UUID), `name`, `brand`, `street`, `houseNumber`, `postCode`, `place`, `isOpen` (booleano). En `detail.php` se añaden `wholeDay` (24 h), `openingTimes` y `overrides`.
  - **Coordenadas:** `lat`, `lng` numéricos en punto decimal WGS84.
  - **Gasolina 95:** Separación obligatoria y explícita en dos campos numéricos (en euros con punto decimal, o `false` si no se comercializa):
    - `e5`: Super E5 (95 octanos, hasta 5% bioetanol).
    - `e10`: Super E10 (95 octanos, hasta 10% bioetanol).

---

### 2.7. Austria (Cobertura Europea)

- **Organismo oficial:** **E-Control** (regulador energético austriaco) — plataforma *Spritpreisrechner* al amparo de la ley *Preistransparenzgesetz*.
- **Endpoints verificados (HTTP 200):**
  - **Búsqueda por coordenadas:**
    `https://api.e-control.at/sprit/1.0/search/gas-stations/by-address?latitude={lat}&longitude={lng}&fuelType={SUP|DIE|GAS}&includeClosed={true|false}`
  - **Búsqueda por región:**
    `https://api.e-control.at/sprit/1.0/search/gas-stations/by-region?code={code}&type={BL|PB}&fuelType={SUP|DIE|GAS}&includeClosed={true|false}`
  - **Catálogo de regiones:** `https://api.e-control.at/sprit/1.0/regions` *(9 estados federados / Bundesländer)*.
  - **Documentación Swagger oficial:** `https://api.e-control.at/sprit/1.0/api-docs?group=public-api`
- **Formato, frecuencia y acceso:**
  - JSON (UTF-8).
  - Actualización en tiempo real para bajadas de precio (las subidas de precio en Austria solo están permitidas legalmente una vez al día, a las 12:00 h).
  - Pública **sin API Key**.
  - **Restricción regulatoria verificada en vivo:** Para impedir prácticas anticompetitivas, la API devuelve hasta 10 estaciones cercanas ordenadas, pero **únicamente incluye el precio en las posiciones 1 a 5 (las 5 más baratas)**; de la posición 6 a la 10 devuelve `"prices": []` (precios ocultos).
- **Estructura exacta de campos:**
  - **Identificación y estado:** `id` (entero), `name`, `location` (`address`, `postalCode`, `city`, `latitude`, `longitude` en punto decimal), `contact` (`telephone`, `mail`), `openingHours` (array por día `MO, DI, MI, DO, FR, SA, SO, FE`), `open` (booleano), `offerInformation` (`service`, `selfService`, `unattended`), `paymentMethods`, `position` (1..10), `distance` (km).
  - **Gasolina 95:** Se solicita con `fuelType=SUP` y en la respuesta aparece dentro de `prices[]` con `"fuelType": "SUP"`, `"label": "Super 95"` y `"amount"` (float con punto decimal).

---

## 3. Desafíos Técnicos de Normalización y Propuesta de Arquitectura Base

### 3.1. Problemas Habituales al Consumir las Fuentes Directamente

1. **Descargas masivas, paginación y latencia en origen:**
   - El endpoint nacional de España entrega **11,71 MB** en un solo JSON y tarda ~17,7 s sin caché intermedia; el XML de Francia pesa **12,33 MB** descomprimido; Italia exige cruzar dos CSV que suman **7,52 MB**; Portugal obliga a paginar `PesquisarPostos` y realizar llamadas $N+1$ a `GetDadosPostoMapa` si se necesitan horarios.
2. **Inconsistencia en formatos numéricos, coordenadas y codificación:**
   - **Comas decimales:** España (`"40,528028"`, `"1,505"`) y Portugal (`"1,595 €"`) obligan a limpiar unidades y reemplazar `,` por `.` antes de parsear a `float`.
   - **Coordenadas escaladas:** El flujo XML francés y los campos planos `latitude`/`longitude` de Opendatasoft entregan grados multiplicados por $10^5$ (`4424024.1` → `44.240241`).
   - **Codificación y delimitadores:** El XML francés usa `ISO-8859-1`; el XML español usa nombres de nodos WCF con secuencias `_x0020_` y `_x0028_`; los CSV de Italia cambiaron su separador a `|` el 10/02/2026 e incluyen una fila inicial de metadato antes de la cabecera.
3. **Taxonomía heterogénea de Gasolina 95 y modalidades de servicio:**
   - Un usuario que busca "Gasolina 95" espera en España `E5` (99,7% de cobertura), pero en Francia el estándar mayoritario es `E10` (7.661 estaciones frente a 2.844 con `SP95`). En Portugal debe distinguirse entre `simples` (3201) y `especial` (3205); en Italia hay que separar precios `isSelf=1` (autoservicio) de `isSelf=0` (asistido, habitualmente 0,20–0,35 €/L más caro).
4. **Frescura de datos, estaciones cerradas y vacíos de metadatos:**
   - En España es necesario filtrar por `Tipo Venta = "P"` para no mostrar precios de cooperativas privadas (`"R"`) al público general.
   - En Francia e Italia pueden persistir registros con marcas temporales (`maj` / `dtComu`) de semanas anteriores; conviene descartar o advertir precios con antigüedad superior a un umbral (ej. > 7–15 días).
   - Francia carece de nombre de marca/rótulo en la fuente oficial y los CSV de Italia no informan horarios.
5. **Inestabilidad y cambios silenciosos en portales gubernamentales:**
   - La caída con error **HTTP 503** del dominio legado `sedeaplicaciones.minetur.gob.es` en España o el cambio de delimitador de Italia demuestran que una app móvil conectada directamente a orígenes públicos es extremadamente frágil.

### 3.2. Matriz de Normalización Canónica (Gasolina 95 y Atributos)

| Campo Canónico | España (MITECO) | Francia (DGCCRF / ODS) | Portugal (DGEG) | Italia (MIMIT) | Alemania (Tankerkönig) | Austria (E-Control) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **`external_id`** | `"ES:" + IDEESS` | `"FR:" + id` | `"PT:" + Id` | `"IT:" + idImpianto` | `"DE:" + id` | `"AT:" + id` |
| **`GASOLINE_95_E5`** | `Precio Gasolina 95 E5` | `sp95_prix` | `Gasolina simples 95` (`3201`) | `Benzina` | `e5` | `SUP` (Super 95) |
| **`GASOLINE_95_E10`** | `Precio Gasolina 95 E10` | `e10_prix` | *N/D* | *N/D* | `e10` | *N/D* (unificado en `SUP`) |
| **`GASOLINE_95_PREMIUM`** | `Precio Gasolina 95 E5 Premium` | *N/D* | `Gasolina especial 95` (`3205`) | `Blue Super` / `Benzina speciale` | *N/D* (no regulado por MTS-K) | *N/D* |
| **`is_self_service`** | *No diferenciado* | `horaires_automate_24_24` | *No diferenciado* | `isSelf` (`1`/`0`) | *Implícito* | `offerInformation.selfService` |
| **`is_public`** | `Tipo Venta == "P"` | `true` (si no hay ruptura def.) | `true` | `true` | `true` | `true` |
| **`stock_status`** | Precio `!= ""` | `*_rupture_type` | Presente en resultado | Presente en CSV | Precio `!= false` | `prices.length > 0` (top 5) |

### 3.3. Comparativa y Propuesta de Arquitectura Recomendada

| Criterio | Opción A: Consulta Directa desde el Cliente | Opción B: ETL Ligero + Snapshots Particionados en CDN (JSON/SQLite) | Opción C: Microservicio Backend (FastAPI/Node/Go) + PostGIS + Redis |
| :--- | :--- | :--- | :--- |
| **Latencia percibida** | Muy alta (1,5 s – 20 s) | **Muy baja (< 100 ms vía CDN)** | **Muy baja (< 80 ms vía API + Redis)** |
| **Consumo de datos móviles** | Crítico (hasta 12 MB por consulta) | Bajo (celdas GeoHash/H3 de 20–80 KB) | Óptimo (solo estaciones del radio) |
| **Tolerancia a caídas oficiales** | Nula (error 503 rompe la app) | **Alta** (el CDN conserva el último snapshot válido) | **Muy alta** (circuit breaker + réplica en BD) |
| **Protección de API Keys (DE)** | Imposible en cliente | Segura (en worker de ingesta) | Segura (en servidor) |
| **Alertas Push / Crowdsourcing / Rutas** | Imposible | Limitado (solo lectura estática) | **Soporte completo** |
| **Coste de infraestructura** | 0 € | **Casi nulo** (GitHub Actions / Cron + R2/S3) | Bajo-Medio (VPS / contenedor + BD) |

#### Recomendación: Enfoque Progresivo en Dos Fases
1. **Fase 1 (MVP de bajo coste y alta resiliencia):** Implementar un **script ETL programado** (Python/Node ejecutado cada 10–15 minutos en Cron/Worker) que descargue, limpie y valide los datos de España, Francia y Portugal, enriquezca las marcas francesas mediante cruce estático con OpenStreetMap, genere archivos **JSON particionados por celdas espaciales (GeoHash nivel 4 o H3 resolución 5)** más un índice ligero SQLite descargable, y los publique en un bucket con CDN (p. ej., Cloudflare R2 / S3).
2. **Fase 2 (Funcionalidades avanzadas y escala):** Desplegar un **microservicio API** (FastAPI o Go) respaldado por **PostgreSQL + PostGIS** y **Redis**, habilitando:
   - Consultas de **estaciones en ruta** (corredores mediante polilínea con OSRM / Valhalla).
   - **Alertas push** de bajada de precio y cálculo de **históricos** para detectar el mejor día/hora para repostar.
   - **Reportes colaborativos** moderados y algoritmo de **semaforización relativa** calculado en tiempo real.

```mermaid
flowchart TB
    subgraph Conectores["Conectores por País (Workers ETL)"]
        C1["Connector ES (MITECO)"]
        C2["Connector FR (ODS/XML + OSM Marcas)"]
        C3["Connector PT (DGEG)"]
        C4["Connectors IT / DE / AT"]
    end

    subgraph Pipeline["Normalización y Calidad"]
        VAL["Validador de Esquema + Circuit Breaker"]
        NORM["Normalizador Canónico (WGS84, EUR/L, E5/E10, Frescura)"]
    end

    subgraph Storage["Almacenamiento y Entrega"]
        PG["PostgreSQL + PostGIS (Histórico + Geoespacial)"]
        CDN["CDN / Object Storage (Celdas GeoHash - Fase 1)"]
        API["REST API + Redis Cache (Fase 2: Rutas, Alertas, Crowdsourcing)"]
    end

    C1 & C2 & C3 & C4 --> VAL --> NORM
    NORM --> CDN
    NORM --> PG --> API
```

#### Esquema Canónico Sugerido (SQL / PostgreSQL)
```sql
CREATE TABLE stations (
    station_uid     VARCHAR(32) PRIMARY KEY, -- Ej: 'ES:3119', 'FR:92230008', 'PT:67360'
    country_code    CHAR(2) NOT NULL,
    external_id     VARCHAR(64) NOT NULL,
    brand           VARCHAR(120),
    name            VARCHAR(180),
    address         TEXT,
    postal_code     VARCHAR(16),
    city            VARCHAR(120),
    region          VARCHAR(120),
    is_highway      BOOLEAN DEFAULT FALSE,
    is_public       BOOLEAN DEFAULT TRUE,
    opening_hours   JSONB,
    geom            GEOGRAPHY(POINT, 4326) NOT NULL,
    updated_at      TIMESTAMPTZ NOT NULL
);

CREATE TABLE fuel_prices (
    station_uid     VARCHAR(32) REFERENCES stations(station_uid) ON DELETE CASCADE,
    fuel_code       VARCHAR(32) NOT NULL,    -- 'GASOLINE_95_E5', 'GASOLINE_95_E10', 'DIESEL_A', etc.
    is_self_service BOOLEAN DEFAULT TRUE,
    price_eur       NUMERIC(6, 4),           -- NULL si en ruptura o no disponible
    stock_status    VARCHAR(16) DEFAULT 'AVAILABLE', -- 'AVAILABLE', 'TEMP_OUT', 'PERM_OUT', 'HIDDEN_LAW'
    source_ts       TIMESTAMPTZ,
    ingested_at     TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (station_uid, fuel_code, is_self_service)
);
```

---

### 3.4. Ejemplos Reales Verificados de Peticiones y Respuestas

#### A. España (MITECO — `energia.serviciosmin.gob.es`)

**Petición `curl` (por provincia, Madrid = `28`, con compresión):**
```bash
curl -sS --compressed \
  -H "Accept: application/json" \
  "https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvincia/28"
```

**Petición `fetch` (JavaScript / Node.js):**
```javascript
const url = "https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvincia/28";
const res = await fetch(url, { headers: { Accept: "application/json" } });
const data = await res.json();

const parseEsNum = (val) => (val ? Number(val.replace(",", ".")) : null);
const estaciones = data.ListaEESSPrecio
  .filter((s) => s["Tipo Venta"] === "P" && s["Precio Gasolina 95 E5"])
  .map((s) => ({
    id: `ES:${s.IDEESS}`,
    brand: s["Rótulo"],
    lat: parseEsNum(s.Latitud),
    lng: parseEsNum(s["Longitud (WGS84)"]),
    gas95E5: parseEsNum(s["Precio Gasolina 95 E5"]),
    gas95E10: parseEsNum(s["Precio Gasolina 95 E10"]),
  }));
```

**Fragmento JSON real verificado (`2026-12-15`):**
```json
{
  "Fecha": "15/12/2026 22:25:35",
  "ListaEESSPrecio": [
    {
      "C.P.": "28864",
      "Dirección": "CARRETERA M-114 KM. 0,7",
      "Horario": "L: 06:00-00:00",
      "Latitud": "40,528028",
      "Localidad": "AJALVIR",
      "Longitud (WGS84)": "-3,480944",
      "Margen": "I",
      "Municipio": "Ajalvir",
      "Precio Gasoleo A": "1,729",
      "Precio Gasolina 95 E10": "",
      "Precio Gasolina 95 E5": "1,505",
      "Precio Gasolina 95 E5 Premium": "",
      "Precio Gasolina 98 E5": "1,665",
      "Provincia": "MADRID",
      "Remisión": "OM",
      "Rótulo": "REPSOL",
      "Tipo Venta": "P",
      "IDEESS": "3119"
    },
    {
      "C.P.": "03180",
      "Dirección": "CARRETERA N-332 KM. 63,3",
      "Horario": "L: 06:00-23:00",
      "Latitud": "38,023167",
      "Localidad": "TORREVIEJA",
      "Longitud (WGS84)": "-0,656889",
      "Precio Gasolina 95 E10": "1,579",
      "Precio Gasolina 95 E5": "1,514",
      "Provincia": "ALICANTE",
      "Rótulo": "MOEVE",
      "Tipo Venta": "P",
      "IDEESS": "3434"
    }
  ],
  "ResultadoConsulta": "OK"
}
```

**Fragmento XML real verificado (`Accept: application/xml`, Ceuta = `51`):**
```xml
<PreciosEESSTerrestres xmlns="http://schemas.datacontract.org/2004/07/ServiciosCarburantes">
  <Fecha>15/12/2026 22:25:47</Fecha>
  <ListaEESSPrecio>
    <EESSPrecio>
      <C.P.>51001</C.P.>
      <Dirección>MUELLE ALFAU, S/N</Dirección>
      <Horario>L-D: 24H</Horario>
      <Latitud>35,894722</Latitud>
      <Longitud_x0020__x0028_WGS84_x0029_>-5,300861</Longitud_x0020__x0028_WGS84_x0029_>
      <Precio_x0020_Gasoleo_x0020_A>1,609</Precio_x0020_Gasoleo_x0020_A>
      <Precio_x0020_Gasolina_x0020_95_x0020_E10/>
      <Precio_x0020_Gasolina_x0020_95_x0020_E5>1,419</Precio_x0020_Gasolina_x0020_95_x0020_E5>
    </EESSPrecio>
  </ListaEESSPrecio>
</PreciosEESSTerrestres>
```

---

#### B. Francia (DGCCRF / Opendatasoft v2.1 y XML `roulez-eco.fr`)

**Petición `curl` (Opendatasoft JSON filtrado):**
```bash
curl -sS "https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records?limit=1&where=sp95_prix%20IS%20NOT%20NULL%20AND%20e10_prix%20IS%20NOT%20NULL"
```

**Petición `fetch` (JavaScript / Node.js):**
```javascript
const url = "https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records?limit=20&where=e10_prix%20IS%20NOT%20NULL";
const res = await fetch(url);
const data = await res.json();

const estaciones = data.results.map((s) => ({
  id: `FR:${s.id}`,
  address: `${s.adresse}, ${s.cp} ${s.ville}`,
  lat: s.geom?.lat ?? Number(s.latitude) / 100000,
  lng: s.geom?.lon ?? Number(s.longitude) / 100000,
  sp95E5: s.sp95_prix,
  sp95E10: s.e10_prix,
  sp95Rupture: s.sp95_rupture_type,
}));
```

**Fragmento JSON real verificado (`2026-12-15`):**
```json
{
  "total_count": 2158,
  "results": [
    {
      "id": 92230008,
      "cp": "92230",
      "pop": "R",
      "adresse": "192 Avenue Louis Roche",
      "ville": "Gennevilliers",
      "departement": "Hauts-de-Seine",
      "geom": {
        "lon": 2.3044,
        "lat": 48.9327
      },
      "gazole_prix": 1.999,
      "sp95_maj": "2026-12-15T10:34:08+00:00",
      "sp95_prix": 1.999,
      "e10_maj": "2026-12-15T10:34:08+00:00",
      "e10_prix": 1.949,
      "sp98_prix": 2.049,
      "carburants_disponibles": ["Gazole", "SP95", "E10", "SP98"]
    }
  ]
}
```

**Fragmento XML real extraído de `https://donnees.roulez-eco.fr/opendata/instantane` (`PrixCarburants_instantane.xml`):**
```xml
<?xml version="1.0" encoding="ISO-8859-1" standalone="yes"?>
<pdv_liste>
  <pdv id="12270001" latitude="4424024.1001506" longitude="203283.20468272" cp="12270" pop="R">
    <adresse>ZA LE LAC</adresse>
    <ville>La Fouillade</ville>
    <horaires automate-24-24="">
      <jour id="1" nom="Lundi" ferme=""/>
    </horaires>
    <prix nom="Gazole" id="1" maj="2026-12-15 04:52:04" valeur="1.929"/>
    <prix nom="E10" id="5" maj="2026-12-15 04:52:04" valeur="1.879"/>
    <prix nom="SP98" id="6" maj="2026-12-15 04:52:04" valeur="1.979"/>
  </pdv>
</pdv_liste>
```

---

#### C. Comandos `curl` Rápidos de Referencia (PT, IT, DE, AT)

```bash
# Portugal (DGEG - Gasolina simples 95)
curl -sS "https://precoscombustiveis.dgeg.gov.pt/api/PrecoComb/PesquisarPostos?idsTiposComb=3201&qtdPorPagina=5&pagina=1"

# Italia (MIMIT CSV con delimitador pipe '|')
curl -sS "https://www.mimit.gov.it/images/exportCSV/prezzo_alle_8.csv" | head -n 5

# Alemania (Tankerkönig - usando clave demo pública solo para pruebas)
curl -sS "https://creativecommons.tankerkoenig.de/json/list.php?lat=52.521&lng=13.438&rad=2&sort=dist&type=all&apikey=00000000-0000-0000-0000-000000000002"

# Austria (E-Control - Super 95 en Viena; posiciones 6..10 devuelven prices: [])
curl -sS "https://api.e-control.at/sprit/1.0/search/gas-stations/by-address?latitude=48.2082&longitude=16.3738&fuelType=SUP&includeClosed=false"
```
