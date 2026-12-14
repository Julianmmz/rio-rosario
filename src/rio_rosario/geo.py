"""Geometría plana para distancias cortas cerca de Rosario (solo biblioteca estándar).

A esta escala (unos km) alcanza con pasar grados a metros con factores fijos: el error es
menor al 0,5 %, muy por debajo del tamaño de un buque.
"""

from __future__ import annotations

import math
from typing import Any

# Metros por grado a la latitud de Rosario (~33° S). Los mismos valores que Mi Bici.
M_LAT = 110_900
M_LON = 93_400

Punto = tuple[float, float]  # (lon, lat), como en GeoJSON


def segmentos(geometria: dict[str, Any]) -> list[tuple[Punto, Punto]]:
    tipo, c = geometria["type"], geometria["coordinates"]
    if tipo == "Point":
        return [(tuple(c), tuple(c))]
    if tipo == "LineString":
        lineas = [c]
    elif tipo in ("Polygon", "MultiLineString"):
        lineas = c
    elif tipo == "MultiPolygon":
        lineas = [anillo for poligono in c for anillo in poligono]
    else:
        raise ValueError(f"geometría no soportada: {tipo}")
    return [
        (tuple(a), tuple(b)) for linea in lineas for a, b in zip(linea, linea[1:], strict=False)
    ]


def vertices(geometria: dict[str, Any]) -> list[Punto]:
    segs = segmentos(geometria)
    return [a for a, _ in segs] + [segs[-1][1]] if segs else []


def _distancia_a_segmento(p: Punto, a: Punto, b: Punto) -> float:
    px, py = p[0] * M_LON, p[1] * M_LAT
    ax, ay = a[0] * M_LON, a[1] * M_LAT
    dx, dy = (b[0] - a[0]) * M_LON, (b[1] - a[1]) * M_LAT
    largo2 = dx * dx + dy * dy
    t = 0.0 if largo2 == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / largo2))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def distancia(p: Punto, geometria: dict[str, Any]) -> float:
    """Distancia en metros de un punto a una geometría (al borde, si es un polígono)."""
    return min(_distancia_a_segmento(p, a, b) for a, b in segmentos(geometria))


def distancia_entre(g1: dict[str, Any], g2: dict[str, Any]) -> float:
    """Distancia aproximada entre geometrías: de los vértices de cada una a la otra."""
    return min(
        min(distancia(p, g2) for p in vertices(g1)),
        min(distancia(p, g1) for p in vertices(g2)),
    )


def largo(geometria: dict[str, Any]) -> float:
    return sum(
        math.hypot((b[0] - a[0]) * M_LON, (b[1] - a[1]) * M_LAT) for a, b in segmentos(geometria)
    )


def centro(geometria: dict[str, Any]) -> Punto:
    pts = vertices(geometria)
    return (sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
