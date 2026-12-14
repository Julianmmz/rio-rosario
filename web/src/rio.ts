/**
 * Lógica pura de la página del río (sin DOM, con tests).
 *
 * "Lo habitual para una fecha" se calcula con todos los años anteriores al actual, tomando
 * los días a ±VENTANA de esa fecha del calendario (así cada fecha junta unos 1.700 valores
 * desde 1900 y la banda sale suave).
 */

export interface Medicion {
  fecha: string // AAAA-MM-DD
  altura: number // metros
}

export interface Pronostico {
  emitido: string
  fechas: { fecha: string; valores: number[] }[]
}

export interface Habitual {
  p10: number
  p50: number
  p90: number
  n: number
}

export const VENTANA = 7

/** Niveles de referencia de la escala de Rosario (INA, estación 34, consultados el 14/12/2026). */
export const NIVEL_ALERTA = 5
export const NIVEL_EVACUACION = 5.25
export const NIVEL_AGUAS_BAJAS = 1.64

/** CSV de dos columnas con encabezado (fecha o momento, altura_m). */
export function leerSerie(texto: string): Medicion[] {
  return (
    texto
      .trim()
      .split(/\r?\n/)
      .slice(1)
      .map((linea) => linea.split(','))
      // Ojo: Number('') da 0, así que un valor vacío se descarta antes de convertirlo.
      .filter(([fecha, valor]) => /^\d{4}-\d{2}-\d{2}/.test(fecha ?? '') && (valor ?? '').trim() !== '')
      .map(([fecha, valor]) => ({ fecha, altura: Number(valor) }))
      .filter((m) => Number.isFinite(m.altura))
  )
}

/**
 * Día del calendario 0…365, contando como en un año bisiesto: el 29/2 tiene su lugar y el
 * 1/3 cae siempre en el mismo índice, sea o no bisiesto el año.
 */
export function diaDelCalendario(fecha: string): number {
  const [, mes, dia] = fecha.split('-').map(Number)
  return Math.round((Date.UTC(2000, mes - 1, dia) - Date.UTC(2000, 0, 1)) / 86_400_000)
}

/** Percentil con interpolación lineal (el mismo criterio que numpy por defecto). */
export function percentil(ordenados: number[], p: number): number {
  if (ordenados.length === 0) return NaN
  const pos = (ordenados.length - 1) * p
  const abajo = Math.floor(pos)
  const arriba = Math.ceil(pos)
  return ordenados[abajo] + (ordenados[arriba] - ordenados[abajo]) * (pos - abajo)
}

/** Valores históricos agrupados por día del calendario, solo de años anteriores a `hastaAnio`. */
export function agruparPorDia(serie: Medicion[], hastaAnio: number): number[][] {
  const dias: number[][] = Array.from({ length: 366 }, () => [])
  for (const m of serie) {
    if (Number(m.fecha.slice(0, 4)) < hastaAnio) dias[diaDelCalendario(m.fecha)].push(m.altura)
  }
  return dias
}

/** Valores de la ventana de ±VENTANA días alrededor de un día del calendario, ordenados. */
export function ventana(porDia: number[][], dia: number, ancho = VENTANA): number[] {
  const valores: number[] = []
  for (let d = -ancho; d <= ancho; d++) valores.push(...porDia[(dia + d + 366) % 366])
  return valores.sort((a, b) => a - b)
}

export function habitual(porDia: number[][], fecha: string): Habitual {
  const valores = ventana(porDia, diaDelCalendario(fecha))
  return {
    p10: percentil(valores, 0.1),
    p50: percentil(valores, 0.5),
    p90: percentil(valores, 0.9),
    n: valores.length,
  }
}

