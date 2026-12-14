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

## Pendiente de verificar
- Fuente de datos de buques que reemplace a aisstream (ver arriba).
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
