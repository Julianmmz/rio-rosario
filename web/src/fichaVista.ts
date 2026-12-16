/** Ficha del buque: panel debajo del mapa con sus datos, la foto y el recorrido dibujado en el mapa. */
import {
  archivoCommons,
  calado,
  datosDelRegistro,
  encuadre,
  enlaces,
  etaTexto,
  fotoDe,
  resumenRecorrido,
  urlDetalle,
  urlInfoCommons,
  urlRecorrido,
  DIAS_RECORRIDO,
  type Detalle,
  type Recorrido,
} from './ficha'
import { encuadrar, mostrarRecorrido, volverAZona } from './mapa'
import { ZONA, estadoBuque, fechaHora, hace, pais } from './puerto'

const ENTERO = new Intl.NumberFormat('es-AR')
let pedido = 0 // si se abre otra ficha mientras carga, la anterior se descarta

function el<K extends keyof HTMLElementTagNameMap>(tag: K, clase = '', texto = '') {
  const e = document.createElement(tag)
  if (clase) e.className = clase
  if (texto) e.textContent = texto
  return e
}

function enlace(texto: string, url: string) {
  const a = el('a', '', texto)
  a.href = url
  a.rel = 'noopener'
  a.target = '_blank'
  return a
}

function tabla(filas: [string, string][]) {
  const dl = el('dl', 'ficha-datos')
  for (const [k, v] of filas) {
    if (!v) continue
    dl.append(el('dt', '', k), el('dd', '', v))
  }
  return dl
}

