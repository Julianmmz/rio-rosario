import { describe, expect, it } from 'vitest'
import {
  atracados,
  cartelBuque,
  categoriaAIS,
  datosViejos,
  desdeCuando,
  detalleBuque,
  etiquetasTerminales,
  fechaHora,
  hace,
  pais,
  plural,
  porEspera,
  separarFluviales,
  type Ahora,
  type Buque,
  type TerminalGeo,
} from './puerto'

const buque = (cambios: Partial<Buque> = {}): Buque => ({
  mmsi: '1',
  nombre: 'QUEEN LILA',
  bandera: 'PA',
  tipo: 'carga',
  eslora: 229,
  calado: 6.4,
  destino: 'AR SLO',
  desde: '2026-12-14T10:00:00Z',
  desde_antes: false,
  ...cambios,
})

const AHORA: Ahora = {
  actualizado: '2026-12-14T12:00:00Z',
  ventana_desde: '2026-12-14T00:59:23Z',
  terminales: [
    { id: 'a', nombre: 'A', localidad: 'X', buques: [buque(), buque({ mmsi: '2' })] },
    { id: 'b', nombre: 'B', localidad: 'Y', buques: [buque({ mmsi: '3' })] },
  ],
  fondeados: [],
  navegando: 4,
  rio: null,
}
const T = Date.parse('2026-12-14T12:00:00Z')

describe('resumen', () => {
  it('cuenta los atracados de todas las terminales', () => {
    expect(atracados(AHORA)).toBe(3)
  })

  it('avisa si los datos tienen más de una hora', () => {
    expect(datosViejos(AHORA, T + 59 * 60_000)).toBe(false)
    expect(datosViejos(AHORA, T + 61 * 60_000)).toBe(true)
  })

  it('plural', () => {
    expect(plural(1, 'buque', 'buques')).toBe('1 buque')
    expect(plural(0, 'buque', 'buques')).toBe('0 buques')
  })
})

describe('tiempos', () => {
  it('hace cuánto', () => {
    expect(hace('2026-12-14T12:00:20Z', T)).toBe('recién')
    expect(hace('2026-12-14T11:35:00Z', T)).toBe('hace 25 min')
    expect(hace('2026-12-14T07:00:00Z', T)).toBe('hace 5 h')
    expect(hace('2026-12-11T12:00:00Z', T)).toBe('hace 3 días')
  })

  it('fecha y hora en hora argentina', () => {
    expect(fechaHora('2026-12-14T02:09:00Z')).toBe('13 dic, 23:09')
  })

  it('desde cuándo, o desde antes de que empiecen los datos', () => {
    expect(desdeCuando(buque(), AHORA, T)).toBe('desde hace 2 h')
    expect(desdeCuando(buque({ desde_antes: true }), AHORA, T)).toBe('desde antes del 13 dic')
  })
})

describe('buques', () => {
  it('país de la bandera', () => {
    expect(pais('PA')).toBe('Panamá')
    expect(pais('')).toBe('')
    expect(pais('xx')).toBe('')
  })

  it('detalle sin los datos que faltan', () => {
    expect(detalleBuque(buque())).toBe('Panamá · carga · 229 m · calado 6,4 m')
    expect(detalleBuque(buque({ bandera: '', tipo: 'sin dato', eslora: null, calado: null }))).toBe('')
  })

  it('fondeados: primero los que ya estaban, después por antigüedad', () => {
    const lista = [
      buque({ mmsi: 'nuevo', desde: '2026-12-14T11:00:00Z' }),
      buque({ mmsi: 'viejo', desde: '2026-12-14T03:00:00Z' }),
      buque({ mmsi: 'antes', desde: '2026-12-14T00:59:23Z', desde_antes: true }),
    ]
    expect(porEspera(lista).map((b) => b.mmsi)).toEqual(['antes', 'viejo', 'nuevo'])
  })
})

describe('mapa', () => {
  const terminal = (id: string, nombre: string): TerminalGeo => ({
    id,
    properties: { nombre, localidad: 'X', centro: [-60.7, -32.7] },
  })

  it('etiquetas solo para las terminales ocupadas, con la cantidad', () => {
    const fc = etiquetasTerminales(
      [terminal('a', 'Renova'), terminal('c', 'Vacía'), terminal('b', 'Bunge')],
      AHORA,
    )
    expect(fc.features.map((f) => [f.id, f.properties.texto])).toEqual([
      ['a', 'Renova · 2'],
      ['b', 'Bunge · 1'],
    ])
    expect(etiquetasTerminales([terminal('a', 'Renova')], null).features).toEqual([])
  })

  it('categoría por tipo AIS', () => {
    expect(categoriaAIS(70)).toBe('carga')
    expect(categoriaAIS(84)).toBe('tanquero')
    expect(categoriaAIS(52)).toBe('remolcador / empujador')
    expect(categoriaAIS(undefined)).toBe('sin dato')
  })

  it('cartel de un buque navegando', () => {
    expect(
      cartelBuque({ name: 'ANDREAS PETRAKIS', type: 70, flag: 'MT', length: 225, sog: 13.9, age_s: 300 }),
    ).toEqual({
      titulo: 'ANDREAS PETRAKIS',
      lineas: ['Malta · carga · 225 m', 'Navegando a 13,9 nudos', 'Último reporte: hace 5 min'],
    })
  })

  it('cartel de un buque quieto y sin datos', () => {
    expect(cartelBuque({ mmsi: 123, sog: 0.1, nav_status: 1 })).toEqual({
      titulo: 'MMSI 123',
      lineas: ['Fondeado'],
    })
    expect(cartelBuque({ age_s: 3 * 3600 }).lineas).toEqual(['Quieto', 'Último reporte: hace 3 h'])
  })
})

describe('separarFluviales', () => {
  it('saca los fluviales de las terminales y los fondeados, y borra las terminales que quedan vacías', () => {
    const a: Ahora = {
      ...AHORA,
      terminales: [
        { id: 'a', nombre: 'A', localidad: 'X', buques: [buque(), buque({ mmsi: '2', fluvial: true })] },
        { id: 'b', nombre: 'B', localidad: 'Y', buques: [buque({ mmsi: '3', fluvial: true })] },
      ],
      fondeados: [
        buque({ mmsi: '4', fluvial: true, desde: '2026-12-14T08:00:00Z' }),
        buque({ mmsi: '5', fluvial: false }),
      ],
    }
    const { ultramar, fluviales } = separarFluviales(a)
    expect(ultramar.terminales.map((t) => [t.id, t.buques.map((b) => b.mmsi)])).toEqual([['a', ['1']]])
    expect(ultramar.fondeados.map((b) => b.mmsi)).toEqual(['5'])
    expect(fluviales.map((f) => [f.buque.mmsi, f.terminal])).toEqual([
      ['4', null],
      ['2', 'A'],
      ['3', 'B'],
    ])
    expect(a.terminales[0].buques).toHaveLength(2) // no toca el original
  })

  it('los datos viejos sin la marca cuentan como ultramar', () => {
    const { ultramar, fluviales } = separarFluviales(AHORA)
    expect(atracados(ultramar)).toBe(3)
    expect(fluviales).toEqual([])
  })
})
