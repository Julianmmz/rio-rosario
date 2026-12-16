"""Escalas: cada visita de un buque de carga o tanquero al Gran Rosario.

Se arman con las observaciones guardadas en el repo privado (ver `almacen_buques`):

1. Cada fila `dato` da el **estado** del buque en ese momento, que dura hasta su próxima
   fila. El estado sale de la posición y la velocidad, no del `nav_status`, que lo carga
   la tripulación y a veces dice "amarrado" lejos de cualquier muelle:
   - `atracado`: quieto (≤ VEL_QUIETO nudos) a menos de RADIO_AMARRE de una terminal.
   - `fondeado`: quieto en otro lugar.
   - `navegando`: el resto.
2. Una escala empieza con la primera fila del buque y termina cuando deja de reportar
   (fila `sale`) y no vuelve. Si vuelve en menos de HUECO_MAX y en un lugar al que pudo
   llegar (a menos de DIST_REAPARICION más lo que se navega a VEL_MAX en ese tiempo), es
   la misma escala con un tramo `sin datos` en el medio (la cobertura AIS tiene huecos:
   frente a Rosario, un buque que baja a 12 nudos se pierde 40 min y reaparece a 15 km).
   Si desapareció quieto y vuelve a menos de RADIO_QUIETO (quieto o ya arrancando), el plazo es
   HUECO_MAX_QUIETO: en Pueblo Esther y Villa Constitución hay amarrados que no se oyen
   por 12 h, y el recorrido de Open Waters los muestra en la misma posición antes y después.
3. Un `sin datos` entre dos tramos quietos iguales (la misma terminal, o fondeado) se
   absorbe: el buque estaba quieto antes y después en el mismo lugar. Sin esto, las horas
   en muelle salían cortas (los amarrados tienen muchos huecos de 10 min a 2 h).
4. Los tramos quietos de menos de MIN_TRAMO cuentan como navegación (un buque que frena
   frente a un muelle no atracó), y una navegación corta entre dos tramos iguales se
   absorbe (un buque amarrado que reporta 0,6 nudos un rato sigue amarrado).

Limitaciones: la hora de salida es la de la captura en la que el buque ya no estaba (hasta
30 min después del último reporte, por `max_age`). Si el recolector dejó de correr, el
último estado se estira sobre ese hueco.

Solo usa la biblioteca estándar, como los recolectores.
"""

from __future__ import annotations

import csv
from collections.abc import Iterable, Iterator
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

from . import geo
from .buques import categoria_buque
from .terminales import terminal_de

VEL_QUIETO = 0.5  # nudos
MIN_TRAMO = timedelta(minutes=30)
HUECO_MAX = timedelta(hours=6)
DIST_REAPARICION = 10_000  # metros
HUECO_MAX_QUIETO = timedelta(hours=48)
RADIO_QUIETO = 1_000  # metros
VEL_MAX = 15 * 1852 / 3600  # 15 nudos en m/s: más rápido no navega un buque de carga en el río
CATEGORIAS = {"carga", "tanquero"}
ESLORA_SIN_TIPO = 100  # sin tipo AIS, cuenta como buque de carga si mide esto o más

ATRACADO, FONDEADO, NAVEGANDO, SIN_DATOS = "atracado", "fondeado", "navegando", "sin datos"


@dataclass
class Observacion:
    ts: datetime
    lat: float
    lon: float
    sog: float | None = None
    nav_status: int | None = None
    draught: float | None = None
    destination: str = ""


@dataclass
class Evento:
    ts: datetime
    evento: str  # "dato" o "sale"
    mmsi: str
    obs: Observacion | None = None


@dataclass
class Tramo:
    estado: str
    desde: datetime
    hasta: datetime
    terminal: str | None = None

    @property
    def duracion(self) -> timedelta:
        return self.hasta - self.desde


