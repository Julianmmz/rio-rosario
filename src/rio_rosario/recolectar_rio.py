"""Actualiza las alturas del río en Rosario y el último pronóstico del INA.

La primera vez baja el historial completo (diario desde 1900, horario desde 2023);
después, solo los últimos días.

Uso: PYTHONPATH=src python -m rio_rosario.recolectar_rio [--carpeta data/rio]
"""

from __future__ import annotations

import argparse
import json
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

from . import ina
from .almacen_rio import fusionar, guardar_serie, leer_serie
from .red import get_json

ARGENTINA = timezone(timedelta(hours=-3), "ART")
DIAS_A_REVISAR = 30  # el INA puede cargar o corregir datos con atraso


def actualizar_serie(
    ruta: Path, columna: str, estacion: int, inicio: date, dias_tramo: int, hoy: date
) -> int:
    existentes = leer_serie(ruta)
    desde = hoy - timedelta(days=DIAS_A_REVISAR) if existentes else inicio
    nuevos: dict[str, float] = {}
    for a, b in ina.tramos(desde, hoy + timedelta(days=1), dias_tramo):
        nuevos |= ina.parsear_alturas(get_json(ina.url_datos(estacion, a, b), timeout=120))
    if columna == "fecha":
        nuevos = {k[:10]: v for k, v in nuevos.items()}
    serie, cambios = fusionar(existentes, nuevos)
    if cambios:
        guardar_serie(ruta, columna, serie)
    return cambios


def actualizar_pronostico(ruta: Path, hoy: date) -> bool:
    corrida = ina.ultima_corrida(get_json(ina.url_corridas()))
    if corrida is None:
        return False
    url = ina.url_pronostico(
        corrida["seriesid"], corrida["corid"], hoy - timedelta(days=10), hoy + timedelta(days=60)
    )
    nuevo = json.dumps(ina.parsear_pronostico(corrida, get_json(url)), ensure_ascii=False, indent=1)
    if ruta.exists() and ruta.read_text() == nuevo + "\n":
        return False
    ruta.write_text(nuevo + "\n")
    return True


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--carpeta", type=Path, default=Path("data/rio"))
    args = parser.parse_args()
    args.carpeta.mkdir(parents=True, exist_ok=True)
    hoy = datetime.now(ARGENTINA).date()

    diaria = actualizar_serie(
        args.carpeta / "rosario_diaria.csv",
        "fecha",
        ina.ESTACION_DIARIA,
        ina.INICIO_DIARIA,
        ina.DIAS_POR_TRAMO_DIARIA,
        hoy,
    )
    horaria = actualizar_serie(
        args.carpeta / "rosario_horaria.csv",
        "momento",
        ina.ESTACION_HORARIA,
        ina.INICIO_HORARIA,
        ina.DIAS_POR_TRAMO_HORARIA,
        hoy,
    )
    pronostico = actualizar_pronostico(args.carpeta / "pronostico.json", hoy)
    print(f"diaria: {diaria} cambios, horaria: {horaria} cambios, pronóstico nuevo: {pronostico}")


if __name__ == "__main__":
    main()
