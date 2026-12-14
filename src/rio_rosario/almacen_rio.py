"""Alturas del río en CSV dentro del repo público (`data/rio/`).

- `rosario_diaria.csv`: fecha, altura_m (escala de Prefectura, desde 1900).
- `rosario_horaria.csv`: momento, altura_m (estación automática, desde 2023).
- `pronostico.json`: última corrida de pronóstico del INA.

Los datos del INA se pueden republicar (licencia CC BY 4.0 según su sitio), con crédito.
"""

from __future__ import annotations

import csv
from pathlib import Path


def leer_serie(ruta: Path) -> dict[str, float]:
    if not ruta.exists():
        return {}
    with ruta.open(newline="") as f:
        lector = csv.reader(f)
        next(lector, None)
        return {momento: float(valor) for momento, valor in lector}


def fusionar(
    existentes: dict[str, float], nuevos: dict[str, float]
) -> tuple[dict[str, float], int]:
    """Une las series; un valor nuevo corrige al anterior (el INA a veces revisa datos).

    Devuelve (serie, cantidad de valores agregados o cambiados).
    """
    cambios = sum(1 for k, v in nuevos.items() if existentes.get(k) != v)
    return existentes | nuevos, cambios


def guardar_serie(ruta: Path, columna_tiempo: str, serie: dict[str, float]) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    with ruta.open("w", newline="") as f:
        escritor = csv.writer(f)
        escritor.writerow([columna_tiempo, "altura_m"])
        for momento in sorted(serie):
            escritor.writerow([momento, f"{serie[momento]:g}"])
