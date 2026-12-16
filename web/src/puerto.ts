/**
 * Lógica pura de la página "Ahora" (sin DOM, con tests). Lee `data/ahora.json`, que arma
 * `rio_rosario.ahora` en cada observación: buques de carga atracados por terminal,
 * fondeados y cuántos navegan. Sin coordenadas (licencia de AISHub).
 */

export interface Buque {
  mmsi: string
  nombre: string
  bandera: string // código ISO de dos letras, puede venir vacío
  tipo: string
  eslora: number | null
  calado: number | null
  destino: string
  desde: string // ISO UTC
  desde_antes: boolean // ya estaba así cuando empieza la ventana de datos
  fluvial?: boolean // empujador o barcaza (sin IMO); falta en datos de antes del 16/12
}

export interface TerminalAhora {
  id: string
  nombre: string
  localidad: string
  buques: Buque[]
}

export interface Ahora {
  actualizado: string
  ventana_desde: string
  terminales: TerminalAhora[]
  fondeados: Buque[]
  navegando: number
  rio: { fecha: string; altura: number } | null
}

/** Si los datos tienen más que esto, la página avisa que la recolección puede estar parada. */
export const VIEJO_MS = 60 * 60_000

const HUSO = 'America/Argentina/Buenos_Aires'
const MIN = 60_000

/** Un fluvial con dónde está: el nombre de la terminal, o null si está fondeado. */
export interface Fluvial {
  buque: Buque
  terminal: string | null
}

/**
 * Separa los fluviales (empujadores y barcazas, sin IMO): la página muestra los buques de
 * ultramar y los fluviales aparte, porque su "escala" es otra cosa (dejan o toman barcazas).
 */
export function separarFluviales(a: Ahora): { ultramar: Ahora; fluviales: Fluvial[] } {
  const fluviales: Fluvial[] = []
  const terminales = a.terminales
    .map((t) => {
      for (const b of t.buques) if (b.fluvial) fluviales.push({ buque: b, terminal: t.nombre })
      return { ...t, buques: t.buques.filter((b) => !b.fluvial) }
    })
    .filter((t) => t.buques.length)
  for (const b of a.fondeados) if (b.fluvial) fluviales.push({ buque: b, terminal: null })
  fluviales.sort((x, y) => x.buque.desde.localeCompare(y.buque.desde))
  return { ultramar: { ...a, terminales, fondeados: a.fondeados.filter((b) => !b.fluvial) }, fluviales }
}

export function atracados(a: Ahora): number {
  return a.terminales.reduce((n, t) => n + t.buques.length, 0)
}

export function datosViejos(a: Ahora, ahora: number): boolean {
  return ahora - Date.parse(a.actualizado) > VIEJO_MS
}

/** "hace 5 min", "hace 3 h", "hace 2 días". */
export function hace(iso: string, ahora: number): string {
  const min = Math.max(0, Math.round((ahora - Date.parse(iso)) / MIN))
  if (min < 1) return 'recién'
  if (min < 60) return `hace ${min} min`
  const horas = Math.round(min / 60)
  if (horas < 48) return `hace ${horas} h`
  return `hace ${Math.round(horas / 24)} días`
}

/** "14 dic, 23:09" en hora argentina. */
export function fechaHora(iso: string): string {
  const d = new Date(iso)
  const fecha = d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: HUSO })
  const hora = d.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: HUSO,
  })
  return `${fecha}, ${hora}`
}

/** Desde cuándo está así: si ya estaba al empezar los datos, no se sabe cuánto hace. */
export function desdeCuando(b: Buque, a: Ahora, ahora: number): string {
  if (b.desde_antes) {
    const fecha = new Date(a.ventana_desde).toLocaleDateString('es-AR', {
      day: 'numeric',
      month: 'short',
      timeZone: HUSO,
    })
    return `desde antes del ${fecha}`
  }
  return `desde ${hace(b.desde, ahora)}`
}

const PAISES = new Intl.DisplayNames(['es'], { type: 'region' })

export function pais(codigo: string): string {
  if (!/^[A-Z]{2}$/.test(codigo)) return ''
  try {
    return PAISES.of(codigo) ?? codigo
  } catch {
    return codigo
  }
}

