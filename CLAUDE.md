# CLAUDE.md: contexto del proyecto Río Rosario

## Qué es

Proyecto de portfolio de Julián (GitHub: Julianmmz). Datos propios de buques (AIS) y de la
altura del río Paraná en el Gran Rosario, con página web y análisis: qué buques esperan,
cargan y se van, y cómo afecta el río a cuánto cargan. Diseño aprobado en `docs/diseno.md`.
Hermano de Mi Bici Pronóstico (github.com/Julianmmz/mibici-pronostico): se copian sus
convenciones (layout `src/`, uv, CSV por día, cron-job.org, stack web).

## Convenciones

- Código, comentarios, commits y docs en español. Lógica nueva con tests.
- Autor de commits: `Julian Muñoz <97453263+Julianmmz@users.noreply.github.com>`.
- Cambios de interfaz de a un paso; probar como en producción (compilado, varios tamaños,
  escala de Windows al 125 %, celular).
- Secretos: los carga Julián directo en GitHub o cron-job.org. Nunca en el chat ni en el código.
- Desde el entorno de Claude solo se pueden crear repos privados: Julián los hace públicos.

## Repos

- `Julianmmz/rio-rosario` (este, se hace público): código y datos publicables (`data/rio/`).
- `Julianmmz/rio-rosario-datos` (**privado**): posiciones crudas de buques. Es privado por la
  licencia de AISHub (ver más abajo). Lo escribe el workflow con el secret `DATOS_TOKEN`.

## Arquitectura actual (v0.5: recolección, escalas, páginas "El río", "Ahora" y "Buques")

- Python 3.12+, `uv`, `ruff` (format + check), `pytest`. Los recolectores usan **solo la
  biblioteca estándar**: el workflow no instala nada.
- `src/rio_rosario/red.py`: `get_json` con User-Agent (`RIO_USER_AGENT`, por defecto
  `rio-rosario/0.1`) y reintentos ante 5xx o errores de red.
- `src/rio_rosario/buques.py`: URL de Open Waters, zona, `parsear_buques` (campos planos,
  textos AIS limpios, coordenadas con 5 decimales) y `categoria_buque`.
- `src/rio_rosario/almacen_buques.py`: guarda en el repo privado.
  - `buques/AAAA/MM/AAAA-MM-DD.csv` (día en hora argentina): la primera observación del día
    guarda todos los buques; después solo filas `dato` cuando cambia la firma (posición
    redondeada a ~10 m, velocidad, estado, calado, destino) y `sale` cuando un buque deja
    de reportar (más de 30 min sin datos, por `max_age`).
  - `capturas/…`: una fila por consulta exitosa (para distinguir "sin buques" de "sin datos").
    Desde el 16/12/2026, también cuántos buques llegaron por `aishub`, `aisstream` y `otras`
    (el `source` del último reporte de cada uno), para comparar antes y después del cierre de
    aisstream. Un archivo empezado con las 3 columnas viejas las mantiene hasta el otro día.
  - `registro.csv`: datos fijos por MMSI; un vacío no pisa un dato conocido.
  - `estado.json`: última firma de cada buque.
- `src/rio_rosario/ina.py` + `almacen_rio.py` + `recolectar_rio.py`: alturas y pronóstico.
  La primera vez baja todo el historial (unos 40 s); después revisa los últimos 30 días,
  porque el INA carga y corrige con atraso. Un valor nuevo pisa al anterior.
  - `data/rio/rosario_diaria.csv` (fecha, altura_m): 46.211 días entre 1900 y 2026, con 3
    huecos de más de 5 días (1910, 1926, 2024). Mínimo −1,39 m (10/09/1944), máximo
    6,43 m (14/05/1998).
  - `data/rio/rosario_horaria.csv` (momento, altura_m), desde 2023.
  - `data/rio/pronostico.json`: última corrida.
- `src/rio_rosario/geo.py`: distancias en metros con geometría plana (factores fijos de
  grados a metros a 33° S, los mismos que Mi Bici; error < 0,5 % a escala de km).
