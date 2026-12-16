"""Publica las escalas en `data/escalas/AAAA-MM.csv` (repo público), una fila por escala.

Son datos derivados (llegada, espera, atraque, salida, calado), que la licencia de AISHub
permite publicar con crédito. **Nunca coordenadas ni recorridos.**

Se recalculan los últimos DIAS días en cada corrida (las escalas abiertas cambian). Un mes
se reescribe solo si todos sus datos entran en esa ventana; los meses anteriores quedan
como se publicaron (una escala de más de un mes que sigue abierta queda con su último
estado publicado: es muy raro). El mes es el de la llegada, en hora argentina; los momentos
van en UTC.

`indice.json` dice qué meses hay (para que la página sepa qué pedir), desde cuándo hay
datos y la última captura.

Lo corre el workflow de buques después de cada observación. Solo biblioteca estándar.

Uso: PYTHONPATH=src python -m rio_rosario.publicar_escalas --carpeta privado --salida data/escalas
"""

from __future__ import annotations

import argparse
import csv
import io
import json
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from .almacen_buques import ARGENTINA, iso_utc
from .escalas import (
    Escala,
    armar_escalas,
    es_de_carga,
    es_fluvial,
    leer_capturas,
    leer_eventos,
    leer_registro,
)

DIAS = 62  # así el mes anterior siempre entra entero
COLUMNAS = [
    "mmsi",
    "imo",
    "nombre",
    "bandera",
    "tipo_ais",
    "eslora",
    "fluvial",
    "llegada",
    "llegada_vista",
    "salida",
    "salida_confirmada",
    "tipo",
    "terminales",
    "espera_h",
    "muelle_h",
    "calado_llegada",
    "calado_salida",
    "destino",
]


def _horas(d: timedelta | None) -> str:
    return "" if d is None else f"{d.total_seconds() / 3600:.1f}"


def _calado(c: float | None) -> str:
    return "" if c is None else f"{c:g}"


def _si(valor: bool) -> str:
    return "si" if valor else "no"


def mes_de(momento: datetime) -> str:
    return f"{momento.astimezone(ARGENTINA):%Y-%m}"


def fila(e: Escala, registro: dict[str, str] | None) -> dict[str, str]:
    r = registro or {}
    carga = e.tipo == "carga"
    return {
        "mmsi": e.mmsi,
        "imo": r.get("imo") or "",
        "nombre": r.get("name") or "",
        "bandera": r.get("flag") or "",
        "tipo_ais": r.get("type") or "",
        "eslora": r.get("length") or "",
        "fluvial": _si(es_fluvial(r)),
        "llegada": iso_utc(e.llegada),
        "llegada_vista": _si(e.llegada_vista),
        "salida": iso_utc(e.salida) if e.salida else "",
        "salida_confirmada": _si(e.salida_confirmada),
        "tipo": e.tipo,
        "terminales": "|".join(e.terminales),
        "espera_h": _horas(e.espera) if carga else "",
        "muelle_h": _horas(e.en_muelle) if carga else "",
        "calado_llegada": _calado(e.calado_llegada),
        "calado_salida": _calado(e.calado_salida),
        "destino": e.destino,
    }


def por_mes(
    escalas: list[Escala], registro: dict[str, dict[str, str]], meses: set[str]
) -> dict[str, str]:
    """Texto CSV de cada mes de `meses` que tenga escalas."""
    filas: dict[str, list[dict[str, str]]] = {}
    for e in escalas:
        mes = mes_de(e.llegada)
        if mes in meses:
            filas.setdefault(mes, []).append(fila(e, registro.get(e.mmsi)))
    textos = {}
    for mes, lista in filas.items():
        salida = io.StringIO()
        w = csv.DictWriter(salida, fieldnames=COLUMNAS, lineterminator="\n")
        w.writeheader()
        w.writerows(lista)
        textos[mes] = salida.getvalue()
    return textos


def meses_completos(ventana: datetime, primera: datetime, ultima: datetime) -> set[str]:
    """Meses cuyos datos entran todos en la ventana que empieza en `ventana`.

    Si la ventana arranca con el primer dato que hay, todos. Si no, los meses que empiezan
    después de la ventana: los anteriores quedarían con escalas a medias.
    """
    meses = set()
    mes = ventana.astimezone(ARGENTINA).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    while mes <= ultima.astimezone(ARGENTINA):
        if ventana <= primera or mes > ventana:
            meses.add(f"{mes:%Y-%m}")
        mes = (mes + timedelta(days=32)).replace(day=1)
    return meses


def indice(salida: Path, primera: datetime, ultima: datetime) -> dict[str, Any]:
    """Meses publicados (los CSV que hay en `salida`) y el rango de los datos."""
    return {
        "meses": sorted(a.stem for a in salida.glob("????-??.csv")),
        "datos_desde": iso_utc(primera),
        "actualizado": iso_utc(ultima),
    }


def calcular(carpeta: Path, terminales: dict[str, Any], dias: int = DIAS) -> dict[str, str]:
    todas = leer_capturas(carpeta)
    if not todas:
        return {}
    fin = todas[-1]
    desde = f"{(fin - timedelta(days=dias)).astimezone(ARGENTINA):%Y-%m-%d}"
    capturas = [c for c in todas if f"{c.astimezone(ARGENTINA):%Y-%m-%d}" >= desde]
    registro = leer_registro(carpeta)
    eventos = (e for e in leer_eventos(carpeta, desde) if es_de_carga(registro.get(e.mmsi)))
    escalas = armar_escalas(eventos, terminales, capturas[0], fin)
    return por_mes(escalas, registro, meses_completos(capturas[0], todas[0], fin))


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--carpeta", type=Path, required=True, help="checkout de rio-rosario-datos")
    parser.add_argument("--terminales", type=Path, default=Path("data/terminales.geojson"))
    parser.add_argument("--salida", type=Path, default=Path("data/escalas"))
    args = parser.parse_args()

    terminales = json.loads(args.terminales.read_text(encoding="utf-8"))
    capturas = leer_capturas(args.carpeta)
    if not capturas:
        raise SystemExit("no hay capturas")
    textos = calcular(args.carpeta, terminales)
    args.salida.mkdir(parents=True, exist_ok=True)
    for mes, texto in sorted(textos.items()):
        (args.salida / f"{mes}.csv").write_text(texto, encoding="utf-8")
        print(f"{mes}: {texto.count(chr(10)) - 1} escalas")
    datos = indice(args.salida, capturas[0], capturas[-1])
    texto = json.dumps(datos, ensure_ascii=False, indent=1) + "\n"
    (args.salida / "indice.json").write_text(texto, encoding="utf-8")


if __name__ == "__main__":
    main()
