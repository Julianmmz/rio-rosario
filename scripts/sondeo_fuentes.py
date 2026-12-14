"""Prueba si las fuentes de altura del río responden y guarda lo que devuelven para analizarlo.

No interpreta nada todavía: el objetivo es ver el formato real antes de diseñar el parser.
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import requests

FUENTES = {
    "prefectura_alturas": "https://contenidosweb.prefecturanaval.gob.ar/alturas/",
    "ina": "https://www.ina.gob.ar/",
}

# Identificador genérico, sin datos personales.
CABECERAS = {"User-Agent": "rio-rosario/0.1 (proyecto de datos abiertos)"}


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--salida", type=Path, default=Path("salida"))
    args = parser.parse_args()
    args.salida.mkdir(parents=True, exist_ok=True)

    lineas = ["## Sondeo de fuentes de altura del río", "", "| Fuente | Resultado | Bytes | ¿Menciona Rosario? |", "|---|---|---|---|"]
    for nombre, url in FUENTES.items():
        try:
            r = requests.get(url, headers=CABECERAS, timeout=30)
            (args.salida / f"{nombre}.html").write_bytes(r.content)
            menciona = "sí" if "rosario" in r.text.lower() else "no"
            lineas.append(f"| {nombre} | HTTP {r.status_code} | {len(r.content)} | {menciona} |")
        except requests.RequestException as exc:
            lineas.append(f"| {nombre} | error: {type(exc).__name__} | — | — |")

    md = "\n".join(lineas) + "\n"
    if resumen_gh := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(resumen_gh, "a") as f:
            f.write(md)
    print(md)


if __name__ == "__main__":
    main()