- `src/rio_rosario/osm.py`: baja de Overpass muelles, puertos, plantas industriales con
  nombre y localidades a `data/osm/puertos_crudo.geojson`. Reintenta y prueba un espejo
  (el principal da 502 seguido). Solo corre en Actions.
- `src/rio_rosario/terminales.py`: arma `data/terminales.geojson` (47 terminales al
  14/12/2026), de norte a sur, con id estable (`nombre-localidad`). Reglas en el docstring:
  muelles de 60 m o más sin clubes; nombre de la planta o el puerto a menos de 400 m;
  agrupados por nombre y a menos de 1,5 km; localidad = ciudad o pueblo más cercano (no la
  jurisdicción). `terminal_de(punto)` da la terminal a menos de 200 m. Correcciones a mano
  en `data/terminales_ajustes.json` (`renombrar`, `nombrar_muelles`, `excluir_muelles`),
  **solo con fuente verificable**: no inventar nombres de memoria.
- `src/rio_rosario/escalas.py`: arma las escalas de buques de carga y tanqueros
  (`es_de_carga`: tipo AIS 70–89, o sin tipo y ≥ 100 m) con los CSV del repo privado.
  `es_fluvial`: sin IMO (empujadores y convoyes de barcazas AR/PY/BO); van marcados y la
  página los muestra aparte (decisión de Julián, 16/12/2026). Reglas en el docstring:
  - Estado por posición y velocidad, no por `nav_status` (la tripulación lo carga mal):
    `atracado` quieto (≤ 0,5 nudos) a ≤ 200 m de una terminal, `fondeado` quieto en otro
    lado, `navegando` el resto. Sin velocidad, usa el `nav_status` (1 o 5 = quieto).
  - Una escala termina cuando el buque deja de reportar y no vuelve (si vuelve, tramo
    `sin datos`). "Vuelve" = en menos de 6 h y a menos de 10 km más lo que se navega a
    15 nudos desde su último reporte (un buque que baja frente a Rosario se pierde 40 min y
    reaparece a 15 km); o, si estaba quieto, en menos de 48 h a menos de 1 km (amarrados de
    Pueblo Esther y Villa Constitución que no se oyen por 12 h). Un `sin datos` entre dos
    quietos iguales se absorbe (si no, las horas en muelle salían cortas). Salida
    "confirmada" si desapareció navegando.
  - Suavizado: se unen tramos iguales, los quietos de menos de 30 min pasan a navegación
    y una navegación de menos de 30 min entre dos tramos iguales se absorbe. **Unir
    primero**: cada fila dura lo que tarda en cambiar algo (a veces 10 min) y sin unir,
    todo buque amarrado salía como "navegando" (error encontrado con datos reales).
  - Resultado: tipo (`carga` si atracó, `espera` si solo fondeó, `transito`), terminales,
    espera (tiempo fondeado antes del primer atraque), horas en muelle, calado al llegar y
    al salir, destino.
  - **Validación del 16/12** (47 h de datos, 286 capturas), cruzando con los recorridos de
    Open Waters (`/v1/vessels/{mmsi}/track`, que tienen más resolución que nuestras fotos
    de 10 min):
    - Las 16 salidas confirmadas coinciden: el recorrido sale de la zona 1–5 min después de
      nuestra hora de salida (la de PRINCESS LAYLA, 7 h después: no se la oyó en el medio).
    - El inicio de los atraques difiere del recorrido entre −7 y +11 min en 11 de 14
      casos. MY LAMA (+108 min) se corrió unos 300 m del muelle un rato: queda como fondeado.
    - Todos los atraques (sin contar 30 min en cada borde) se ven quietos en esa terminal en
      el recorrido, salvo uno con solo 2 puntos.
    - Antes de los ajustes de arriba, 20 buques tenían la escala partida en dos; después
      quedan 5, todos **fluviales** (empujadores y barcazas sin IMO, banderas AR/PY/BO)
      que de verdad van y vienen o se oyen poco.
    - El calado sirve: 11 de 13 buques de ultramar que cargaron y zarparon actualizaron el
      calado (de 6–8 m a 9,5–10,7 m, cerca del máximo del canal); 2 no lo cambiaron.
    - 25 de las 82 escalas son de fluviales sin IMO.
