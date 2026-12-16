/**
 * Mapa en vivo de la página "Ahora".
 *
 * Los buques salen de los tiles de Open Waters: los pide el navegador de cada visitante
 * directo a ais.openwaters.io (permite CORS). Las posiciones no pasan por este repo, así que
 * no las redistribuimos (la licencia de AISHub permite mostrarlas con crédito). Encima van
 * las terminales (OpenStreetMap) con la cantidad de buques de carga de `ahora.json`.
 */
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  Map as MapLibre,
  NavigationControl,
  Popup,
  setWorkerUrl,
  type ExpressionSpecification,
  type GeoJSONSource,
  type MapLayerMouseEvent,
} from 'maplibre-gl'
// MapLibre busca su worker al lado de su propio archivo; al empaquetar con Vite hay que decirle dónde quedó.
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { cortarRecorrido, type Recorrido } from './ficha'
import {
  VEL_QUIETO,
  ZONA,
  cartelBuque,
  etiquetasTerminales,
  type Ahora,
  type PropsTile,
  type TerminalGeo,
} from './puerto'
import type { Theme } from './theme'

const ESTILO: Record<Theme, string> = {
  light: 'https://tiles.openfreemap.org/styles/positron',
  dark: 'https://tiles.openfreemap.org/styles/dark',
}
const TILES_BUQUES = 'https://ais.openwaters.io/v1/vessels/tiles.json'
/** Los tiles se rearman como mucho cada 10 s; con un minuto alcanza y no cargamos el servicio. */
const REFRESCO_MS = 60_000

interface Estado {
  terminales: { type: 'FeatureCollection'; features: unknown[] } | null
  lista: TerminalGeo[]
  ahora: Ahora | null
  recorrido: Recorrido | null
}

const estado: Estado = { terminales: null, lista: [], ahora: null, recorrido: null }
let mapa: MapLibre | null = null
let pedirFicha: (mmsi: string, nombre: string) => void = () => {}

/** Qué hacer al tocar "Ver ficha" en el cartel (lo define la página, para no importar en círculo). */
export function alPedirFicha(fn: (mmsi: string, nombre: string) => void) {
  pedirFicha = fn
}

function datosRecorrido(r: Recorrido | null) {
  const { tramos, saltos } = r ? cortarRecorrido(r) : { tramos: [], saltos: [] }
  const multi = (lineas: number[][][]) => ({
    type: 'FeatureCollection',
    features: lineas.length
      ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lineas } }]
      : [],
  })
  return { tramos: multi(tramos), saltos: multi(saltos) }
}

