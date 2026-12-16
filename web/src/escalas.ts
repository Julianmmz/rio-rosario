/**
 * Lógica de la página "Buques" (pura, con tests): lee los CSV de `data/escalas/` que publica
 * `publicar_escalas.py` y arma el resumen, la tabla por terminal y las últimas zarpadas.
 * Solo buques de ultramar; los fluviales se cuentan aparte.
 */

export const DIAS = 30
/** Con menos casos que esto, la tabla dice "pocos datos" en vez de dar una cifra. */
export const MIN_CASOS = 3
const DIA = 86_400_000

export interface Indice {
  meses: string[] // "AAAA-MM"
  datos_desde: string // ISO UTC
  actualizado: string // ISO UTC
}

export interface Escala {
  mmsi: string
  imo: string
  nombre: string
  bandera: string
  tipoAis: string
  eslora: number | null
  fluvial: boolean
  llegada: string // ISO UTC
  llegadaVista: boolean // false: ya estaba cuando empezaron los datos
  salida: string | null // null: sigue en la zona
  salidaConfirmada: boolean
  tipo: 'carga' | 'espera' | 'transito'
  terminales: string[] // ids, en el orden en que atracó
  esperaH: number | null
  muelleH: number | null
  caladoLlegada: number | null
  caladoSalida: number | null
  destino: string
}

/** CSV simple (RFC 4180: comillas dobles para campos con comas o comillas). */
export function leerCsv(texto: string): Record<string, string>[] {
  const filas: string[][] = []
  let fila: string[] = []
  let campo = ''
  let comillas = false
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i]
    if (comillas) {
      if (c === '"' && texto[i + 1] === '"') {
        campo += '"'
        i++
      } else if (c === '"') comillas = false
      else campo += c
    } else if (c === '"') comillas = true
    else if (c === ',') {
      fila.push(campo)
      campo = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && texto[i + 1] === '\n') i++
      fila.push(campo)
      filas.push(fila)
      fila = []
      campo = ''
    } else campo += c
  }
  if (campo || fila.length) {
    fila.push(campo)
    filas.push(fila)
  }
  const [cabecera, ...resto] = filas
  if (!cabecera) return []
  return resto
    .filter((f) => f.length > 1 || f[0])
    .map((f) => Object.fromEntries(cabecera.map((c, j) => [c, f[j] ?? ''])))
}

const numero = (t: string) => (t === '' || Number.isNaN(Number(t)) ? null : Number(t))

export function leerEscalas(texto: string): Escala[] {
  return leerCsv(texto).map((f) => ({
    mmsi: f.mmsi,
    imo: f.imo,
    nombre: f.nombre,
    bandera: f.bandera,
    tipoAis: f.tipo_ais,
    eslora: numero(f.eslora),
    fluvial: f.fluvial === 'si',
    llegada: f.llegada,
    llegadaVista: f.llegada_vista === 'si',
    salida: f.salida || null,
    salidaConfirmada: f.salida_confirmada === 'si',
    tipo: f.tipo as Escala['tipo'],
    terminales: f.terminales ? f.terminales.split('|') : [],
    esperaH: numero(f.espera_h),
    muelleH: numero(f.muelle_h),
    caladoLlegada: numero(f.calado_llegada),
    caladoSalida: numero(f.calado_salida),
    destino: f.destino,
  }))
}

/** Meses publicados que tocan la ventana de los últimos `dias` días (por fecha UTC: sobra uno a lo sumo). */
export function mesesAPedir(indice: Indice, ahora: number, dias = DIAS): string[] {
  const desde = new Date(ahora - dias * DIA - DIA).toISOString().slice(0, 7)
  return indice.meses.filter((m) => m >= desde)
}

/** Escalas que estuvieron en la zona en algún momento de la ventana. */
export function enVentana(escalas: Escala[], ahora: number, dias = DIAS): Escala[] {
  const desde = ahora - dias * DIA
  return escalas.filter((e) => e.salida === null || Date.parse(e.salida) >= desde)
}

