import { describe, expect, it } from 'vitest'
import {
  banderas,
  destinos,
  diasDeDatos,
  duracion,
  enVentana,
  leerCsv,
  leerDestino,
  leerEscalas,
  mediana,
  mesesAPedir,
  porTerminal,
  resumen,
  ultimasZarpadas,
  type Escala,
} from './escalas'

const CABECERA =
  'mmsi,imo,nombre,bandera,tipo_ais,eslora,fluvial,llegada,llegada_vista,salida,salida_confirmada,tipo,terminales,espera_h,muelle_h,calado_llegada,calado_salida,destino'

describe('leerCsv y leerEscalas', () => {
  it('lee comillas, comas dentro de campos y líneas vacías', () => {
    expect(leerCsv('a,b\n"x, y","di ""hola"""\n\n1,\n')).toEqual([
      { a: 'x, y', b: 'di "hola"' },
      { a: '1', b: '' },
    ])
  })

  it('convierte una fila publicada', () => {
    const texto = `${CABECERA}\n212921000,9510319,PANAMAX CHRISTINA,CY,70,229,no,2026-12-14T00:59:23Z,no,2026-12-15T06:20:55Z,si,carga,terminal-6|otra,0.0,24.4,6.8,10.5,AR NEC\n`
    expect(leerEscalas(texto)).toEqual([
      {
        mmsi: '212921000',
        imo: '9510319',
        nombre: 'PANAMAX CHRISTINA',
        bandera: 'CY',
        tipoAis: '70',
        eslora: 229,
        fluvial: false,
        llegada: '2026-12-14T00:59:23Z',
        llegadaVista: false,
        salida: '2026-12-15T06:20:55Z',
        salidaConfirmada: true,
        tipo: 'carga',
        terminales: ['terminal-6', 'otra'],
        esperaH: 0,
        muelleH: 24.4,
        caladoLlegada: 6.8,
        caladoSalida: 10.5,
        destino: 'AR NEC',
      },
    ])
  })

  it('campos vacíos quedan en null', () => {
    const texto = `${CABECERA}\n1,,X,PY,79,,si,2026-12-14T00:59:23Z,si,,no,espera,,,,,,\n`
    const [e] = leerEscalas(texto)
    expect([e.eslora, e.salida, e.esperaH, e.caladoSalida, e.terminales, e.fluvial]).toEqual([
      null,
      null,
      null,
      null,
      [],
      true,
    ])
  })
})

const escala = (cambios: Partial<Escala> = {}): Escala => ({
  mmsi: '1',
  imo: '9000001',
  nombre: 'UNO',
  bandera: 'PA',
  tipoAis: '70',
  eslora: 200,
  fluvial: false,
  llegada: '2026-12-10T00:00:00Z',
  llegadaVista: true,
  salida: '2026-12-12T00:00:00Z',
  salidaConfirmada: true,
  tipo: 'carga',
  terminales: ['a'],
  esperaH: 10,
  muelleH: 20,
  caladoLlegada: 7,
  caladoSalida: 10,
  destino: '',
  ...cambios,
})

const AHORA = Date.parse('2026-12-16T12:00:00Z')

describe('ventana', () => {
  it('pide los meses que tocan los últimos 30 días', () => {
    const indice = { meses: ['2026-10', '2026-11', '2026-12'], datos_desde: '', actualizado: '' }
    expect(mesesAPedir(indice, AHORA)).toEqual(['2026-11', '2026-12'])
  })

  it('deja las que siguen y las que salieron en la ventana', () => {
    const lista = [
      escala({ mmsi: 'vieja', salida: '2026-11-01T00:00:00Z' }),
      escala({ mmsi: 'reciente', salida: '2026-12-01T00:00:00Z' }),
      escala({ mmsi: 'sigue', salida: null, salidaConfirmada: false }),
    ]
    expect(enVentana(lista, AHORA).map((e) => e.mmsi)).toEqual(['reciente', 'sigue'])
  })

  it('días de datos', () => {
    expect(diasDeDatos({ meses: [], datos_desde: '2026-12-14T00:59:23Z', actualizado: '' }, AHORA)).toBe(2)
  })
})

describe('cifras', () => {
  it('mediana', () => {
    expect(mediana([])).toBeNull()
    expect(mediana([5, 1, 3])).toBe(3)
    expect(mediana([4, 1, 3, 2])).toBe(2.5)
  })

  it('resumen separa los fluviales', () => {
    const r = resumen([
      escala(),
      escala({ terminales: ['b'], salidaConfirmada: false, salida: null }),
      escala({ tipo: 'espera', terminales: [] }),
      escala({ tipo: 'transito', terminales: [] }), // pasó de largo: no cuenta como zarpada
      escala({ fluvial: true }),
    ])
    expect(r).toEqual({ escalas: 4, cargaron: 2, zarparon: 2, terminales: 2, fluviales: 1 })
  })
})

