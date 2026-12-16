from datetime import UTC, datetime, timedelta

from rio_rosario.escalas import (
    ATRACADO,
    FONDEADO,
    NAVEGANDO,
    SIN_DATOS,
    Evento,
    Observacion,
    Tramo,
    armar_escalas,
    es_de_carga,
    estado_de,
    leer_eventos,
    suavizar,
)

# Una terminal con un muelle norte-sur en lon -60.70, entre lat -32.70 y -32.71.
TERMINALES = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "id": "muelle-prueba",
            "properties": {"nombre": "Prueba", "localidad": "Rosario"},
            "geometry": {"type": "LineString", "coordinates": [[-60.70, -32.70], [-60.70, -32.71]]},
        }
    ],
}
MUELLE = (-32.705, -60.7005)  # lat, lon a ~47 m del muelle
FONDEADERO = (-32.80, -60.65)  # a más de 10 km del muelle
RIO_ABAJO = (-33.20, -60.30)

T0 = datetime(2026, 12, 14, 12, 0, tzinfo=UTC)


def m(minutos: float) -> datetime:
    return T0 + timedelta(minutes=minutos)


def dato(minutos, lugar, sog=0.0, mmsi="1", nav=None, calado=None, destino=""):
    obs = Observacion(m(minutos), lugar[0], lugar[1], sog, nav, calado, destino)
    return Evento(m(minutos), "dato", mmsi, obs)


def sale(minutos, mmsi="1"):
    return Evento(m(minutos), "sale", mmsi)


def resumen(escala):
    return [(t.estado, t.terminal, int(t.duracion.total_seconds() // 60)) for t in escala.tramos]


def test_estado_por_posicion_y_velocidad():
    obs = Observacion(T0, *MUELLE, sog=0.1)
    assert estado_de(obs, TERMINALES) == (ATRACADO, "muelle-prueba")
    assert estado_de(Observacion(T0, *FONDEADERO, sog=0.2), TERMINALES) == (FONDEADO, None)
    assert estado_de(Observacion(T0, *MUELLE, sog=3.0), TERMINALES) == (NAVEGANDO, None)


def test_estado_sin_velocidad_usa_nav_status():
    assert estado_de(Observacion(T0, *FONDEADERO, nav_status=1), TERMINALES)[0] == FONDEADO
    assert estado_de(Observacion(T0, *FONDEADERO, nav_status=0), TERMINALES)[0] == NAVEGANDO


def test_nav_status_amarrado_lejos_del_muelle_es_fondeado():
    obs = Observacion(T0, *FONDEADERO, sog=0.0, nav_status=5)
    assert estado_de(obs, TERMINALES)[0] == FONDEADO


def test_escala_completa():
    eventos = [
        dato(0, RIO_ABAJO, sog=9, calado=7.0, destino="AR ROS"),
        dato(120, FONDEADERO, sog=0, calado=7.0),
        dato(120 + 60 * 24, MUELLE, sog=0, calado=7.0),  # un día fondeado
        dato(120 + 60 * 24 + 60 * 30, MUELLE, sog=0, calado=11.5),  # carga
        dato(120 + 60 * 60, RIO_ABAJO, sog=10, calado=11.5, destino="CN"),  # zarpa
        sale(120 + 60 * 60 + 90),
    ]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(10_000))
    assert resumen(e) == [
        (NAVEGANDO, None, 120),
        (FONDEADO, None, 60 * 24),
        (ATRACADO, "muelle-prueba", 60 * 36),
        (NAVEGANDO, None, 90),
    ]
    assert e.tipo == "carga"
    assert e.llegada == m(0) and e.llegada_vista
    assert e.salida == m(120 + 60 * 60 + 90) and e.salida_confirmada
    assert e.espera == timedelta(hours=24)
    assert e.en_muelle == timedelta(hours=36)
    assert e.terminales == ["muelle-prueba"]
    assert (e.calado_llegada, e.calado_salida, e.destino) == (7.0, 11.5, "CN")


def test_buque_que_ya_estaba_y_sigue_en_la_zona():
    (e,) = armar_escalas([dato(0, MUELLE)], TERMINALES, inicio=m(0), fin=m(600))
    assert not e.llegada_vista
    assert e.salida is None and not e.salida_confirmada
    assert resumen(e) == [(ATRACADO, "muelle-prueba", 600)]
    assert e.espera == timedelta()


def test_hueco_corto_en_el_mismo_lugar_es_la_misma_escala_y_se_absorbe():
    # Quieto antes y después en el mismo lugar: el hueco cuenta como fondeado.
    eventos = [dato(0, FONDEADERO), sale(60), dato(60 + 180, FONDEADERO)]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(600))
    assert resumen(e) == [(FONDEADO, None, 600)]
    assert e.tipo == "espera" and e.espera is None


def test_hueco_en_el_muelle_suma_horas_en_muelle():
    eventos = [dato(0, MUELLE), sale(100), dato(150, MUELLE), sale(160), dato(170, MUELLE)]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(300))
    assert resumen(e) == [(ATRACADO, "muelle-prueba", 300)]
    assert e.en_muelle == timedelta(minutes=300)