- `src/rio_rosario/publicar_escalas.py`: `data/escalas/AAAA-MM.csv` (repo público), una
  fila por escala: mmsi, imo, nombre, bandera, tipo_ais, eslora, fluvial, llegada,
  llegada_vista, salida (vacía si sigue), salida_confirmada, tipo, terminales (ids con `|`),
  espera_h y muelle_h (solo `carga`), calado_llegada, calado_salida, destino. Mes de la
  llegada en hora argentina; momentos en UTC; `si`/`no`. **Sin coordenadas** (test). Se
  recalculan los últimos 62 días en cada corrida; un mes se reescribe solo si entra entero
  en esa ventana (los anteriores quedan como se publicaron). Lo corre `recolectar-buques.yml`
  y va en el mismo commit que `ahora.json`. `indice.json`: meses publicados, `datos_desde`
  (primera captura) y `actualizado`, para que la página sepa qué CSV pedir.
- `src/rio_rosario/ahora.py`: `data/ahora.json` (repo público, ~10 KB) con el estado
  actual: buques de carga atracados por terminal (de norte a sur), fondeados, cuántos
  navegan, la última altura del río y `actualizado`. Por buque: nombre, bandera, tipo,
  eslora, calado, destino y desde cuándo (`desde_antes` si ya estaba al empezar la ventana
  de 21 días) y `fluvial`. **Nunca coordenadas** (licencia de AISHub; hay un test que lo verifica).
  No muestra a los que dejaron de reportar hace poco. Lo calcula `recolectar-buques.yml`
  después de cada observación y lo commitea si cambió (`continue-on-error`: si falla, la
  observación ya quedó guardada).
