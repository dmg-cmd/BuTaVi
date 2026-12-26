"""Script de ingesta y normalización de precios de carburantes (FR, ES, PT).

Descarga los datos oficiales en vivo de Francia (DGCCRF), España (MITECO) y
Portugal (DGEG), los normaliza al esquema canónico compacto del proyecto Nafta,
los particiona en celdas espaciales GeoHash (precisión 4, o H3 si se indica)
y genera `public/data/manifest.json` y `public/data/cells/*.json`.
"""

from __future__ import annotations

import argparse
import hashlib
import io
import json
import shutil
import sys
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests

# Rutas de salida por defecto respecto a la raíz del proyecto
ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_OUT_DIR = ROOT_DIR / "public" / "data"

USER_AGENT = "Nafta-ETL/0.2.0 (+https://github.com/nafta-app)"
REQUEST_TIMEOUT = 45

# Alfabeto estándar base32 de GeoHash
_GEOHASH_ALPHABET = "0123456789bcdefghjkmnpqrstuvwxyz"


def geohash_encode(lat: float, lng: float, precision: int = 4) -> str:
    """Codifica coordenadas WGS84 (lat, lng) en una cadena GeoHash."""
    lat_interval = [-90.0, 90.0]
    lng_interval = [-180.0, 180.0]
    geohash: list[str] = []
    is_even = True
    bit = 0
    ch = 0
    bits = (16, 8, 4, 2, 1)

    while len(geohash) < precision:
        if is_even:
            mid = (lng_interval[0] + lng_interval[1]) / 2.0
            if lng >= mid:
                ch |= bits[bit]
                lng_interval[0] = mid
            else:
                lng_interval[1] = mid
        else:
            mid = (lat_interval[0] + lat_interval[1]) / 2.0
            if lat >= mid:
                ch |= bits[bit]
                lat_interval[0] = mid
            else:
                lat_interval[1] = mid

        is_even = not is_even
        if bit < 4:
            bit += 1
        else:
            geohash.append(_GEOHASH_ALPHABET[ch])
            bit = 0
            ch = 0

    return "".join(geohash)


def parse_es_float(value: Any) -> float | None:
    """Convierte números españoles/portugueses con coma y sufijo a float."""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return float(value)
    text = str(value).strip()
    if not text:
        return None
    cleaned = (
        text.replace("€/litro", "")
        .replace("€", "")
        .replace(",", ".")
        .strip()
    )
    try:
        return float(cleaned)
    except ValueError:
        return None


def valid_coords(lat: float | None, lng: float | None) -> bool:
    """Valida coordenadas razonables para Europa Occidental e islas (ES/FR/PT)."""
    if lat is None or lng is None:
        return False
    return 27.0 <= lat <= 52.5 and -32.0 <= lng <= 10.5


def to_iso_utc_from_es(fecha_str: str) -> str:
    """Convierte DD/MM/YYYY HH:MM:SS a ISO-8601 aproximado en UTC/Z."""
    try:
        dt = datetime.strptime(fecha_str.strip(), "%d/%m/%Y %H:%M:%S")
        return dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    except ValueError:
        return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def to_iso_from_fr(maj_str: str) -> str:
    """Normaliza timestamp francés YYYY-MM-DD HH:MM:SS a ISO-8601."""
    text = (maj_str or "").strip()
    if not text:
        return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if "T" in text:
        return text
    return text.replace(" ", "T") + "Z"


def to_iso_from_pt(fecha_str: str) -> str:
    """Normaliza timestamp portugués YYYY-MM-DD HH:MM a ISO-8601."""
    text = (fecha_str or "").strip()
    if not text:
        return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    try:
        dt = datetime.strptime(text, "%Y-%m-%d %H:%M")
        return dt.strftime("%Y-%m-%dT%H:%M:00Z")
    except ValueError:
        return text.replace(" ", "T") + ":00Z"


def is_highway_address_es(address: str) -> bool:
    """Detecta heurísticamente estaciones situadas en autovías/autopistas de España."""
    upper = (address or "").upper()
    tokens = ("AUTOVIA", "AUTOVÍA", "AUTOPISTA", " A-", " AP-", "A-", "AP-")
    return any(tok in upper for tok in tokens)


