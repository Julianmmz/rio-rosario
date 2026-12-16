import csv
import json
from datetime import UTC, datetime
from pathlib import Path

from rio_rosario.almacen_buques import (
    actualizar_registro,
    archivo_del_dia,
    comparar,
    guardar_observacion,
)


def buque(mmsi=1, lat=-32.95, lon=-60.62, sog=0.0, nav=1, calado=7.0, destino="AR ROS", **extra):
    return {
        "mmsi": mmsi,
        "lat": lat,
        "lon": lon,
        "sog": sog,
        "nav_status": nav,
        "draught": calado,
        "destination": destino,
        "seen": "2026-12-14T00:00:00Z",
        "source": "aishub",
        "name": f"BUQUE {mmsi}",
        "flag": "PA",
        "length": 200,
    } | extra


def leer(ruta):
    with ruta.open(newline="") as f:
        return list(csv.DictReader(f))


T1 = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)
T2 = datetime(2026, 12, 14, 12, 10, tzinfo=UTC)


def test_archivo_del_dia_usa_hora_argentina():
    # 01:00 UTC del 15 son las 22:00 del 14 en Argentina.
    momento = datetime(2026, 12, 15, 1, 0, tzinfo=UTC)
    assert archivo_del_dia(Path("d"), "buques", momento).name == "2026-12-14.csv"


def test_dia_nuevo_guarda_todos():
    filas, estado = comparar({}, [buque(1), buque(2)], dia_nuevo=True)
    assert [(ev, b["mmsi"]) for ev, b in filas] == [("dato", 1), ("dato", 2)]
    assert set(estado) == {"1", "2"}


def test_sin_cambios_no_escribe_y_un_vaiven_chico_tampoco():
    _, estado = comparar({}, [buque(1)], dia_nuevo=True)
    filas, _ = comparar(estado, [buque(1, lat=-32.950004, seen="otro")], dia_nuevo=False)
    assert filas == []


def test_cambios_que_importan_generan_fila():
    _, estado = comparar({}, [buque(1), buque(2), buque(3)], dia_nuevo=True)
    actuales = [buque(1, lat=-32.96), buque(2, calado=9.5), buque(3, nav=5)]
    filas, _ = comparar(estado, actuales, dia_nuevo=False)
    assert [b["mmsi"] for _, b in filas] == [1, 2, 3]


def test_buque_que_deja_de_reportar_genera_salida():
    _, estado = comparar({}, [buque(1), buque(2)], dia_nuevo=True)
    filas, nuevo_estado = comparar(estado, [buque(2)], dia_nuevo=False)
    assert filas == [("sale", {"mmsi": 1})]
    assert set(nuevo_estado) == {"2"}


def test_registro_no_pisa_datos_con_vacios():
    registro = {}
    assert actualizar_registro(registro, [buque(1, imo=9561875)], T1)
    assert registro["1"]["primera_vez"] == "2026-12-14T12:00:00Z"
    assert not actualizar_registro(registro, [buque(1, imo=None)], T2)
    assert registro["1"]["imo"] == 9561875
    assert actualizar_registro(registro, [buque(1, name="NUEVO NOMBRE")], T2)
    assert registro["1"]["name"] == "NUEVO NOMBRE"


def test_guardar_observacion_de_punta_a_punta(tmp_path):
    assert guardar_observacion(tmp_path, [buque(1), buque(2)], T1) == 2
    assert guardar_observacion(tmp_path, [buque(1)], T2) == 1  # el 2 se fue

    dia = leer(tmp_path / "buques" / "2026" / "12" / "2026-12-14.csv")
    assert [(f["evento"], f["mmsi"]) for f in dia] == [("dato", "1"), ("dato", "2"), ("sale", "2")]
    assert dia[0]["draught"] == "7.0" and dia[0]["source"] == "aishub"

    capturas = leer(tmp_path / "capturas" / "2026" / "12" / "2026-12-14.csv")
    assert [(c["buques"], c["filas"]) for c in capturas] == [("2", "2"), ("1", "1")]

    registro = leer(tmp_path / "registro.csv")
    assert [r["mmsi"] for r in registro] == ["1", "2"]

    estado = json.loads((tmp_path / "estado.json").read_text())
    assert estado["ts"] == "2026-12-14T12:10:00Z" and list(estado["buques"]) == ["1"]


def test_consulta_sin_buques_queda_registrada(tmp_path):
    assert guardar_observacion(tmp_path, [], T1) == 0
    capturas = leer(tmp_path / "capturas" / "2026" / "12" / "2026-12-14.csv")
    assert capturas == [
        {
            "ts": "2026-12-14T12:00:00Z",
            "buques": "0",
            "filas": "0",
            "aishub": "0",
            "aisstream": "0",
            "otras": "0",
        }
    ]


def test_captura_cuenta_buques_por_red(tmp_path):
    buques = [
        buque(1),
        buque(2, source="aisstream"),
        buque(3, source="aisstream"),
        buque(4, source=""),
    ]
    guardar_observacion(tmp_path, buques, T1)
    (c,) = leer(tmp_path / "capturas" / "2026" / "12" / "2026-12-14.csv")
    assert (c["buques"], c["aishub"], c["aisstream"], c["otras"]) == ("4", "1", "2", "1")


def test_archivo_de_capturas_con_columnas_viejas_las_mantiene(tmp_path):
    # El día del cambio, el archivo ya empezado sigue con sus 3 columnas.
    ruta = tmp_path / "capturas" / "2026" / "12" / "2026-12-14.csv"
    ruta.parent.mkdir(parents=True)
    ruta.write_text("ts,buques,filas\n2026-12-14T11:50:00Z,5,5\n")
    guardar_observacion(tmp_path, [buque(1)], T1)
    assert ruta.read_text().splitlines() == [
        "ts,buques,filas",
        "2026-12-14T11:50:00Z,5,5",
        "2026-12-14T12:00:00Z,1,1",
    ]
