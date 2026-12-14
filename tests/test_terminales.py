from rio_rosario.terminales import (
    SIN_IDENTIFICAR,
    armar_terminales,
    normalizar,
    terminal_de,
)

# ~93 m por milésima de grado de longitud y ~111 m por milésima de latitud.


def feat(id_, rol, coords, nombre=None, tipo="LineString"):
    return {
        "type": "Feature",
        "id": id_,
        "geometry": {"type": tipo, "coordinates": coords},
        "properties": {"rol": rol, "nombre": nombre, "tags": {}},
    }


def muelle(id_, lat, lon=-60.70, largo_lat=0.002, nombre=None):
    """Muelle norte-sur de ~220 m que empieza en (lon, lat)."""
    return feat(id_, "muelle", [[lon, lat], [lon, lat - largo_lat]], nombre)


def planta(id_, lat, nombre, lon=-60.703):
    return feat(id_, "planta", [lon, lat], nombre, tipo="Point")


def localidad(nombre, lat, lon=-60.75, place="town"):
    f = feat(f"node/{nombre}", "localidad", [lon, lat], nombre, tipo="Point")
    f["properties"]["tags"] = {"place": place}
    return f


def armar(*features, ajustes=None):
    t = armar_terminales({"features": list(features)}, ajustes)
    return {f["id"]: f["properties"] for f in t["features"]}


def test_normalizar_une_variantes():
    assert normalizar("Cofco International Argentina S.A") == normalizar(
        "COFCO International Argentina S.A."
    )
    assert normalizar("Vicentín") == "vicentin"


def test_muelle_toma_el_nombre_de_la_planta_cercana_y_la_localidad():
    t = armar(
        muelle("way/1", -32.70),
        planta("node/p", -32.701, "Aceitera X"),
        localidad("San Lorenzo", -32.70),
    )
    assert list(t) == ["aceitera-x-san-lorenzo"]
    assert t["aceitera-x-san-lorenzo"]["muelles"] == ["way/1"]
    assert t["aceitera-x-san-lorenzo"]["largo_m"] == 222


def test_localidad_ignora_barrios():
    t = armar(
        muelle("way/1", -32.70),
        localidad("Centro", -32.70, place="suburb"),
        localidad("San Lorenzo", -32.75),
    )
    assert [p["localidad"] for p in t.values()] == ["San Lorenzo"]


def test_planta_lejana_deja_el_muelle_sin_identificar():
    t = armar(muelle("way/1", -32.70), planta("node/p", -32.70, "Aceitera X", lon=-60.66))
    assert [p["nombre"] for p in t.values()] == [SIN_IDENTIFICAR]


def test_nombre_propio_del_muelle_solo_si_no_hay_planta():
    con_planta = armar(
        muelle("way/1", -32.70, nombre="Muelle 2"), planta("node/p", -32.701, "Planta Y")
    )
    assert [p["nombre"] for p in con_planta.values()] == ["Planta Y"]
    sin_planta = armar(muelle("way/1", -32.70, nombre="Muelle Renova Sur"))
    assert [p["nombre"] for p in sin_planta.values()] == ["Muelle Renova Sur"]


def test_descarta_cortos_puntos_y_nauticos():
    t = armar(
        muelle("way/corto", -32.70, largo_lat=0.0003),  # ~33 m
        feat("node/9", "muelle", [-60.7, -32.7], tipo="Point"),
        muelle("way/club", -32.80),
        planta("node/c", -32.801, "Club Náutico Z"),
    )
    assert t == {}


def test_misma_empresa_en_dos_lugares_son_dos_terminales():
    t = armar(
        muelle("way/1", -32.60),
        planta("node/a", -32.601, "Cofco S.A"),
        muelle("way/2", -32.70),
        planta("node/b", -32.701, "COFCO S.A."),
        muelle("way/3", -32.703),  # sigue al way/2 y a <400 m de la planta: misma terminal
        localidad("Timbúes", -32.60),
        localidad("San Lorenzo", -32.70),
    )
    assert sorted(t) == ["cofco-s-a-san-lorenzo", "cofco-s-a-timbues"]
    assert t["cofco-s-a-san-lorenzo"]["muelles"] == ["way/2", "way/3"]


def test_orden_norte_a_sur_e_ids_unicos():
    t = armar_terminales(
        {
            "features": [
                muelle("way/sur", -33.10),
                muelle("way/norte", -32.60),
            ]
        }
    )
    ids = [f["id"] for f in t["features"]]
    assert ids == ["muelle-sin-identificar", "muelle-sin-identificar-2"]
    assert t["features"][0]["properties"]["muelles"] == ["way/norte"]
    assert "OpenStreetMap" in t["attribution"]


def test_ajustes_manuales():
    t = armar(
        muelle("way/1", -32.70),
        planta("node/p", -32.701, "Aceitera X S.A."),
        muelle("way/2", -32.90),
        muelle("way/3", -33.00),
        ajustes={
            "renombrar": {"Aceitera X S.A.": "Aceitera X"},
            "nombrar_muelles": {"way/2": "Terminal Verificada"},
            "excluir_muelles": ["way/3"],
        },
    )
    assert sorted(p["nombre"] for p in t.values()) == ["Aceitera X", "Terminal Verificada"]


def test_terminal_de_un_buque():
    t = armar_terminales({"features": [muelle("way/1", -32.70), planta("node/p", -32.701, "X")]})
    assert terminal_de((-60.7012, -32.701), t) == "x"  # ~110 m al oeste
    assert terminal_de((-60.7020, -32.701), t) == "x"  # ~190 m: amarrado lejos del muelle
    assert terminal_de((-60.6970, -32.701), t) is None  # ~280 m al este
