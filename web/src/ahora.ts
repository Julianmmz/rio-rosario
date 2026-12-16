import './style.css'
import { cargarAhora, cargarTerminales } from './datos'
import { abrirDesdeLista, abrirFicha } from './fichaVista'
import { alPedirFicha, cambiarTema, iniciarMapa, mostrarTerminales } from './mapa'
import {
  atracados,
  separarFluviales,
  type Fluvial,
  datosViejos,
  desdeCuando,
  detalleBuque,
  fechaHora,
  hace,
  plural,
  porEspera,
  type Ahora,
  type Buque,
} from './puerto'
import { fechaCorta, metros } from './rio'
import { currentTheme, initTheme } from './theme'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

function texto(id: string, valor: string) {
  $(id).textContent = valor
}

function crear<K extends keyof HTMLElementTagNameMap>(tag: K, clase: string, contenido = '') {
  const el = document.createElement(tag)
  if (clase) el.className = clase
  el.textContent = contenido
  return el
}

function itemBuque(b: Buque, a: Ahora, ahora: number) {
  const li = crear('li', 'buque')
  const datos = crear('div', 'buque-datos')
  // El nombre abre la ficha (con el recorrido en el mapa).
  const nombre = crear('button', 'buque-nombre', b.nombre || `MMSI ${b.mmsi}`)
  nombre.type = 'button'
  nombre.title = 'Ver ficha y recorrido'
  nombre.addEventListener('click', () => abrirDesdeLista(b.mmsi, b.nombre))
  datos.append(nombre)
  const detalle = detalleBuque(b)
  if (detalle) datos.append(crear('span', 'buque-detalle', detalle))
  li.append(datos, crear('span', 'buque-desde', desdeCuando(b, a, ahora)))
  return li
}

function vacio(mensaje: string) {
  return crear('p', 'nota', mensaje)
}

function botonTema() {
  const oscuro = currentTheme() === 'dark'
  const boton = $('tema')
  boton.textContent = oscuro ? '☀️' : '🌙'
  boton.setAttribute('aria-label', oscuro ? 'Pasar a modo claro' : 'Pasar a modo oscuro')
  boton.title = boton.getAttribute('aria-label')!
}

function itemFluvial(f: Fluvial, a: Ahora, ahora: number) {
  const li = itemBuque(f.buque, a, ahora)
  const lugar = f.terminal ? `Atracado en ${f.terminal}` : 'Fondeado'
  li.querySelector('.buque-datos')!.append(crear('span', 'buque-detalle', lugar))
  return li
}

/** Muestra el estado; devuelve los datos de ultramar (los que cuentan para el mapa). */
function mostrar(todo: Ahora, ahora: number): Ahora {
  const { ultramar: a, fluviales } = separarFluviales(todo)
  const total = atracados(a)
  texto('atracados', String(total))
  texto(
    'atracados-detalle',
    `${total === 1 ? 'buque de ultramar atracado' : 'buques de ultramar atracados'} en ${plural(a.terminales.length, 'terminal', 'terminales')}`,
  )
  const actualizado = $('actualizado')
  if (datosViejos(a, ahora)) {
    actualizado.textContent = `Datos de ${hace(a.actualizado, ahora)} (${fechaHora(a.actualizado)}): la recolección puede estar demorada.`
    actualizado.classList.add('error')
  } else {
    actualizado.textContent = `Actualizado ${hace(a.actualizado, ahora)} (${fechaHora(a.actualizado)})`
  }

  texto('fondeados-total', String(a.fondeados.length))
  texto('navegando', String(a.navegando))
  if (a.rio) {
    texto('rio', metros(a.rio.altura))
    const detalle = $('rio-detalle')
    const enlace = crear('a', '', 'ver el río')
    enlace.href = './'
    detalle.replaceChildren(`${fechaCorta(a.rio.fecha)} · `, enlace)
  }

  const terminales = a.terminales.map((t) => {
    const div = crear('div', 'terminal')
    const h3 = crear('h3', '', t.nombre)
    h3.append(crear('span', 'localidad', t.localidad))
    const ul = crear('ul', 'buques')
    ul.append(...t.buques.map((b) => itemBuque(b, a, ahora)))
    div.append(h3, ul)
    return div
  })
  $('terminales').replaceChildren(
    ...(terminales.length ? terminales : [vacio('Ningún buque de carga atracado en este momento.')]),
  )
  const fondeados = porEspera(a.fondeados).map((b) => itemBuque(b, a, ahora))
  const lista = $('fondeados')
  lista.replaceChildren(...fondeados)
  if (!fondeados.length) lista.replaceWith(vacio('Ningún buque esperando fondeado en este momento.'))

  const listaF = $('fluviales')
  listaF.replaceChildren(...fluviales.map((f) => itemFluvial(f, a, ahora)))
  if (!fluviales.length) listaF.replaceWith(vacio('Ninguna embarcación fluvial quieta en este momento.'))
  return a
}

async function iniciar() {
  const tema = initTheme((t) => {
    botonTema()
    cambiarTema(t)
  })
  botonTema()
  $('tema').addEventListener('click', () => tema.toggle())
  // El mapa no depende de nuestros datos: los buques los pide directo a Open Waters.
  iniciarMapa($('mapa'), currentTheme())
  alPedirFicha((mmsi, nombre) => void abrirFicha(mmsi, nombre))
  const terminales = cargarTerminales().catch((error) => {
    console.error(error)
    return null
  })
  try {
    const ahora = mostrar(await cargarAhora(), Date.now())
    document.body.classList.remove('cargando')
    const t = await terminales
    if (t) mostrarTerminales(t, ahora)
  } catch (error) {
    console.error(error)
    texto('atracados-detalle', '')
    texto('actualizado', 'No se pudieron cargar los datos. Probá recargar la página en un rato.')
    $('actualizado').classList.add('error')
  }
}

void iniciar()