@dataclass
class Escala:
    mmsi: str
    llegada: datetime
    llegada_vista: bool  # False si el buque ya estaba cuando empezaron los datos
    salida: datetime | None = None  # None: sigue en la zona (o desapareció hace poco)
    tramos: list[Tramo] = field(default_factory=list)
    calado_llegada: float | None = None
    calado_salida: float | None = None
    destino: str = ""

    @property
    def tipo(self) -> str:
        """`carga` si atracó, `espera` si solo fondeó, `transito` si pasó de largo."""
        estados = {t.estado for t in self.tramos}
        if ATRACADO in estados:
            return "carga"
        return "espera" if FONDEADO in estados else "transito"

    @property
    def terminales(self) -> list[str]:
        vistas: list[str] = []
        for t in self.tramos:
            if t.estado == ATRACADO and t.terminal not in vistas:
                vistas.append(t.terminal)  # type: ignore[arg-type]
        return vistas

    @property
    def espera(self) -> timedelta | None:
        """Tiempo fondeado antes del primer atraque (None si no atracó)."""
        total = timedelta()
        for t in self.tramos:
            if t.estado == ATRACADO:
                return total
            if t.estado == FONDEADO:
                total += t.duracion
        return None

    @property
    def en_muelle(self) -> timedelta:
        return sum((t.duracion for t in self.tramos if t.estado == ATRACADO), timedelta())

    @property
    def salida_confirmada(self) -> bool:
        """Dejó de reportar navegando: zarpó. Si desapareció quieto, puede ser un hueco."""
        return self.salida is not None and bool(self.tramos) and self.tramos[-1].estado == NAVEGANDO


def estado_de(obs: Observacion, terminales: dict[str, Any]) -> tuple[str, str | None]:
    quieto = obs.sog <= VEL_QUIETO if obs.sog is not None else obs.nav_status in (1, 5)
    if not quieto:
        return NAVEGANDO, None
    terminal = terminal_de((obs.lon, obs.lat), terminales)
    return (ATRACADO, terminal) if terminal else (FONDEADO, None)


def _unir(tramos: list[Tramo]) -> list[Tramo]:
    unidos: list[Tramo] = []
    for t in tramos:
        previo = unidos[-1] if unidos else None
        if previo and (previo.estado, previo.terminal) == (t.estado, t.terminal):
            previo.hasta = t.hasta
        else:
            unidos.append(t)
    return unidos


def _absorber(tramos: list[Tramo], estado: str, corto: timedelta | None) -> None:
    """Un tramo `estado` (más corto que `corto`) entre dos quietos iguales toma su estado."""
    for i in range(1, len(tramos) - 1):
        t, antes, despues = tramos[i], tramos[i - 1], tramos[i + 1]
        if (
            t.estado == estado
            and (corto is None or t.duracion < corto)
            and antes.estado == despues.estado
            and antes.estado in (ATRACADO, FONDEADO)
            and antes.terminal == despues.terminal
        ):
            t.estado, t.terminal = antes.estado, antes.terminal


def suavizar(tramos: list[Tramo]) -> list[Tramo]:
    """Aplica los pasos 3 y 4 del docstring del módulo y une tramos seguidos iguales.

    El orden importa: primero se unen los tramos iguales (cada fila guardada dura lo que
    tarda en cambiar algo, a veces 10 min, y un buque amarrado tiene muchas) y se absorben
    los huecos entre quietos iguales (si no, un atraque de 20 min entre dos huecos pasaría
    a navegación); después los quietos cortos pasan a navegación y se vuelve a unir; recién
    al final se absorben las navegaciones cortas (si no, el tramo absorbido, que es corto,
    volvería a navegación).
    """
    tramos = _unir([Tramo(t.estado, t.desde, t.hasta, t.terminal) for t in tramos])
    _absorber(tramos, SIN_DATOS, None)
    tramos = _unir(tramos)
    for t in tramos:
        if t.estado in (ATRACADO, FONDEADO) and t.duracion < MIN_TRAMO:
            t.estado, t.terminal = NAVEGANDO, None
    tramos = _unir(tramos)
    _absorber(tramos, NAVEGANDO, MIN_TRAMO)
    return _unir(tramos)


@dataclass
class _Abierta:
    escala: Escala
    puntos: list[tuple[datetime, str, str | None]]  # momento, estado, terminal
    ultima: Observacion
    ausente_desde: datetime | None = None

    @property
    def quieto(self) -> bool:
        """El último estado conocido es quieto (atracado o fondeado)."""
        return bool(self.puntos) and self.puntos[-1][1] in (ATRACADO, FONDEADO)

    @property
    def plazo(self) -> timedelta:
        """Cuánto se espera a que vuelva antes de dar la escala por terminada."""
        return HUECO_MAX_QUIETO if self.quieto else HUECO_MAX


