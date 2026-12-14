import pytest

from rio_rosario.ais import CAJA_GRAN_ROSARIO, Resumen, categoria_buque, mensaje_suscripcion


def _posicion(mmsi, lat=-32.95, lon=-60.62, sog=8.5, nombre="DONA MARIA"):
    return {
        "MessageType": "PositionReport",
        "MetaData": {"MMSI": mmsi, "ShipName": nombre + "   "},
        "Message": {"PositionReport": {"UserID": mmsi, "Latitude": lat, "Longitude": lon, "Sog": sog}},
    }


def _estatico(mmsi, nombre="DONA MARIA", tipo=70, calado=10.4, destino="ROSARIO", a=150, b=40):
    return {
        "MessageType": "ShipStaticData",
        "MetaData": {"MMSI": mmsi},
        "Message": {
            "ShipStaticData": {
                "UserID": mmsi,
                "Name": nombre + "    ",  # AIS rellena con espacios
                "Type": tipo,
                "MaximumStaticDraught": calado,
                "Destination": destino,
                "Dimension": {"A": a, "B": b, "C": 10, "D": 22},
            }
        },
    }


def test_suscripcion_usa_la_caja_y_la_clave():
    msj = mensaje_suscripcion("abc")
    assert msj["APIKey"] == "abc"
    assert msj["BoundingBoxes"] == [CAJA_GRAN_ROSARIO]
    assert "PositionReport" in msj["FilterMessageTypes"]


def test_suscripcion_sin_clave_falla_antes_de_conectar():
    with pytest.raises(ValueError):
        mensaje_suscripcion("")


def test_caja_cubre_rosario():
    (lat1, lon1), (lat2, lon2) = CAJA_GRAN_ROSARIO
    lat_rosario, lon_rosario = -32.95, -60.64  # Monumento a la Bandera, aprox.
    assert min(lat1, lat2) < lat_rosario < max(lat1, lat2)
    assert min(lon1, lon2) < lon_rosario < max(lon1, lon2)


@pytest.mark.parametrize(
    ("tipo", "esperado"),
    [(None, "sin dato"), (0, "sin dato"), (70, "carga"), (79, "carga"), (84, "tanquero"),
     (52, "remolcador / empujador"), (31, "remolcador / empujador"), (60, "pasajeros"), (99, "otro")],
)
def test_categoria_buque(tipo, esperado):
    assert categoria_buque(tipo) == esperado


def test_resumen_combina_posicion_y_datos_estaticos():
    r = Resumen()
    r.procesar(_posicion(701000001))
    r.procesar(_posicion(701000001, lat=-32.96, sog=9.0))
    r.procesar(_estatico(701000001))

    assert len(r.buques) == 1
    b = r.buques[701000001]
    assert b.posiciones == 2
    assert b.ultima_lat == -32.96 and b.velocidad_nudos == 9.0
    assert b.nombre == "DONA MARIA"  # sin los espacios de relleno de AIS
    assert b.eslora_m == 190 and b.calado_m == 10.4 and b.destino == "ROSARIO"
    assert r.mensajes_por_tipo == {"PositionReport": 2, "ShipStaticData": 1}


def test_datos_vacios_no_pisan_los_buenos():
    r = Resumen()
    r.procesar(_estatico(1, calado=10.4, destino="ROSARIO"))
    r.procesar(_estatico(1, calado=0, destino="", a=0, b=0))
    b = r.buques[1]
    assert b.calado_m == 10.4 and b.destino == "ROSARIO" and b.eslora_m == 190


def test_error_del_servicio_queda_registrado():
    r = Resumen()
    r.procesar({"error": "Api Key Is Not Valid"})
    assert r.errores == ["Api Key Is Not Valid"]
    assert not r.buques


def test_mensaje_sin_mmsi_se_cuenta_pero_no_crea_buque():
    r = Resumen()
    r.procesar({"MessageType": "PositionReport", "Message": {"PositionReport": {}}})
    assert r.mensajes_por_tipo == {"PositionReport": 1}
    assert not r.buques


def test_markdown_ordena_por_eslora_y_muestra_totales():
    r = Resumen()
    r.procesar(_estatico(1, nombre="CHICO", a=20, b=5, tipo=52))
    r.procesar(_estatico(2, nombre="GRANDE", a=180, b=45))
    md = r.a_markdown(15)
    assert "Buques distintos: **2**" in md
    assert md.index("GRANDE") < md.index("CHICO")
    assert "remolcador / empujador" in md


def test_a_dict_incluye_categoria():
    r = Resumen()
    r.procesar(_estatico(1, tipo=84))
    d = r.a_dict()
    assert d["cantidad_buques"] == 1
    assert d["buques"][0]["categoria"] == "tanquero"
