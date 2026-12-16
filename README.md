# Río Rosario

**Qué buques cargan, esperan y se van del Gran Rosario, y cómo está el río Paraná que los
lleva.** Con datos propios, recolectados cada 10 minutos.

👉 **https://julianmmz.github.io/rio-rosario/**

![Página "Ahora": 15 buques de ultramar atracados, tarjetas de fondeados, navegando y altura del río, y el mapa en vivo del Paraná de Timbúes a Villa Constitución](docs/capturas/ahora.jpg)

Por los puertos del Gran Rosario, de Timbúes a Villa Constitución, sale buena parte de la
exportación de granos y aceites de la Argentina. Aun así, casi nadie sabe qué buques pasan
frente a la costanera, cuánto esperan fondeados ni con cuánta carga se van. Este proyecto
junta los datos para mostrarlo: la señal AIS de cada buque y la altura del río desde 1900.

## Qué muestra

- **Ahora:** cuántos buques de ultramar están atracados y en qué terminal, cuáles esperan
  fondeados y hace cuánto, y un mapa en vivo. Al tocar un buque se abre su ficha: destino,
  calado, datos del registro, foto si hay una libre, y el recorrido de sus últimos 60 días
  dibujado en el mapa.
- **Buques:** las escalas del último mes. Por terminal: cuántos atracaron, cuánto esperaron
  fondeados, cuántas horas estuvieron en el muelle y con qué calado salieron. Banderas,
  destinos por país y las últimas zarpadas.
- **El río:** la altura de hoy comparada con lo habitual para la fecha desde 1900, el
  pronóstico del INA, el último año en un gráfico y las mayores crecidas y bajantes.

![Página "Buques": tabla por terminal, banderas y destinos de los buques que zarparon](docs/capturas/buques.jpg)

![Página "El río": 4,89 m, muy alta para la fecha, con el gráfico del último año contra el rango habitual](docs/capturas/rio.jpg)

## Cómo funciona

