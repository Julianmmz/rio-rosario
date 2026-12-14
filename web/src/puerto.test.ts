import { describe, expect, it } from 'vitest'
import {
  atracados,
  datosViejos,
  desdeCuando,
  detalleBuque,
  fechaHora,
  hace,
  pais,
  plural,
  porEspera,
  type Ahora,
  type Buque,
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
