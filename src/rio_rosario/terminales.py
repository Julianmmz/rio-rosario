"""Terminales del Gran Rosario a partir de lo bajado de OpenStreetMap (`data/osm/`).

Reglas, verificadas contra buques reales el 14/12/2026: 17 de 20 amarrados caen en una
terminal y ninguno de 17 fondeados (ver CLAUDE.md):

1. Muelle = `man_made=pier|quay|jetty` o `seamark:type=berth|mooring`, de 60 m o más (los
   más cortos son amarres de lanchas). Se descartan los de clubes, guarderías y balnearios.
2. Casi ningún muelle tiene nombre, y los que tienen suelen ser genéricos ("Muelle 2"). El
   nombre de la terminal sale, en orden: del ajuste manual, de la planta o el puerto con
   nombre más cercano (a menos de 400 m), del nombre propio del muelle, o queda como
   "Muelle sin identificar".
3. Muelles con el mismo nombre (normalizado) se agrupan si están a menos de 1,5 km entre sí:
   la misma empresa puede tener terminales en distintas localidades.
4. Cada terminal lleva la ciudad o pueblo de OSM más cercano (no necesariamente la
   jurisdicción: Renova queda "en Oliveros").
5. `data/terminales_ajustes.json` permite corregir a mano: renombrar, excluir muelles o
   nombrar uno sin identificar. Solo con fuente verificable.

Un buque amarrado pertenece a una terminal si está a menos de `RADIO_AMARRE` metros de uno
de sus muelles.

Datos © colaboradores de OpenStreetMap, ODbL 1.0: `data/terminales.geojson` es una base
derivada y se publica bajo la misma licencia.
"""

from __future__ import annotations

import argparse
import json
import re
import unicodedata
from pathlib import Path
from typing import Any

from . import geo

LARGO_MINIMO = 60  # metros
DISTANCIA_NOMBRE = 400  # metros del muelle a la planta que le da nombre
DISTANCIA_GRUPO = 1_500  # metros entre muelles de una misma terminal
# Metros de un buque amarrado a su muelle. Con datos del 14/12/2026: los amarrados estaban a
# 11–176 m del muelle (el AIS va en el puente, no en el costado) y el fondeado más cercano a
# un muelle, a 540 m. 200 m separa bien los dos casos.
RADIO_AMARRE = 200
SIN_IDENTIFICAR = "Muelle sin identificar"
LUGARES = ("city", "town", "village")

NAUTICO = re.compile(
    r"club|n[aá]utic|guarder[ií]a|balneario|c[ií]rculo|remeros|yacht|velas|marina|camping",
    re.IGNORECASE,
)


def normalizar(nombre: str) -> str:
    """Clave para agrupar variantes del mismo nombre ("Cofco S.A" y "COFCO S.A.")."""
    sin_tildes = unicodedata.normalize("NFKD", nombre).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", sin_tildes.lower()).strip()


def slug(texto: str) -> str:
    return normalizar(texto).replace(" ", "-")


def _con_nombre(features: list[dict[str, Any]], roles: tuple[str, ...]) -> list[dict[str, Any]]:
    return [f for f in features if f["properties"]["rol"] in roles and f["properties"]["nombre"]]


def muelles_utiles(features: list[dict[str, Any]], excluir: set[str]) -> list[dict[str, Any]]:
    resultado = []
    for f in features:
        props = f["properties"]
        if props["rol"] != "muelle" or f["id"] in excluir or f["geometry"]["type"] == "Point":
            continue
        if geo.largo(f["geometry"]) < LARGO_MINIMO or NAUTICO.search(props["nombre"] or ""):
            continue
        resultado.append(f)
    return resultado


def nombrar(
    muelle: dict[str, Any], nombrados: list[dict[str, Any]], forzados: dict[str, str]
) -> str | None:
    """Nombre de la terminal del muelle; None si es de un club u otro uso náutico."""
    if muelle["id"] in forzados:
        return forzados[muelle["id"]]
    nombre = None
    if nombrados:
        distancia, cercano = min(
            ((geo.distancia_entre(muelle["geometry"], n["geometry"]), n) for n in nombrados),
            key=lambda x: x[0],
        )
        if distancia <= DISTANCIA_NOMBRE:
            nombre = cercano["properties"]["nombre"]
    nombre = nombre or muelle["properties"]["nombre"] or SIN_IDENTIFICAR
    return None if NAUTICO.search(nombre) else nombre