def _cerrar(a: _Abierta, fin: datetime) -> Escala:
    """Pasa los puntos a tramos; cada uno dura hasta el siguiente (o hasta `fin`)."""
    tramos = []
    for i, (desde, estado, terminal) in enumerate(a.puntos):
        hasta = a.puntos[i + 1][0] if i + 1 < len(a.puntos) else fin
        if hasta > desde:
            tramos.append(Tramo(estado, desde, hasta, terminal))
    a.escala.tramos = suavizar(tramos)
    return a.escala


def armar_escalas(
    eventos: Iterable[Evento],
    terminales: dict[str, Any],
    inicio: datetime,
    fin: datetime,
) -> list[Escala]:
    """Escalas de todos los buques, en orden de llegada.

    `inicio` es la primera captura de los datos (un buque visto ahí ya estaba: no se vio
    su llegada) y `fin` la última. Los eventos tienen que venir en orden cronológico.
    """
    abiertas: dict[str, _Abierta] = {}
    escalas: list[Escala] = []

    def terminar(mmsi: str, a: _Abierta) -> None:
        assert a.ausente_desde is not None
        a.escala.salida = a.ausente_desde
        escalas.append(_cerrar(a, a.ausente_desde))
        del abiertas[mmsi]

    for ev in eventos:
        a = abiertas.get(ev.mmsi)
        if ev.evento == "sale":
            if a and a.ausente_desde is None:
                a.ausente_desde = ev.ts
            continue
        obs = ev.obs
        assert obs is not None
        if a and a.ausente_desde is not None:
            lejos = geo.distancia(
                (obs.lon, obs.lat),
                {"type": "Point", "coordinates": [a.ultima.lon, a.ultima.lat]},
            )
            alcance = DIST_REAPARICION + VEL_MAX * (obs.ts - a.ultima.ts).total_seconds()
            hueco = ev.ts - a.ausente_desde
            # Vuelve donde estaba quieto (aunque ya arrancando): no se había ido.
            mismo_lugar = a.quieto and lejos <= RADIO_QUIETO
            if (hueco <= HUECO_MAX and lejos <= alcance) or (
                mismo_lugar and hueco <= HUECO_MAX_QUIETO
            ):
                a.puntos.append((a.ausente_desde, SIN_DATOS, None))
                a.ausente_desde = None
            else:
                terminar(ev.mmsi, a)
                a = None
        if a is None:
            escala = Escala(ev.mmsi, ev.ts, llegada_vista=ev.ts > inicio)
            a = abiertas[ev.mmsi] = _Abierta(escala, [], obs)
        estado, terminal = estado_de(obs, terminales)
        a.puntos.append((ev.ts, estado, terminal))
        a.ultima = obs
        if obs.draught is not None:
            if a.escala.calado_llegada is None:
                a.escala.calado_llegada = obs.draught
            a.escala.calado_salida = obs.draught
        if obs.destination:
            a.escala.destino = obs.destination

    for mmsi, a in list(abiertas.items()):
        if a.ausente_desde is not None and fin - a.ausente_desde > a.plazo:
            terminar(mmsi, a)
        else:
            # Sigue en la zona, o desapareció hace poco y puede volver.
            escalas.append(_cerrar(a, a.ausente_desde or fin))
    return sorted(escalas, key=lambda e: (e.llegada, e.mmsi))


def es_fluvial(registro: dict[str, str] | None) -> bool:
    """Embarcación fluvial (empujador, barcaza): sin número IMO.

    Los buques de ultramar tienen IMO siempre. Al 16/12/2026, los 20 de carga sin IMO eran
    empujadores y convoyes de barcazas con bandera AR, PY o BO. Van aparte porque su
    "escala" es otra cosa (dejan o toman barcazas) y van y vienen dentro de la zona.
    """
    return not (registro or {}).get("imo")


def es_de_carga(registro: dict[str, str] | None) -> bool:
    """Buques de carga o tanqueros según el registro; sin tipo, por la eslora."""
    if not registro:
        return False
    tipo = registro.get("type") or ""
    if tipo.isdigit():
        return categoria_buque(int(tipo)) in CATEGORIAS
    eslora = _numero(registro.get("length") or "")
    return eslora is not None and eslora >= ESLORA_SIN_TIPO


# --- Lectura de los archivos del repo privado ---


