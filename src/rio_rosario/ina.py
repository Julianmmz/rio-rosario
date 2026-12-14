"""Altura del río: API de datos hidrológicos del INA (alerta.ina.gob.ar/pub/datos).

Verificado en 12/2026:
- `datos&siteCode=34&varId=2`: escala de Prefectura en Rosario, un valor por día, desde 1900.
- `datos&siteCode=5893&varId=2`: estación automática Paraná - Rosario, horaria, desde 2023.
- Máximo 20.000 registros por pedido: los rangos largos se piden por tramos.
- "Sin resultados" llega como HTTP 200 con {"title": "Mensaje de error", "mensaje": ...}.
- Pronóstico: `seriesProno` da las corridas (`corid`) y `datosProno&corId=...` los valores.
  Trae tres valores por fecha; suponemos que son el rango (mínimo, central, máximo). A verificar.
"""

from __future__ import annotations

from datetime import date, timedelta
from typing import Any
from urllib.parse import urlencode

URL_BASE = "https://alerta.ina.gob.ar/pub/datos"

ESTACION_DIARIA = 34  # escala de Prefectura, Rosario
ESTACION_HORARIA = 5893  # RHN - SAT, Paraná - Rosario
VARIABLE_ALTURA = 2

INICIO_DIARIA = date(1900, 1, 1)
INICIO_HORARIA = date(2023, 1, 1)

# Tramos que no superan los 20.000 registros por pedido, con margen.
DIAS_POR_TRAMO_DIARIA = 15_000
DIAS_POR_TRAMO_HORARIA = 600

SIN_RESULTADOS = "No se encontraron resultados"


class ErrorINA(RuntimeError):
    """La API respondió con un mensaje de error que no es 'sin resultados'."""


def _url(recurso: str, **parametros: Any) -> str:
    # La API usa "&" directo después del recurso (p. ej. /pub/datos/datos&siteCode=34).
    return f"{URL_BASE}/{recurso}&{urlencode(parametros | {'format': 'json'})}"


def url_datos(estacion: int, desde: date, hasta: date) -> str:
    return _url(
        "datos",
        timeStart=desde.isoformat(),
        timeEnd=hasta.isoformat(),
        siteCode=estacion,
        varId=VARIABLE_ALTURA,
    )


def url_corridas(estacion: int = ESTACION_DIARIA) -> str:
    return _url("seriesProno", siteCode=estacion, varId=VARIABLE_ALTURA)


def url_pronostico(serie: int, corrida: int, desde: date, hasta: date) -> str:
    return _url(
        "datosProno",
        timeStart=desde.isoformat(),
        timeEnd=hasta.isoformat(),
        seriesId=serie,
        corId=corrida,
        varId=VARIABLE_ALTURA,
    )


def tramos(desde: date, hasta: date, dias: int) -> list[tuple[date, date]]:
    """Parte [desde, hasta] en tramos consecutivos de a lo sumo `dias` días."""
    resultado = []
    inicio = desde
    while inicio <= hasta:
        fin = min(inicio + timedelta(days=dias - 1), hasta)
        resultado.append((inicio, fin))
        inicio = fin + timedelta(days=1)
    return resultado


def _datos(respuesta: Any) -> list[dict[str, Any]]:
    if isinstance(respuesta, dict) and "mensaje" in respuesta:
        if respuesta["mensaje"].startswith(SIN_RESULTADOS):
            return []
        raise ErrorINA(respuesta["mensaje"])
    datos = respuesta.get("data", []) if isinstance(respuesta, dict) else respuesta
    return datos or []


def parsear_alturas(respuesta: Any) -> dict[str, float]:
    """{momento ISO (hora local de la API): altura en metros}. Ignora valores vacíos."""
    return {
        d["timestart"]: float(d["valor"]) for d in _datos(respuesta) if d.get("valor") is not None
    }


def ultima_corrida(respuesta: Any) -> dict[str, Any] | None:
    """La corrida de pronóstico más reciente, o None si no hay."""
    corridas = _datos(respuesta)
    if not corridas:
        return None
    return max(corridas, key=lambda c: (c["forecastdate"], c["corid"]))


def parsear_pronostico(corrida: dict[str, Any], respuesta: Any) -> dict[str, Any]:
    """Agrupa los valores por fecha y los ordena (mínimo, central, máximo)."""
    por_fecha: dict[str, list[float]] = {}
    for d in _datos(respuesta):
        if d.get("valor") is not None:
            por_fecha.setdefault(d["timestart"][:10], []).append(float(d["valor"]))
    return {
        "emitido": corrida["forecastdate"],
        "corrida": corrida["corid"],
        "modelo": corrida.get("cal_name"),
        "fechas": [
            {"fecha": fecha, "valores": sorted(valores)}
            for fecha, valores in sorted(por_fecha.items())
        ],
    }
