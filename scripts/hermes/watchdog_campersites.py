#!/usr/bin/env python3
"""
watchdog_campersites.py — Optimizador Camper v2 (Hermes VPS)
Comprobaciones reales 24/7 sin dependencias externas (solo stdlib Python 3):
  - --mode watchdog   : Salud HTTP/latencia de CARTO, Valhalla, OSRM, Nominatim,
                        Open-Meteo, MITECO, version.json OTA y Supabase (opcional).
  - --mode geo-audit  : Auditoría SQL/REST (solo lectura) de la tabla locations.
  - --self-test       : Pruebas unitarias locales sin red.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

USER_AGENT = "CamperSitesPro-Watchdog/2.0 (https://camper.nexusaiholding.com; campersites-pro@nexusaiholding.com)"

REQUIRED_FILTER_COLUMNS = (
    "has_water",
    "has_electricity",
    "has_waste_dump",
    "price",
    "suitable_for_large_vehicles",
    "max_length",
    "rating",
)


def haversine_meters(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return 2.0 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))


def is_valid_europe_coord(lat: Any, lng: Any) -> bool:
    if not isinstance(lat, (int, float)) or not isinstance(lng, (int, float)):
        return False
    if not math.isfinite(lat) or not math.isfinite(lng):
        return False
    if not (25.0 <= lat <= 72.0 and -25.0 <= lng <= 45.0):
        return False
    # Descartar caja oceánica abierta del Golfo de Vizcaya
    if 44.0 < lat < 47.0 and -8.0 < lng < -2.5:
        return False
    return True


def audit_locations_dataset(rows: List[Dict[str, Any]], dup_threshold_m: float = 25.0) -> Dict[str, Any]:
    total = len(rows)
    invalid_coords: List[str] = []
    column_filled: Dict[str, int] = {col: 0 for col in REQUIRED_FILTER_COLUMNS}
    valid_points: List[Tuple[str, float, float]] = []

    for row in rows:
        row_id = str(row.get("id", "unknown"))
        lat = row.get("latitude")
        lng = row.get("longitude")
        if is_valid_europe_coord(lat, lng):
            valid_points.append((row_id, float(lat), float(lng)))
        else:
            invalid_coords.append(row_id)

        for col in REQUIRED_FILTER_COLUMNS:
            val = row.get(col)
            if val is not None and val != "":
                column_filled[col] += 1

    # Detección eficiente por celda de ~0.001° (~111m) para evitar O(n^2) en datasets grandes
    buckets: Dict[Tuple[int, int], List[Tuple[str, float, float]]] = {}
    duplicates: List[Tuple[str, str, float]] = []
    for row_id, lat, lng in valid_points:
        bi = int(math.floor(lat * 1000))
        bj = int(math.floor(lng * 1000))
        for di in (-1, 0, 1):
            for dj in (-1, 0, 1):
                for other_id, olat, olng in buckets.get((bi + di, bj + dj), []):
                    dist = haversine_meters(lat, lng, olat, olng)
                    if dist < dup_threshold_m:
                        duplicates.append((other_id, row_id, round(dist, 1)))
        buckets.setdefault((bi, bj), []).append((row_id, lat, lng))

    coverage = {
        col: round((count / total) * 100.0, 1) if total > 0 else 0.0
        for col, count in column_filled.items()
    }

    return {
        "total": total,
        "invalid_coords_count": len(invalid_coords),
        "invalid_coords_sample": invalid_coords[:10],
        "duplicates_count": len(duplicates),
        "duplicates_sample": duplicates[:10],
        "column_coverage_pct": coverage,
    }


def _http_check(
    name: str,
    url: str,
    method: str = "GET",
    payload: Optional[Dict[str, Any]] = None,
    headers: Optional[Dict[str, str]] = None,
    timeout: float = 10.0,
    read_bytes: int = 65536,
    validator: Optional[Any] = None,
) -> Dict[str, Any]:
    req_headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    if headers:
        req_headers.update(headers)
    data: Optional[bytes] = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        req_headers["Content-Type"] = "application/json"

    req = urllib.request.Request(url, data=data, headers=req_headers, method=method)
    t0 = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            body = resp.read(read_bytes)
            latency_ms = int((time.monotonic() - t0) * 1000)
            ok = 200 <= status < 300
            detail = f"HTTP {status}"
            if ok and validator is not None:
                v_ok, v_detail = validator(body)
                ok = v_ok
                detail = v_detail
            return {
                "name": name,
                "status": "OK" if ok else "WARN",
                "http_code": status,
                "latency_ms": latency_ms,
                "detail": detail,
            }
    except urllib.error.HTTPError as exc:
        latency_ms = int((time.monotonic() - t0) * 1000)
        return {
            "name": name,
            "status": "DOWN",
            "http_code": exc.code,
            "latency_ms": latency_ms,
            "detail": f"HTTPError {exc.code}: {exc.reason}",
        }
    except Exception as exc:  # pragma: no cover - red externa
        latency_ms = int((time.monotonic() - t0) * 1000)
        return {
            "name": name,
            "status": "DOWN",
            "http_code": 0,
            "latency_ms": latency_ms,
            "detail": f"{type(exc).__name__}: {exc}",
        }


def _validate_version_json(body: bytes) -> Tuple[bool, str]:
    parsed = json.loads(body.decode("utf-8"))
    version = parsed.get("version")
    vcode = parsed.get("versionCode")
    dl = parsed.get("downloadUrl", "")
    if version and isinstance(vcode, int) and dl.startswith("https://"):
        return True, f"v{version} (code {vcode})"
    return False, "version.json incompleto"


def _validate_apk_headers(
    content_type: str,
    content_length: Optional[int],
    content_encoding: str = "",
) -> Tuple[bool, str]:
    if content_encoding.strip() != "":
        return False, f"Content-Encoding inesperado: {content_encoding.strip()}"
    if "application/vnd.android.package-archive" not in content_type.lower():
        return False, f"Content-Type inesperado: {content_type or 'vacío'}"
    if not isinstance(content_length, int) or content_length < 10_000_000:
        return False, f"Content-Length inválido: {content_length}"
    size_mb = content_length / (1024.0 * 1024.0)
    return True, f"APK OK ({size_mb:.1f} MB, sin encoding)"


def _check_apk_direct_https(url: str, timeout: float = 10.0) -> Dict[str, Any]:
    req_headers = {"User-Agent": USER_AGENT, "Accept-Encoding": "identity"}
    req = urllib.request.Request(url, headers=req_headers, method="HEAD")
    t0 = time.monotonic()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            latency_ms = int((time.monotonic() - t0) * 1000)
            content_type = resp.headers.get("Content-Type", "")
            content_encoding = resp.headers.get("Content-Encoding", "")
            raw_len = resp.headers.get("Content-Length")
            content_length: Optional[int] = int(raw_len) if raw_len and raw_len.isdigit() else None
            if 200 <= status < 300:
                v_ok, v_detail = _validate_apk_headers(
                    content_type, content_length, content_encoding
                )
                return {
                    "name": "APK Direct HTTPS",
                    "status": "OK" if v_ok else "WARN",
                    "http_code": status,
                    "latency_ms": latency_ms,
                    "detail": v_detail,
                }
            return {
                "name": "APK Direct HTTPS",
                "status": "WARN",
                "http_code": status,
                "latency_ms": latency_ms,
                "detail": f"HTTP {status}",
            }
    except urllib.error.HTTPError as exc:
        latency_ms = int((time.monotonic() - t0) * 1000)
        return {
            "name": "APK Direct HTTPS",
            "status": "DOWN",
            "http_code": exc.code,
            "latency_ms": latency_ms,
            "detail": f"HTTPError {exc.code}: {exc.reason}",
        }
    except Exception as exc:  # pragma: no cover - red externa
        latency_ms = int((time.monotonic() - t0) * 1000)
        return {
            "name": "APK Direct HTTPS",
            "status": "DOWN",
            "http_code": 0,
            "latency_ms": latency_ms,
            "detail": f"{type(exc).__name__}: {exc}",
        }


def _validate_valhalla(body: bytes) -> Tuple[bool, str]:
    parsed = json.loads(body.decode("utf-8"))
    trip = parsed.get("trip", {})
    summary = trip.get("summary", {})
    length_km = summary.get("length")
    if isinstance(length_km, (int, float)) and length_km > 0:
        return True, f"AC 3.15x7.2m OK ({length_km:.1f} km)"
    return False, "Respuesta Valhalla sin trip.summary.length"


def _validate_osrm(body: bytes) -> Tuple[bool, str]:
    parsed = json.loads(body.decode("utf-8"))
    if parsed.get("code") == "Ok" and parsed.get("routes"):
        km = parsed["routes"][0].get("distance", 0) / 1000.0
        return True, f"Ruta OK ({km:.1f} km)"
    return False, f"OSRM code={parsed.get('code')}"


def _validate_open_meteo(body: bytes) -> Tuple[bool, str]:
    parsed = json.loads(body.decode("utf-8"))
    cur = parsed.get("current", {})
    if "temperature_2m" in cur:
        return True, f"{cur.get('temperature_2m')}°C, rachas {cur.get('wind_gusts_10m')} km/h"
    return False, "Sin bloque current"


def _validate_nominatim(body: bytes) -> Tuple[bool, str]:
    parsed = json.loads(body.decode("utf-8"))
    if isinstance(parsed, list) and len(parsed) > 0:
        return True, f"{len(parsed)} resultado(s)"
    return False, "Respuesta vacía"


def _validate_miteco(body: bytes) -> Tuple[bool, str]:
    if b"ListaEESSPrecio" in body:
        return True, "API oficial OK"
    return False, "Respuesta MITECO inesperada"


def run_watchdog() -> List[Dict[str, Any]]:
    results: List[Dict[str, Any]] = []

    results.append(
        _http_check(
            "CARTO Voyager GL",
            "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json",
            read_bytes=4096,
        )
    )

    valhalla_payload = {
        "locations": [
            {"lat": 40.4168, "lon": -3.7038},
            {"lat": 40.9429, "lon": -4.1088},
        ],
        "costing": "truck",
        "costing_options": {
            "truck": {
                "height": 3.15,
                "width": 2.30,
                "length": 7.20,
                "weight": 3.5,
            }
        },
        "units": "kilometers",
    }
    results.append(
        _http_check(
            "Valhalla Camper 3.15m",
            "https://valhalla1.openstreetmap.de/route",
            method="POST",
            payload=valhalla_payload,
            timeout=15.0,
            read_bytes=262144,
            validator=_validate_valhalla,
        )
    )

    results.append(
        _http_check(
            "OSRM Fallback",
            "https://router.project-osrm.org/route/v1/driving/-3.7038,40.4168;-3.8099,43.4623?overview=false",
            timeout=12.0,
            validator=_validate_osrm,
        )
    )

    results.append(
        _http_check(
            "Nominatim POIs",
            "https://nominatim.openstreetmap.org/search?format=json&q=Madrid&limit=1",
            timeout=10.0,
            validator=_validate_nominatim,
        )
    )

    results.append(
        _http_check(
            "Open-Meteo",
            "https://api.open-meteo.com/v1/forecast?latitude=40.4168&longitude=-3.7038&current=temperature_2m,wind_gusts_10m",
            timeout=10.0,
            validator=_validate_open_meteo,
        )
    )

    miteco_check = _http_check(
        "MITECO Carburantes",
        "https://energia.serviciosmin.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvincia/28",
        timeout=12.0,
        read_bytes=4096,
        validator=_validate_miteco,
    )
    if miteco_check["status"] == "DOWN":
        miteco_check = _http_check(
            "MITECO Carburantes",
            "https://sedeaplicaciones.minetur.gob.es/ServiciosRESTCarburantes/PreciosCarburantes/EstacionesTerrestres/FiltroProvincia/28",
            timeout=12.0,
            read_bytes=4096,
            validator=_validate_miteco,
        )
    results.append(miteco_check)

    apk_url = "https://nexusaiholding.com/downloads/CamperSites-Pro-v2.2.0.apk"

    def _validate_and_capture_version(body: bytes) -> Tuple[bool, str]:
        nonlocal apk_url
        ok, detail = _validate_version_json(body)
        if ok:
            try:
                parsed = json.loads(body.decode("utf-8"))
                dl = str(parsed.get("downloadUrl", "")).strip()
                if dl.startswith("https://"):
                    apk_url = dl
            except Exception:
                pass
        return ok, detail

    results.append(
        _http_check(
            "Landing & OTA version.json",
            "https://camper.nexusaiholding.com/version.json",
            timeout=10.0,
            read_bytes=16384,
            validator=_validate_and_capture_version,
        )
    )

    results.append(_check_apk_direct_https(apk_url, timeout=10.0))

    supa_url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    supa_key = (os.environ.get("SUPABASE_KEY") or os.environ.get("SUPABASE_ANON_KEY") or "").strip()
    if supa_url and supa_key:
        results.append(
            _http_check(
                "Supabase REST",
                f"{supa_url}/rest/v1/locations?select=id&limit=1",
                headers={"apikey": supa_key, "Authorization": f"Bearer {supa_key}"},
                timeout=10.0,
                read_bytes=4096,
            )
        )
    else:
        results.append(
            {
                "name": "Supabase REST",
                "status": "SKIPPED",
                "http_code": 0,
                "latency_ms": 0,
                "detail": "Faltan SUPABASE_URL / SUPABASE_KEY en el entorno",
            }
        )

    return results


def format_watchdog_report(results: List[Dict[str, Any]]) -> str:
    now_str = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    ok_count = sum(1 for r in results if r["status"] == "OK")
    down_count = sum(1 for r in results if r["status"] == "DOWN")
    warn_count = sum(1 for r in results if r["status"] == "WARN")
    header = (
        f"🚐 Optimizador Camper v2 — Watchdog ({now_str})\n"
        f"Estado: {ok_count} OK · {warn_count} WARN · {down_count} DOWN"
    )
    lines = [header, ""]
    icon_map = {"OK": "✅", "WARN": "⚠️", "DOWN": "❌", "SKIPPED": "⏭️"}
    for r in results:
        icon = icon_map.get(r["status"], "•")
        lines.append(f"{icon} {r['name']}: {r['detail']} ({r['latency_ms']} ms)")
    return "\n".join(lines)


def run_geo_audit() -> Tuple[int, str]:
    supa_url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    supa_key = (os.environ.get("SUPABASE_KEY") or os.environ.get("SUPABASE_ANON_KEY") or "").strip()
    if not supa_url or not supa_key:
        return 0, (
            "⏭️ Auditoría geoespacial omitida: configura SUPABASE_URL y SUPABASE_KEY "
            "(solo lectura) en ~/.hermes/profiles/OptimizadorCamper/.env"
        )

    url = f"{supa_url}/rest/v1/locations?select=*&limit=5000"
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "apikey": supa_key,
            "Authorization": f"Bearer {supa_key}",
            "Accept": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20.0) as resp:
            rows = json.loads(resp.read().decode("utf-8"))
    except Exception as exc:
        return 1, f"❌ Error leyendo locations de Supabase: {exc}"

    if not isinstance(rows, list):
        return 1, "❌ Respuesta inesperada de Supabase (no es lista)."

    report = audit_locations_dataset(rows)
    available_cols = set(rows[0].keys()) if rows and isinstance(rows[0], dict) else set()
    missing_filter_cols = [c for c in REQUIRED_FILTER_COLUMNS if available_cols and c not in available_cols]
    extra_real_cols = [c for c in ("category", "capacity", "verified", "country") if c in available_cols]
    lines = [
        f"🗺️ Optimizador Camper v2 — Auditoría Geoespacial (muestra {report['total']} registros)",
        f"• Coordenadas inválidas: {report['invalid_coords_count']}",
        f"• Duplicados <25 m: {report['duplicates_count']}",
        "• Cobertura de columnas de filtro:",
    ]
    for col, pct in report["column_coverage_pct"].items():
        if available_cols and col not in available_cols:
            lines.append(f"  - {col}: no presente en tabla")
        else:
            lines.append(f"  - {col}: {pct}%")
    if extra_real_cols and report["total"] > 0:
        lines.append("• Cobertura adicional (esquema actual):")
        for col in extra_real_cols:
            filled = sum(1 for r in rows if r.get(col) is not None and r.get(col) != "")
            lines.append(f"  - {col}: {round((filled / report['total']) * 100.0, 1)}%")
    if missing_filter_cols:
        lines.append(f"ℹ️ Columnas opcionales ausentes en locations: {', '.join(missing_filter_cols)}")
    return 0, "\n".join(lines)


def send_telegram_message(text: str) -> bool:
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat_id:
        return False
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = json.dumps({"chat_id": chat_id, "text": text[:3900]}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": USER_AGENT},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10.0) as resp:
            return 200 <= getattr(resp, "status", 200) < 300
    except Exception as exc:
        print(f"[WARN] No se pudo enviar notificación Telegram: {exc}", file=sys.stderr)
        return False


def run_self_test() -> int:
    # 1. Validación geográfica
    assert is_valid_europe_coord(40.4168, -3.7038) is True, "Madrid debe ser válido"
    assert is_valid_europe_coord(45.5, -5.0) is False, "Golfo de Vizcaya debe descartarse"
    assert is_valid_europe_coord(float("nan"), -3.7) is False, "NaN debe descartarse"
    assert is_valid_europe_coord(10.0, -3.7) is False, "Fuera de Europa debe descartarse"

    # 2. Haversine
    d_zero = haversine_meters(40.4168, -3.7038, 40.4168, -3.7038)
    assert d_zero < 0.1
    d_close = haversine_meters(40.4168, -3.7038, 40.4169, -3.7038)
    assert 5.0 < d_close < 20.0

    # 3. Auditoría de dataset sintético SOLO de prueba local
    sample = [
        {"id": "a", "latitude": 40.4168, "longitude": -3.7038, "has_water": True, "price": 0},
        {"id": "b", "latitude": 40.4169, "longitude": -3.7038, "has_water": False},
        {"id": "ocean", "latitude": 45.2, "longitude": -4.8},
    ]
    res = audit_locations_dataset(sample)
    assert res["total"] == 3
    assert res["invalid_coords_count"] == 1
    assert res["duplicates_count"] == 1
    assert res["column_coverage_pct"]["has_water"] == 66.7
    assert res["column_coverage_pct"]["price"] == 33.3

    # 4. Validador MITECO
    assert _validate_miteco(b'{"ResultadoConsulta":"OK","ListaEESSPrecio":[]}')[0] is True
    assert _validate_miteco(b"<html>503</html>")[0] is False

    # 4b. Validador cabeceras APK directo
    assert _validate_apk_headers("application/vnd.android.package-archive", 45666915, "")[0] is True
    assert _validate_apk_headers("application/octet-stream", 45666915, "")[0] is False
    assert _validate_apk_headers("application/vnd.android.package-archive", 1024, "")[0] is False
    assert _validate_apk_headers("application/vnd.android.package-archive", 45666915, "gzip")[0] is False
    assert _validate_apk_headers("application/vnd.android.package-archive", None, "")[0] is False

    # 5. Formato de informe watchdog
    fake_checks = [
        {"name": "CARTO", "status": "OK", "http_code": 200, "latency_ms": 120, "detail": "HTTP 200"},
        {"name": "Valhalla", "status": "DOWN", "http_code": 502, "latency_ms": 300, "detail": "HTTPError 502"},
    ]
    text = format_watchdog_report(fake_checks)
    assert "1 OK" in text and "1 DOWN" in text and "CARTO" in text and "Valhalla" in text

    print("SELF-TEST OK (watchdog_campersites.py)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Optimizador Camper v2 — Watchdog & Geo Audit")
    parser.add_argument("--mode", choices=("watchdog", "geo-audit"), default="watchdog")
    parser.add_argument("--dry-run", action="store_true", help="No enviar mensajes a Telegram")
    parser.add_argument("--always-notify", action="store_true", help="Notificar a Telegram aunque todo esté OK")
    parser.add_argument("--self-test", action="store_true", help="Ejecutar pruebas unitarias locales sin red")
    args = parser.parse_args()

    if args.self_test:
        return run_self_test()

    if args.mode == "watchdog":
        results = run_watchdog()
        report_text = format_watchdog_report(results)
        print(report_text)
        has_issues = any(r["status"] in ("DOWN", "WARN") for r in results)
        if not args.dry_run and (has_issues or args.always_notify):
            send_telegram_message(report_text)
        return 1 if any(r["status"] == "DOWN" for r in results) else 0

    code, audit_text = run_geo_audit()
    print(audit_text)
    if not args.dry_run and (code != 0 or args.always_notify):
        send_telegram_message(audit_text)
    return code


if __name__ == "__main__":
    sys.exit(main())