- Web (`web/`): mismo stack que Mi Bici (Vite + TypeScript sin framework, vitest, prettier
  sin punto y coma, comillas simples, ancho 110; `theme.ts` copiado tal cual).
  - `src/datos.ts`: en producción lee `data/` de `raw.githubusercontent.com` (permite CORS),
    con `?t=` que cambia cada hora; en desarrollo un plugin de `vite.config.ts` sirve
    `../data` (o `RIO_DATA_DIR`) en `/data/`. `VITE_DATA_BASE` lo pisa.
  - `src/rio.ts` (lógica pura, con tests): "lo habitual" para cada día del año = percentiles
    10, 50 y 90 de todos los años **anteriores** al actual en una ventana de ±7 días;
    `rangoHistorico` (qué porcentaje de esos registros supera el dato de hoy, empates por
    mitades) y su frase; pronóstico vigente (fechas posteriores al último dato).
    Crecidas y bajantes (`episodios`, `ranking`): un episodio son los días seguidos en
    alerta (≥ 5 m) o debajo de aguas bajas (< 1,64 m), los niveles oficiales del INA;
    cortes de hasta 30 días cuentan como el mismo episodio y cada uno vale por su pico.
    Se probó antes separar picos por 6 meses, pero partía en dos la bajante de 2021–22.
    Al 14/12/2026: 21 crecidas (1.º 6,43 m, may 1998) y 119 bajantes (1.º −1,39 m,
    sept 1944; la de 2021–22 es la 12.ª con −0,43 m). Coincide con la prensa: −1,39 m el
    10/9/1944 y −0,17 m en julio de 2021 "lo más bajo en 50 años" (La Capital).
  - `src/grafico.ts`: gráfico SVG hecho a mano del último año: banda p10–p90, mediana,
    altura medida (cortada en huecos), pronóstico con bigotes, niveles de alerta y aguas
    bajas en gris punteado con el texto arriba a la izquierda (con halo, dibujado al final).
    Tooltip con cruz que sigue al mouse, al toque (pointerdown) y al teclado (flechas,
    RePág/AvPág, Escape). Meses del eje raleados según el ancho (`pasoDeMeses`).
  - Tres páginas (Vite multipágina, `build.rollupOptions.input`): `index.html` (El río),
    `ahora.html` (Ahora) y `buques.html` (Buques), con un menú en la barra que en el celular pasa a una segunda fila.
  - `src/mapa.ts`: mapa en vivo de "Ahora" (MapLibre v6 + OpenFreeMap positron/dark, como Mi
    Bici). Los buques son los **tiles de Open Waters** (`ais.openwaters.io/v1/vessels/tiles.json`,
    CORS abierto, 600 tiles/min por visitante): los pide el navegador de cada visitante, así que
    las posiciones no pasan por nuestro repo. Open Waters y AISHub permiten mostrarlas con
    crédito (en el mapa y debajo, completo). Flecha rotada por `hdg` si navega (≥ 0,5 nudos),
    punto si está quieto; azul carga y tanqueros (tipo 70–89), gris el resto. Encima, los muelles
    de las terminales y etiquetas "Terminal · n" de `ahora.json` (desde zoom 10,5). Se refresca
    con `map.refreshTiles` cada 60 s si la pestaña está visible (los tiles tienen caché de 10 s;
    parámetros desconocidos en la URL de los tiles dan 400). `cooperativeGestures` para no
    trabar el desplazamiento de la página. Cartel al tocar un buque armado con `textContent`.
    Lecciones: los estilos del cartel van con `.mapa` delante (la hoja de MapLibre se carga
    después); el zoom va arriba (abajo lo empujaba el crédito); en el celular el crédito se
    pliega en el primer `idle` (en `load` MapLibre lo vuelve a desplegar). `window.__mapa` queda
    expuesto para las pruebas de Playwright (lanzar Chromium con `--use-angle=swiftshader`).
  - Ficha del buque (`src/ficha.ts`, lógica pura con tests, y `src/fichaVista.ts`): se abre
    con "Ver ficha y recorrido" en el cartel del mapa o tocando el nombre en las listas, y
    aparece debajo del mapa. Pide directo desde el navegador `/v1/vessels/{mmsi}` (estado,
    destino, ETA, calado y datos de Wikidata) y `/v1/vessels/{mmsi}/track` de los últimos 60
    días, que se dibuja en el mapa (línea continua; punteada donde no se lo oyó, según
    `breaks`) y se encuadra. Resumen: cuándo llegó a la zona y cuántos km navegó (sin contar
    los huecos). Foto de Wikimedia Commons si Wikidata tiene una (P18), con autor y licencia de
    la API de Commons (`origin=*`); si esa API falla, la foto igual va con el enlace a su página.
    Enlaces a Open Waters, MarineTraffic y VesselFinder (este solo con IMO). Un contador de
    pedidos descarta respuestas viejas si se abre otra ficha. `mapa.ts` no importa la vista: la
    página le pasa qué hacer con `alPedirFicha` (para evitar un import circular).
    **Sin verificar:** el formato de los enlaces de MarineTraffic y VesselFinder (esos sitios
    no se alcanzan desde el entorno de Claude) y respuestas reales de la API de Commons (da 429
    a la IP compartida del entorno; las pruebas la simulan). Cobertura al 15/12: 5 de 29
    buques con foto, 16 de 29 con datos de Wikidata.
  - `src/puerto.ts` (lógica pura, con tests) y `src/ahora.ts`: página "Ahora" con la cifra
    de atracados, "Actualizado hace…" (aviso si los datos tienen más de 1 h), tarjetas de
    fondeados, navegando y río, lista por terminal, lista de fondeados (los que esperan
    hace más, primero) y "Cómo se arma". Banderas con `Intl.DisplayNames`. `ahora.json` se
    pide con una marca que cambia cada 5 min. Cifras, listas y etiquetas del mapa son de
    ultramar; los fluviales van en su tarjeta (`separarFluviales`; sin la marca, ultramar). Las secciones que dependen de los datos
    (`.despues`) quedan con `visibility: hidden` mientras carga: así no se ve moverse nada.
  - Página "Buques" (`buques.html`, `src/escalas.ts` con la lógica y tests, `src/buques.ts`):
    escalas de ultramar de los últimos 30 días. Cifra grande de los que atracaron, tarjetas
    de escalas, zarpadas (sin los que pasaron de largo) y fluviales; tabla por terminal de
    norte a sur (atracaron; mediana de espera fondeado, solo si se vio la llegada y para la
    primera terminal; mediana de horas en el muelle, solo escalas vistas enteras y con una
    terminal; promedio del calado al salir, para la última terminal). Con menos de 3 casos
    dice "pocos datos (n)": toda cifra lleva cuántos buques la sostienen. Tabla de últimas
    zarpadas ("ya estaba" si llegó antes de la recolección: las horas son un mínimo). Aviso
    mientras haya menos de 30 días de datos. Las tablas se desplazan de costado adentro de su
    tarjeta en el celular (`main` tiene `grid-template-columns: minmax(0, 1fr)`: sin eso, una
    tabla ancha estiraba toda la página). Banderas y destinos en barras horizontales hechas
    con HTML (`.barra-fila`; ojo, `.barra` es la barra de arriba de la página y pisarla rompió
    el menú en el celular): banderas por buque (no por escala), las 8 más comunes y "Otras" en
    gris; destinos por país al zarpar con `leerDestino`, que solo lee códigos de puerto de la
    ONU ("BR RIG", "DZBJA", "AR ROS>AE FJR" → AE) y no adivina textos libres ("ZONA COMUN",
    "CALBUCO": se listan tal cual). "AR SLO"/"AR ROS" al zarpar = destino sin actualizar
    (son los destinos de los que llegan). País válido si `Intl.DisplayNames` lo conoce. El
    texto "Datos desde…" tiene alto reservado (`#desde`, 2 renglones; 4 en el celular).
  - Página "El río": dato del día grande, cuatro tarjetas (pronóstico, habitual, distancia a la
    alerta y a aguas bajas), gráfico, tabla de los últimos 30 días en un `<details>` y
    los 10 primeros de cada ranking (con una frase de cuándo fue la última vez o el
    episodio en curso y su puesto). Los textos de las tarjetas son cortos ("0,43 a 4,09 m",
    "3,23 m arriba") porque en un celular de 360–390 px partidos en dos líneas movían la
    página. Las filas del ranking se dibujan vacías al arrancar. Para medir que nada se
    mueve, probar con los datos **demorados** (si llegan al instante, el salto no se ve).
    Alturas reservadas (`min-height`) para que nada se mueva al cargar: medido CLS 0 en
    1366, 1536×864 al 125 %, 1024, iPhone 13 y Pixel 7, claro y oscuro.