async function json<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`)
  return (await res.json()) as T
}

function panel() {
  return document.getElementById('ficha') as HTMLElement
}

export function cerrarFicha() {
  pedido++
  const p = panel()
  p.hidden = true
  p.replaceChildren()
  mostrarRecorrido(null)
}

function cabeza(titulo: string) {
  const div = el('div', 'ficha-cabeza')
  const h = el('h3', '', titulo)
  h.id = 'ficha-titulo'
  const cerrar = el('button', 'boton', 'Cerrar')
  cerrar.type = 'button'
  cerrar.addEventListener('click', cerrarFicha)
  div.append(h, cerrar)
  return div
}

/** Sin foto, el texto ocupa todo el ancho. */
function sacarFoto(figura: HTMLElement) {
  figura.parentElement?.classList.add('sin-foto')
  figura.remove()
}

function seccionFoto(d: Detalle, figura: HTMLElement, id: number) {
  const archivo = archivoCommons(d.properties.particulars?.image)
  if (!archivo) {
    sacarFoto(figura)
    return
  }
  const img = el('img')
  img.alt = `Foto del buque ${d.properties.name ?? ''}`.trim()
  img.loading = 'lazy'
  img.decoding = 'async'
  const pie = el('figcaption', 'nota', 'Foto de Wikimedia Commons')
  figura.append(img, pie)
  const poner = (respuesta: Parameters<typeof fotoDe>[1]) => {
    if (id !== pedido) return
    const foto = fotoDe(archivo, respuesta)
    img.src = foto.miniatura
    img.addEventListener('error', () => sacarFoto(figura))
    pie.replaceChildren('Foto: ')
    if (foto.autor) pie.append(`${foto.autor} · `)
    if (foto.licencia) {
      pie.append(foto.licenciaUrl ? enlace(foto.licencia, foto.licenciaUrl) : foto.licencia, ' · ')
    }
    pie.append(enlace('Wikimedia Commons', foto.pagina))
  }
  json<Parameters<typeof fotoDe>[1]>(urlInfoCommons(archivo))
    .then(poner)
    // Sin la API (límite de pedidos, red): la foto igual, con el enlace a su página (ahí están autor y licencia).
    .catch(() => poner(null))
}

function seccionRecorrido(contenedor: HTMLElement, r: Recorrido | null) {
  contenedor.replaceChildren(el('h4', '', `Últimos ${DIAS_RECORRIDO} días`))
  const resumen = r ? resumenRecorrido(r, ZONA) : null
  if (!r || !resumen) {
    contenedor.append(
      el(
        'p',
        'nota',
        r
          ? 'Open Waters no tiene posiciones de este buque en ese período.'
          : 'No se pudo cargar el recorrido.',
      ),
    )
    return
  }
  const ahora = Date.now()
  const frases: string[] = []
  if (resumen.enLaZona) {
    frases.push(
      resumen.llegada
        ? `Llegó a la zona el ${fechaHora(resumen.llegada)} (${hace(resumen.llegada, ahora)}).`
        : `Ya estaba en la zona hace ${DIAS_RECORRIDO} días.`,
    )
  } else if (resumen.salida) {
    frases.push(`Se fue de la zona el ${fechaHora(resumen.salida)}.`)
  }
  frases.push(`En estos ${DIAS_RECORRIDO} días navegó unos ${ENTERO.format(resumen.km)} km.`)
  contenedor.append(el('p', 'ficha-resumen', frases.join(' ')))
  const leyenda = el('ul', 'leyenda')
  const li1 = el('li')
  li1.append(el('span', 'clave clave-serie'), 'Recorrido')
  const li2 = el('li')
  li2.append(el('span', 'clave clave-salto'), 'Sin datos (no se lo oyó)')
  leyenda.append(li1, li2)
  const botones = el('div', 'ficha-botones')
  const todo = el('button', 'boton', 'Ver todo el recorrido')
  todo.type = 'button'
  const caja = encuadre(r)
  todo.addEventListener('click', () => caja && encuadrar(caja))
  const zona = el('button', 'boton', 'Volver a la zona')
  zona.type = 'button'
  zona.addEventListener('click', volverAZona)
  botones.append(todo, zona)
  contenedor.append(leyenda, botones)
}

export async function abrirFicha(mmsi: string, nombre = '') {
  const id = ++pedido
  const p = panel()
  p.hidden = false
  p.replaceChildren(cabeza(nombre || `MMSI ${mmsi}`), el('p', 'nota', 'Cargando la ficha…'))
  mostrarRecorrido(null)

  const recorrido = json<Recorrido>(urlRecorrido(mmsi, Date.now())).catch(() => null)
  let d: Detalle
  try {
    d = await json<Detalle>(urlDetalle(mmsi))
  } catch {
    if (id === pedido)
      p.replaceChildren(
        cabeza(nombre || `MMSI ${mmsi}`),
        el('p', 'nota error', 'No se pudo cargar la ficha de este buque. Probá de nuevo en un rato.'),
      )
    return
  }
  if (id !== pedido) return
  const q = d.properties
  const ahora = Date.now()
  const medidas = q.length ? (q.beam ? `${q.length} × ${q.beam} m` : `${q.length} m`) : ''
  const sub = [pais(q.flag ?? ''), medidas, q.imo ? `IMO ${q.imo}` : `MMSI ${q.mmsi}`]
    .filter(Boolean)
    .join(' · ')

  const cuerpo = el('div', 'ficha-cuerpo')
  const figura = el('figure', 'ficha-foto')
  const datos = el('div', 'ficha-texto')
  cuerpo.append(figura, datos)

  datos.append(
    el('h4', '', 'Ahora'),
    tabla([
      ['Estado', estadoBuque(q.sog, q.nav_status)],
      ['Destino', q.destination ?? ''],
      ['Llegada estimada', etaTexto(q.eta, ahora)],
      ['Calado', calado(q.draught)],
      ['Último reporte', q.seen ? hace(q.seen, ahora) : ''],
    ]),
  )
  const seccionR = el('div')
  seccionR.append(el('h4', '', `Últimos ${DIAS_RECORRIDO} días`), el('p', 'nota', 'Cargando el recorrido…'))
  datos.append(seccionR)

  const registro = datosDelRegistro(q.particulars)
  if (registro.length) {
    datos.append(el('h4', '', 'El buque'), tabla(registro))
    const wd = q.sources?.wikidata?.url
    const nota = el('p', 'nota', 'Datos del registro: ')
    nota.append(wd ? enlace('Wikidata', wd) : 'Wikidata', ' (CC0).')
    datos.append(nota)
  }
  const mas = el('p', 'nota', 'Más datos y fotos en ')
  enlaces(mmsi, q.imo).forEach((e, i, todos) => {
    mas.append(enlace(e.texto, e.url), i < todos.length - 2 ? ', ' : i === todos.length - 2 ? ' y ' : '.')
  })
  datos.append(mas)

  p.replaceChildren(cabeza(q.name || nombre || `MMSI ${mmsi}`), el('p', 'nota', sub), cuerpo)
  seccionFoto(d, figura, id)

  const r = await recorrido
  if (id !== pedido) return
  seccionRecorrido(seccionR, r)
  mostrarRecorrido(r)
  const caja = r ? encuadre(r) : null
  if (caja) encuadrar(caja)
}

/** Lleva el mapa a la vista y abre la ficha (desde las listas de abajo). */
export function abrirDesdeLista(mmsi: string, nombre: string) {
  document.getElementById('mapa')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  void abrirFicha(mmsi, nombre)
}
