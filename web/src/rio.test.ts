import { describe, expect, it } from 'vitest'
import {
  agruparPorDia,
  describirRango,
  diaDelCalendario,
  habitual,
  leerSerie,
  metros,
  percentil,
  pronosticoVigente,
  puntosDelGrafico,
  rangoHistorico,
  ultimosDias,
  ventana,
} from './rio'

describe('leerSerie', () => {
  it('lee el CSV y descarta líneas vacías o rotas', () => {
    const texto = 'fecha,altura_m\n2026-12-12,4.86\n2026-12-13,4.87\n\nmal,\n'
    expect(leerSerie(texto)).toEqual([
      { fecha: '2026-12-12', altura: 4.86 },
      { fecha: '2026-12-13', altura: 4.87 },
    ])
  })
})

describe('diaDelCalendario', () => {
  it('ubica el 29/2 y deja el 1/3 fijo en años bisiestos y comunes', () => {
    expect(diaDelCalendario('1900-01-01')).toBe(0)
    expect(diaDelCalendario('2024-02-29')).toBe(59)
    expect(diaDelCalendario('2023-03-01')).toBe(60)
    expect(diaDelCalendario('2024-03-01')).toBe(60)
    expect(diaDelCalendario('2026-12-31')).toBe(365)
  })
})

describe('percentil', () => {
  it('interpola como numpy', () => {
    expect(percentil([1, 2, 3, 4], 0.5)).toBe(2.5)
    expect(percentil([1, 2, 3, 4, 5], 0.1)).toBeCloseTo(1.4)
    expect(percentil([7], 0.9)).toBe(7)
    expect(percentil([], 0.5)).toBeNaN()
  })
})

describe('lo habitual para una fecha', () => {
  // Diez años de un 13 de diciembre con alturas 1…10, y un valor del año actual que no cuenta.
  const serie = [
    ...Array.from({ length: 10 }, (_, i) => ({ fecha: `${1990 + i}-12-13`, altura: i + 1 })),
    { fecha: '2026-12-13', altura: 99 },
  ]
  const porDia = agruparPorDia(serie, 2026)

  it('excluye el año actual', () => {
    expect(porDia[diaDelCalendario('2026-12-13')]).toHaveLength(10)
  })

  it('calcula percentiles con la ventana de días vecinos', () => {
    const h = habitual(porDia, '2026-12-13')
    expect(h).toMatchObject({ p50: 5.5, n: 10 })
    expect(h.p10).toBeCloseTo(1.9)
    expect(h.p90).toBeCloseTo(9.1)
    // A 7 días todavía entra en la ventana; a 8, no.
    expect(habitual(porDia, '2026-12-20').n).toBe(10)
    expect(habitual(porDia, '2026-12-21').n).toBe(0)
  })

  it('la ventana da la vuelta al año', () => {
    const fin = agruparPorDia([{ fecha: '2000-12-30', altura: 3 }], 2026)
    expect(ventana(fin, diaDelCalendario('2001-01-02'))).toEqual([3])
  })

  it('ubica la altura de hoy entre los registros', () => {
    expect(rangoHistorico(porDia, '2026-12-13', 8.5)).toBe(0.8)
    expect(rangoHistorico(porDia, '2026-12-13', 5)).toBe(0.45) // empate cuenta la mitad
    expect(rangoHistorico(porDia, '2026-07-01', 5)).toBeNaN()
  })
})

describe('describirRango', () => {
  it.each([
    [0.95, 'Muy alta para la fecha: supera al 95 %'],
    [0.85, 'Alta para la fecha: supera al 85 %'],
    [0.5, 'Normal para la fecha'],
    [0.2, 'Baja para la fecha: solo el 80 %'],
    [0.03, 'Muy baja para la fecha: solo el 97 %'],
  ])('%s', (p, texto) => {
    expect(describirRango(p)).toContain(texto)
  })
})

describe('ultimosDias y pronóstico', () => {
  const serie = leerSerie('fecha,altura_m\n2026-12-10,4.9\n2026-12-11,4.88\n2026-12-12,4.86\n2026-12-13,4.87')

  it('toma los últimos días hasta el último dato', () => {
    expect(ultimosDias(serie, 2).map((m) => m.fecha)).toEqual(['2026-12-12', '2026-12-13'])
    expect(ultimosDias([], 5)).toEqual([])
  })

  it('solo muestra el pronóstico posterior al último dato', () => {
    const prono = {
      emitido: '2026-12-11T00:00:00',
      fechas: [
        { fecha: '2026-12-11', valores: [4.86, 4.86, 4.86] },
        { fecha: '2026-12-15', valores: [4.9, 4.5, 4.78] },
        { fecha: '2026-12-22', valores: [] },
      ],
    }
    expect(pronosticoVigente(prono, '2026-12-13')).toEqual([
      { fecha: '2026-12-15', min: 4.5, central: 4.78, max: 4.9 },
    ])
  })
})

it('formatea metros en castellano', () => {
  expect(metros(4.87).replace(/\s/g, ' ')).toBe('4,87 m')
})

describe('puntosDelGrafico', () => {
  const serie = leerSerie('fecha,altura_m\n2026-12-10,4.9\n2026-12-12,4.86\n2026-12-13,4.87')
  const porDia = agruparPorDia([{ fecha: '2000-12-12', altura: 3 }], 2026)
  const prono = { emitido: '2026-12-11T00:00:00', fechas: [{ fecha: '2026-12-15', valores: [4.5, 4.9] }] }

  it('un punto por día, con huecos y pronóstico al final', () => {
    const puntos = puntosDelGrafico(serie, porDia, prono, 4)
    expect(puntos.map((p) => p.fecha)).toEqual([
      '2026-12-10',
      '2026-12-11',
      '2026-12-12',
      '2026-12-13',
      '2026-12-14',
      '2026-12-15',
    ])
    expect(puntos.map((p) => p.altura)).toEqual([4.9, null, 4.86, 4.87, null, null])
    expect(puntos[5].pronostico).toEqual({ min: 4.5, central: 4.7, max: 4.9 })
    expect(puntos[2].habitual.p50).toBe(3)
  })

  it('sin pronóstico termina en el último dato', () => {
    expect(puntosDelGrafico(serie, porDia, null, 2).map((p) => p.fecha)).toEqual(['2026-12-12', '2026-12-13'])
    expect(puntosDelGrafico([], porDia, null)).toEqual([])
  })
})