const UN_DECIMAL = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** "Panamá · carga · 229 m · calado 6,4 m" (salta lo que falta). */
export function detalleBuque(b: Buque): string {
  return [
    pais(b.bandera),
    b.tipo === 'sin dato' ? '' : b.tipo,
    b.eslora ? `${Math.round(b.eslora)} m` : '',
    b.calado ? `calado ${UN_DECIMAL.format(b.calado)} m` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Fondeados ordenados por espera: los que esperan hace más, primero. */
export function porEspera(buques: Buque[]): Buque[] {
  return [...buques].sort(
    (x, y) => Number(y.desde_antes) - Number(x.desde_antes) || x.desde.localeCompare(y.desde),
  )
}

export const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`

// --- Mapa en vivo ---

/** Rectángulo de la zona (el mismo que usa el recolector): Timbúes a Villa Constitución. */
export const ZONA: [[number, number], [number, number]] = [
  [-60.9, -33.35],
  [-60.2, -32.55],
]

/** Por debajo de esto (nudos) un buque se dibuja quieto, como en la lógica de escalas. */
export const VEL_QUIETO = 0.5

export interface TerminalGeo {
  id: string
  properties: { nombre: string; localidad: string; centro: [number, number] }
}

export function conteos(a: Ahora): Map<string, number> {
  return new Map(a.terminales.map((t) => [t.id, t.buques.length]))
}

/** Un punto por terminal ocupada, con el texto de la etiqueta ("Renova · 2"). */
export function etiquetasTerminales(terminales: TerminalGeo[], a: Ahora | null) {
  const n = a ? conteos(a) : new Map<string, number>()
  return {
    type: 'FeatureCollection' as const,
    features: terminales
      .filter((t) => (n.get(t.id) ?? 0) > 0)
      .map((t) => ({
        type: 'Feature' as const,
        id: t.id,
        geometry: { type: 'Point' as const, coordinates: t.properties.centro },
        properties: { texto: `${t.properties.nombre} · ${n.get(t.id)}` },
      })),
  }
}

/** Categoría por el código de tipo AIS (ITU-R M.1371), como `categoria_buque` en Python. */
export function categoriaAIS(tipo: number | undefined): string {
  if (tipo === undefined) return 'sin dato'
  if (tipo >= 70 && tipo <= 79) return 'carga'
  if (tipo >= 80 && tipo <= 89) return 'tanquero'
  if (tipo >= 60 && tipo <= 69) return 'pasajeros'
  if (tipo === 31 || tipo === 32 || tipo === 52) return 'remolcador / empujador'
  if (tipo === 50) return 'práctico'
  if (tipo === 30) return 'pesquero'
  if (tipo === 36 || tipo === 37) return 'recreativo'
  return 'otro'
}

const ESTADOS: Record<number, string> = { 1: 'Fondeado', 5: 'Amarrado' }

/** "Navegando a 12,3 nudos", "Fondeado", "Amarrado" o "Quieto". */
export function estadoBuque(sog: number | undefined, navStatus: number | undefined): string {
  if (sog !== undefined && sog >= VEL_QUIETO) return `Navegando a ${UN_DECIMAL.format(sog)} nudos`
  return (navStatus !== undefined && ESTADOS[navStatus]) || 'Quieto'
}

export interface PropsTile {
  mmsi?: number
  name?: string
  type?: number
  flag?: string
  sog?: number
  nav_status?: number
  length?: number
  age_s?: number
}

/** Texto del cartel al tocar un buque del mapa (se arma con textContent: los nombres AIS no son HTML). */
export function cartelBuque(p: PropsTile): { titulo: string; lineas: string[] } {
  const titulo = p.name || (p.mmsi ? `MMSI ${p.mmsi}` : 'Buque sin nombre')
  const tipo = categoriaAIS(p.type)
  const detalle = [
    pais(p.flag ?? ''),
    tipo === 'sin dato' ? '' : tipo,
    p.length ? `${Math.round(p.length)} m` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const lineas = [detalle, estadoBuque(p.sog, p.nav_status)]
  if (p.age_s !== undefined) {
    const min = Math.round(p.age_s / 60)
    lineas.push(
      min < 1
        ? 'Último reporte: recién'
        : `Último reporte: hace ${min < 120 ? `${min} min` : `${Math.round(min / 60)} h`}`,
    )
  }
  return { titulo, lineas: lineas.filter(Boolean) }
}
