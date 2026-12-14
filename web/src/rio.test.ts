import { describe, expect, it } from 'vitest'
import {
  agruparPorDia,
  describirRango,
  duracion,
  episodios,
  fechaConAnio,
  mesAnio,
  rangoMetros,
  diaDelCalendario,
  habitual,
  leerSerie,
  metros,
  percentil,
  pronosticoVigente,
  puntosDelGrafico,
  rangoHistorico,
  ranking,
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

const serieDe = (pares: [string, number][]) => pares.map(([fecha, altura]) => ({ fecha, altura }))

describe('episodios', () => {
  it('junta días seguidos en alerta y se queda con el pico', () => {
    const serie = serieDe([
      ['2000-01-01', 4.9],
      ['2000-01-02', 5.0],
      ['2000-01-03', 5.4],
      ['2000-01-04', 5.1],
      ['2000-01-05', 4.8],
    ])
    expect(episodios(serie, 'crecida')).toEqual([
      { desde: '2000-01-02', hasta: '2000-01-04', pico: '2000-01-03', altura: 5.4, dias: 3, enCurso: false },
    ])
  })

  it('une cortes de hasta 30 días y separa los más largos', () => {
    const serie = serieDe([
      ['2000-01-01', 1.0],
      ['2000-01-20', 1.5], // corte de 19 días por encima: mismo episodio
      ['2000-01-31', 0.5],
      ['2000-02-15', 3.0],
      ['2000-03-15', 1.2], // 44 días después del último bajo: otro episodio
    ])
    const lista = episodios(serie, 'bajante')
    expect(lista.map((e) => [e.desde, e.hasta, e.pico, e.dias])).toEqual([
      ['2000-01-01', '2000-01-31', '2000-01-31', 31],
      ['2000-03-15', '2000-03-15', '2000-03-15', 1],
    ])
    expect(lista[1].enCurso).toBe(true)
  })

  it('aguas bajas es estricto (1,64 no cuenta) y alerta incluye los 5 m', () => {
    const serie = serieDe([
      ['2000-01-01', 1.64],
      ['2001-01-01', 5],
    ])
    expect(episodios(serie, 'bajante')).toEqual([])
    expect(episodios(serie, 'crecida')).toHaveLength(1)
  })
})

describe('ranking', () => {
  const ep = (pico: string, altura: number, enCurso = false) => ({
    desde: pico,
    hasta: pico,
    pico,
    altura,
    dias: 1,
    enCurso,
  })
  const lista = [
    ep('1905-06-21', 6.24),
    ep('1966-04-01', 6.06),
    ep('1998-05-14', 6.43),
    ep('2026-12-13', 5.1, true),
  ]

  it('ordena las crecidas de mayor a menor y avisa del episodio en curso fuera del ranking', () => {
    const r = ranking(lista, 'crecida', 2)
    expect(r.primeros.map((p) => [p.puesto, p.episodio.pico])).toEqual([
      [1, '1998-05-14'],
      [2, '1905-06-21'],
    ])
    expect(r.enCurso?.puesto).toBe(4)
    expect(r.total).toBe(4)
    expect(r.ultimo?.pico).toBe('2026-12-13')
  })

  it('no repite el episodio en curso si ya está entre los primeros', () => {
    expect(ranking(lista, 'crecida', 10).enCurso).toBeNull()
  })

  it('ordena las bajantes de menor a mayor y desempata por la más antigua', () => {
    const r = ranking([ep('1969-09-24', -0.82), ep('1924-11-02', -0.82), ep('1944-09-10', -1.39)], 'bajante')
    expect(r.primeros.map((p) => p.episodio.pico)).toEqual(['1944-09-10', '1924-11-02', '1969-09-24'])
  })

  it('con la lista vacía no hay último', () => {
    expect(ranking([], 'bajante')).toEqual({ primeros: [], enCurso: null, total: 0, ultimo: null })
  })
})

describe('formato de episodios', () => {
  it('duración en días o meses', () => {
    expect(duracion(1)).toBe('1 día')
    expect(duracion(59)).toBe('59 días')
    expect(duracion(298)).toBe('10 meses')
  })

  it('fecha con año', () => {
    expect(fechaConAnio('1998-05-14')).toBe('14 may 1998')
    expect(mesAnio('1944-09-10')).toBe('sept 1944')
    expect(rangoMetros(0.43, 4.09)).toBe('0,43 a 4,09 m')
    expect(metros(-1.39)).toBe('−1,39 m')
  })
})