- Workflows:
  - `ci.yml`: job `python` (ruff y pytest) y job `web` (prettier, vitest, build); ignora
    commits de `data/`.
  - `pages.yml`: publica `web/` en https://julianmmz.github.io/rio-rosario/ cuando cambia
    `web/`. Necesita Pages con fuente "GitHub Actions" (lo configura Julián en Settings →
    Pages; la API no está permitida desde el entorno de Claude). Los datos no necesitan redeploy.
  - `recolectar-buques.yml`: cada 10 min, solo si el repo es público. Hace checkout del
    privado en `privado/` y commitea ahí; después calcula `data/ahora.json` y
    `data/escalas/` y los commitea en este repo (por eso tiene `contents: write`).
  - `recolectar-rio.yml`: diario, 14:17 UTC (11:17 ART). Commitea `data/rio/`.
  - `osm.yml`: manual; baja OSM y rearma las terminales.
  - Los de recolección se disparan desde cron-job.org (`workflow_dispatch`); el cron de GitHub queda
    de respaldo. Pasos en `docs/disparo-externo.md`.

## Tokens (anotar vencimientos)

- `DATOS_TOKEN` (secret de `rio-rosario`, Contents read/write en `rio-rosario-datos`):
  vence el **13/03/2027**. Ojo: al crearlo quedó apuntando a `rio-rosario` y el checkout
  del privado daba "Not Found"; se corrigió editando el token (no hizo falta regenerarlo).
