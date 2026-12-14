# Río Rosario

Buques y altura del río Paraná frente a Rosario.

Por el Gran Rosario, de Timbúes a Villa Constitución, sale buena parte de la
exportación de granos de la Argentina, y aun así casi nadie sabe qué barcos pasan
frente a la costanera, de dónde vienen ni con cuánta carga salen. Este proyecto
junta datos propios de los buques (señales AIS) y de la altura del río para
mostrarlo y analizarlo. Un ejemplo: cuánta carga se pierde cuando el río baja.

> **Estado: exploración.** Por ahora el repo solo tiene un *sondeo* para
> comprobar qué datos están disponibles de verdad antes de diseñar el resto.

## Sondeo de fuentes

El workflow **Sondeo de fuentes** se lanza a mano desde la pestaña *Actions*:

1. Escucha [aisstream.io](https://aisstream.io) durante N minutos en la zona
   del Gran Rosario y resume qué buques aparecen: nombre, tipo, eslora, calado y destino.
2. Prueba si responden las fuentes de altura del río (Prefectura Naval e INA) y
   guarda lo que devuelven.

El resultado queda en el resumen de la ejecución y como artefacto descargable.

### Requisito

Un secret del repo llamado `AISSTREAM_API_KEY`, con una clave gratuita de
aisstream.io (*Settings → Secrets and variables → Actions*).

## Desarrollo

```bash
python -m venv .venv && source .venv/bin/activate
pip install -e ".[dev]"
ruff check . && pytest
```

Para correr el sondeo localmente:

```bash
AISSTREAM_API_KEY=... python -m scripts.sondeo_ais --minutos 5
```

## Fuentes

- Posiciones y datos de buques: [aisstream.io](https://aisstream.io), a partir de
  receptores AIS de voluntarios. La cobertura en el Paraná está por verificarse.
- Altura del río: Prefectura Naval Argentina e Instituto Nacional del Agua (en evaluación).
