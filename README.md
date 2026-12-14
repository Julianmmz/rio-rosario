# Río Rosario

Buques y altura del río Paraná frente a Rosario.

Por el Gran Rosario, de Timbúes a Villa Constitución, sale buena parte de la exportación
de granos de la Argentina, y aun así casi nadie sabe qué buques pasan frente a la
costanera, cuánto esperan ni con cuánta carga salen. Este proyecto junta datos propios
de los buques y de la altura del río para mostrarlo y analizarlo. Un ejemplo: cuánta
carga se pierde cuando el río baja.

> **Estado:** recolección en marcha y dos páginas en https://julianmmz.github.io/rio-rosario/:
> **Ahora** (qué buques están cargando, esperando y navegando) y **El río** (la altura de hoy
> comparada con lo habitual desde 1900, el pronóstico del INA y las mayores crecidas y
> bajantes). Lo que sigue está en [el diseño](docs/diseno.md).

## Datos

- **Altura del río** (`data/rio/`, públicos): escala diaria de Prefectura en Rosario desde
  1900, estación automática horaria desde 2023 y el último pronóstico del INA. Se
  actualizan una vez por día.
- **Buques:** una foto cada 10 minutos de los buques en la zona, con posición, estado,
  calado y destino. Las posiciones crudas se guardan en un repo privado, porque la
  licencia de la fuente no permite republicarlas. El proyecto publica lo que se deriva de
  ellas: escalas, tiempos de espera y estadísticas. `data/ahora.json` tiene el estado
  actual (en qué terminal está cada buque, sin coordenadas).

## Desarrollo

```bash
uv sync
uv run ruff format --check . && uv run ruff check . && uv run pytest
```

Recolectar a mano (sin dependencias externas):

```bash
PYTHONPATH=src python -m rio_rosario.recolectar_rio --carpeta data/rio
PYTHONPATH=src python -m rio_rosario.recolectar_buques --carpeta /tmp/buques
```

Página web (Vite + TypeScript, sin framework; en desarrollo lee `data/` local):

```bash
cd web && npm install && npm run dev
cd web && npm run format && npm test && npm run build
```

La puesta en marcha (tokens y disparo con cron-job.org) está en
[docs/disparo-externo.md](docs/disparo-externo.md).

## Fuentes y créditos

- Altura del río y pronóstico: [Instituto Nacional del Agua](https://www.argentina.gob.ar/ina),
  sistema de alerta hidrológico (escalas de Prefectura Naval Argentina y red hidrológica nacional).
- Terminales: muelles, plantas y localidades de
  [OpenStreetMap](https://www.openstreetmap.org/copyright) (© colaboradores de OpenStreetMap,
  ODbL). `data/terminales.geojson` es una base derivada bajo la misma licencia.
- Buques: [Open Waters AIS](https://openwaters.io/ais/), con datos de
  [AISHub](https://www.aishub.net) y otras redes, según la fuente de cada registro.
