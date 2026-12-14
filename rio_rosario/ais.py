"""Lógica pura para trabajar con los mensajes AIS de aisstream.io.

No abre conexiones: arma la suscripción y resume los mensajes recibidos,
así se puede testear sin red ni clave.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

URL_STREAM = "wss://stream.aisstream.io/v0/stream"

# Caja que cubre el Gran Rosario sobre el Paraná: de Timbúes / Puerto General
# San Martín (norte) a Villa Constitución (sur). Formato de aisstream:
# [[lat, lon], [lat, lon]] con dos esquinas opuestas.
CAJA_GRAN_ROSARIO: list[list[float]] = [[-32.55, -60.90], [-33.35, -60.20]]

# Solo pedimos lo que sirve para la prueba: posiciones y datos del buque.
TIPOS_DE_MENSAJE = [
    "PositionReport",
    "StandardClassBPositionReport",
    "ShipStaticData",
    "StaticDataReport",
]


def mensaje_suscripcion(clave: str, caja: list[list[float]] = CAJA_GRAN_ROSARIO) -> dict[str, Any]:
    """Arma el mensaje de suscripción que aisstream espera dentro de los 3 segundos."""
    if not clave:
        raise ValueError("Falta la clave de aisstream (AISSTREAM_API_KEY).")
    return {
        "APIKey": clave,
        "BoundingBoxes": [caja],
        "FilterMessageTypes": TIPOS_DE_MENSAJE,
    }


def categoria_buque(tipo: int | None) -> str:
    """Traduce el código de tipo de buque AIS (ITU-R M.1371) a una categoría legible."""
    if tipo is None or tipo == 0:
        return "sin dato"
    if 70 <= tipo <= 79:
        return "carga"
    if 80 <= tipo <= 89:
        return "tanquero"
    if 60 <= tipo <= 69:
        return "pasajeros"
    if tipo in (31, 32, 52):
        return "remolcador / empujador"
    if tipo == 50:
        return "práctico"
    if tipo == 30:
        return "pesquero"
    if tipo in (36, 37):
        return "recreativo"
    return "otro"


@dataclass
class Buque:
    mmsi: int
    nombre: str | None = None
    tipo: int | None = None
    calado_m: float | None = None
    destino: str | None = None
    eslora_m: int | None = None
    posiciones: int = 0
    ultima_lat: float | None = None
    ultima_lon: float | None = None
    velocidad_nudos: float | None = None


@dataclass
class Resumen:
    """Acumula los mensajes de una sesión de escucha."""

    mensajes_por_tipo: dict[str, int] = field(default_factory=dict)
    buques: dict[int, Buque] = field(default_factory=dict)
    errores: list[str] = field(default_factory=list)

    def procesar(self, mensaje: dict[str, Any]) -> None:
        tipo_msj = mensaje.get("MessageType", "desconocido")
        self.mensajes_por_tipo[tipo_msj] = self.mensajes_por_tipo.get(tipo_msj, 0) + 1

        if "error" in mensaje:  # aisstream manda {"error": "..."} ante clave inválida, etc.
            self.errores.append(str(mensaje["error"]))
            return

        cuerpo = (mensaje.get("Message") or {}).get(tipo_msj) or {}
        meta = mensaje.get("MetaData") or {}
        mmsi = cuerpo.get("UserID") or meta.get("MMSI")
        if not mmsi:
            return

        buque = self.buques.setdefault(mmsi, Buque(mmsi=mmsi))
        nombre_meta = (meta.get("ShipName") or "").strip()
        if nombre_meta and not buque.nombre:
            buque.nombre = nombre_meta

        if "Latitude" in cuerpo and "Longitude" in cuerpo and tipo_msj.endswith("PositionReport"):
            buque.posiciones += 1
            buque.ultima_lat = cuerpo["Latitude"]
            buque.ultima_lon = cuerpo["Longitude"]
            buque.velocidad_nudos = cuerpo.get("Sog")

        if tipo_msj == "ShipStaticData":
            buque.nombre = (cuerpo.get("Name") or "").strip() or buque.nombre
            buque.tipo = cuerpo.get("Type") or buque.tipo
            calado = cuerpo.get("MaximumStaticDraught")
            buque.calado_m = calado if calado else buque.calado_m
            buque.destino = (cuerpo.get("Destination") or "").strip() or buque.destino
            dim = cuerpo.get("Dimension") or {}
            eslora = (dim.get("A") or 0) + (dim.get("B") or 0)
            buque.eslora_m = eslora or buque.eslora_m

    def a_dict(self) -> dict[str, Any]:
        return {
            "mensajes_por_tipo": self.mensajes_por_tipo,
            "cantidad_buques": len(self.buques),
            "errores": self.errores,
            "buques": [vars(b) | {"categoria": categoria_buque(b.tipo)} for b in self.ordenados()],
        }

    def ordenados(self) -> list[Buque]:
        return sorted(self.buques.values(), key=lambda b: (-(b.eslora_m or 0), b.mmsi))

    def a_markdown(self, minutos: float) -> str:
        total = sum(self.mensajes_por_tipo.values())
        lineas = [
            f"## Sondeo AIS: Gran Rosario ({minutos:g} min)",
            "",
            f"- Mensajes recibidos: **{total}**",
            f"- Buques distintos: **{len(self.buques)}**",
        ]
        for tipo, n in sorted(self.mensajes_por_tipo.items()):
            lineas.append(f"  - {tipo}: {n}")
        if self.errores:
            lineas += ["", "**Errores:** " + "; ".join(self.errores)]
        if self.buques:
            lineas += [
                "",
                "| MMSI | Nombre | Categoría | Eslora (m) | Calado (m) | Destino | Posiciones | Vel. (nudos) |",
                "|---|---|---|---|---|---|---|---|",
            ]
            for b in self.ordenados():
                lineas.append(
                    f"| {b.mmsi} | {b.nombre or '—'} | {categoria_buque(b.tipo)} | {b.eslora_m or '—'} "
                    f"| {b.calado_m or '—'} | {b.destino or '—'} | {b.posiciones} | {b.velocidad_nudos if b.velocidad_nudos is not None else '—'} |"
                )
        return "\n".join(lineas) + "\n"
