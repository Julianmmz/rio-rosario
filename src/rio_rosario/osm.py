"""Muelles, puertos, plantas y zonas de fondeo del Gran Rosario desde OpenStreetMap (Overpass).

Overpass falla desde el entorno de Claude y anda desde GitHub Actions (como en Mi Bici):
por eso esto corre en el workflow manual `osm.yml`, que guarda el resultado crudo en
`data/osm/`. Datos © colaboradores de OpenStreetMap, licencia ODbL.
"""

from __future__ import annotations

import argparse
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

from .buques import ZONA
from .red import USER_AGENT

# El servidor principal se satura seguido (502/504): se reintenta y se prueba un espejo.
SERVIDORES_OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]

MUELLES = "pier|quay|jetty"
SEAMARKS = "berth|harbour|mooring|anchorage|anchor_berth"


def consulta(zona: tuple[float, float, float, float] = ZONA) -> str:
    """Consulta Overpass QL. Overpass usa (sur, oeste, norte, este), igual que ZONA."""
    bbox = ",".join(f"{v:g}" for v in zona)
    return f"""[out:json][timeout:180][bbox:{bbox}];
(
  way["man_made"~"^({MUELLES})$"];
  node["seamark:type"~"^({SEAMARKS})$"];
  way["seamark:type"~"^({SEAMARKS})$"];
  relation["seamark:type"~"^({SEAMARKS})$"];
  way["landuse"="port"];
  way["industrial"="port"];
  relation["landuse"="port"];
  way["landuse"="industrial"]["name"];
  relation["landuse"="industrial"]["name"];
  way["man_made"="works"]["name"];
  node["place"~"^(city|town|village|suburb)$"]["name"];
);
out geom tags;"""


def rol(tags: dict[str, str]) -> str:
    """Para qué sirve el elemento en el proyecto."""
    if "place" in tags:
        return "localidad"  # para ubicar cada terminal (p. ej. Cofco Timbúes vs. Cofco PGSM)
    seamark = tags.get("seamark:type", "")
    if seamark in ("anchorage", "anchor_berth"):
        return "fondeo"
    if tags.get("man_made") in MUELLES.split("|") or seamark in ("berth", "mooring"):
        return "muelle"
    if tags.get("landuse") == "port" or tags.get("industrial") == "port" or seamark == "harbour":
        return "puerto"
    return "planta"  # planta industrial con nombre: sirve para nombrar los muelles vecinos


def _anillo(puntos: list[dict[str, float]]) -> list[list[float]]:
    return [[p["lon"], p["lat"]] for p in puntos if p]


def _geometria(elemento: dict[str, Any]) -> dict[str, Any] | None:
    tipo = elemento["type"]
    if tipo == "node":
        return {"type": "Point", "coordinates": [elemento["lon"], elemento["lat"]]}
    if tipo == "way":
        coords = _anillo(elemento.get("geometry", []))
        if len(coords) < 2:
            return None
        cerrado = len(coords) >= 4 and coords[0] == coords[-1]
        es_area = cerrado and elemento.get("tags", {}).get("man_made") not in ("pier", "quay")
        if es_area:
            return {"type": "Polygon", "coordinates": [coords]}
        return {"type": "LineString", "coordinates": coords}
    if tipo == "relation":
        lineas = [
            _anillo(m["geometry"])
            for m in elemento.get("members", [])
            if m.get("type") == "way"
            and m.get("role", "outer") in ("outer", "")
            and m.get("geometry")
        ]
        lineas = [linea for linea in lineas if len(linea) >= 2]
        return {"type": "MultiLineString", "coordinates": lineas} if lineas else None
    return None


def a_geojson(respuesta: dict[str, Any]) -> dict[str, Any]:
    """Convierte la respuesta de Overpass en GeoJSON, con el rol y las etiquetas útiles."""
    features = []
    for elemento in respuesta.get("elements", []):
        geometria = _geometria(elemento)
        if geometria is None:
            continue
        tags = elemento.get("tags", {})
        features.append(
            {
                "type": "Feature",
                "id": f"{elemento['type']}/{elemento['id']}",
                "geometry": geometria,
                "properties": {"rol": rol(tags), "nombre": tags.get("name"), "tags": tags},
            }
        )
    features.sort(key=lambda f: (f["properties"]["rol"], f["id"]))
    return {
        "type": "FeatureCollection",
        "attribution": "© colaboradores de OpenStreetMap, ODbL 1.0",
        "features": features,
    }


def bajar(zona: tuple[float, float, float, float] = ZONA, vueltas: int = 3) -> dict[str, Any]:
    cuerpo = urllib.parse.urlencode({"data": consulta(zona)}).encode()
    errores = []
    for vuelta in range(vueltas):
        for url in SERVIDORES_OVERPASS:
            pedido = urllib.request.Request(url, data=cuerpo, headers={"User-Agent": USER_AGENT})
            try:
                with urllib.request.urlopen(pedido, timeout=240) as respuesta:
                    return json.load(respuesta)
            except (urllib.error.URLError, TimeoutError) as exc:
                errores.append(f"{url}: {exc}")
                print(f"Falló {url} ({exc}); sigo probando")
        time.sleep(30 * (vuelta + 1))
    raise RuntimeError("Overpass no respondió:\n" + "\n".join(errores))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--salida", type=Path, default=Path("data/osm/puertos_crudo.geojson"))
    args = parser.parse_args()
    geojson = a_geojson(bajar())
    args.salida.parent.mkdir(parents=True, exist_ok=True)
    args.salida.write_text(json.dumps(geojson, ensure_ascii=False, indent=1) + "\n")
    roles: dict[str, int] = {}
    for f in geojson["features"]:
        roles[f["properties"]["rol"]] = roles.get(f["properties"]["rol"], 0) + 1
    print(f"{len(geojson['features'])} elementos: {roles}")


if __name__ == "__main__":
    main()
