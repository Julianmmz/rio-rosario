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

const ZONA = 'America/Argentina/Buenos_Aires'
const MIN = 60_000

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
  const fecha = d.toLocaleDateString('es-AR', { day: 'numeric', month: 'short', timeZone: ZONA })
  const hora = d.toLocaleTimeString('es-AR', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: ZONA,
  })
  return `${fecha}, ${hora}`
}

/** Desde cuándo está así: si ya estaba al empezar los datos, no se sabe cuánto hace. */
export function desdeCuando(b: Buque, a: Ahora, ahora: number): string {
  if (b.desde_antes) {
    const fecha = new Date(a.ventana_desde).toLocaleDateString('es-AR', {
      day: 'numeric',
      month: 'short',
      timeZone: ZONA,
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
