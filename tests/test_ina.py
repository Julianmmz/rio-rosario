from datetime import date
from urllib.parse import parse_qs

import pytest

from rio_rosario import ina
from rio_rosario.almacen_rio import fusionar, guardar_serie, leer_serie


def test_url_datos_usa_el_formato_de_la_api():
    url = ina.url_datos(34, date(2026, 12, 1), date(2026, 12, 15))
    assert url.startswith("https://alerta.ina.gob.ar/pub/datos/datos&")
    params = parse_qs(url.split("&", 1)[1])
    assert params["siteCode"] == ["34"] and params["varId"] == ["2"]
    assert params["timeStart"] == ["2026-12-01"] and params["format"] == ["json"]


def test_tramos_cubren_el_rango_sin_huecos_ni_solapamientos():
    partes = ina.tramos(date(2026, 1, 1), date(2026, 1, 10), 4)
    assert partes == [
        (date(2026, 1, 1), date(2026, 1, 4)),
        (date(2026, 1, 5), date(2026, 1, 8)),
        (date(2026, 1, 9), date(2026, 1, 10)),
    ]
    assert ina.tramos(date(2026, 1, 1), date(2026, 1, 1), 4) == [(date(2026, 1, 1),) * 2]


def test_historial_diario_entra_en_el_limite_de_la_api():
    for a, b in ina.tramos(ina.INICIO_DIARIA, date(2030, 1, 1), ina.DIAS_POR_TRAMO_DIARIA):
        assert (b - a).days + 1 < 20_000
    # 24 datos por día en la horaria.
    assert ina.DIAS_POR_TRAMO_HORARIA * 24 < 20_000


def test_parsear_alturas():
    respuesta = {
        "data": [
            {"timestart": "2026-12-12T00:00:00", "valor": 4.86},
            {"timestart": "2026-12-13T00:00:00", "valor": None},
        ]
    }
    assert ina.parsear_alturas(respuesta) == {"2026-12-12T00:00:00": 4.86}


def test_sin_resultados_es_serie_vacia_y_otro_error_falla():
    vacio = {"title": "Mensaje de error", "mensaje": "No se encontraron resultados que coincidan"}
    assert ina.parsear_alturas(vacio) == {}
    with pytest.raises(ina.ErrorINA):
        ina.parsear_alturas({"title": "Mensaje de error", "mensaje": "Falta parametro calId"})


def test_pronostico_toma_la_ultima_corrida_y_agrupa_por_fecha():
    corridas = {
        "data": [
            {"seriesid": 3412, "corid": 10, "forecastdate": "2026-12-04T00:00:00"},
            {"seriesid": 3412, "corid": 11, "forecastdate": "2026-12-11T00:00:00"},
        ]
    }
    corrida = ina.ultima_corrida(corridas)
    assert corrida["corid"] == 11
    valores = {
        "data": [
            {"timestart": "2026-12-15T00:00:00", "valor": 4.9},
            {"timestart": "2026-12-15T00:00:00", "valor": 4.5},
            {"timestart": "2026-12-15T00:00:00", "valor": 4.78},
        ]
    }
    prono = ina.parsear_pronostico(corrida, valores)
    assert prono["emitido"] == "2026-12-11T00:00:00"
    assert prono["fechas"] == [{"fecha": "2026-12-15", "valores": [4.5, 4.78, 4.9]}]


def test_sin_corridas():
    assert ina.ultima_corrida({"data": []}) is None


def test_fusionar_agrega_y_corrige():
    serie, cambios = fusionar(
        {"2026-12-01": 4.9, "2026-12-02": 4.8}, {"2026-12-02": 4.85, "2026-12-03": 4.7}
    )
    assert serie == {"2026-12-01": 4.9, "2026-12-02": 4.85, "2026-12-03": 4.7}
    assert cambios == 2
    assert fusionar(serie, {"2026-12-03": 4.7})[1] == 0


def test_serie_ida_y_vuelta_ordenada(tmp_path):
    ruta = tmp_path / "rio" / "diaria.csv"
    guardar_serie(ruta, "fecha", {"2026-12-02": 4.8, "1900-01-02": 3.1})
    assert ruta.read_text().splitlines() == ["fecha,altura_m", "1900-01-02,3.1", "2026-12-02,4.8"]
    assert leer_serie(ruta) == {"1900-01-02": 3.1, "2026-12-02": 4.8}
