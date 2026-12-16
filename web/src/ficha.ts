/**
 * Lógica pura de la ficha del buque (sin DOM, con tests).
 *
 * Todo lo pide el navegador del visitante directo a las fuentes (ninguna pasa por este repo):
 * - `ais.openwaters.io/v1/vessels/{mmsi}`: último estado y datos del registro (Wikidata, CC0).
 * - `ais.openwaters.io/v1/vessels/{mmsi}/track`: recorrido de los últimos DIAS_RECORRIDO días.
 * - Wikimedia Commons: la foto, si la ficha de Wikidata tiene una, con su autor y licencia.
 */

export const DIAS_RECORRIDO = 60
const BASE = 'https://ais.openwaters.io/v1/vessels/'
const COMMONS = 'https://commons.wikimedia.org'

export const urlDetalle = (mmsi: string) => `${BASE}${encodeURIComponent(mmsi)}`

export function urlRecorrido(mmsi: string, ahora: number, dias = DIAS_RECORRIDO): string {
  const desde = new Date(ahora - dias * 86_400_000).toISOString().slice(0, 19) + 'Z'
  return `${BASE}${encodeURIComponent(mmsi)}/track?from=${desde}`
}

export interface Particulares {
  ship_type?: string
  builder?: string
  year_built?: number
  gross_tonnage?: number
  deadweight?: number
  image?: string
  commons_category?: string
}

export interface Detalle {
  properties: {
    mmsi: number
    imo?: number
    name?: string
    flag?: string
    type?: number
    length?: number
    beam?: number
    draught?: number
    destination?: string
    eta?: string
    sog?: number
    nav_status?: number
    seen?: string
    near?: string
    particulars?: Particulares
    sources?: Record<string, { credit?: string; license?: string; url?: string }>
  }
}

export interface Recorrido {
  geometry: { type: string; coordinates: number[][] | number[] } | null
  properties: { times?: string[]; breaks?: number[]; from?: string; to?: string }
  attribution?: Record<string, string>
}

const TIPOS: Record<string, string> = {
  'bulk carrier': 'granelero',
  'cargo ship': 'buque de carga',
  'general cargo ship': 'buque de carga general',
  'container ship': 'portacontenedores',
  'oil tanker': 'petrolero',
  'chemical tanker': 'tanquero químico',
  'oil/chemical tanker': 'tanquero de crudo y químicos',
  'oil products tanker': 'tanquero de productos',
  'lpg tanker': 'gasero (GLP)',
  'lng carrier': 'metanero (GNL)',
  tanker: 'tanquero',
  'vehicle carrier': 'portavehículos',
  'reefer ship': 'frigorífico',
}

/** Tipo de buque de Wikidata (en inglés) en castellano; si no lo conocemos, tal cual. */
export const tipoEnCastellano = (tipo: string) => TIPOS[tipo.toLowerCase()] ?? tipo

const ENTERO = new Intl.NumberFormat('es-AR')
const UN_DECIMAL = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** Filas de "El buque" (solo las que hay). */
export function datosDelRegistro(p: Particulares | undefined): [string, string][] {
  if (!p) return []
  const filas: [string, string][] = []
  if (p.ship_type) filas.push(['Tipo', tipoEnCastellano(p.ship_type)])
  if (p.year_built) filas.push(['Construido', `${p.year_built}`])
  if (p.builder) filas.push(['Astillero', p.builder])
  if (p.deadweight) filas.push(['Porte', `${ENTERO.format(p.deadweight)} t`])
  if (p.gross_tonnage) filas.push(['Arqueo bruto', ENTERO.format(p.gross_tonnage)])
  return filas
}

const MESES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sept', 'oct', 'nov', 'dic']

/**
 * ETA de AIS ("MM-DD HH:MM", en UTC y sin año) en hora argentina. Se toma el año que la deja
 * más cerca de hoy. Devuelve '' si no se entiende o si es el "sin dato" de AIS (mes 0).
 */
