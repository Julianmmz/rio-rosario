import { describe, expect, it } from 'vitest'
import { dominioY, pasoDeMeses, tramos } from './grafico'
import type { PuntoGrafico } from './rio'

const punto = (altura: number | null, p10 = NaN, p90 = NaN): PuntoGrafico => ({
  fecha: '2026-12-13',
  altura,
  habitual: { p10, p50: (p10 + p90) / 2, p90, n: 0 },
  pronostico: null,
})

describe('dominioY', () => {
  it('incluye datos, banda y niveles de referencia, en medios metros', () => {
    expect(dominioY([punto(4.87, 2.1, 4.2)])).toEqual([1.5, 5])
    expect(dominioY([punto(5.3)])).toEqual([1.5, 5.5])
  })
})

describe('tramos', () => {
  it('corta la línea donde falta la medición', () => {
    expect(tramos([punto(1), punto(2), punto(null), punto(3), punto(null)])).toEqual([[0, 1], [3]])
    expect(tramos([])).toEqual([])
  })
})

describe('pasoDeMeses', () => {
  it('pone todas las etiquetas si entran y espacia si no', () => {
    expect(pasoDeMeses(900, 12)).toBe(1) // 75 px por mes
    expect(pasoDeMeses(400, 12)).toBe(2) // 33 px por mes
    expect(pasoDeMeses(240, 12)).toBe(3) // 20 px por mes
    expect(pasoDeMeses(10, 12)).toBe(12)
  })
})
