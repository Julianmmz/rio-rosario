from urllib.parse import parse_qs, urlparse

import pytest

from rio_rosario.buques import ZONA, categoria_buque, parsear_buques, url_buques


def feature(mmsi=701000001, lon=-60.62, lat=-32.95, **props):
    base = {"mmsi": mmsi, "kind": "vessel", "name": "DONA MARIA", "sog": 0, "source": "aishub"}
    return {
        "type": "Feature",
        "geometry": {"type": "Point", "coordinates": [lon, lat]},
        "properties": base | props,
    }


def test_url_usa_la_zona_y_la_edad_maxima():
    url = urlparse(url_buques())
    params = parse_qs(url.query)
    assert url.netloc == "ais.openwaters.io"
    assert params["bbox"] == [",".join(f"{v:g}" for v in ZONA)]
    assert params["max_age"] == ["30m"]


def test_zona_cubre_rosario_san_lorenzo_y_villa_constitucion():
    lat_min, lon_min, lat_max, lon_max = ZONA
    for lat, lon in [(-32.95, -60.64), (-32.75, -60.72), (-33.23, -60.33)]:
        assert lat_min < lat < lat_max and lon_min < lon < lon_max


def test_parsear_toma_posicion_de_la_geometria_y_limpia_textos():
    (b,) = parsear_buques({"features": [feature(destination="AR ROS@@  ", name="  MARCO ")]})
    assert (b["lat"], b["lon"]) == (-32.95, -60.62)
    assert b["destination"] == "AR ROS"
    assert b["name"] == "MARCO"
    assert b["imo"] is None  # campo ausente queda en None


def test_parsear_redondea_coordenadas():
    (b,) = parsear_buques({"features": [feature(lon=-60.50118833333333, lat=-33.11797123)]})
    assert (b["lat"], b["lon"]) == (-33.11797, -60.50119)


def test_parsear_descarta_lo_que_no_es_buque_o_no_tiene_datos():
    sin_geometria = feature(mmsi=3)
    sin_geometria["geometry"] = None
    geojson = {
        "features": [
            feature(mmsi=1, kind="aton"),
            feature(mmsi=None),
            sin_geometria,
            feature(mmsi=2),
        ]
    }
    assert [b["mmsi"] for b in parsear_buques(geojson)] == [2]


def test_parsear_ordena_por_mmsi_y_tolera_respuesta_vacia():
    geojson = {"features": [feature(mmsi=9), feature(mmsi=4)]}
    assert [b["mmsi"] for b in parsear_buques(geojson)] == [4, 9]
    assert parsear_buques({}) == []


@pytest.mark.parametrize(
    ("tipo", "esperado"),
    [
        (None, "sin dato"),
        (0, "sin dato"),
        (70, "carga"),
        (79, "carga"),
        (84, "tanquero"),
        (52, "remolcador / empujador"),
        (31, "remolcador / empujador"),
        (60, "pasajeros"),
        (50, "práctico"),
        (99, "otro"),
    ],
)
def test_categoria_buque(tipo, esperado):
    assert categoria_buque(tipo) == esperado
