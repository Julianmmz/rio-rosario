import json

from test_escalas import FONDEADERO, MUELLE, RIO_ABAJO, TERMINALES, dato, m, sale

from rio_rosario.ahora import armar_ahora, ultima_altura
from rio_rosario.escalas import armar_escalas

REGISTRO = {
    "1": {"name": "UNO", "imo": "9000001", "flag": "PA", "type": "70", "length": "199"},
    "2": {"name": "DOS", "flag": "LR", "type": "80", "length": ""},
}


def ahora(eventos, fin=600):
    escalas = armar_escalas(eventos, TERMINALES, inicio=m(0), fin=m(fin))
    return armar_ahora(escalas, REGISTRO, TERMINALES, m(0), m(fin))


def test_atracados_fondeados_y_navegando():
    a = ahora(
        [
            dato(0, MUELLE, mmsi="1", calado=7.2, destino="AR SLO"),
            dato(0, RIO_ABAJO, sog=9, mmsi="2"),
            dato(100, FONDEADERO, mmsi="2"),
            dato(0, RIO_ABAJO, sog=9, mmsi="3"),
        ]
    )
    (terminal,) = a["terminales"]
    assert (terminal["id"], terminal["nombre"], terminal["localidad"]) == (
        "muelle-prueba",
        "Prueba",
        "Rosario",
    )
    assert terminal["buques"] == [
        {
            "mmsi": "1",
            "nombre": "UNO",
            "bandera": "PA",
            "tipo": "carga",
            "eslora": 199.0,
            "fluvial": False,
            "calado": 7.2,
            "destino": "AR SLO",
            "desde": "2026-12-14T12:00:00Z",
            "desde_antes": True,
        }
    ]
    (fondeado,) = a["fondeados"]
    assert (fondeado["nombre"], fondeado["tipo"], fondeado["eslora"]) == ("DOS", "tanquero", None)
    assert fondeado["fluvial"]  # sin IMO
    assert fondeado["desde"] == "2026-12-14T13:40:00Z" and not fondeado["desde_antes"]
    assert a["navegando"] == 1  # el 3 no está en el registro pero cuenta como navegando
    assert a["actualizado"] == "2026-12-14T22:00:00Z"


def test_los_que_dejaron_de_reportar_no_se_muestran():
    a = ahora([dato(0, MUELLE, mmsi="1"), sale(300, mmsi="1")])
    assert a["terminales"] == [] and a["fondeados"] == [] and a["navegando"] == 0


def test_nunca_publica_coordenadas():
    a = ahora([dato(0, MUELLE, mmsi="1"), dato(0, FONDEADERO, mmsi="2")])
    texto = json.dumps(a)
    for clave in ('"lat"', '"lon"', "coordinates", "-32.", "-60."):
        assert clave not in texto


def test_ultima_altura(tmp_path):
    archivo = tmp_path / "rio.csv"
    archivo.write_text("fecha,altura_m\n2026-12-12,4.86\n2026-12-13,4.87\n2026-12-14,\n")
    assert ultima_altura(archivo) == {"fecha": "2026-12-13", "altura": 4.87}
    assert ultima_altura(tmp_path / "no-existe.csv") is None