describe('porTerminal', () => {
  const TERMINALES = [
    { id: 'a', nombre: 'A', localidad: 'Timbúes' },
    { id: 'b', nombre: 'B', localidad: 'Rosario' },
    { id: 'c', nombre: 'C', localidad: 'Arroyo Seco' },
  ]

  it('cuenta atraques y da cifras solo con 3 casos o más', () => {
    const filas = porTerminal(
      [
        escala({ esperaH: 0 }),
        escala({ esperaH: 10, muelleH: 30, caladoSalida: 10.5 }),
        escala({ esperaH: 50, muelleH: 10, caladoSalida: 9.5 }),
        escala({ terminales: ['b'] }),
        escala({ fluvial: true }), // no cuenta
      ],
      TERMINALES,
    )
    expect(filas.map((f) => f.id)).toEqual(['a', 'b']) // de norte a sur, sin las vacías
    const [a, b] = filas
    expect(a.atracaron).toBe(3)
    expect(a.espera).toEqual({ valor: 10, casos: 3 })
    expect(a.muelle).toEqual({ valor: 20, casos: 3 })
    expect(a.caladoSalida).toEqual({ valor: 10, casos: 3 })
    expect(b.espera).toEqual({ valor: null, casos: 1 })
  })

  it('sin la llegada no hay espera ni horas en muelle; con dos terminales, no se reparte', () => {
    const [a, b] = porTerminal(
      [
        escala({ llegadaVista: false }),
        escala({ terminales: ['a', 'b'] }),
        escala({ salida: null, salidaConfirmada: false }),
      ],
      TERMINALES,
    )
    expect(a.atracaron).toBe(3)
    expect(a.espera.casos).toBe(2) // la de dos terminales cuenta para la primera; la que sigue también
    expect(a.muelle.casos).toBe(0)
    expect(a.caladoSalida.casos).toBe(1) // la de dos terminales salió desde b
    expect(b.caladoSalida.casos).toBe(1)
    expect(b.espera.casos).toBe(0)
  })
})

it('últimas zarpadas: solo ultramar que atracó, la más reciente primero', () => {
  const lista = ultimasZarpadas([
    escala({ mmsi: '1', salida: '2026-12-12T00:00:00Z' }),
    escala({ mmsi: '2', salida: '2026-12-13T00:00:00Z' }),
    escala({ mmsi: '3', salidaConfirmada: false }),
    escala({ mmsi: '4', fluvial: true }),
    escala({ mmsi: '5', tipo: 'transito' }),
  ])
  expect(lista.map((e) => e.mmsi)).toEqual(['2', '1'])
})

it('duración en horas o días', () => {
  expect([duracion(0.4), duracion(13.6), duracion(47), duracion(84)]).toEqual([
    'menos de 1 h',
    '14 h',
    '47 h',
    '3,5 días',
  ])
})

describe('banderas', () => {
  it('cuenta cada buque una vez y suma el resto en otras', () => {
    const lista = [
      escala({ mmsi: '1', bandera: 'MH' }),
      escala({ mmsi: '1', bandera: 'MH' }), // otra escala del mismo buque
      escala({ mmsi: '2', bandera: 'MH' }),
      escala({ mmsi: '3', bandera: 'PA' }),
      escala({ mmsi: '4', bandera: 'LR' }),
      escala({ mmsi: '5', bandera: 'SG' }),
      escala({ mmsi: '6', bandera: 'AR', fluvial: true }),
    ]
    expect(banderas(lista, 2)).toEqual({
      filas: [
        { clave: 'MH', cantidad: 2 },
        { clave: 'LR', cantidad: 1 },
      ],
      otras: 2,
      total: 5,
    })
  })

  it('no arma "otras" con una sola bandera: la muestra', () => {
    const lista = ['MH', 'PA', 'LR'].map((b, i) => escala({ mmsi: String(i), bandera: b }))
    expect(banderas(lista, 2).filas).toHaveLength(3)
    expect(banderas(lista, 2).otras).toBe(0)
  })
})

describe('destinos', () => {
  it('lee códigos de puerto con o sin separador y con origen', () => {
    expect(leerDestino('BR RIG')).toEqual({ pais: 'BR', puerto: 'RIG' })
    expect(leerDestino('DZBJA')).toEqual({ pais: 'DZ', puerto: 'BJA' })
    expect(leerDestino('AR ROS>AE FJR')).toEqual({ pais: 'AE', puerto: 'FJR' })
    expect(leerDestino('ar nec')).toEqual({ pais: 'AR', puerto: 'NEC' })
    expect(leerDestino('AR_SLO')).toBe('sin actualizar')
  })

  it('no adivina textos libres', () => {
    for (const t of ['ZONA COMUN', 'ZONE ALFA', 'CALBUCO', 'SAN LORENZO', 'ISKENDERUN TURKEY', ''])
      expect(leerDestino(t)).toBeNull()
  })

  it('cuenta por país solo las zarpadas de ultramar', () => {
    const valido = (p: string) => p !== 'ZZ'
    const d = destinos(
      [
        escala({ destino: 'BRRIG' }),
        escala({ destino: 'BR PNG' }),
        escala({ destino: 'DZBJA' }),
        escala({ destino: 'AR SLO' }),
        escala({ destino: 'ZONA COMUN' }),
        escala({ destino: 'ZONA COMUN' }),
        escala({ destino: 'ZZ ABC' }), // código de país que no existe
        escala({ destino: '' }),
        escala({ destino: 'CNSHA', salidaConfirmada: false }),
        escala({ destino: 'CNSHA', tipo: 'transito' }),
        escala({ destino: 'CNSHA', fluvial: true }),
      ],
      valido,
    )
    expect(d.paises).toEqual([
      { clave: 'BR', cantidad: 2 },
      { clave: 'DZ', cantidad: 1 },
    ])
    expect(d.sinActualizar).toBe(1)
    expect(d.sinCodigo).toEqual([
      { clave: 'ZONA COMUN', cantidad: 2 },
      { clave: 'sin destino', cantidad: 1 },
      { clave: 'ZZ ABC', cantidad: 1 },
    ])
    expect(d.total).toBe(8)
  })
})