/** Proporción (0…1) de los valores históricos de la fecha que quedaron por debajo de `altura`. */
export function rangoHistorico(porDia: number[][], fecha: string, altura: number): number {
  const valores = ventana(porDia, diaDelCalendario(fecha))
  if (valores.length === 0) return NaN
  const debajo = valores.filter((v) => v < altura).length
  const iguales = valores.filter((v) => v === altura).length
  return (debajo + iguales / 2) / valores.length
}

/** Frase corta para la cifra destacada, en términos de lo habitual para la fecha. */
export function describirRango(proporcion: number): string {
  const pct = Math.round(proporcion * 100)
  if (pct >= 90) return `Muy alta para la fecha: supera al ${pct} % de los registros desde 1900`
  if (pct >= 60) return `Alta para la fecha: supera al ${pct} % de los registros desde 1900`
  if (pct > 40) return `Normal para la fecha: cerca de la mitad de los registros desde 1900`
  if (pct > 10) return `Baja para la fecha: solo el ${100 - pct} % de los registros desde 1900 fue menor`
  return `Muy baja para la fecha: solo el ${Math.max(100 - pct, 0)} % de los registros desde 1900 fue menor`
}

/** Últimos `dias` días de la serie hasta su último dato (inclusive). */
export function ultimosDias(serie: Medicion[], dias: number): Medicion[] {
  if (serie.length === 0) return []
  const ultimo = Date.parse(serie[serie.length - 1].fecha)
  const desde = ultimo - (dias - 1) * 86_400_000
  return serie.filter((m) => Date.parse(m.fecha) >= desde)
}

/** Pronósticos posteriores al último dato medido, con rango y valor central. */
export function pronosticoVigente(
  prono: Pronostico,
  ultimaFecha: string,
): { fecha: string; min: number; central: number; max: number }[] {
  return prono.fechas
    .filter((f) => f.fecha > ultimaFecha && f.valores.length > 0)
    .map((f) => {
      const v = [...f.valores].sort((a, b) => a - b)
      return { fecha: f.fecha, min: v[0], central: percentil(v, 0.5), max: v[v.length - 1] }
    })
}

const NUM = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/** Con signo menos tipográfico (−), no guion: se lee mejor en columnas de números. */
const numero = (m: number) => NUM.format(m).replace('-', '−')

export const metros = (m: number) => `${numero(m)} m`

/** "0,43 a 4,09 m": corto para que entre en una línea en las tarjetas del celular. */
export const rangoMetros = (a: number, b: number) => `${numero(a)} a ${metros(b)}`

export function fechaLarga(fecha: string): string {
  return new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

export function fechaCorta(fecha: string): string {
  return new Date(`${fecha}T12:00:00Z`).toLocaleDateString('es-AR', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  })
}

export interface PuntoGrafico {
  fecha: string
  altura: number | null // null: ese día no hay medición (la línea se corta)
  habitual: Habitual
  pronostico: { min: number; central: number; max: number } | null
}

const sumarDias = (fecha: string, dias: number) =>
  new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)

/** Un punto por día: los últimos `dias` medidos y después las fechas con pronóstico. */
export function puntosDelGrafico(
  serie: Medicion[],
  porDia: number[][],
  prono: Pronostico | null,
  dias = 365,
): PuntoGrafico[] {
  if (serie.length === 0) return []
  const ultima = serie[serie.length - 1].fecha
  const medidas = new Map(ultimosDias(serie, dias).map((m) => [m.fecha, m.altura]))
  const futuros = new Map(prono ? pronosticoVigente(prono, ultima).map((p) => [p.fecha, p]) : [])
  const fin = [...futuros.keys()].reduce((a, b) => (b > a ? b : a), ultima)

  const puntos: PuntoGrafico[] = []
  for (let fecha = sumarDias(ultima, 1 - dias); fecha <= fin; fecha = sumarDias(fecha, 1)) {
    const p = futuros.get(fecha)
    puntos.push({
      fecha,
      altura: medidas.get(fecha) ?? null,
      habitual: habitual(porDia, fecha),
      pronostico: p ? { min: p.min, central: p.central, max: p.max } : null,
    })
  }
  return puntos
}