- Token de cron-job.org (Actions read/write en `rio-rosario`): vence el **(pendiente)**.

## Fuentes: lo verificado

### Open Waters AIS (buques), verificado el 14/12/2026
- https://openwaters.io/ais/: junta feeds públicos (Noruega, Finlandia), AISHub, receptores
  voluntarios y aisstream (hasta que cierre). Servidor open source (aiscast, AGPL).
- Foto sin clave: `GET https://ais.openwaters.io/v1/vessels?bbox=minLat,minLon,maxLat,maxLon&max_age=30m`
  (GeoJSON). Stream: `wss://ais.openwaters.io/v1/stream`. Pide un User-Agent con nombre y
  versión de la app. Token personal gratis para límites mayores.
- Límites anónimos: 2 streams por IP, 20 msg/s, área de 100 grados², 120 pedidos/min por HTTP.
- Campos: name, imo, callsign, flag, type, length, beam, draught, destination, eta, sog,
  cog, heading, nav_status (5 amarrado, 1 fondeado, 0 navegando), seen (UTC), source.
- Zona: (-33.35, -60.90, -32.55, -60.20). Prueba del 14/12: 52–53 buques en 30 min
  (32 por `aishub`, 20 por `aisstream`).
- **Licencia:** cada registro trae `source`. AISHub, desde el 1/1/2027, permite mostrar con
  crédito y publicar productos derivados (estadísticas, escalas), pero **prohíbe pasar a
  terceros posiciones crudas o recorridos**. Por eso las fotos van al repo privado y se
  publica solo lo derivado. aisstream no tiene términos de reuso publicados.

### INA (altura del río), verificado el 14/12/2026
- API: `https://alerta.ina.gob.ar/pub/datos/<recurso>&param=…&format=json` (sin clave).
- Estación 34 (escala de Prefectura, Rosario): diaria desde 1900. Estación 5893 (RHN-SAT
  Paraná - Rosario): horaria desde 2023. Hay otra mareográfica (1722) con pocos datos.
- Niveles de referencia de la estación 34: alerta 5 m, evacuación 5,25 m, aguas bajas 1,64 m.
- Máximo 20.000 registros por pedido: se baja por tramos.
- "Sin resultados" llega como HTTP 200 con `mensaje`; otros mensajes se tratan como error.
- Pronóstico: `seriesProno` → corridas (`corid`, `forecastdate`); `datosProno&corId=…`.
  Trae 3 valores por fecha: **suponemos** mínimo, central y máximo. A verificar.
- Las horas vienen sin zona horaria; probablemente sea hora argentina. No verificado.
- Licencia CC BY 4.0 según el sitio del INA: se publica con crédito.

### Terminales (validadas el 14/12/2026 con buques en vivo)
- Con radio de 200 m: 17 de 20 buques amarrados (`nav_status` 5) caen en una terminal y
  ninguno de 17 fondeados (el fondeado más cercano a un muelle estaba a 540 m). Los
  amarrados estaban a 11–176 m del muelle de OSM.
- Sin terminal: NORSE ZEALAND (378 m, zona Terminal 6), SAN MARTIN I (770 m, tanquero,
  zona Cargill Quebracho) y CAVALIER X (remolcador con barcazas). Puede faltar el muelle
  en OSM o ser amarre a otro buque. Revisar con más días de datos.
- A verificar: CRISTALLINA (tanquero) cae en el muelle que OSM asocia a "Minera Alumbrera
  Ltda." en Timbúes; el nombre puede no corresponder al operador actual.
- Muchos muelles de la costa de Rosario quedan "sin identificar": OSM no tiene a quién
  pertenecen.
- OSM es ODbL: `data/terminales.geojson` es base derivada y se publica con esa licencia y
  crédito.

### Open Waters: mapa, fichas y recorridos (verificado el 15/12/2026)
- `GET /v1/vessels/tiles.json`: tiles vectoriales (capa `vessels`, con `hdg`, `sog`, `type`,
  `age_s`…), CORS `*`, caché 10 s. Refrescar con `map.refreshTiles`.