# ---------------------------------------------------------------------------
# Conector Francia (DGCCRF ZIP/XML con fallback a Opendatasoft JSON)
# ---------------------------------------------------------------------------
FR_FUEL_XML_MAP = {
    "1": "DIESEL_A",
    "2": "GASOLINE_95_E5",
    "4": "LPG",
    "5": "GASOLINE_95_E10",
    "6": "GASOLINE_98_E5",
}


def summarize_fr_hours(pdv_elem: ET.Element) -> tuple[str | None, bool]:
    """Extrae resumen legible de horarios y bandera 24/24 desde el XML francés."""
    horaires = pdv_elem.find("horaires")
    if horaires is None:
        return None, False
    auto24 = horaires.attrib.get("automate-24-24", "") == "1"
    for jour in horaires.findall("jour"):
        if jour.attrib.get("ferme") != "1":
            slot = jour.find("horaire")
            if slot is not None:
                op = slot.attrib.get("ouverture", "").replace(".", ":")
                cl = slot.attrib.get("fermeture", "").replace(".", ":")
                if op and cl:
                    prefix = "24h / " if auto24 else ""
                    return f"{prefix}L-D: {op}-{cl}", auto24
    return ("24H (Autoservicio)" if auto24 else None), auto24


def fetch_france(session: requests.Session) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Descarga y normaliza todas las estaciones activas de Francia."""
    zip_url = "https://donnees.roulez-eco.fr/opendata/instantane"
    try:
        resp = session.get(zip_url, timeout=REQUEST_TIMEOUT)
        resp.raise_for_status()
        with zipfile.ZipFile(io.BytesIO(resp.content)) as zf:
            xml_name = zf.namelist()[0]
            xml_bytes = zf.read(xml_name)

        root = ET.fromstring(xml_bytes)
        stations: list[dict[str, Any]] = []
        latest_ts = ""

        for pdv in root.findall("pdv"):
            sid = pdv.attrib.get("id", "").strip()
            if not sid:
                continue
            lat_raw = parse_es_float(pdv.attrib.get("latitude"))
            lng_raw = parse_es_float(pdv.attrib.get("longitude"))
            if lat_raw is None or lng_raw is None:
                continue
            lat = round(lat_raw / 100000.0, 6)
            lng = round(lng_raw / 100000.0, 6)
            if not valid_coords(lat, lng):
                continue

            adresse = (pdv.findtext("adresse") or "").strip()
            ville = (pdv.findtext("ville") or "").strip()
            cp = pdv.attrib.get("cp", "").strip()
            pop = pdv.attrib.get("pop", "").strip()
            hours, auto24 = summarize_fr_hours(pdv)

            prices: dict[str, dict[str, Any]] = {}
            for p_elem in pdv.findall("prix"):
                fid = p_elem.attrib.get("id", "")
                fuel_code = FR_FUEL_XML_MAP.get(fid)
                if not fuel_code:
                    continue
                val = parse_es_float(p_elem.attrib.get("valeur"))
                if val is None or val <= 0:
                    continue
                ts = to_iso_from_fr(p_elem.attrib.get("maj", ""))
                if ts > latest_ts:
                    latest_ts = ts
                prices[fuel_code] = {
                    "p": round(val, 4),
                    "self": True,
                    "st": "AVAILABLE",
                    "ts": ts,
                }

            for r_elem in pdv.findall("rupture"):
                fid = r_elem.attrib.get("id", "")
                fuel_code = FR_FUEL_XML_MAP.get(fid)
                if not fuel_code or fuel_code in prices:
                    continue
                rtype = r_elem.attrib.get("type", "").lower()
                st = "PERM_OUT" if rtype == "definitive" else "TEMP_OUT"
                prices[fuel_code] = {
                    "p": None,
                    "self": True,
                    "st": st,
                    "ts": to_iso_from_fr(r_elem.attrib.get("debut", "")),
                }

            if not any(v.get("p") is not None for v in prices.values()):
                continue

            stations.append(
                {
                    "uid": f"FR:{sid}",
                    "cc": "FR",
                    "brand": None,
                    "name": f"Estación {ville or cp}".strip(),
                    "addr": f"{adresse}, {cp} {ville}".strip(" ,"),
                    "lat": lat,
                    "lng": lng,
                    "hw": pop == "A",
                    "pub": True,
                    "margin": None,
                    "hours": hours,
                    "auto24": auto24,
                    "prices": prices,
                }
            )

        meta = {
            "status": "OK",
            "last_ok": latest_ts or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
            "stations": len(stations),
            "stale": False,
        }
        return stations, meta
    except Exception as exc:
        print(f"[FR] Error con ZIP/XML ({exc}), intentando fallback Opendatasoft JSON...", file=sys.stderr)
        return fetch_france_ods_fallback(session)


def fetch_france_ods_fallback(session: requests.Session) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Fallback de Francia usando el export JSON de Opendatasoft."""
    url = "https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/exports/json"
    resp = session.get(url, timeout=60)
    resp.raise_for_status()
    rows = resp.json()
    stations: list[dict[str, Any]] = []
    field_map = [
        ("gazole_prix", "gazole_maj", "DIESEL_A"),
        ("sp95_prix", "sp95_maj", "GASOLINE_95_E5"),
        ("e10_prix", "e10_maj", "GASOLINE_95_E10"),
        ("sp98_prix", "sp98_maj", "GASOLINE_98_E5"),
        ("gplc_prix", "gplc_maj", "LPG"),
    ]
    for row in rows:
        geom = row.get("geom") or {}
        lat = geom.get("lat")
        lng = geom.get("lon")
        if not valid_coords(lat, lng):
            continue
        prices: dict[str, dict[str, Any]] = {}
        for pf, mf, fc in field_map:
            val = row.get(pf)
            if isinstance(val, (int, float)) and val > 0:
                prices[fc] = {
                    "p": round(float(val), 4),
                    "self": True,
                    "st": "AVAILABLE",
                    "ts": row.get(mf) or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                }
        if not prices:
            continue
        ville = (row.get("ville") or "").strip()
        cp = (row.get("cp") or "").strip()
        adresse = (row.get("adresse") or "").strip()
        stations.append(
            {
                "uid": f"FR:{row['id']}",
                "cc": "FR",
                "brand": None,
                "name": f"Estación {ville or cp}".strip(),
                "addr": f"{adresse}, {cp} {ville}".strip(" ,"),
                "lat": round(float(lat), 6),
                "lng": round(float(lng), 6),
                "hw": row.get("pop") == "A",
                "pub": True,
                "margin": None,
                "hours": "24H (Autoservicio)" if row.get("horaires_automate_24_24") == "Oui" else None,
                "auto24": row.get("horaires_automate_24_24") == "Oui",
                "prices": prices,
            }
        )
    return stations, {
        "status": "OK",
        "last_ok": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stations": len(stations),
        "stale": False,
    }