export function etaTexto(eta: string | undefined, ahora: number): string {
  const m = /^(\d{2})-(\d{2}) (\d{2}):(\d{2})$/.exec(eta ?? '')
  if (!m) return ''
  const [mes, dia, hora, min] = m.slice(1).map(Number)
  if (mes < 1 || mes > 12 || dia < 1 || hora > 23) return ''
  const anio = new Date(ahora).getUTCFullYear()
  const candidatos = [anio - 1, anio, anio + 1].map((a) => Date.UTC(a, mes - 1, dia, hora, min))
  const t = candidatos.reduce((a, b) => (Math.abs(b - ahora) < Math.abs(a - ahora) ? b : a))
  const local = new Date(t - 3 * 3_600_000) // Argentina: UTC−3, sin horario de verano
  const hh = String(local.getUTCHours()).padStart(2, '0')
  const mm = String(local.getUTCMinutes()).padStart(2, '0')
  return `${local.getUTCDate()} ${MESES[local.getUTCMonth()]}, ${hh}:${mm}`
}

export const calado = (m: number | undefined) => (m ? `${UN_DECIMAL.format(m)} m` : '')

// --- Recorrido ---

/**
 * Parte el recorrido donde el buque dejó de oírse (`breaks`): cada tramo se dibuja continuo
 * y los saltos aparte (punteados), para no inventar un camino recto por donde no hay datos.
 */
export function cortarRecorrido(r: Recorrido): { tramos: number[][][]; saltos: number[][][] } {
  const g = r.geometry
  if (!g || g.type !== 'LineString') return { tramos: [], saltos: [] }
  const puntos = g.coordinates as number[][]
  const cortes = [...new Set(r.properties.breaks ?? [])]
    .filter((i) => i > 0 && i < puntos.length)
    .sort((a, b) => a - b)
  const tramos: number[][][] = []
  const saltos: number[][][] = []
  let inicio = 0
  for (const c of cortes) {
    tramos.push(puntos.slice(inicio, c))
    saltos.push([puntos[c - 1], puntos[c]])
    inicio = c
  }
  tramos.push(puntos.slice(inicio))
  return { tramos: tramos.filter((t) => t.length >= 2), saltos }
}

