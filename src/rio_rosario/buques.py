"""Buques: pedido a Open Waters AIS y normalización de la respuesta.

Fuente: `GET https://ais.openwaters.io/v1/vessels?bbox=...&max_age=...` (GeoJSON, sin clave).
Cada registro trae `source`, necesario para respetar la licencia de cada red (ver CLAUDE.md).
"""

from __future__ import annotations

from typing import Any
from urllib.parse import urlencode

URL_BUQUES = "https://ais.openwaters.io/v1/vessels"

# Gran Rosario sobre el Paraná, de Timbúes (norte) a Villa Constitución (sur).
# Orden de Open Waters: (lat mín, lon mín, lat máx, lon máx).
ZONA = (-33.35, -60.90, -32.55, -60.20)

# Un buque que no reporta en este lapso se considera fuera de la zona. Los fondeados
# reportan cada pocos minutos, así que 30 min evita que "parpadeen".
MAX_EDAD = "30m"

# Datos del buque que casi no cambian: van a un registro aparte.
CAMPOS_FIJOS = ["mmsi", "imo", "name", "callsign", "flag", "type", "length", "beam"]

# Datos de cada observación.
CAMPOS_MOVILES = [
    "lat",
    "lon",
    "sog",
    "cog",
    "heading",
    "nav_status",
    "draught",
    "destination",
    "eta",
    "seen",
    "source",
]


def url_buques(zona: tuple[float, float, float, float] = ZONA, max_edad: str = MAX_EDAD) -> str:
    bbox = ",".join(f"{v:g}" for v in zona)
    return f"{URL_BUQUES}?{urlencode({'bbox': bbox, 'max_age': max_edad}, safe=',')}"


def _texto(valor: Any) -> Any:
    """AIS rellena los textos con espacios o '@'; los limpiamos y dejamos None si quedan vacíos."""
    if isinstance(valor, str):
        valor = valor.replace("@", " ").strip()
        return valor or None
    return valor


def parsear_buques(geojson: dict[str, Any]) -> list[dict[str, Any]]:
    """Convierte la respuesta en una lista de buques con campos planos.

    Descarta lo que no es un buque (boyas, estaciones base) y registros sin MMSI o sin posición.
    """
    buques = []
    for feature in geojson.get("features", []):
        props = feature.get("properties") or {}
        coords = (feature.get("geometry") or {}).get("coordinates") or []
        if props.get("kind", "vessel") != "vessel" or not props.get("mmsi") or len(coords) < 2:
            continue
        buque = {campo: _texto(props.get(campo)) for campo in CAMPOS_FIJOS + CAMPOS_MOVILES}
        # 5 decimales son ~1 m: de sobra para un buque y ahorra espacio.
        buque["lon"], buque["lat"] = round(coords[0], 5), round(coords[1], 5)
        buques.append(buque)
    return sorted(buques, key=lambda b: b["mmsi"])


def categoria_buque(tipo: int | None) -> str:
    """Traduce el código de tipo AIS (ITU-R M.1371) a una categoría legible."""
    if not tipo:
        return "sin dato"
    if 70 <= tipo <= 79:
        return "carga"
    if 80 <= tipo <= 89:
        return "tanquero"
    if 60 <= tipo <= 69:
        return "pasajeros"
    if tipo in (31, 32, 52):
        return "remolcador / empujador"
    if tipo == 50:
        return "práctico"
    if tipo == 30:
        return "pesquero"
    if tipo in (36, 37):
        return "recreativo"
    return "otro"


# Estado de navegación AIS (los más comunes en la zona).
ESTADOS_NAVEGACION = {
    0: "navegando a motor",
    1: "fondeado",
    3: "maniobra restringida",
    5: "amarrado",
    8: "navegando a vela",
    15: "sin dato",
}