- `GET /v1/vessels/{mmsi}`: último estado y `particulars` (Wikidata, CC0: astillero, año,
  porte, tonelaje) con `sources` y la URL de Wikidata.
- `GET /v1/vessels/{mmsi}/track?from=&to=`: recorrido de hasta 366 días (GeoJSON o GPX) con
  `times`, `sog`, `nav_status`, `breaks` y `attribution` por fuente.
- Página de licencias: https://openwaters.io/ais/faq/license/ (crédito en el control de
  atribución del mapa o justo debajo).
- `https://ais.openwaters.io/openapi.json` tiene la especificación completa.

### Descartadas
- aisstream.io: no da claves nuevas y cierra el 31/12/2026.
- Servidor Nacional AIS de Prefectura (ais.prefecturanaval.gob.ar): visor web sin API; el
  acceso completo es solo para personas de la actividad marítima.
- Prefectura, página de alturas: desde el entorno de Claude corta la conexión. El INA ya trae
  esas mismas escalas.

## Próximos pasos (en orden)

1. ~~Puesta en marcha~~: repo público, tokens y cron-job.org configurados el 14/12/2026.
   Primera recolección de buques exitosa ese día (48 buques). Falta anotar el vencimiento
   del token de cron-job.org. **El río no lo está disparando cron-job.org** (al 16/12 no hubo
   ningún `workflow_dispatch` del río; buques sí, cada 10 min): la única corrida diaria fue
   del cron de GitHub, el 15/12 a las 11:24 UTC (programado 14:17). Que Julián revise la
   tarea del río en cron-job.org (historial, URL, horario).
2. ~~Contornos de terminales~~ (hecho el 14/12/2026). Detección de escalas: lógica y
   tests hechos el 14/12/2026, validada contra los recorridos de Open Waters el 16/12/2026
   (ver arriba). Publicación de `data/escalas/` desde el 16/12/2026, con los fluviales
   marcados. Página "Buques" hecha el 16/12/2026: resumen, tabla por terminal, banderas,
   destinos y últimas zarpadas (paso 1 probado por Julián; paso 2 a probar).
3. ~~Página "El río"~~: estado actual, gráfico del año y ranking de crecidas y bajantes,
   hecho y probado por Julián en su compu y el celular el 14/12/2026.
4. ~~Página "Ahora"~~: listas, mapa en vivo y ficha del buque con recorrido y fotos,
   probados por Julián el 16/12/2026. Fluviales aparte (16/12/2026, a probar). Los recorridos también sirven para validar las escalas sin esperar más días
   (el del ANDREAS PETRAKIS muestra Durban → Rosario → zarpada con calado 6,8 → 10,5 m).
5. En enero: medir la cobertura sin aisstream (columnas por red de `capturas/`) y verificar
   el uso de tiles de Open Waters. Medido el 16/12/2026: ningún buque se vio **solo** por
   aisstream (los 57 de ultramar, 48 de otros tipos y 21 fluviales aparecieron también por
   AISHub), pero el 43 % de las filas guardadas vino por aisstream; en una captura, 17 de 63
   buques. Lo esperable: los mismos buques, con más huecos. Habrá que ver si las escalas se
   parten más (los ajustes de reaparición del 16/12 ayudan).
6. Con meses de datos: análisis río/calado.

## Comandos

```bash
uv sync
uv run ruff format --check . && uv run ruff check . && uv run pytest
PYTHONPATH=src python -m rio_rosario.recolectar_rio --carpeta data/rio
PYTHONPATH=src python -m rio_rosario.recolectar_buques --carpeta /tmp/buques
PYTHONPATH=src python -m rio_rosario.escalas --carpeta ../rio-rosario-datos  # revisar escalas
PYTHONPATH=src python -m rio_rosario.publicar_escalas --carpeta ../rio-rosario-datos --salida /tmp/escalas
cd web && npm install && npm run dev        # página con los datos locales
cd web && npm run format && npm test && npm run build
```
