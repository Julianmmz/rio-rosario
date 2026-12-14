# CLAUDE.md: contexto del proyecto Río Rosario

## Qué es
Proyecto de portfolio de Julián (GitHub: Julianmmz). Datos propios de buques (AIS)
y altura del río Paraná en el Gran Rosario, con mapa web y análisis. Hermano de
Mi Bici Pronóstico (github.com/Julianmmz/mibici-pronostico), que tiene el mismo
enfoque: recolección propia, Actions y Pages.

## Convenciones
- Código, comentarios, commits y docs en español. Lógica nueva con tests.
- Autor de commits: `Julian Muñoz <97453263+Julianmmz@users.noreply.github.com>`.
- Cambios de interfaz de a un paso; probar como en producción.
- Secretos: los carga Julián directo en GitHub Secrets. Nunca en el chat ni en el código.

## Estado actual: fase de sondeo
Antes de diseñar hay que comprobar qué datos existen de verdad.
- `rio_rosario/ais.py`: lógica pura (suscripción, resumen de mensajes, categorías de buque). Tiene tests.
- `scripts/sondeo_ais.py`: escucha aisstream N minutos y genera un resumen en JSON y Markdown.
- `scripts/sondeo_fuentes.py`: prueba Prefectura (alturas) e INA y guarda el HTML.
- Workflow `sondeo.yml`: manual (`workflow_dispatch`); necesita el secret `AISSTREAM_API_KEY`.

## aisstream.io: descartado (12/2026)
Al intentar crear la cuenta se vio que aisstream no acepta cuentas ni claves nuevas, y que
anunció el cierre del servicio para el 31/12/2026 (UTC). No sirve como fuente. El código de
sondeo queda hasta decidir la fuente alternativa: una antena AIS propia (RTL-SDR +
AIS-catcher, con opción de aportar a AISHub) y/o los listados de buques de los puertos.
Se borra o se adapta cuando se decida.

### Lo que se había verificado de aisstream (documentación, 12/2026)
- Stream: `wss://stream.aisstream.io/v0/stream`. La clave va en el JSON de suscripción
  (`APIKey`), no en un header, así que el proxy del entorno de Claude no puede inyectarla.
  Por eso el sondeo corre en GitHub Actions.
- La suscripción tiene que llegar en menos de 3 s. Máximo 3 conexiones por cuenta y 3 por IP.
  Como mucho una actualización de suscripción por segundo.
- Con clave inválida, el servicio cierra la conexión sin mandar mensaje (probado):
  el script corta tras 3 cierres seguidos sin datos.
- Desde septiembre de 2026 hay límites de ancho de banda para conexiones sin compresión;
  la librería `websockets` negocia permessage-deflate por defecto.
- Caja usada: [[-32.55, -60.90], [-33.35, -60.20]] (Timbúes a Villa Constitución).

## Open Waters AIS: candidata principal (verificada el 14/12/2026)
- https://openwaters.io/ais/ — red que junta feeds públicos (Noruega, Finlandia), AISHub,
  receptores voluntarios y aisstream (hasta que cierre). Servidor open source (aiscast, AGPL).
- Acceso **anónimo** sin cuenta: `wss://ais.openwaters.io/v1/stream` (suscripción
  `{"type":"subscribe","bbox":[[minLat,minLon,maxLat,maxLon]]}`) y foto instantánea
  `GET https://ais.openwaters.io/v1/vessels?bbox=minLat,minLon,maxLat,maxLon&max_age=30m` (GeoJSON).
  Pide un User-Agent con nombre/versión de la app. Token personal gratis y sin vencimiento
  para límites mayores. Uso personal/no comercial gratis.
- Límites anónimos: 2 streams por IP, 20 msg/s por stream, área de 100 grados², 120 req/min en HTTP.
- Prueba real (14/12, caja Timbúes–Villa Constitución): **52 buques en 30 min, 76 en 24 h**.
  Campos: name, imo, flag, type, length, beam, draught, destination, eta, sog, cog, nav_status, source.
  Fuentes: 32 por `aishub`, 20 por `aisstream`. Las de aisstream pueden desaparecer el 31/12:
  hay que volver a medir en enero.
- **Licencia (lo importante):** cada registro trae `source`. AISHub, desde el 1/1/2027,
  permite mostrar con crédito y productos derivados (estadísticas, escalas en puerto), pero
  **prohíbe pasar a terceros posiciones crudas o recorridos**, gratis o pagos. Diseño
  consecuente: publicar estadísticas y eventos derivados, no archivos con posiciones crudas.
  Un mapa en vivo tendría que mostrar (con crédito), no ofrecer descarga.

## Otras fuentes evaluadas
- Servidor Nacional AIS de Prefectura (ais.prefecturanaval.gob.ar): visor web, sin API.
  El registro completo es solo para personas vinculadas a la actividad marítima. No sirve.
- INA: API REST de datos hidrológicos (alturas, caudales; JSON/CSV) en
  `alerta.ina.gob.ar/pub/...`. Licencia CC BY 4.0 (según el sitio). Falta habilitar el host
  y verificar la estación Rosario.

## Pendiente de verificar
- Cobertura de Open Waters después del 31/12/2026, sin aisstream.
- Prefectura (`contenidosweb.prefecturanaval.gob.ar/alturas/`): desde el entorno de Claude
  corta la conexión (connection reset, sin bloqueo del proxy). Probar desde Actions.
- INA: responde con una redirección; falta encontrar dónde publica las alturas.

## Comandos
```bash
pip install -e ".[dev]"
ruff check . && pytest
AISSTREAM_API_KEY=... python -m scripts.sondeo_ais --minutos 5 --salida salida
python -m scripts.sondeo_fuentes --salida salida
```
