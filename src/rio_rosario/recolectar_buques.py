"""Toma una foto de los buques en el Gran Rosario y la guarda en la carpeta de datos privados.

Uso: PYTHONPATH=src python -m rio_rosario.recolectar_buques --carpeta privado
"""

from __future__ import annotations

import argparse
from datetime import UTC, datetime
from pathlib import Path

from .almacen_buques import guardar_observacion
from .buques import parsear_buques, url_buques
from .red import get_json


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--carpeta", type=Path, required=True, help="checkout de rio-rosario-datos")
    args = parser.parse_args()

    momento = datetime.now(UTC)
    buques = parsear_buques(get_json(url_buques()))
    filas = guardar_observacion(args.carpeta, buques, momento)
    print(f"{len(buques)} buques en la zona, {filas} filas nuevas")


if __name__ == "__main__":
    main()