def agrupar(muelles: list[tuple[str, dict[str, Any]]]) -> list[list[tuple[str, dict[str, Any]]]]:
    """Grupos de muelles con la misma clave de nombre y conectados a menos de DISTANCIA_GRUPO."""
    grupos: list[list[tuple[str, dict[str, Any]]]] = []
    for nombre, muelle in muelles:
        clave = normalizar(nombre)
        unidos = [
            g
            for g in grupos
            if normalizar(g[0][0]) == clave
            and any(
                geo.distancia_entre(muelle["geometry"], m["geometry"]) <= DISTANCIA_GRUPO
                for _, m in g
            )
        ]
        nuevo = [(nombre, muelle)] + [x for g in unidos for x in g]
        grupos = [g for g in grupos if not any(g is u for u in unidos)] + [nuevo]
    return grupos


def armar_terminales(osm: dict[str, Any], ajustes: dict[str, Any] | None = None) -> dict[str, Any]:
    ajustes = ajustes or {}
    features = osm["features"]
    nombrados = _con_nombre(features, ("planta", "puerto"))
    # Solo ciudades y pueblos: los barrios ("Centro", "Esther") no ubican a nadie.
    localidades = [
        f
        for f in _con_nombre(features, ("localidad",))
        if f["properties"]["tags"].get("place") in LUGARES
    ]
    renombrar = {normalizar(k): v for k, v in ajustes.get("renombrar", {}).items()}

    nombrados_muelles = []
    for muelle in muelles_utiles(features, set(ajustes.get("excluir_muelles", []))):
        nombre = nombrar(muelle, nombrados, ajustes.get("nombrar_muelles", {}))
        if nombre:
            nombrados_muelles.append((renombrar.get(normalizar(nombre), nombre), muelle))

    terminales = []
    for grupo in agrupar(nombrados_muelles):
        nombres = sorted({n for n, _ in grupo}, key=lambda n: (len(n), n))
        lineas = [
            [list(p) for p in geo.vertices(m["geometry"])]
            for _, m in sorted(grupo, key=lambda x: x[1]["id"])
        ]
        geometria = {"type": "MultiLineString", "coordinates": lineas}
        lon, lat = geo.centro(geometria)
        localidad = (
            min(localidades, key=lambda loc: geo.distancia((lon, lat), loc["geometry"]))[
                "properties"
            ]["nombre"]
            if localidades
            else None
        )
        terminales.append(
            {
                "type": "Feature",
                "geometry": geometria,
                "properties": {
                    "nombre": nombres[0],
                    "localidad": localidad,
                    "muelles": sorted(m["id"] for _, m in grupo),
                    "largo_m": round(sum(geo.largo(m["geometry"]) for _, m in grupo)),
                    "centro": [round(lon, 5), round(lat, 5)],
                },
            }
        )

    # De norte a sur, como se recorre el río; el id es estable mientras no cambien los muelles.
    terminales.sort(key=lambda t: -t["properties"]["centro"][1])
    usados: dict[str, int] = {}
    for t in terminales:
        props = t["properties"]
        base = slug(f"{props['nombre']} {props['localidad'] or ''}")
        usados[base] = usados.get(base, 0) + 1
        t["id"] = base if usados[base] == 1 else f"{base}-{usados[base]}"
    return {
        "type": "FeatureCollection",
        "attribution": "© colaboradores de OpenStreetMap, ODbL 1.0",
        "features": terminales,
    }


def terminal_de(punto: geo.Punto, terminales: dict[str, Any]) -> str | None:
    """Id de la terminal a menos de RADIO_AMARRE metros del punto (la más cercana), o None."""
    mejor = None
    for t in terminales["features"]:
        d = geo.distancia(punto, t["geometry"])
        if d <= RADIO_AMARRE and (mejor is None or d < mejor[0]):
            mejor = (d, t["id"])
    return mejor[1] if mejor else None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--osm", type=Path, default=Path("data/osm/puertos_crudo.geojson"))
    parser.add_argument("--ajustes", type=Path, default=Path("data/terminales_ajustes.json"))
    parser.add_argument("--salida", type=Path, default=Path("data/terminales.geojson"))
    args = parser.parse_args()

    ajustes = json.loads(args.ajustes.read_text()) if args.ajustes.exists() else {}
    terminales = armar_terminales(json.loads(args.osm.read_text()), ajustes)
    args.salida.write_text(json.dumps(terminales, ensure_ascii=False, indent=1) + "\n")
    for t in terminales["features"]:
        p = t["properties"]
        print(
            f"{t['id']:55} {p['localidad'] or '':25} {len(p['muelles'])} muelles, {p['largo_m']} m"
        )


if __name__ == "__main__":
    main()