const color = (variable: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(variable).trim()

/** Flecha para los buques en movimiento (SDF: el color se elige en la capa). */
function flecha(): ImageData {
  const lado = 32
  const lienzo = document.createElement('canvas')
  lienzo.width = lienzo.height = lado
  const ctx = lienzo.getContext('2d')!
  ctx.fillStyle = '#000'
  ctx.beginPath()
  ctx.moveTo(16, 2)
  ctx.lineTo(28, 29)
  ctx.lineTo(16, 22)
  ctx.lineTo(4, 29)
  ctx.closePath()
  ctx.fill()
  return ctx.getImageData(0, 0, lado, lado)
}

const DE_CARGA: ExpressionSpecification = [
  'all',
  ['>=', ['coalesce', ['get', 'type'], 0], 70],
  ['<=', ['coalesce', ['get', 'type'], 0], 89],
]
const EN_MOVIMIENTO: ExpressionSpecification = ['>=', ['coalesce', ['get', 'sog'], 0], VEL_QUIETO]

function agregarCapas(m: MapLibre) {
  const serie = color('--series')
  const otro = color('--muted')
  const superficie = color('--surface')
  const texto = color('--text')
  const colorBuque: ExpressionSpecification = ['case', DE_CARGA, serie, otro]

  if (!m.hasImage('flecha')) m.addImage('flecha', flecha(), { sdf: true })

  if (estado.terminales) {
    m.addSource('terminales', { type: 'geojson', data: estado.terminales as never })
    m.addLayer({
      id: 'terminales',
      type: 'line',
      source: 'terminales',
      paint: { 'line-color': texto, 'line-width': 2.5, 'line-opacity': 0.55 },
    })
  }
  m.addSource('ocupadas', { type: 'geojson', data: etiquetasTerminales(estado.lista, estado.ahora) as never })

  // El recorrido del buque de la ficha va debajo de los buques.
  const r = datosRecorrido(estado.recorrido)
  m.addSource('recorrido', { type: 'geojson', data: r.tramos as never })
  m.addSource('recorrido-saltos', { type: 'geojson', data: r.saltos as never })
  m.addLayer({
    id: 'recorrido-saltos',
    type: 'line',
    source: 'recorrido-saltos',
    paint: { 'line-color': otro, 'line-width': 1.5, 'line-dasharray': [2, 3] },
  })
  m.addLayer({
    id: 'recorrido',
    type: 'line',
    source: 'recorrido',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': serie, 'line-width': 3 },
  })

  m.addSource('buques', {
    type: 'vector',
    url: TILES_BUQUES,
    // Pisa la del TileJSON, así que repite el crédito de Open Waters y suma el de las fuentes.
    attribution:
      'Buques: <a href="https://openwaters.io/ais/#license">Open Waters AIS</a> (AISHub, aisstream.io)',
  })
  const soloBuques: ExpressionSpecification = ['==', ['get', 'kind'], 'vessel']
  m.addLayer({
    id: 'buques-quietos',
    type: 'circle',
    source: 'buques',
    'source-layer': 'vessels',
    filter: ['all', soloBuques, ['!', EN_MOVIMIENTO]],
    paint: {
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, 3, 13, 6],
      'circle-color': colorBuque,
      'circle-stroke-color': superficie,
      'circle-stroke-width': 1.5,
    },
  })
  m.addLayer({
    id: 'buques-navegando',
    type: 'symbol',
    source: 'buques',
    'source-layer': 'vessels',
    filter: ['all', soloBuques, EN_MOVIMIENTO],
    layout: {
      'icon-image': 'flecha',
      'icon-size': ['interpolate', ['linear'], ['zoom'], 9, 0.4, 13, 0.7],
      'icon-rotate': ['coalesce', ['get', 'hdg'], 0],
      'icon-rotation-alignment': 'map',
      'icon-allow-overlap': true,
    },
    paint: { 'icon-color': colorBuque, 'icon-halo-color': superficie, 'icon-halo-width': 1.5 },
  })
  m.addLayer({
    id: 'ocupadas',
    type: 'symbol',
    source: 'ocupadas',
    minzoom: 10.5,
    layout: {
      'text-field': ['get', 'texto'],
      'text-size': 12,
      'text-anchor': 'left',
      'text-offset': [0.8, 0],
      'text-max-width': 12,
      'text-font': ['Noto Sans Regular'],
    },
    paint: { 'text-color': texto, 'text-halo-color': superficie, 'text-halo-width': 1.5 },
  })
}

function mostrarCartel(m: MapLibre, e: MapLayerMouseEvent) {
  const f = e.features?.[0]
  if (!f) return
  const { titulo, lineas } = cartelBuque(f.properties as PropsTile)
  const div = document.createElement('div')
  div.className = 'cartel'
  const h = document.createElement('strong')
  h.textContent = titulo
  div.append(h)
  for (const linea of lineas) {
    const p = document.createElement('p')
    p.textContent = linea
    div.append(p)
  }
  const props = f.properties as PropsTile
  const popup = new Popup({ closeButton: true, maxWidth: '260px' }).setLngLat(e.lngLat).setDOMContent(div)
  if (props.mmsi) {
    const boton = document.createElement('button')
    boton.type = 'button'
    boton.className = 'boton'
    boton.textContent = 'Ver ficha y recorrido'
    boton.addEventListener('click', () => {
      popup.remove()
      pedirFicha(String(props.mmsi), props.name ?? '')
    })
    div.append(boton)
  }
  popup.addTo(m)
}