/**
 * Crecidas y bajantes: un episodio son los días seguidos en alerta (crecida) o por debajo de
 * aguas bajas (bajante), los dos niveles oficiales del INA. Los cortes de hasta UNION_DIAS
 * cuentan como el mismo episodio, para que una bajante larga que repunta unos días (1944,
 * 2021–22) no aparezca varias veces en el ranking. Cada episodio vale por su pico.
 */
export type TipoEpisodio = 'crecida' | 'bajante'

export interface Episodio {
  desde: string
  hasta: string
  pico: string // fecha del pico
  altura: number // altura del pico
  dias: number // de desde a hasta, con los cortes incluidos
  enCurso: boolean // sigue al día del último dato
}

export const UNION_DIAS = 30

const DIA_MS = 86_400_000
const diasEntre = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DIA_MS)

export function cumpleNivel(tipo: TipoEpisodio, altura: number): boolean {
  return tipo === 'crecida' ? altura >= NIVEL_ALERTA : altura < NIVEL_AGUAS_BAJAS
}

/** Episodios en orden cronológico. La serie tiene que venir ordenada por fecha. */
export function episodios(serie: Medicion[], tipo: TipoEpisodio, union = UNION_DIAS): Episodio[] {
  const lista: Episodio[] = []
  const peor = (a: number, b: number) => (tipo === 'crecida' ? a > b : a < b)
  for (const m of serie) {
    if (!cumpleNivel(tipo, m.altura)) continue
    const actual = lista[lista.length - 1]
    if (actual && diasEntre(actual.hasta, m.fecha) <= union) {
      actual.hasta = m.fecha
      if (peor(m.altura, actual.altura)) {
        actual.altura = m.altura
        actual.pico = m.fecha
      }
    } else {
      lista.push({ desde: m.fecha, hasta: m.fecha, pico: m.fecha, altura: m.altura, dias: 0, enCurso: false })
    }
  }
  const ultimo = serie[serie.length - 1]?.fecha
  for (const e of lista) {
    e.dias = diasEntre(e.desde, e.hasta) + 1
    e.enCurso = e.hasta === ultimo
  }
  return lista
}

export interface Ranking {
  primeros: { puesto: number; episodio: Episodio }[]
  /** El episodio en curso, si existe y no está entre los primeros. */
  enCurso: { puesto: number; episodio: Episodio } | null
  total: number
  /** El episodio más reciente (cronológicamente), esté o no en el ranking. */
  ultimo: Episodio | null
}

/** Ordena por pico (el más alto o el más bajo primero; en empate, el más antiguo). */
export function ranking(lista: Episodio[], tipo: TipoEpisodio, n = 10): Ranking {
  const signo = tipo === 'crecida' ? -1 : 1
  const orden = [...lista].sort((a, b) => signo * (a.altura - b.altura) || a.pico.localeCompare(b.pico))
  const puestos = orden.map((episodio, i) => ({ puesto: i + 1, episodio }))
  const primeros = puestos.slice(0, n)
  const actual = puestos.find((p) => p.episodio.enCurso)
  return {
    primeros,
    enCurso: actual && actual.puesto > n ? actual : null,
    total: lista.length,
    ultimo: lista[lista.length - 1] ?? null,
  }
}

export function duracion(dias: number): string {
  if (dias === 1) return '1 día'
  if (dias < 60) return `${dias} días`
  return `${Math.round(dias / 30.44)} meses`
}

/** "14 may 1998" (toLocaleDateString con año da "14 de may de 1998"). */
export function fechaConAnio(fecha: string): string {
  return `${fechaCorta(fecha)} ${fecha.slice(0, 4)}`
}

/** "may 1998". */
export function mesAnio(fecha: string): string {
  return fechaConAnio(fecha).replace(/^\d+ /, '')
}
