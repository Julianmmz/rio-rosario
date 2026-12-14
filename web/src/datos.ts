/**
 * Carga de datos. La web lee los archivos que el recolector commitea en el repo, servidos por
 * raw.githubusercontent.com (que permite CORS). En desarrollo, Vite sirve ../data en /data/.
 */
import { leerSerie, type Medicion, type Pronostico } from './rio'

const RAW_BASE = 'https://raw.githubusercontent.com/Julianmmz/rio-rosario/main/data/'

export const DATA_BASE: string = import.meta.env.VITE_DATA_BASE ?? (import.meta.env.DEV ? '/data/' : RAW_BASE)

async function bajar(ruta: string): Promise<Response> {
  // El parámetro cambia cada hora: evita copias viejas sin pedir el archivo a cada rato.
  const res = await fetch(`${DATA_BASE}${ruta}?t=${Math.floor(Date.now() / 3_600_000)}`)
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
