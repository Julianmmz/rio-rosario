"""Pedidos HTTP con la biblioteca estándar (los recolectores no instalan nada)."""

from __future__ import annotations

import json
import os
import time
import urllib.error
import urllib.request
from typing import Any

# Open Waters pide un User-Agent que identifique la app. Se puede cambiar sin tocar código.
USER_AGENT = os.environ.get("RIO_USER_AGENT", "rio-rosario/0.1")


def get_json(url: str, timeout: float = 30, intentos: int = 3, espera: float = 5) -> Any:
    """Baja y parsea un JSON. Reintenta ante errores de red o del servidor (5xx)."""
    pedido = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    for intento in range(1, intentos + 1):
        try:
            with urllib.request.urlopen(pedido, timeout=timeout) as respuesta:
                return json.load(respuesta)
        except urllib.error.HTTPError as exc:
            if exc.code < 500 or intento == intentos:
                raise
        except (urllib.error.URLError, TimeoutError):
            if intento == intentos:
                raise
        time.sleep(espera * intento)
    raise AssertionError("inalcanzable")