const R = 6_371_000
function metrosEntre(a: number[], b: number[]): number {
  const rad = Math.PI / 180
  const dLat = (b[1] - a[1]) * rad
  const dLon = (b[0] - a[0]) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

type Zona = [[number, number], [number, number]]
const enZona = (p: number[], z: Zona) =>
  p[0] >= z[0][0] && p[0] <= z[1][0] && p[1] >= z[0][1] && p[1] <= z[1][1]

export interface Resumen {
  km: number // navegados dentro de los tramos con datos
  enLaZona: boolean // el último punto está en la zona
  llegada: string | null // primera vez en la zona de la última estadía (null si ya estaba al empezar)
  salida: string | null // si ya se fue: el último punto en la zona
  desde: string | null // principio del recorrido pedido
}

export function resumenRecorrido(r: Recorrido, zona: Zona): Resumen | null {
  const g = r.geometry
  const times = r.properties.times ?? []
  if (!g || g.type !== 'LineString') return null
  const puntos = g.coordinates as number[][]
  if (puntos.length < 2 || times.length !== puntos.length) return null
  const { tramos } = cortarRecorrido(r)
  let metros = 0
  for (const t of tramos) for (let i = 1; i < t.length; i++) metros += metrosEntre(t[i - 1], t[i])

  // Última estadía en la zona: el último punto adentro y, hacia atrás, hasta el primero de esa racha.
  let ultimo = -1
  for (let i = puntos.length - 1; i >= 0; i--) {
    if (enZona(puntos[i], zona)) {
      ultimo = i
      break
    }
  }
  let primero = ultimo
  while (primero > 0 && enZona(puntos[primero - 1], zona)) primero--
  const enLaZona = ultimo === puntos.length - 1
  return {
    km: Math.round(metros / 1000),
    enLaZona,
    llegada: ultimo < 0 || primero === 0 ? null : times[primero],
    salida: ultimo >= 0 && !enLaZona ? times[ultimo] : null,
    desde: r.properties.from ?? times[0] ?? null,
  }
}

/** Rectángulo que contiene todo el recorrido, para encuadrarlo en el mapa. */
export function encuadre(r: Recorrido): [[number, number], [number, number]] | null {
  const g = r.geometry
  if (!g || g.type !== 'LineString') return null
  const puntos = g.coordinates as number[][]
  if (!puntos.length) return null
  const lon = puntos.map((p) => p[0])
  const lat = puntos.map((p) => p[1])
  return [
    [Math.min(...lon), Math.min(...lat)],
    [Math.max(...lon), Math.max(...lat)],
  ]
}

// --- Foto de Wikimedia Commons ---

/** "File:Nombre.jpg" a partir de la URL de la página del archivo en Commons. */
export function archivoCommons(url: string | undefined): string | null {
  const m = /^https:\/\/commons\.wikimedia\.org\/wiki\/(File:[^?#]+)$/.exec(url ?? '')
  if (!m) return null
  try {
    return decodeURIComponent(m[1]).replace(/_/g, ' ')
  } catch {
    return null
  }
}

export const urlMiniatura = (archivo: string, ancho = 480) =>
  `${COMMONS}/wiki/Special:FilePath/${encodeURIComponent(archivo.replace(/^File:/, '').replace(/ /g, '_'))}?width=${ancho}`

export const urlPaginaCommons = (archivo: string) =>
  `${COMMONS}/wiki/${encodeURIComponent(archivo.replace(/ /g, '_')).replace('%3A', ':')}`

/** Pedido a la API de Commons (con `origin=*`, permite CORS sin credenciales). */
export function urlInfoCommons(archivo: string, ancho = 480): string {
  const q = new URLSearchParams({
    action: 'query',
    titles: archivo,
    prop: 'imageinfo',
    iiprop: 'url|extmetadata',
    iiurlwidth: String(ancho),
    iiextmetadatafilter: 'Artist|LicenseShortName|LicenseUrl',
    format: 'json',
    formatversion: '2',
    origin: '*',
  })
  return `${COMMONS}/w/api.php?${q}`
}

/** Saca el texto de un fragmento HTML de Commons (el autor viene con enlaces). Se usa con textContent. */
export function textoPlano(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim()
}

export interface Foto {
  miniatura: string
  pagina: string
  autor: string
  licencia: string
  licenciaUrl: string
}

interface RespuestaCommons {
  query?: {
    pages?: {
      imageinfo?: {
        thumburl?: string
        extmetadata?: Record<string, { value?: string }>
      }[]
    }[]
  }
}

/** Foto con su crédito. Sin respuesta de la API: miniatura y enlace a la página, sin autor. */
export function fotoDe(archivo: string, respuesta: RespuestaCommons | null): Foto {
  const info = respuesta?.query?.pages?.[0]?.imageinfo?.[0]
  const meta = info?.extmetadata ?? {}
  const url = meta.LicenseUrl?.value ?? ''
  return {
    miniatura: info?.thumburl && info.thumburl.startsWith('https://') ? info.thumburl : urlMiniatura(archivo),
    pagina: urlPaginaCommons(archivo),
    autor: textoPlano(meta.Artist?.value ?? ''),
    licencia: textoPlano(meta.LicenseShortName?.value ?? ''),
    licenciaUrl: url.startsWith('https://') || url.startsWith('http://') ? url : '',
  }
}

// --- Enlaces ---

export function enlaces(mmsi: string, imo: number | undefined): { texto: string; url: string }[] {
  const lista = [
    { texto: 'Open Waters', url: `https://openwaters.io/ais/vessels/${encodeURIComponent(mmsi)}` },
    {
      texto: 'MarineTraffic',
      url: `https://www.marinetraffic.com/en/ais/details/ships/mmsi:${encodeURIComponent(mmsi)}`,
    },
  ]
  if (imo) lista.push({ texto: 'VesselFinder', url: `https://www.vesselfinder.com/vessels/details/${imo}` })
  return lista
}
