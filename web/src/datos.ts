/**
 * Carga de datos. La web lee los archivos que el recolector commitea en el repo, servidos por
 * raw.githubusercontent.com (que permite CORS). En desarrollo, Vite sirve ../data en /data/.
 */
import { leerEscalas, type Escala, type Indice } from './escalas'
import type { Ahora } from './puerto'
import { leerSerie, type Medicion, type Pronostico } from './rio'

const RAW_BASE = 'https://raw.githubusercontent.com/Julianmmz/rio-rosario/main/data/'

export const DATA_BASE: string = import.meta.env.VITE_DATA_BASE ?? (import.meta.env.DEV ? '/data/' : RAW_BASE)

async function bajar(ruta: string, cadaMs = 3_600_000): Promise<Response> {
  // El parámetro cambia cada hora (o cada `cadaMs`): evita copias viejas sin pedir el
  // archivo a cada rato.
  const res = await fetch(`${DATA_BASE}${ruta}?t=${Math.floor(Date.now() / cadaMs)}`)
  if (!res.ok) throw new Error(`${ruta}: HTTP ${res.status}`)
  return res
}

export async function cargarAlturaDiaria(): Promise<Medicion[]> {
  return leerSerie(await (await bajar('rio/rosario_diaria.csv')).text())
}

/** El pronóstico es opcional: si falla, la página se muestra igual sin él. */
export async function cargarPronostico(): Promise<Pronostico | null> {
  try {
    return (await (await bajar('rio/pronostico.json')).json()) as Pronostico
  } catch {
    return null
  }
}

/** Muelles de las terminales (OpenStreetMap). Cambian muy poco: se piden con la marca de la hora. */
export async function cargarTerminales(): Promise<{ type: 'FeatureCollection'; features: unknown[] }> {
  return (await (await bajar('terminales.geojson')).json()) as {
    type: 'FeatureCollection'
    features: unknown[]
  }
}

/** Índice de las escalas publicadas: qué meses hay y desde cuándo hay datos (cambia cada 10 min). */
export async function cargarIndiceEscalas(): Promise<Indice> {
  return (await (await bajar('escalas/indice.json', 300_000)).json()) as Indice
}

/** Escalas de un mes ("AAAA-MM"). */
export async function cargarEscalas(mes: string): Promise<Escala[]> {
  return leerEscalas(await (await bajar(`escalas/${mes}.csv`, 300_000)).text())
}

/** Estado actual del puerto: cambia cada 10 min, así que se pide con otra marca cada 5. */
export async function cargarAhora(): Promise<Ahora> {
  return (await (await bajar('ahora.json', 300_000)).json()) as Ahora
}
