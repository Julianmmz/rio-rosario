"""Estado actual del puerto para la página "Ahora": `data/ahora.json` (repo público).

Solo publica datos derivados: qué buques de carga están atracados en cada terminal,
cuáles están fondeados y cuántos navegan, con desde cuándo. **Nunca coordenadas**: la
licencia de AISHub no permite pasar posiciones a terceros.

Se calcula con la lógica de escalas sobre los últimos DIAS días de datos. Si un buque ya
estaba en ese estado cuando empieza la ventana, `desde_antes` es verdadero y `desde` es el
principio de la ventana ("desde antes del …").

Lo corre el workflow de buques después de cada observación. Solo biblioteca estándar.

Uso: PYTHONPATH=src python -m rio_rosario.ahora --carpeta privado --salida data/ahora.json
"""

from __future__ import annotations

import argparse
import csv
import json
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from .almacen_buques import ARGENTINA, iso_utc
from .buques import categoria_buque
from .escalas import (
    ATRACADO,
    FONDEADO,
    NAVEGANDO,
    Escala,
    armar_escalas,
    es_de_carga,
    es_fluvial,
    leer_capturas,
    leer_eventos,
    leer_registro,
)

DIAS = 21  # un buque puede esperar semanas fondeado


def _numero(texto: str | None) -> float | None:
    try:
        return float(texto) if texto else None
    except ValueError:
        return None


def ficha(escala: Escala, registro: dict[str, str] | None, inicio: datetime) -> dict[str, Any]:
    """Datos públicos del buque y desde cuándo está en su estado actual."""
    r = registro or {}
    tramo = escala.tramos[-1]
    tipo = r.get("type") or ""
    return {
        "mmsi": escala.mmsi,
        "nombre": r.get("name") or "",
        "bandera": r.get("flag") or "",
        "tipo": categoria_buque(int(tipo)) if tipo.isdigit() else "sin dato",
        "eslora": _numero(r.get("length")),
        "fluvial": es_fluvial(r),
        "calado": escala.calado_salida,
        "destino": escala.destino,
        "desde": iso_utc(tramo.desde),
        "desde_antes": tramo.desde <= inicio,
    }


def armar_ahora(
    escalas: list[Escala],
    registro: dict[str, dict[str, str]],
    terminales: dict[str, Any],
    inicio: datetime,
    fin: datetime,
) -> dict[str, Any]:
    """Estado al momento `fin` (la última captura).

    Cuenta los buques con una escala abierta cuyo último tramo llega hasta `fin`: los que
    dejaron de reportar hace poco no se muestran (no se sabe dónde están).
    """
    por_terminal: dict[str, list[dict[str, Any]]] = {}
    fondeados: list[dict[str, Any]] = []
    navegando = 0
    for e in escalas:
        if e.salida is not None or not e.tramos or e.tramos[-1].hasta != fin:
            continue
        tramo = e.tramos[-1]
        if tramo.estado == ATRACADO:
            por_terminal.setdefault(tramo.terminal or "", []).append(
                ficha(e, registro.get(e.mmsi), inicio)
            )
        elif tramo.estado == FONDEADO:
            fondeados.append(ficha(e, registro.get(e.mmsi), inicio))
        elif tramo.estado == NAVEGANDO:
            navegando += 1

    lista = []
    for t in terminales["features"]:  # ya vienen de norte a sur
        buques = por_terminal.get(t["id"])
        if buques:
            lista.append(
                {
                    "id": t["id"],
                    "nombre": t["properties"]["nombre"],
                    "localidad": t["properties"]["localidad"],
                    "buques": sorted(buques, key=lambda b: b["desde"]),
                }
            )
    return {
        "actualizado": iso_utc(fin),
        "ventana_desde": iso_utc(inicio),
        "terminales": lista,
        "fondeados": sorted(fondeados, key=lambda b: b["desde"]),
        "navegando": navegando,
    }


def ultima_altura(archivo: Path) -> dict[str, Any] | None:
    """Último dato de la escala diaria del río, para la tarjeta de la página."""
    if not archivo.exists():
        return None
    ultimo = None
    with archivo.open(newline="", encoding="utf-8") as f:
        for fila in csv.DictReader(f):
            if fila.get("altura_m"):
                ultimo = fila
    return {"fecha": ultimo["fecha"], "altura": float(ultimo["altura_m"])} if ultimo else None


def calcular(carpeta: Path, terminales: dict[str, Any], dias: int = DIAS) -> dict[str, Any] | None:
    capturas = leer_capturas(carpeta)
    if not capturas:
        return None
    fin = capturas[-1]
    desde = f"{(fin - timedelta(days=dias)).astimezone(ARGENTINA):%Y-%m-%d}"
    capturas = [c for c in capturas if f"{c.astimezone(ARGENTINA):%Y-%m-%d}" >= desde]
    registro = leer_registro(carpeta)
    eventos = (e for e in leer_eventos(carpeta, desde) if es_de_carga(registro.get(e.mmsi)))
    escalas = armar_escalas(eventos, terminales, capturas[0], fin)
    return armar_ahora(escalas, registro, terminales, capturas[0], fin)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--carpeta", type=Path, required=True, help="checkout de rio-rosario-datos")
    parser.add_argument("--terminales", type=Path, default=Path("data/terminales.geojson"))
    parser.add_argument("--rio", type=Path, default=Path("data/rio/rosario_diaria.csv"))
    parser.add_argument("--salida", type=Path, default=Path("data/ahora.json"))
    args = parser.parse_args()

    terminales = json.loads(args.terminales.read_text(encoding="utf-8"))
    ahora = calcular(args.carpeta, terminales)
    if ahora is None:
        raise SystemExit("no hay capturas")
    ahora["rio"] = ultima_altura(args.rio)
    texto = json.dumps(ahora, ensure_ascii=False, indent=1) + "\n"
    args.salida.write_text(texto, encoding="utf-8")
    atracados = sum(len(t["buques"]) for t in ahora["terminales"])
    print(
        f"{atracados} atracados en {len(ahora['terminales'])} terminales, "
        f"{len(ahora['fondeados'])} fondeados, {ahora['navegando']} navegando"
    )


if __name__ == "__main__":
    main()