def test_hueco_entre_estados_distintos_queda_sin_datos():
    eventos = [dato(0, FONDEADERO), sale(60), dato(120, MUELLE)]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(300))
    assert resumen(e) == [
        (FONDEADO, None, 60),
        (SIN_DATOS, None, 60),
        (ATRACADO, "muelle-prueba", 180),
    ]


def test_navegando_reaparece_mas_lejos_es_la_misma_escala():
    # Caso real (PORT FUKUOKA, 14/12): bajando a 12 nudos se perdió 40 min frente a
    # Rosario y reapareció a 15 km. Cabe en lo que se navega en ese tiempo.
    rosario, villa_gdor_galvez = (-32.95008, -60.62315), (-33.05681, -60.55503)
    eventos = [
        dato(0, MUELLE),
        dato(60, rosario, sog=12),
        sale(90),
        dato(100, villa_gdor_galvez, sog=11),
    ]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(110))
    assert [t.estado for t in e.tramos] == [ATRACADO, NAVEGANDO, SIN_DATOS, NAVEGANDO]


def test_hueco_largo_separa_escalas_y_la_primera_no_tiene_salida_confirmada():
    eventos = [dato(0, MUELLE), sale(120), dato(120 + 60 * 49, MUELLE)]
    primera, segunda = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(4000))
    assert primera.salida == m(120) and not primera.salida_confirmada
    assert segunda.llegada == m(120 + 60 * 49)


def test_quieto_que_no_se_oye_12_horas_en_el_mismo_lugar_es_la_misma_escala():
    # Caso real (APOGEE SPIRIT en Pueblo Esther, 14/12): 12 h sin oírse, misma posición.
    eventos = [dato(0, MUELLE), sale(60), dato(60 + 12 * 60, MUELLE)]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(1000))
    assert resumen(e) == [(ATRACADO, "muelle-prueba", 1000)]


def test_quieto_que_reaparece_arrancando_en_el_mismo_lugar_es_la_misma_escala():
    # Caso real (ENRICO H en San Lorenzo, 14/12): 11 h sin oírse y reaparece a 0,7 nudos.
    eventos = [
        dato(0, MUELLE),
        sale(60),
        dato(60 + 11 * 60, MUELLE, sog=0.7),
        dato(800, RIO_ABAJO, sog=10),
    ]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(900))
    # No se sabe cuándo arrancó: el hueco queda "sin datos".
    assert [t.estado for t in e.tramos] == [ATRACADO, SIN_DATOS, NAVEGANDO]


def test_hueco_de_7_horas_navegando_separa_escalas():
    eventos = [dato(0, FONDEADERO, sog=8), sale(30), dato(30 + 7 * 60, FONDEADERO, sog=8)]
    assert len(armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(1000))) == 2


def test_quieto_desaparecido_hace_10_horas_sigue_abierta():
    eventos = [dato(0, MUELLE), sale(60)]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(60 + 10 * 60))
    assert e.salida is None


