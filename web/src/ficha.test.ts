import { describe, expect, it } from 'vitest'
import {
  archivoCommons,
  cortarRecorrido,
  datosDelRegistro,
  encuadre,
  enlaces,
  etaTexto,
  fotoDe,
  resumenRecorrido,
  textoPlano,
  tipoEnCastellano,
  urlInfoCommons,
  urlMiniatura,
  urlPaginaCommons,
  urlRecorrido,
  type Recorrido,
} from './ficha'
import { ZONA } from './puerto'

const T = Date.parse('2026-12-15T12:00:00Z')

describe('registro', () => {
  it('tipo en castellano', () => {
    expect(tipoEnCastellano('bulk carrier')).toBe('granelero')
    expect(tipoEnCastellano('Bulk carrier')).toBe('granelero')
    expect(tipoEnCastellano('dredger')).toBe('dredger')
  })

  it('filas solo con lo que hay', () => {
    expect(
      datosDelRegistro({
        ship_type: 'bulk carrier',
        year_built: 2014,
        builder: 'Hudong-Zhonghua',
        deadweight: 76000,
      }),
    ).toEqual([
      ['Tipo', 'granelero'],
      ['Construido', '2014'],
      ['Astillero', 'Hudong-Zhonghua'],
      ['Porte', '76.000 t'],
    ])
    expect(datosDelRegistro(undefined)).toEqual([])
  })
})

describe('ETA', () => {
  it('pasa de UTC a hora argentina', () => {
    expect(etaTexto('12-31 07:00', T)).toBe('31 dic, 04:00')
  })

  it('elige el año más cercano (una ETA de enero en diciembre es del año que viene)', () => {
    expect(etaTexto('01-02 01:00', T)).toBe('1 ene, 22:00')
  })

  it('ignora el "sin dato" de AIS y lo que no entiende', () => {
    expect(etaTexto('00-00 24:60', T)).toBe('')
    expect(etaTexto('', T)).toBe('')
    expect(etaTexto(undefined, T)).toBe('')
  })
})

describe('recorrido', () => {
  // Llega desde el sur, entra a la zona (lat > -33.35) y se queda.
  const r: Recorrido = {
    geometry: {
      type: 'LineString',
      coordinates: [
        [20, -35], // Sudáfrica
        [19, -35],
        [-58, -34.6], // Río de la Plata, después de un hueco
        [-60.3, -33.3], // ya en la zona
        [-60.7, -32.8],
      ],
    },
    properties: {
      times: [
        '2026-11-20T00:00:00Z',
        '2026-11-21T00:00:00Z',
        '2026-12-09T00:00:00Z',
        '2026-12-10T08:00:00Z',
        '2026-12-10T16:00:00Z',
      ],
      breaks: [2],
      from: '2026-10-16T12:00:00Z',
    },
  }

  it('URL de los últimos 60 días', () => {
    expect(urlRecorrido('229623000', T)).toBe(
      'https://ais.openwaters.io/v1/vessels/229623000/track?from=2026-10-16T12:00:00Z',
    )
  })

  it('corta en los huecos', () => {
    const { tramos, saltos } = cortarRecorrido(r)
    expect(tramos).toHaveLength(2)
    expect(saltos).toEqual([
      [
        [19, -35],
        [-58, -34.6],
      ],
    ])
  })

  it('resumen: llegada a la zona y kilómetros sin contar el hueco', () => {
    const s = resumenRecorrido(r, ZONA)!
    expect(s.enLaZona).toBe(true)
    expect(s.llegada).toBe('2026-12-10T08:00:00Z')
    expect(s.salida).toBeNull()
    expect(s.km).toBeGreaterThan(90 + 200) // 1° de longitud ≈ 91 km + Río de la Plata a Rosario
    expect(s.km).toBeLessThan(800) // el salto del Atlántico no cuenta
  })

  it('resumen: si ya se fue, la salida es el último punto en la zona', () => {
    const fuera: Recorrido = {
      geometry: {
        type: 'LineString',
        coordinates: [
          [-60.7, -32.8],
          [-60.5, -33.1],
          [-58, -34.6],
        ],
      },
      properties: { times: ['a', 'b', 'c'] },
    }
    expect(resumenRecorrido(fuera, ZONA)).toMatchObject({ enLaZona: false, llegada: null, salida: 'b' })
  })

  it('sin recorrido no hay resumen ni encuadre', () => {
    const vacio: Recorrido = { geometry: null, properties: {} }
    expect(resumenRecorrido(vacio, ZONA)).toBeNull()
    expect(encuadre(vacio)).toBeNull()
    expect(cortarRecorrido(vacio)).toEqual({ tramos: [], saltos: [] })
  })

  it('encuadre de todo el recorrido', () => {
    expect(encuadre(r)).toEqual([
      [-60.7, -35],
      [20, -32.8],
    ])
  })
})

