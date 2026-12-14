import pytest

from rio_rosario import geo


def linea(*puntos):
    return {"type": "LineString", "coordinates": [list(p) for p in puntos]}


def test_distancia_a_una_linea_en_metros():
    muelle = linea((-60.70, -32.70), (-60.70, -32.71))  # norte-sur, ~1,1 km
    # 0,001° de longitud al este son ~93 m.
    assert geo.distancia((-60.699, -32.705), muelle) == pytest.approx(93.4, abs=0.1)
    # Más allá de la punta: distancia a la punta.
    assert geo.distancia((-60.70, -32.69), muelle) == pytest.approx(1109, abs=1)


def test_distancia_a_punto_y_poligono():
    punto = {"type": "Point", "coordinates": [-60.7, -32.7]}
    assert geo.distancia((-60.7, -32.7), punto) == 0
    cuadrado = {
        "type": "Polygon",
        "coordinates": [[[-60.7, -32.7], [-60.69, -32.7], [-60.69, -32.71], [-60.7, -32.7]]],
    }
    assert geo.distancia((-60.695, -32.7), cuadrado) == pytest.approx(0, abs=0.01)


def test_largo_centro_y_distancia_entre():
    a = linea((-60.70, -32.70), (-60.70, -32.71))
    b = linea((-60.69, -32.70), (-60.69, -32.71))
    assert geo.largo(a) == pytest.approx(1109, abs=1)
    assert geo.centro(a) == pytest.approx((-60.70, -32.705))
    assert geo.distancia_entre(a, b) == pytest.approx(934, abs=1)


def test_geometria_desconocida():
    with pytest.raises(ValueError):
        geo.segmentos({"type": "GeometryCollection", "coordinates": []})
