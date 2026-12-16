import csv
import io
from datetime import UTC, datetime

from test_escalas import FONDEADERO, MUELLE, RIO_ABAJO, TERMINALES, dato, m, sale

from rio_rosario.escalas import armar_escalas, es_fluvial
from rio_rosario.publicar_escalas import COLUMNAS, indice, meses_completos, por_mes

REGISTRO = {
    "1": {"name": "UNO", "imo": "9000001", "flag": "PA", "type": "70", "length": "199"},
    "2": {"name": "DOS", "imo": "", "flag": "PY", "type": "79", "length": "35"},
}


def filas(eventos, fin=1000, meses=frozenset({"2026-12"})):
    escalas = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(fin))
    textos = por_mes(escalas, REGISTRO, set(meses))
    return {mes: list(csv.DictReader(io.StringIO(t))) for mes, t in textos.items()}


def test_es_fluvial_sin_imo():
    assert es_fluvial({"imo": ""}) and es_fluvial(None)
    assert not es_fluvial({"imo": "9541318"})


def test_escala_completa_en_una_fila():
    eventos = [
        dato(0, RIO_ABAJO, sog=9, mmsi="1", calado=6.8),
        dato(60, FONDEADERO, mmsi="1"),
        dato(180, MUELLE, mmsi="1"),
        dato(600, MUELLE, mmsi="1", calado=10.5, destino="LAS PALMAS"),
        dato(660, RIO_ABAJO, sog=10, mmsi="1"),
        sale(720, mmsi="1"),
    ]
    # Hasta 6 h después de que deja de reportar navegando, puede volver: fin a las 8 h.
    (fila,) = filas(eventos, fin=720 + 480)["2026-12"]
    assert list(fila) == COLUMNAS
    assert fila == {
        "mmsi": "1",
        "imo": "9000001",
        "nombre": "UNO",
        "bandera": "PA",
        "tipo_ais": "70",
        "eslora": "199",
        "fluvial": "no",
        "llegada": "2026-12-14T12:00:00Z",
        "llegada_vista": "si",
        "salida": "2026-12-15T00:00:00Z",
        "salida_confirmada": "si",
        "tipo": "carga",
        "terminales": "muelle-prueba",
        "espera_h": "2.0",
        "muelle_h": "8.0",
        "calado_llegada": "6.8",
        "calado_salida": "10.5",
        "destino": "LAS PALMAS",
    }


def test_fluvial_que_sigue_sin_espera_ni_salida():
    (fila,) = filas([dato(0, FONDEADERO, mmsi="2")])["2026-12"]
    assert (fila["fluvial"], fila["tipo"], fila["salida"], fila["espera_h"]) == (
        "si",
        "espera",
        "",
        "",
    )


def test_mes_en_hora_argentina_y_solo_los_pedidos():
    # 14/12 12:00 UTC + 12 h 30 min = 15/12 00:30 UTC, todavía 14/12 en Argentina.
    tarde = datetime(2026, 12, 1, 1, 0, tzinfo=UTC)  # 30/11 22:00 en Argentina
    minutos = (tarde - m(0)).total_seconds() / 60
    eventos = [dato(minutos, FONDEADERO, mmsi="2")]
    assert list(filas(eventos, fin=minutos + 60, meses={"2026-11", "2026-12"})) == ["2026-11"]
    assert filas(eventos, fin=minutos + 60, meses={"2026-12"}) == {}


def test_nunca_publica_coordenadas():
    eventos = [dato(0, MUELLE, mmsi="1"), dato(0, FONDEADERO, mmsi="2")]
    texto = str(filas(eventos))
    assert "lat" not in COLUMNAS and "lon" not in COLUMNAS
    for numero in ("-32.", "-60.", "-33."):
        assert numero not in texto


def test_meses_completos():
    def d(dia, mes=12, anio=2026):
        return datetime(anio, mes, dia, 12, tzinfo=UTC)

    # La ventana arranca con el primer dato: todos los meses.
    assert meses_completos(d(14), d(14), d(16, 2, 2027)) == {"2026-12", "2027-01", "2027-02"}
    # La ventana corta un mes (empieza el 17/12, hay datos desde antes): ese mes no.
    assert meses_completos(d(17), d(14), d(16, 2, 2027)) == {"2027-01", "2027-02"}


def test_indice(tmp_path):
    for nombre in ("2026-12.csv", "2027-01.csv", "otro.txt"):
        (tmp_path / nombre).write_text("x")
    assert indice(tmp_path, m(0), m(60)) == {
        "meses": ["2026-12", "2027-01"],
        "datos_desde": "2026-12-14T12:00:00Z",
        "actualizado": "2026-12-14T13:00:00Z",
    }