describe('foto de Commons', () => {
  const pagina =
    'https://commons.wikimedia.org/wiki/File:Lila_Shanghai_%28ship%2C_2011%29_IMO_9541318%2C_Mississippihaven_pic1.JPG'
  const archivo = 'File:Lila Shanghai (ship, 2011) IMO 9541318, Mississippihaven pic1.JPG'

  it('archivo desde la URL de la página', () => {
    expect(archivoCommons(pagina)).toBe(archivo)
    expect(archivoCommons('https://ejemplo.com/wiki/File:x.jpg')).toBeNull()
    expect(archivoCommons(undefined)).toBeNull()
  })

  it('URLs de miniatura, página e info', () => {
    expect(urlMiniatura(archivo)).toBe(
      'https://commons.wikimedia.org/wiki/Special:FilePath/Lila_Shanghai_(ship%2C_2011)_IMO_9541318%2C_Mississippihaven_pic1.JPG?width=480',
    )
    expect(urlPaginaCommons(archivo)).toBe(
      'https://commons.wikimedia.org/wiki/File:Lila_Shanghai_(ship%2C_2011)_IMO_9541318%2C_Mississippihaven_pic1.JPG',
    )
    expect(urlInfoCommons(archivo)).toContain('origin=*')
  })

  it('crédito desde la respuesta de la API (el autor viene en HTML)', () => {
    const respuesta = {
      query: {
        pages: [
          {
            imageinfo: [
              {
                thumburl: 'https://upload.wikimedia.org/x/480px-a.jpg',
                extmetadata: {
                  Artist: { value: '<a href="//commons.wikimedia.org/wiki/User:Ana">Ana &amp; Juan</a>' },
                  LicenseShortName: { value: 'CC BY-SA 4.0' },
                  LicenseUrl: { value: 'https://creativecommons.org/licenses/by-sa/4.0' },
                },
              },
            ],
          },
        ],
      },
    }
    expect(fotoDe(archivo, respuesta)).toEqual({
      miniatura: 'https://upload.wikimedia.org/x/480px-a.jpg',
      pagina: urlPaginaCommons(archivo),
      autor: 'Ana & Juan',
      licencia: 'CC BY-SA 4.0',
      licenciaUrl: 'https://creativecommons.org/licenses/by-sa/4.0',
    })
  })

  it('sin respuesta: miniatura por FilePath y sin autor', () => {
    const f = fotoDe(archivo, null)
    expect(f.miniatura).toBe(urlMiniatura(archivo))
    expect(f.autor).toBe('')
  })

  it('no acepta URLs raras en la respuesta', () => {
    const r = {
      query: {
        pages: [
          {
            imageinfo: [
              { thumburl: 'javascript:alert(1)', extmetadata: { LicenseUrl: { value: 'javascript:x' } } },
            ],
          },
        ],
      },
    }
    expect(fotoDe(archivo, r).miniatura).toBe(urlMiniatura(archivo))
    expect(fotoDe(archivo, r).licenciaUrl).toBe('')
  })

  it('texto plano', () => {
    expect(textoPlano('<span>Foto:  <b>X</b></span>&nbsp;&quot;Y&quot;')).toBe('Foto: X "Y"')
  })
})

describe('enlaces', () => {
  it('Open Waters y MarineTraffic por MMSI, VesselFinder si hay IMO', () => {
    expect(enlaces('229623000', 9664952).map((e) => e.url)).toEqual([
      'https://openwaters.io/ais/vessels/229623000',
      'https://www.marinetraffic.com/en/ais/details/ships/mmsi:229623000',
      'https://www.vesselfinder.com/vessels/details/9664952',
    ])
    expect(enlaces('1', undefined)).toHaveLength(2)
  })
})