# ---------------------------------------------------------------------------
# Conector España (MITECO REST JSON)
# ---------------------------------------------------------------------------
ES_FUEL_MAP = {
    "Precio Gasolina 95 E5": "GASOLINE_95_E5",
    "Precio Gasolina 95 E10": "GASOLINE_95_E10",
    "Precio Gasolina 95 E5 Premium": "GASOLINE_95_PREMIUM",
    "Precio Gasolina 98 E5": "GASOLINE_98_E5",
    "Precio Gasoleo A": "DIESEL_A",
    "Precio Gasoleo Premium": "DIESEL_PREMIUM",
    "Precio Gases licuados del petróleo": "LPG",
}


def fetch_spain(session: requests.Session) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Descarga y normaliza las estaciones terrestres de España desde MITECO."""
    url = "https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/"
    resp = session.get(url, timeout=60, headers={"Accept": "application/json"})
    resp.raise_for_status()
    payload = resp.json()

    fecha_iso = to_iso_utc_from_es(payload.get("Fecha", ""))
    rows = payload.get("ListaEESSPrecio") or []
    stations: list[dict[str, Any]] = []

    for row in rows:
        ideess = str(row.get("IDEESS", "")).strip()
        if not ideess:
            continue
        lat = parse_es_float(row.get("Latitud"))
        lng = parse_es_float(row.get("Longitud (WGS84)"))
        if not valid_coords(lat, lng):
            continue

        prices: dict[str, dict[str, Any]] = {}
        for src_key, fuel_code in ES_FUEL_MAP.items():
            val = parse_es_float(row.get(src_key))
            if val is not None and val > 0:
                prices[fuel_code] = {
                    "p": round(val, 4),
                    "self": True,
                    "st": "AVAILABLE",
                    "ts": fecha_iso,
                }
        if not prices:
            continue

        rotulo = (row.get("Rótulo") or "").strip()
        direccion = (row.get("Dirección") or "").strip()
        cp = (row.get("C.P.") or "").strip()
        localidad = (row.get("Localidad") or row.get("Municipio") or "").strip()
        horario = (row.get("Horario") or "").strip()
        margen = (row.get("Margen") or "").strip()
        tipo_venta = (row.get("Tipo Venta") or "P").strip().upper()

        stations.append(
            {
                "uid": f"ES:{ideess}",
                "cc": "ES",
                "brand": rotulo or None,
                "name": f"{rotulo or 'Estación'} · {localidad}".strip(" ·"),
                "addr": f"{direccion}, {cp} {localidad}".strip(" ,"),
                "lat": round(float(lat), 6),
                "lng": round(float(lng), 6),
                "hw": is_highway_address_es(direccion),
                "pub": tipo_venta == "P",
                "margin": margen if margen in ("D", "I", "N") else None,
                "hours": horario or None,
                "auto24": "24H" in horario.upper(),
                "prices": prices,
            }
        )

    return stations, {
        "status": "OK",
        "last_ok": fecha_iso,
        "stations": len(stations),
        "stale": False,
    }


# ---------------------------------------------------------------------------
# Conector Portugal (DGEG JSON)
# ---------------------------------------------------------------------------
PT_FUEL_CODES = {
    3201: "GASOLINE_95_E5",
    3205: "GASOLINE_95_PREMIUM",
    3400: "GASOLINE_98_E5",
    2101: "DIESEL_A",
    2105: "DIESEL_PREMIUM",
    1120: "LPG",
}


def fetch_portugal(session: requests.Session) -> tuple[list[dict[str, Any]], dict[str, Any]]:
    """Descarga los combustibles principales de Portugal y los fusiona por estación."""
    by_id: dict[str, dict[str, Any]] = {}
    latest_ts = ""

    for type_id, fuel_code in PT_FUEL_CODES.items():
        url = (
            "https://precoscombustiveis.dgeg.gov.pt/api/PrecoComb/PesquisarPostos"
            f"?idsTiposComb={type_id}&idMarca=&idTipoPosto=&idDistrito=&idsMunicipios=&qtdPorPagina=5000&pagina=1"
        )
        resp = session.get(url, timeout=REQUEST_TIMEOUT)
        resp.raise_for_status()
        data = resp.json()
        rows = data.get("resultado") or []

        for row in rows:
            pid = row.get("Id")
            if pid is None:
                continue
            lat = row.get("Latitude")
            lng = row.get("Longitude")
            if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
                continue
            if not valid_coords(float(lat), float(lng)):
                continue

            price = parse_es_float(row.get("Preco"))
            if price is None or price <= 0:
                continue

            ts = to_iso_from_pt(row.get("DataAtualizacao", ""))
            if ts > latest_ts:
                latest_ts = ts

            uid = f"PT:{pid}"
            if uid not in by_id:
                morada = (row.get("Morada") or "").strip()
                cp = (row.get("CodPostal") or "").strip()
                loc = (row.get("Localidade") or row.get("Municipio") or "").strip()
                tipo_posto = (row.get("TipoPosto") or "").strip()
                marca = (row.get("Marca") or "").strip()
                nome = (row.get("Nome") or "").strip()
                by_id[uid] = {
                    "uid": uid,
                    "cc": "PT",
                    "brand": marca or None,
                    "name": nome or f"{marca} {loc}".strip(),
                    "addr": f"{morada}, {cp} {loc}".strip(" ,"),
                    "lat": round(float(lat), 6),
                    "lng": round(float(lng), 6),
                    "hw": "auto-estrada" in tipo_posto.lower(),
                    "pub": True,
                    "margin": None,
                    "hours": None,
                    "auto24": False,
                    "prices": {},
                }

            by_id[uid]["prices"][fuel_code] = {
                "p": round(price, 4),
                "self": True,
                "st": "AVAILABLE",
                "ts": ts,
            }

    stations = list(by_id.values())
    return stations, {
        "status": "OK",
        "last_ok": latest_ts or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "stations": len(stations),
        "stale": False,
    }


def write_partitioned_snapshot(
    stations: list[dict[str, Any]],
    sources_meta: dict[str, Any],
    out_dir: Path,
    grid: str = "geohash4",
) -> dict[str, Any]:
    """Particiona estaciones en celdas espaciales y escribe manifest.json."""
    cells_dir = out_dir / "cells"
    if cells_dir.exists():
        shutil.rmtree(cells_dir)
    cells_dir.mkdir(parents=True, exist_ok=True)

    use_h3 = False
    if grid == "h3":
        try:
            import h3  # type: ignore

            use_h3 = True
        except ImportError:
            print("[ETL] Paquete 'h3' no instalado; usando GeoHash precisión 4.", file=sys.stderr)

    buckets: dict[str, list[dict[str, Any]]] = {}
    for st in stations:
        if use_h3:
            cell_id = h3.latlng_to_cell(st["lat"], st["lng"], 5)
        else:
            cell_id = geohash_encode(st["lat"], st["lng"], precision=4)
        buckets.setdefault(cell_id, []).append(st)

    now_iso = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest_cells: dict[str, dict[str, Any]] = {}

    for cell_id, cell_stations in sorted(buckets.items()):
        cell_stations.sort(key=lambda s: s["uid"])
        payload = {
            "cell": cell_id,
            "generated_at": now_iso,
            "stations": cell_stations,
        }
        raw_bytes = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        digest = hashlib.sha256(raw_bytes).hexdigest()[:8]
        (cells_dir / f"{cell_id}.json").write_bytes(raw_bytes)
        manifest_cells[cell_id] = {
            "hash": digest,
            "count": len(cell_stations),
            "bytes": len(raw_bytes),
        }

    manifest = {
        "schema_version": "1.0",
        "grid_system": "h3_res5" if use_h3 else "geohash4",
        "grid_precision": 5 if use_h3 else 4,
        "generated_at": now_iso,
        "total_stations": len(stations),
        "total_cells": len(manifest_cells),
        "sources": sources_meta,
        "cells": manifest_cells,
    }
    (out_dir / "manifest.json").write_bytes(
        json.dumps(manifest, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    )
    return manifest


def main() -> int:
    parser = argparse.ArgumentParser(description="Sincroniza precios oficiales de FR, ES y PT a public/data/.")
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT_DIR, help="Directorio de salida (por defecto public/data)")
    parser.add_argument("--grid", choices=["geohash4", "h3"], default="geohash4", help="Sistema de grilla espacial")
    args = parser.parse_args()

    session = requests.Session()
    session.headers.update({"User-Agent": USER_AGENT})

    all_stations: list[dict[str, Any]] = []
    sources_meta: dict[str, Any] = {}

    for code, label, fn in (
        ("FR", "Francia (DGCCRF)", fetch_france),
        ("ES", "España (MITECO)", fetch_spain),
        ("PT", "Portugal (DGEG)", fetch_portugal),
    ):
        print(f"Descargando {label}...", flush=True)
        try:
            st_list, meta = fn(session)
            all_stations.extend(st_list)
            sources_meta[code] = meta
            print(f"  -> {code}: {len(st_list)} estaciones normalizadas ({meta['last_ok']})", flush=True)
        except Exception as exc:
            print(f"  -> ERROR en {code}: {exc}", file=sys.stderr)
            sources_meta[code] = {
                "status": "ERROR",
                "last_ok": None,
                "stations": 0,
                "stale": True,
                "error": str(exc),
            }

    if not all_stations:
        print("ERROR FATAL: No se obtuvo ninguna estación válida.", file=sys.stderr)
        return 1

    manifest = write_partitioned_snapshot(all_stations, sources_meta, args.out, grid=args.grid)
    print(
        f"\nSnapshot generado en {args.out}: "
        f"{manifest['total_stations']} estaciones en {manifest['total_cells']} celdas ({manifest['grid_system']})."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