export function mediana(valores: number[]): number | null {
  if (!valores.length) return null
  const v = [...valores].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
}

export function promedio(valores: number[]): number | null {
  return valores.length ? valores.reduce((a, b) => a + b, 0) / valores.length : null
}

export interface Resumen {
  escalas: number // de ultramar
  cargaron: number // atracaron en alguna terminal
  zarparon: number // salida confirmada, después de atracar o fondear (sin los que pasaron de largo)
  terminales: number // con al menos un atraque
  fluviales: number // escalas de fluviales (aparte)
}

export function resumen(escalas: Escala[]): Resumen {
  const u = escalas.filter((e) => !e.fluvial)
  const carga = u.filter((e) => e.tipo === 'carga')
  return {
    escalas: u.length,
    cargaron: carga.length,
    zarparon: u.filter((e) => e.salidaConfirmada && e.tipo !== 'transito').length,
    terminales: new Set(carga.flatMap((e) => e.terminales)).size,
    fluviales: escalas.length - u.length,
  }
}

/** Una cifra con la cantidad de casos que la sostienen. */
export interface Cifra {
  valor: number | null // null si hay menos de MIN_CASOS
  casos: number
}

const cifra = (valores: number[], calculo: (v: number[]) => number | null): Cifra => ({
  valor: valores.length >= MIN_CASOS ? calculo(valores) : null,
  casos: valores.length,
})

export interface FilaTerminal {
  id: string
  nombre: string
  localidad: string
  atracaron: number
  espera: Cifra // horas fondeado antes de atracar (mediana), solo si se vio la llegada
  muelle: Cifra // horas en el muelle (mediana), solo escalas completas con una sola terminal
  caladoSalida: Cifra // metros (promedio), solo zarpadas confirmadas
}

export interface TerminalInfo {
  id: string
  nombre: string
  localidad: string
}

/**
 * Una fila por terminal con atraques, en el orden de `terminales` (de norte a sur).
 * - Espera: tiempo fondeado antes del primer atraque; cuenta para esa primera terminal y
 *   solo si se vio llegar al buque (si ya estaba, no se sabe cuánto esperó).
 * - Muelle: solo escalas que se vieron enteras (llegada vista y ya zarpó) y con una sola
 *   terminal (con varias, el total no se puede repartir).
 * - Calado al salir: de los que zarparon, para la última terminal donde atracaron.
 */
export function porTerminal(escalas: Escala[], terminales: TerminalInfo[]): FilaTerminal[] {
  const carga = escalas.filter((e) => !e.fluvial && e.tipo === 'carga')
  return terminales
    .map((t) => {
      const aca = carga.filter((e) => e.terminales.includes(t.id))
      const espera = aca
        .filter((e) => e.llegadaVista && e.terminales[0] === t.id && e.esperaH !== null)
        .map((e) => e.esperaH!)
      const muelle = aca
        .filter((e) => e.llegadaVista && e.salida && e.terminales.length === 1 && e.muelleH !== null)
        .map((e) => e.muelleH!)
      const calado = aca
        .filter((e) => e.salidaConfirmada && e.terminales.at(-1) === t.id && e.caladoSalida !== null)
        .map((e) => e.caladoSalida!)
      return {
        ...t,
        atracaron: aca.length,
        espera: cifra(espera, mediana),
        muelle: cifra(muelle, mediana),
        caladoSalida: cifra(calado, promedio),
      }
    })
    .filter((f) => f.atracaron > 0)
}

/** Las zarpadas confirmadas de buques de ultramar que atracaron, de la más reciente a la más vieja. */
export function ultimasZarpadas(escalas: Escala[], cantidad = 15): Escala[] {
  return escalas
    .filter((e) => !e.fluvial && e.tipo === 'carga' && e.salidaConfirmada && e.salida)
    .sort((a, b) => b.salida!.localeCompare(a.salida!))
    .slice(0, cantidad)
}

/** Días enteros de datos que hay hasta `ahora`. */
export function diasDeDatos(indice: Indice, ahora: number): number {
  return Math.floor((ahora - Date.parse(indice.datos_desde)) / DIA)
}

