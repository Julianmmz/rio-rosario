# Puesta en marcha de la recolección

Hacen falta dos tokens fine-grained y dos tareas en cron-job.org. Los tokens se cargan
directo en GitHub o en cron-job.org: nunca en el chat ni en el código. **Anotar la fecha de
vencimiento** de cada uno en la sección "Tokens" de `CLAUDE.md`.

## 0. Hacer público el repo

`rio-rosario` → *Settings → General → Danger Zone → Change visibility → Public*.
El workflow de buques no corre en un repo privado, porque los minutos de Actions no alcanzan.

## 1. Token para escribir en el repo privado de datos (`DATOS_TOKEN`)

En <https://github.com/settings/personal-access-tokens/new>:

- **Token name:** `rio-rosario escribe datos`
- **Expiration:** la más larga que permita
- **Repository access:** *Only select repositories* → `rio-rosario-datos`
- **Permissions → Repository permissions → Contents:** *Read and write*

Cargarlo en `rio-rosario` → *Settings → Secrets and variables → Actions → New repository
secret*, con nombre `DATOS_TOKEN`.

## 2. Token para que cron-job.org dispare los workflows

Igual que en Mi Bici:

- **Token name:** `cron-job.org rio-rosario`
- **Repository access:** *Only select repositories* → `rio-rosario`
- **Permissions → Repository permissions → Actions:** *Read and write*

## 3. Tareas en cron-job.org

Una por workflow, con los mismos encabezados que en Mi Bici:

| Tarea | URL | Frecuencia |
|---|---|---|
| Buques | `https://api.github.com/repos/Julianmmz/rio-rosario/actions/workflows/recolectar-buques.yml/dispatches` | cada 10 minutos |
| Río | `https://api.github.com/repos/Julianmmz/rio-rosario/actions/workflows/recolectar-rio.yml/dispatches` | una vez por día, 11:17 hora argentina |

- **Método:** `POST`
- **Encabezados:**
  - `Authorization: Bearer <TOKEN>`
  - `Accept: application/vnd.github+json`
  - `X-GitHub-Api-Version: 2022-11-28`
  - `Content-Type: application/json`
  - `User-Agent: rio-rosario-cron`
- **Cuerpo:** `{"ref":"main"}`
- **Notificaciones:** avisar si falla, por ejemplo cuando venza el token.

La respuesta correcta es **204 No Content**. Un 401 es un token vencido o mal copiado; un 404,
un token sin acceso al repo o una URL mal escrita.

## 4. Verificar

- En *Actions* aparecen corridas de "Recolectar buques" cada ~10 minutos.
- En `rio-rosario-datos` aparecen commits `buques: …` con archivos en `buques/AAAA/MM/`.
- Una vez por día, un commit `río: …` en este repo, cuando el INA tiene datos nuevos.
