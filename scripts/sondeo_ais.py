"""Escucha aisstream.io durante N minutos en la zona del Gran Rosario y resume qué buques aparecen.

Uso: AISSTREAM_API_KEY=... python -m scripts.sondeo_ais --minutos 15 --salida salida/
La clave se lee del entorno (en GitHub Actions, de un secret); nunca se imprime.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import random
import time
from pathlib import Path

import websockets

from rio_rosario.ais import URL_STREAM, Resumen, mensaje_suscripcion

MUESTRAS_CRUDAS = 20  # primeros mensajes guardados tal cual, para revisar el formato real
# Con una clave inválida aisstream cierra la conexión sin mandar ningún mensaje;
# tras estas conexiones fallidas seguidas, sin datos, dejamos de insistir.
MAX_FALLOS_SEGUIDOS = 3


async def escuchar(clave: str, segundos: float, resumen: Resumen, crudos: list[dict]) -> None:
    fin = time.monotonic() + segundos
    espera = 1.0
    fallos_seguidos = 0
    while time.monotonic() < fin:
        recibidos_antes = sum(resumen.mensajes_por_tipo.values())
        try:
            async with websockets.connect(URL_STREAM, open_timeout=10) as ws:
                # aisstream cierra la conexión si la suscripción no llega en 3 segundos.
                await ws.send(json.dumps(mensaje_suscripcion(clave)))
                espera = 1.0
                while (restante := fin - time.monotonic()) > 0:
                    try:
                        bruto = await asyncio.wait_for(ws.recv(), timeout=restante)
                    except TimeoutError:
                        return
                    mensaje = json.loads(bruto)
                    if len(crudos) < MUESTRAS_CRUDAS:
                        crudos.append(mensaje)
                    resumen.procesar(mensaje)
                    if resumen.errores:
                        return  # clave inválida u otro error del servicio: no tiene sentido reintentar
        except (OSError, websockets.WebSocketException) as exc:
            resumen.errores.append(f"conexión: {type(exc).__name__}: {exc}")
            if sum(resumen.mensajes_por_tipo.values()) == recibidos_antes:
                fallos_seguidos += 1
            else:
                fallos_seguidos = 0
            if fallos_seguidos >= MAX_FALLOS_SEGUIDOS:
                resumen.errores.append(
                    f"{MAX_FALLOS_SEGUIDOS} conexiones seguidas cerradas sin datos: revisar la clave AISSTREAM_API_KEY"
                )
                return
            # Reintento con espera exponencial y algo de azar, como pide la documentación.
            await asyncio.sleep(min(espera, 60) + random.random())
            espera *= 2


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--minutos", type=float, default=15)
    parser.add_argument("--salida", type=Path, default=Path("salida"))
    args = parser.parse_args()

    clave = os.environ.get("AISSTREAM_API_KEY", "")
    if not clave:
        raise SystemExit("Falta AISSTREAM_API_KEY: cargala como secret del repo (Settings → Secrets → Actions).")
    resumen = Resumen()
    crudos: list[dict] = []
    asyncio.run(escuchar(clave, args.minutos * 60, resumen, crudos))

    args.salida.mkdir(parents=True, exist_ok=True)
    (args.salida / "resumen_ais.json").write_text(json.dumps(resumen.a_dict(), ensure_ascii=False, indent=2))
    (args.salida / "muestras_ais.json").write_text(json.dumps(crudos, ensure_ascii=False, indent=2))
    md = resumen.a_markdown(args.minutos)
    (args.salida / "resumen_ais.md").write_text(md)
    if resumen_gh := os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(resumen_gh, "a") as f:
            f.write(md)
    print(md)


if __name__ == "__main__":
    main()