export function iniciarMapa(contenedor: HTMLElement, tema: Theme) {
  setWorkerUrl(workerUrl)
  const m = new MapLibre({
    container: contenedor,
    style: ESTILO[tema],
    bounds: ZONA,
    fitBoundsOptions: { padding: 10 },
    // En el celular hacen falta dos dedos (y en la compu Ctrl + rueda): la página se sigue desplazando normal.
    cooperativeGestures: true,
    attributionControl: { compact: true },
  })
  // Arriba: abajo a la derecha va el crédito, que aparece después y empujaría los botones.
  m.addControl(new NavigationControl({ showCompass: false }), 'top-right')
  // Las capas propias se pierden al cambiar de estilo (tema): se agregan en cada 'style.load'.
  m.on('style.load', () => agregarCapas(m))
  // En el celular el crédito desplegado tapa el mapa: arranca plegado (está completo debajo del mapa).
  // Se espera al primer 'idle': MapLibre lo vuelve a desplegar cuando llegan las fuentes.
  m.once('idle', () => {
    if (contenedor.clientWidth < 600) {
      contenedor.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show')
    }
  })
  // Para las pruebas automáticas (Playwright): permite ubicar buques y simular toques.
  ;(window as unknown as { __mapa: MapLibre }).__mapa = m
  for (const capa of ['buques-quietos', 'buques-navegando']) {
    m.on('click', capa, (e) => mostrarCartel(m, e))
    m.on('mouseenter', capa, () => (m.getCanvas().style.cursor = 'pointer'))
    m.on('mouseleave', capa, () => (m.getCanvas().style.cursor = ''))
  }
  setInterval(() => {
    if (document.visibilityState === 'visible' && m.getSource('buques')) m.refreshTiles('buques')
  }, REFRESCO_MS)
  mapa = m
}

export function cambiarTema(tema: Theme) {
  mapa?.setStyle(ESTILO[tema])
}

/** Terminales (líneas de los muelles) y cuántos buques hay en cada una. */
export function mostrarTerminales(
  terminales: { type: 'FeatureCollection'; features: unknown[] },
  ahora: Ahora | null,
) {
  estado.terminales = terminales
  estado.lista = terminales.features as TerminalGeo[]
  estado.ahora = ahora
  const m = mapa
  if (!m || !m.isStyleLoaded() || !m.getSource('buques')) return // las agrega 'style.load'
  if (!m.getSource('terminales')) {
    m.addSource('terminales', { type: 'geojson', data: terminales as never })
    m.addLayer(
      {
        id: 'terminales',
        type: 'line',
        source: 'terminales',
        paint: { 'line-color': color('--text'), 'line-width': 2.5, 'line-opacity': 0.55 },
      },
      'buques-quietos',
    )
  }
  ;(m.getSource('ocupadas') as GeoJSONSource).setData(etiquetasTerminales(estado.lista, ahora) as never)
}

/** Dibuja el recorrido de la ficha (o lo borra con null). */
export function mostrarRecorrido(r: Recorrido | null) {
  estado.recorrido = r
  const m = mapa
  if (!m || !m.getSource('recorrido')) return // lo agrega 'style.load'
  const d = datosRecorrido(r)
  ;(m.getSource('recorrido') as GeoJSONSource).setData(d.tramos as never)
  ;(m.getSource('recorrido-saltos') as GeoJSONSource).setData(d.saltos as never)
}

export function encuadrar(caja: [[number, number], [number, number]]) {
  mapa?.fitBounds(caja, { padding: 40, maxZoom: 12, duration: 800 })
}

export function volverAZona() {
  mapa?.fitBounds(ZONA as [[number, number], [number, number]], { padding: 10, duration: 800 })
}
