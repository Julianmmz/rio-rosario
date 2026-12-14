from rio_rosario.osm import a_geojson, consulta, rol


def test_consulta_usa_la_zona_en_orden_de_overpass():
    q = consulta((-33.35, -60.9, -32.55, -60.2))
    assert "[bbox:-33.35,-60.9,-32.55,-60.2]" in q
    assert "out geom tags;" in q


def test_rol():
    assert rol({"man_made": "pier"}) == "muelle"
    assert rol({"seamark:type": "berth"}) == "muelle"
    assert rol({"seamark:type": "anchorage"}) == "fondeo"
    assert rol({"landuse": "port"}) == "puerto"
    assert rol({"seamark:type": "harbour"}) == "puerto"
    assert rol({"landuse": "industrial", "name": "Planta X"}) == "planta"
    assert rol({"man_made": "works", "name": "Planta Y"}) == "planta"
    assert rol({"place": "town", "name": "Timbúes"}) == "localidad"


def _way(id_, puntos, **tags):
    return {
        "type": "way",
        "id": id_,
        "tags": tags,
        "geometry": [{"lat": lat, "lon": lon} for lat, lon in puntos],
    }


def test_muelle_abierto_es_linea_y_puerto_cerrado_es_poligono():
    cuadrado = [(-32.7, -60.7), (-32.7, -60.69), (-32.71, -60.69), (-32.7, -60.7)]
    respuesta = {
        "elements": [
            _way(1, [(-32.7, -60.7), (-32.701, -60.699)], man_made="pier", name="Muelle Norte"),
            _way(2, cuadrado, landuse="port", name="Terminal X"),
            _way(3, cuadrado, man_made="pier"),  # muelle cerrado: sigue siendo línea
        ]
    }
    feats = {f["id"]: f for f in a_geojson(respuesta)["features"]}
    assert feats["way/1"]["geometry"]["type"] == "LineString"
    assert feats["way/1"]["geometry"]["coordinates"][0] == [-60.7, -32.7]  # lon, lat
    assert feats["way/1"]["properties"]["nombre"] == "Muelle Norte"
    assert feats["way/2"]["geometry"]["type"] == "Polygon"
    assert feats["way/3"]["geometry"]["type"] == "LineString"


def test_nodo_y_relacion_y_descartes():
    respuesta = {
        "elements": [
            {
                "type": "node",
                "id": 5,
                "lat": -33.0,
                "lon": -60.5,
                "tags": {"seamark:type": "anchorage"},
            },
            {
                "type": "relation",
                "id": 6,
                "tags": {"landuse": "port"},
                "members": [
                    {
                        "type": "way",
                        "role": "outer",
                        "geometry": [{"lat": -33, "lon": -60}, {"lat": -33.1, "lon": -60}],
                    },
                    {
                        "type": "way",
                        "role": "inner",
                        "geometry": [{"lat": -33, "lon": -60}, {"lat": -33.1, "lon": -60}],
                    },
                ],
            },
            {"type": "relation", "id": 7, "tags": {"landuse": "port"}, "members": []},
            _way(8, [(-32.7, -60.7)], man_made="pier"),  # un solo punto: se descarta
        ]
    }
    geo = a_geojson(respuesta)
    feats = {f["id"]: f for f in geo["features"]}
    assert set(feats) == {"node/5", "relation/6"}
    assert feats["node/5"]["properties"]["rol"] == "fondeo"
    assert len(feats["relation/6"]["geometry"]["coordinates"]) == 1  # solo el borde exterior
    assert "OpenStreetMap" in geo["attribution"]