def test_reaparece_lejos_es_otra_escala():
    eventos = [dato(0, MUELLE), sale(60), dato(90, RIO_ABAJO, sog=8)]
    assert len(armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(600))) == 2


def test_desaparecido_hace_poco_sigue_abierta():
    eventos = [dato(0, MUELLE), sale(60)]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(120))
    assert e.salida is None
    assert resumen(e) == [(ATRACADO, "muelle-prueba", 60)]


def test_transito_y_varios_buques_en_orden_de_llegada():
    eventos = [
        dato(0, RIO_ABAJO, sog=10, mmsi="2"),
        dato(5, FONDEADERO, sog=0, mmsi="1"),
        dato(60, MUELLE, sog=10, mmsi="2"),
        sale(120, mmsi="2"),
    ]
    a, b = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(1000))
    assert (a.mmsi, a.tipo, a.salida_confirmada) == ("2", "transito", True)
    assert (b.mmsi, b.tipo) == ("1", "espera")


def test_suavizar_quieto_corto_y_navegacion_corta():
    def t(estado, desde, hasta, terminal=None):
        return Tramo(estado, m(desde), m(hasta), terminal)

    tramos = [
        t(NAVEGANDO, 0, 60),
        t(FONDEADO, 60, 70),  # 10 min quieto: no cuenta
        t(NAVEGANDO, 70, 100),
        t(ATRACADO, 100, 400, "x"),
        t(NAVEGANDO, 400, 410),  # 0,6 nudos un rato: sigue atracado
        t(ATRACADO, 410, 900, "x"),
    ]
    assert [(x.estado, x.desde, x.hasta) for x in suavizar(tramos)] == [
        (NAVEGANDO, m(0), m(100)),
        (ATRACADO, m(100), m(900)),
    ]


def test_muchas_filas_cortas_quieto_es_un_solo_tramo():
    # Un amarrado que se mece genera filas cada 10 min: no son "quietos cortos".
    eventos = [
        dato(minutos, FONDEADERO, sog=0.1 * (minutos % 20 == 0)) for minutos in range(0, 60, 10)
    ]
    (e,) = armar_escalas(eventos, TERMINALES, inicio=m(-10), fin=m(60))
    assert resumen(e) == [(FONDEADO, None, 60)]


def test_navegacion_corta_entre_terminales_distintas_no_se_absorbe():
    tramos = [
        Tramo(ATRACADO, m(0), m(100), "a"),
        Tramo(NAVEGANDO, m(100), m(110)),
        Tramo(ATRACADO, m(110), m(300), "b"),
    ]
    assert [x.estado for x in suavizar(tramos)] == [ATRACADO, NAVEGANDO, ATRACADO]


def test_es_de_carga():
    assert es_de_carga({"type": "70", "length": ""})
    assert es_de_carga({"type": "84", "length": ""})
    assert not es_de_carga({"type": "52", "length": "30"})  # remolcador
    assert es_de_carga({"type": "", "length": "190"})
    assert not es_de_carga({"type": "", "length": ""})
    assert not es_de_carga(None)


def test_leer_eventos(tmp_path):
    archivo = tmp_path / "buques" / "2026" / "12" / "2026-12-14.csv"
    archivo.parent.mkdir(parents=True)
    archivo.write_text(
        "ts,evento,mmsi,lat,lon,sog,cog,heading,nav_status,draught,destination,eta,seen,source\n"
        "2026-12-14T12:00:00Z,dato,1,-32.7,-60.7,0.1,,,5,6.9,AR ROS,,,aishub\n"
        "2026-12-14T12:10:00Z,dato,2,-32.8,-60.6,,,,,,,,,aishub\n"
        "2026-12-14T12:20:00Z,sale,1,,,,,,,,,,,\n",
        encoding="utf-8",
    )
    a, b, c = leer_eventos(tmp_path)
    assert a.obs == Observacion(T0, -32.7, -60.7, 0.1, 5, 6.9, "AR ROS")
    assert b.obs is not None and b.obs.sog is None and b.obs.nav_status is None
    assert (c.evento, c.mmsi, c.obs, c.ts) == ("sale", "1", None, m(20))
