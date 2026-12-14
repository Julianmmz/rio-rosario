# Diseño de Río Rosario

Aprobado el 14/12/2026. Las decisiones y verificaciones de detalle están en `CLAUDE.md`.

## La idea

Ver **qué buques esperan, cargan y se van del Gran Rosario** (de Timbúes a Villa
Constitución), y **cómo afecta la altura del río a cuánto cargan**, con datos recolectados
por el proyecto.

## Fuentes

| Qué | Fuente | Publicable |
|---|---|---|
| Buques | Open Waters AIS, `GET /v1/vessels` (sin clave) | Solo derivados: escalas y estadísticas. Las posiciones crudas no (AISHub) |
| Altura diaria | INA, escala de Prefectura en Rosario (desde 1900) | Sí, con crédito (CC BY 4.0 según el INA) |
| Altura horaria | INA, estación automática Paraná - Rosario (desde 2023) | Sí, con crédito |
| Pronóstico | INA, modelo `tabprono` | Sí, con crédito |

## Partes

1. **Recolección.** Buques cada 10 minutos, al repo privado `rio-rosario-datos`. Río una
   vez por día, a `data/rio/` en este repo. Las dos las dispara cron-job.org.
2. **Escalas.** De las fotos sueltas a la historia de cada buque: llega a la zona, fondea
   esperando, atraca en una terminal, zarpa. Con la duración de cada etapa y el calado al
   llegar y al salir. Hace falta el contorno de cada terminal. Es la lógica más delicada y va
   con muchos tests.
3. **Página** (GitHub Pages, mismo stack que Mi Bici: Vite + TypeScript + MapLibre):
   - *Ahora*: altura del río y pronóstico; buques esperando, cargando y en tránsito.
   - *El río*: la altura actual frente a la típica para la fecha, y bajantes y crecidas desde 1900.
   - *Buques*: espera por terminal, banderas, destinos y ficha de cada buque.
   - *Río y carga*: calado de salida según la altura del río (con meses de datos).
   - *Mapa en vivo* (opcional): tiles de Open Waters con crédito, si se pueden usar.

## Orden

1. Recolectores (hecho).
2. Terminales desde OpenStreetMap (hecho) y detección de escalas.
3. Página "El río".
4. Páginas "Ahora" y "Buques".
5. En enero: medir la cobertura sin aisstream y verificar el mapa en vivo.
6. Con meses de datos: "Río y carga".

## Riesgos

- Cobertura después del 31/12/2026: el 38 % de los buques llegaba por aisstream.
- Open Waters es un servicio joven. Se guarda copia propia y el código no depende de una
  sola fuente. A futuro, una antena propia.
- El calado AIS lo carga a mano la tripulación y puede no actualizarse. Hay que medir
  cuánto sirve antes de prometer el análisis.