def _numero(texto: str) -> float | None:
    try:
        return float(texto)
    except ValueError:
        return None


def _momento(texto: str) -> datetime:
    return datetime.fromisoformat(texto.replace("Z", "+00:00"))


def _archivos(carpeta: Path, desde: str | None) -> list[Path]:
    """Archivos diarios en orden; con `desde` (AAAA-MM-DD), solo de ese día en adelante."""
    archivos = sorted(carpeta.glob("*/*/*.csv"))
    return [a for a in archivos if desde is None or a.stem >= desde]


def leer_eventos(carpeta: Path, desde: str | None = None) -> Iterator[Evento]:
    """Eventos de `buques/`, en orden cronológico (los archivos ya lo están)."""
    for archivo in _archivos(carpeta / "buques", desde):
        with archivo.open(newline="", encoding="utf-8") as f:
            for fila in csv.DictReader(f):
                ts = _momento(fila["ts"])
                obs = None
                if fila["evento"] == "dato":
                    estado = _numero(fila["nav_status"])
                    obs = Observacion(
                        ts=ts,
                        lat=float(fila["lat"]),
                        lon=float(fila["lon"]),
                        sog=_numero(fila["sog"]),
                        nav_status=None if estado is None else int(estado),
                        draught=_numero(fila["draught"]),
                        destination=fila["destination"],
                    )
                yield Evento(ts, fila["evento"], fila["mmsi"], obs)


def leer_capturas(carpeta: Path, desde: str | None = None) -> list[datetime]:
    momentos = []
    for archivo in _archivos(carpeta / "capturas", desde):
        with archivo.open(newline="", encoding="utf-8") as f:
            momentos.extend(_momento(fila["ts"]) for fila in csv.DictReader(f))
    return momentos


def leer_registro(carpeta: Path) -> dict[str, dict[str, str]]:
    with (carpeta / "registro.csv").open(newline="", encoding="utf-8") as f:
        return {fila["mmsi"]: fila for fila in csv.DictReader(f)}


# --- Revisión a mano (todavía no publica nada) ---


def _horas(d: timedelta | None) -> str:
    return "" if d is None else f"{d.total_seconds() / 3600:.1f} h"


def main() -> None:
    """Muestra las escalas de los buques de carga, para revisarlas contra los datos reales."""
    import argparse
    import json

    parser = argparse.ArgumentParser(description=main.__doc__)
    parser.add_argument("--carpeta", type=Path, required=True, help="checkout de rio-rosario-datos")
    parser.add_argument("--terminales", type=Path, default=Path("data/terminales.geojson"))
    args = parser.parse_args()

    terminales = json.loads(args.terminales.read_text(encoding="utf-8"))
    registro = leer_registro(args.carpeta)
    capturas = leer_capturas(args.carpeta)
    if not capturas:
        raise SystemExit("no hay capturas")
    eventos = (e for e in leer_eventos(args.carpeta) if es_de_carga(registro.get(e.mmsi)))
    escalas = armar_escalas(eventos, terminales, capturas[0], capturas[-1])
    print(
        f"{len(capturas)} capturas, de {capturas[0]:%d/%m %H:%M} a {capturas[-1]:%d/%m %H:%M} UTC"
    )
    for e in escalas:
        nombre = registro.get(e.mmsi, {}).get("name") or e.mmsi
        llegada = f"{e.llegada:%d/%m %H:%M}" + ("" if e.llegada_vista else " (ya estaba)")
        salida = "sigue" if e.salida is None else f"{e.salida:%d/%m %H:%M}"
        if e.salida is not None and not e.salida_confirmada:
            salida += " (sin confirmar)"
        print(
            f"{nombre[:22]:22} {e.tipo:8} {llegada:22} → {salida:24} "
            f"espera {_horas(e.espera):>7}  muelle {_horas(e.en_muelle):>7}  "
            f"{', '.join(e.terminales)}  calado {e.calado_llegada}→{e.calado_salida}"
        )
        for t in e.tramos:
            hasta = (
                f"{t.hasta:%H:%M}" if t.hasta.date() == t.desde.date() else f"{t.hasta:%d/%m %H:%M}"
            )
            print(f"    {t.estado:10} {t.desde:%d/%m %H:%M} → {hasta:11}  {t.terminal or ''}")


if __name__ == "__main__":
    main()