const UN_DECIMAL = new Intl.NumberFormat('es-AR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** "menos de 1 h", "14 h", "3,5 días". */
export function duracion(horas: number): string {
  if (horas < 1) return 'menos de 1 h'
  if (horas < 48) return `${Math.round(horas)} h`
  return `${UN_DECIMAL.format(horas / 24)} días`
}

// --- Banderas y destinos ---

export interface Conteo {
  clave: string
  cantidad: number
}

/** Ordena de mayor a menor (empates por clave, para que el orden no cambie entre cargas). */
const ordenar = (m: Map<string, number>): Conteo[] =>
  [...m]
    .map(([clave, cantidad]) => ({ clave, cantidad }))
    .sort((a, b) => b.cantidad - a.cantidad || a.clave.localeCompare(b.clave))

const sumar = (m: Map<string, number>, clave: string) => m.set(clave, (m.get(clave) ?? 0) + 1)

/**
 * Banderas de los buques de ultramar (cada buque una vez, aunque tenga varias escalas): las
 * `max` más comunes y el resto sumado en `otras`. Sin bandera cuenta como "".
 */
export function banderas(escalas: Escala[], max = 8): { filas: Conteo[]; otras: number; total: number } {
  const porBuque = new Map(escalas.filter((e) => !e.fluvial).map((e) => [e.mmsi, e.bandera]))
  const conteo = new Map<string, number>()
  for (const b of porBuque.values()) sumar(conteo, b)
  const todas = ordenar(conteo)
  const filas = todas.length > max + 1 ? todas.slice(0, max) : todas
  const otras = todas.slice(filas.length).reduce((n, c) => n + c.cantidad, 0)
  return { filas, otras, total: porBuque.size }
}

/**
 * Puertos de la zona que algunos dejan como destino al zarpar (no lo actualizaron). Son los
 * más usados como destino por los que llegan, en los datos de diciembre de 2026.
 */
const LOCALES = new Set(['AR SLO', 'AR ROS'])

export type Destino = { pais: string; puerto: string } | 'sin actualizar' | null

/**
 * El destino AIS lo tipea la tripulación. Se lee si es un código de puerto de las Naciones
 * Unidas (país de 2 letras y puerto de 3, con o sin separador: "BR RIG", "DZBJA", "AR_SLO").
 * Con origen y destino ("AR ROS>AE FJR"), vale lo que está después de la última ">".
 * Lo demás ("ZONA COMUN", "CALBUCO") devuelve null: no se adivina.
 */
export function leerDestino(texto: string): Destino {
  const ultimo = texto.toUpperCase().split('>').at(-1)!.trim()
  const m = /^([A-Z]{2})[ _.-]?([A-Z0-9]{3})$/.exec(ultimo)
  if (!m) return null
  if (LOCALES.has(`${m[1]} ${m[2]}`)) return 'sin actualizar'
  return { pais: m[1], puerto: m[2] }
}

export interface Destinos {
  paises: Conteo[]
  sinActualizar: number
  sinCodigo: Conteo[] // los textos tal cual, para mostrarlos
  total: number
}

/** A dónde van los buques de ultramar que zarparon (sin los que pasaron de largo). */
export function destinos(escalas: Escala[], valido: (pais: string) => boolean): Destinos {
  const zarparon = escalas.filter((e) => !e.fluvial && e.salidaConfirmada && e.tipo !== 'transito')
  const paises = new Map<string, number>()
  const sinCodigo = new Map<string, number>()
  let sinActualizar = 0
  for (const e of zarparon) {
    const d = leerDestino(e.destino)
    if (d === 'sin actualizar') sinActualizar++
    else if (d && valido(d.pais)) sumar(paises, d.pais)
    else sumar(sinCodigo, e.destino.trim() || 'sin destino')
  }
  return { paises: ordenar(paises), sinActualizar, sinCodigo: ordenar(sinCodigo), total: zarparon.length }
}