Sin servidores: todo corre en GitHub Actions, disparado por [cron-job.org](https://cron-job.org)
(el cron de GitHub se atrasa o se saltea corridas), y la página es estática en GitHub Pages.

```mermaid
flowchart LR
    cron[cron-job.org] -->|cada 10 min| buques[Recolector de buques]
    cron -->|una vez por día| rio[Recolector del río]
    ow[(Open Waters AIS)] --> buques
    ina[(INA)] --> rio
    buques -->|posiciones crudas| privado[(Repo privado)]
    privado --> escalas[Escalas y estado actual]
    escalas -->|sin posiciones| publico[(data/ en este repo)]
    rio --> publico
    publico --> web[Página en GitHub Pages]
    ow -.->|mapa y recorridos, directo al navegador| web
```

1. **Recolección.** Cada 10 minutos, una foto de los buques en la zona desde
   [Open Waters AIS](https://openwaters.io/ais/). Se guarda solo lo que cambió (un CSV por
   día). El río, una vez por día desde el [INA](https://www.argentina.gob.ar/ina). Los
   recolectores usan solo la biblioteca estándar de Python.
2. **Escalas.** De las fotos sueltas a la historia de cada buque: llega, fondea, atraca,
   zarpa. Las terminales salen de los muelles de OpenStreetMap.
3. **Publicación.** El estado actual (`ahora.json`) y las escalas del mes (`escalas/*.csv`)
   se commitean en este repo después de cada foto. La página los lee directo del repo.

### Decisiones que valen la pena contar

- **Las posiciones no se publican.** La licencia de AISHub, una de las redes de receptores,
  permite mostrar los buques y publicar datos derivados, pero no pasar a terceros posiciones
  ni recorridos. Por eso las fotos crudas van a un repo privado y acá solo hay derivados (en
  qué terminal está cada buque, cuánto esperó), con un test que verifica que no se cuele
  ninguna coordenada. El mapa en vivo y los recorridos los pide el navegador de cada
  visitante directo a Open Waters, con su crédito.
- **El estado sale de la posición y la velocidad, no de lo que declara el buque.** El
  estado de navegación AIS ("amarrado", "fondeado") lo carga la tripulación y a veces dice
  "amarrado" en medio del río. Un buque está atracado si está quieto a menos de 200 m de un
  muelle; fondeado, si está quieto en otro lado.
- **Las escalas se validaron contra otra fuente.** Se cruzaron con los recorridos de Open
  Waters, que tienen más resolución que las fotos de 10 minutos: las 16 zarpadas coinciden
  con una diferencia de 1 a 5 minutos, y el comienzo de los atraques, entre −7 y +11 minutos
  en 11 de 14 casos. El cruce encontró dos errores, que se corrigieron: un buque que baja
  frente a Rosario deja de oírse 40 minutos y reaparece 15 km más abajo, y en Pueblo Esther
  hay amarrados que no se oyen por 12 horas.
- **El calado sirve para medir la carga.** 11 de 13 buques que cargaron y zarparon
  actualizaron su calado al salir: de 6–8 m a 9,5–10,7 m, cerca de la profundidad del canal.
  Con meses de datos, la idea es ver cuánto menos cargan cuando el río baja.
- **Cada cifra dice con cuántos casos se calcula.** Con pocos días de datos, la página
  muestra "pocos datos (2)" en vez de un promedio que no significa nada.
- **Lo habitual del río, desde 1900.** Para cada día del año, el rango entre los percentiles
  10 y 90 de todos los años anteriores, en una ventana de ±7 días. Las crecidas y bajantes
  usan los niveles oficiales del INA (alerta 5 m, aguas bajas 1,64 m).
- **Página liviana.** TypeScript sin framework, gráficos SVG hechos a mano y tablas que se
  leen con lector de pantalla. Medido que nada se mueve al cargar en computadora (también con
  Windows al 125 %) y celular, en modo claro y oscuro.

## Datos abiertos

Todo lo de `data/` se puede usar citando las fuentes:

| Archivo | Qué tiene | Se actualiza |
|---|---|---|
| `data/rio/rosario_diaria.csv` | Altura del río en Rosario, un dato por día desde 1900 | una vez por día |
| `data/rio/rosario_horaria.csv` | Altura horaria de la estación automática, desde 2023 | una vez por día |
| `data/rio/pronostico.json` | Último pronóstico del INA | una vez por día |
| `data/escalas/AAAA-MM.csv` | Una fila por escala: llegada, salida, terminales, espera, horas en el muelle, calado al llegar y al salir, destino | cada 10 min |
| `data/ahora.json` | Estado actual: buques por terminal, fondeados y navegando | cada 10 min |
| `data/terminales.geojson` | Muelles de las 47 terminales, de norte a sur | a mano |

Las columnas de las escalas están explicadas en
[`src/rio_rosario/publicar_escalas.py`](src/rio_rosario/publicar_escalas.py). Los momentos
van en UTC.

## Estado y límites

- Los buques se recolectan desde el 13 de diciembre de 2026: las estadísticas de la página
  "Buques" todavía se apoyan en pocos días.
- La cobertura depende de redes voluntarias de receptores. Una de ellas, aisstream.io,
  cierra el 31/12/2026; hoy ningún buque llega solo por ella, pero aporta parte de las
  actualizaciones, así que habrá más huecos. Se va a medir en enero.
- Los empujadores y convoyes de barcazas (sin número IMO) se muestran aparte: su escala es
  otra cosa.
- Algunos muelles no tienen nombre en OpenStreetMap y quedan "sin identificar".
- El destino y el calado los carga la tripulación a mano: pueden estar desactualizados.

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
[docs/disparo-externo.md](docs/disparo-externo.md) y el diseño, en [docs/diseno.md](docs/diseno.md).

## Fuentes y créditos

- Altura del río y pronóstico: [Instituto Nacional del Agua](https://www.argentina.gob.ar/ina),
  sistema de alerta hidrológico (escalas de Prefectura Naval Argentina y red hidrológica
  nacional), CC BY 4.0.
- Buques: [Open Waters AIS](https://openwaters.io/ais/), con datos de
  [AISHub](https://www.aishub.net), aisstream.io y otras redes, según la fuente de cada
  registro. Datos del registro de los buques: [Wikidata](https://www.wikidata.org) (CC0).
  Fotos: [Wikimedia Commons](https://commons.wikimedia.org), con el autor y la licencia de
  cada una.
- Terminales y mapa base: [OpenStreetMap](https://www.openstreetmap.org/copyright)
  (© colaboradores de OpenStreetMap, ODbL) y [OpenFreeMap](https://openfreemap.org).
  `data/terminales.geojson` es una base derivada bajo la misma licencia.

No usar para navegar.
