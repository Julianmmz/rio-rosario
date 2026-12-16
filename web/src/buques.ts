/** Página "Buques": las escalas de los últimos 30 días (ver escalas.ts para las reglas). */
import './style.css'
import { cargarEscalas, cargarIndiceEscalas, cargarTerminales } from './datos'
import {
  diasDeDatos,
  duracion,
  enVentana,
  mesesAPedir,
  porTerminal,
  resumen,
  ultimasZarpadas,
  type Cifra,
  type Escala,
  type Indice,
  type TerminalInfo,
} from './escalas'
import { fechaHora, hace, pais, plural } from './puerto'
import { fechaConAnio } from './rio'
import { currentTheme, initTheme } from './theme'

const $ = (id: string) => document.getElementById(id)!
const texto = (id: string, t: string) => {
  $(id).textContent = t
}

function crear<K extends keyof HTMLElementTagNameMap>(tag: K, clase = '', contenido = '') {
  const el = document.createElement(tag)
  if (clase) el.className = clase
  el.textContent = contenido
  return el
}

const UN_DECIMAL = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

const metrosCalado = (m: number) => `${UN_DECIMAL.format(m)} m`

function celdaCifra(c: Cifra, formato: (v: number) => string) {
  const td = crear('td')
  if (c.valor !== null) td.textContent = `${formato(c.valor)} (${c.casos})`
  else {
    td.textContent = c.casos ? `pocos datos (${c.casos})` : '—'
    td.className = 'apagado'
  }
  return td
}

function filaVacia(columnas: number, mensaje: string) {
  const tr = crear('tr')
  const td = crear('td', 'apagado', mensaje)
  td.colSpan = columnas
  tr.append(td)
  return tr
}

function terminalesInfo(geo: { features: unknown[] }): TerminalInfo[] {
  return (geo.features as { id: string; properties: { nombre: string; localidad: string } }[]).map((f) => ({
    id: f.id,
    nombre: f.properties.nombre,
    localidad: f.properties.localidad,
  }))
}

function calado(e: Escala) {
  const { caladoLlegada: a, caladoSalida: b } = e
  if (a !== null && b !== null && a !== b) return `${UN_DECIMAL.format(a)} → ${metrosCalado(b)}`
  const uno = b ?? a
  return uno === null ? '—' : metrosCalado(uno)
}

function mostrar(indice: Indice, escalas: Escala[], terminales: TerminalInfo[], ahora: number) {
  const r = resumen(escalas)
  texto('cargaron', String(r.cargaron))
  texto(
    'cargaron-detalle',
    `${r.cargaron === 1 ? 'buque de ultramar atracó' : 'buques de ultramar atracaron'} en ${plural(r.terminales, 'terminal', 'terminales')}`,
  )
  const dias = diasDeDatos(indice, ahora)
  // Fecha en hora argentina (el primer dato fue el 13/12 a la noche).
  const dia = new Date(indice.datos_desde).toLocaleDateString('sv-SE', {
    timeZone: 'America/Argentina/Buenos_Aires',
  })
  const desde = fechaConAnio(dia)
  texto(
    'desde',
    `Datos desde el ${desde}, actualizados ${hace(indice.actualizado, ahora)}.` +
      (dias < 30 ? ` Con ${plural(dias, 'día', 'días')} de datos, las cifras todavía cambian mucho.` : ''),
  )
  texto('escalas', String(r.escalas))
  texto('zarparon', String(r.zarparon))
  texto('fluviales', String(r.fluviales))

  const nombres = new Map(terminales.map((t) => [t.id, t.nombre]))
  const filas = porTerminal(escalas, terminales).map((f) => {
    const tr = crear('tr')
    const th = crear('th', '', f.nombre)
    th.scope = 'row'
    th.append(crear('span', 'localidad', f.localidad))
    tr.append(
      th,
      crear('td', '', String(f.atracaron)),
      celdaCifra(f.espera, duracion),
      celdaCifra(f.muelle, duracion),
      celdaCifra(f.caladoSalida, metrosCalado),
    )
    return tr
  })
  $('terminales').replaceChildren(...(filas.length ? filas : [filaVacia(5, 'Todavía no hay atraques.')]))

  const zarpadas = ultimasZarpadas(escalas).map((e) => {
    const tr = crear('tr')
    const th = crear('th', '', e.nombre || `MMSI ${e.mmsi}`)
    th.scope = 'row'
    const bandera = pais(e.bandera)
    if (bandera) th.append(crear('span', 'localidad', bandera))
    const muelle = e.muelleH === null ? '—' : duracion(e.muelleH)
    tr.append(
      th,
      crear('td', 'texto', e.terminales.map((id) => nombres.get(id) ?? id).join(' y ')),
      crear('td', e.llegadaVista ? '' : 'apagado', e.llegadaVista ? fechaHora(e.llegada) : 'ya estaba'),
      crear('td', '', fechaHora(e.salida!)),
      crear('td', '', e.llegadaVista ? muelle : `más de ${muelle}`),
      crear('td', '', calado(e)),
    )
    return tr
  })
  $('zarpadas').replaceChildren(
    ...(zarpadas.length ? zarpadas : [filaVacia(6, 'Todavía no zarpó ningún buque que haya atracado.')]),
  )
}

function botonTema() {
  const oscuro = currentTheme() === 'dark'
  const boton = $('tema')
  boton.textContent = oscuro ? '☀️' : '🌙'
  boton.setAttribute('aria-label', oscuro ? 'Pasar a modo claro' : 'Pasar a modo oscuro')
  boton.title = boton.getAttribute('aria-label')!
}

async function iniciar() {
  const tema = initTheme(() => botonTema())
  botonTema()
  $('tema').addEventListener('click', () => tema.toggle())
  try {
    const ahora = Date.now()
    const [indice, geo] = await Promise.all([cargarIndiceEscalas(), cargarTerminales()])
    const meses = await Promise.all(mesesAPedir(indice, ahora).map(cargarEscalas))
    mostrar(indice, enVentana(meses.flat(), ahora), terminalesInfo(geo), ahora)
    document.body.classList.remove('cargando')
  } catch (error) {
    console.error(error)
    texto('cargaron-detalle', '')
    texto('desde', 'No se pudieron cargar los datos. Probá recargar la página en un rato.')
    $('desde').classList.add('error')
  }
}

void iniciar()
