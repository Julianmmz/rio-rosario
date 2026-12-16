"""Almacenamiento de las observaciones de buques (va al repo privado `rio-rosario-datos`).

Formato, el mismo criterio que Mi Bici Pronóstico:

- `buques/AAAA/MM/AAAA-MM-DD.csv`: un archivo por día (hora de Argentina). La primera
  observación del día guarda todos los buques presentes; después solo se agregan filas
  cuando un buque cambia (`evento=dato`) o deja de reportar (`evento=sale`). Así cada día
  se reconstruye con su propio archivo.
- `capturas/AAAA/MM/AAAA-MM-DD.csv`: una fila por consulta exitosa, para distinguir
  "no había buques" de "no se pudo consultar". Desde el 16/12/2026 también cuántos buques
  llegaron por cada red (`aishub`, `aisstream`, `otras`): para medir cuánto se pierde cuando
  aisstream cierre (31/12/2026).
- `registro.csv`: datos fijos de cada buque (MMSI, nombre, bandera, eslora…). Solo se
  reescribe si aparece un buque nuevo o cambia un dato fijo.
- `estado.json`: último estado conocido, para saber qué cambió.
"""

from __future__ import annotations

import csv
import json
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

from .buques import CAMPOS_FIJOS, CAMPOS_MOVILES

ARGENTINA = timezone(timedelta(hours=-3), "ART")

COLUMNAS_DIA = ["ts", "evento", "mmsi", *CAMPOS_MOVILES]
COLUMNAS_CAPTURA = ["ts", "buques", "filas", "aishub", "aisstream", "otras"]
REDES = ("aishub", "aisstream")
COLUMNAS_REGISTRO = [*CAMPOS_FIJOS, "primera_vez"]


def iso_utc(momento: datetime) -> str:
    return momento.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def archivo_del_dia(carpeta: Path, subcarpeta: str, momento: datetime) -> Path:
    local = momento.astimezone(ARGENTINA)
    return carpeta / subcarpeta / f"{local:%Y}" / f"{local:%m}" / f"{local:%Y-%m-%d}.csv"


def firma(buque: dict[str, Any]) -> list[Any]:
    """Lo que tiene que cambiar para que valga la pena guardar otra fila.

    La posición se redondea a 4 decimales (~10 m): un buque fondeado que se mece en el
    lugar no genera filas nuevas. `seen` y `source` no cuentan: si solo cambió la hora
    del reporte, el buque sigue igual.
    """
    return [
        round(buque["lat"], 4),
        round(buque["lon"], 4),
        None if buque.get("sog") is None else round(buque["sog"], 1),
        buque.get("nav_status"),
        buque.get("draught"),
        buque.get("destination"),
    ]


def comparar(
    previo: dict[str, list[Any]], buques: list[dict[str, Any]], dia_nuevo: bool
) -> tuple[list[tuple[str, dict[str, Any]]], dict[str, list[Any]]]:
    """Decide qué filas escribir. Devuelve (filas, estado nuevo); cada fila es (evento, buque).

    Lógica pura, sin archivos, para poder testearla.
    """
    filas: list[tuple[str, dict[str, Any]]] = []
    estado: dict[str, list[Any]] = {}
    for buque in buques:
        clave = str(buque["mmsi"])
        estado[clave] = firma(buque)
        if dia_nuevo or previo.get(clave) != estado[clave]:
            filas.append(("dato", buque))
    if not dia_nuevo:
        for clave in sorted(set(previo) - set(estado), key=int):
            filas.append(("sale", {"mmsi": int(clave)}))
    return filas, estado


def actualizar_registro(
    registro: dict[str, dict[str, Any]], buques: list[dict[str, Any]], momento: datetime
) -> bool:
    """Agrega buques nuevos o actualiza datos fijos que llegaron. Devuelve si hubo cambios.

    Un dato vacío no pisa uno conocido (muchos reportes vienen sin IMO o sin manga).
    """
    cambio = False
    for buque in buques:
        clave = str(buque["mmsi"])
        actual = registro.get(clave)
        if actual is None:
            registro[clave] = {c: buque.get(c) for c in CAMPOS_FIJOS} | {
                "primera_vez": iso_utc(momento)
            }
            cambio = True
            continue
        for campo in CAMPOS_FIJOS:
            nuevo = buque.get(campo)
            if nuevo not in (None, "") and str(nuevo) != str(actual.get(campo) or ""):
                actual[campo] = nuevo
                cambio = True
    return cambio


def _agregar_csv(ruta: Path, columnas: list[str], filas: list[dict[str, Any]]) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    nuevo = not ruta.exists()
    if not nuevo:
        # Un archivo empezado con columnas viejas sigue con las suyas (las nuevas, al otro día).
        with ruta.open(newline="") as f:
            columnas = next(csv.reader(f), columnas)
    with ruta.open("a", newline="") as f:
        escritor = csv.DictWriter(f, fieldnames=columnas, extrasaction="ignore")
        if nuevo:
            escritor.writeheader()
        escritor.writerows(filas)


def leer_registro(ruta: Path) -> dict[str, dict[str, Any]]:
    if not ruta.exists():
        return {}
    with ruta.open(newline="") as f:
        return {fila["mmsi"]: dict(fila) for fila in csv.DictReader(f)}


def guardar_registro(ruta: Path, registro: dict[str, dict[str, Any]]) -> None:
    with ruta.open("w", newline="") as f:
        escritor = csv.DictWriter(f, fieldnames=COLUMNAS_REGISTRO, extrasaction="ignore")
        escritor.writeheader()
        for clave in sorted(registro, key=int):
            escritor.writerow(registro[clave])


def por_red(buques: list[dict[str, Any]]) -> dict[str, int]:
    """Cuántos buques llegaron por cada red (el `source` de Open Waters)."""
    cuenta = {red: 0 for red in (*REDES, "otras")}
    for b in buques:
        cuenta[b.get("source") if b.get("source") in REDES else "otras"] += 1
    return cuenta


def guardar_observacion(carpeta: Path, buques: list[dict[str, Any]], momento: datetime) -> int:
    """Guarda una consulta a Open Waters. Devuelve cuántas filas agregó al archivo del día."""
    carpeta.mkdir(parents=True, exist_ok=True)
    ruta_estado = carpeta / "estado.json"
    estado_previo = json.loads(ruta_estado.read_text()) if ruta_estado.exists() else {}

    ruta_dia = archivo_del_dia(carpeta, "buques", momento)
    dia_nuevo = not ruta_dia.exists()
    filas, estado = comparar(estado_previo.get("buques", {}), buques, dia_nuevo)

    ts = iso_utc(momento)
    _agregar_csv(ruta_dia, COLUMNAS_DIA, [{"ts": ts, "evento": ev} | b for ev, b in filas])
    _agregar_csv(
        archivo_del_dia(carpeta, "capturas", momento),
        COLUMNAS_CAPTURA,
        [{"ts": ts, "buques": len(buques), "filas": len(filas), **por_red(buques)}],
    )

    ruta_registro = carpeta / "registro.csv"
    registro = leer_registro(ruta_registro)
    if actualizar_registro(registro, buques, momento):
        guardar_registro(ruta_registro, registro)

    ruta_estado.write_text(
        json.dumps({"ts": ts, "buques": estado}, separators=(",", ":"), sort_keys=True) + "\n"
    )
    return len(filas)
