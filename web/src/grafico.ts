/**
 * Gráfico del río en SVG, sin librerías (como el de Mi Bici).
 *
 * - Línea de 2 px: altura medida.
 * - Banda (lavado al 12 %): rango habitual para cada fecha, percentiles 10–90 desde 1900;
 *   línea fina: la mediana.
 * - Líneas de referencia punteadas, en gris (nunca del color de la serie): alerta y aguas bajas.
 * - Pronóstico del INA: punto hueco con su rango.
 * - Hover y teclado: una línea vertical sigue al puntero y el tooltip muestra todo ese día.
 */
import { NIVEL_AGUAS_BAJAS, NIVEL_ALERTA, fechaLarga, metros, type PuntoGrafico } from './rio'

const SVG = 'http://www.w3.org/2000/svg'
const PAD = { left: 44, right: 14, top: 14, bottom: 26 }
const ANCHO_MES = 44 // píxeles mínimos entre etiquetas del eje X

function el<K extends keyof SVGElementTagNameMap>(
  name: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG, name)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  return node
}

/** Rango del eje Y: datos, banda y niveles de referencia, redondeado a medio metro. */
export function dominioY(puntos: PuntoGrafico[]): [number, number] {
  const valores = [NIVEL_AGUAS_BAJAS, NIVEL_ALERTA]
  for (const p of puntos) {
    if (p.altura !== null) valores.push(p.altura)
    if (Number.isFinite(p.habitual.p10)) valores.push(p.habitual.p10, p.habitual.p90)
    if (p.pronostico) valores.push(p.pronostico.min, p.pronostico.max)
  }
  return [Math.floor(Math.min(...valores) * 2) / 2, Math.ceil(Math.max(...valores) * 2) / 2]
}

/**
 * Cada cuántos meses poner etiqueta para que no se pisen: 1 si entran todas, si no 2, 3, 4 o 6
 * (divisores de 12, así enero siempre queda con etiqueta).
 */
export function pasoDeMeses(anchoGrafico: number, meses: number): number {
  const porMes = anchoGrafico / Math.max(meses, 1)
  return [1, 2, 3, 4, 6].find((paso) => porMes * paso >= ANCHO_MES) ?? 12
}

/** Tramos continuos de la línea (se corta donde falta la medición). */
export function tramos(puntos: PuntoGrafico[]): number[][] {
  const resultado: number[][] = []
  let actual: number[] = []
  puntos.forEach((p, i) => {
    if (p.altura === null) {
      if (actual.length) resultado.push(actual)
      actual = []
    } else actual.push(i)
  })
  if (actual.length) resultado.push(actual)
  return resultado
}

export function dibujarGrafico(contenedor: HTMLElement, puntos: PuntoGrafico[], alto: number): void {
  const ancho = Math.max(contenedor.clientWidth, 280)
  const [yMin, yMax] = dominioY(puntos)
  const plotW = ancho - PAD.left - PAD.right
  const plotH = alto - PAD.top - PAD.bottom
  const x = (i: number) => PAD.left + (puntos.length > 1 ? (i / (puntos.length - 1)) * plotW : plotW / 2)
  const y = (v: number) => PAD.top + plotH - ((v - yMin) / (yMax - yMin)) * plotH

  const ultimoMedido = puntos.findLastIndex((p) => p.altura !== null)
  const svg = el('svg', {
    viewBox: `0 0 ${ancho} ${alto}`,
    width: ancho,
    height: alto,
    role: 'img',
    'aria-label':
      ultimoMedido >= 0
        ? `Altura del río en el último año. Último dato: ${metros(puntos[ultimoMedido].altura!)} el ${fechaLarga(puntos[ultimoMedido].fecha)}.`
        : 'Altura del río en el último año.',
  })

  // Grilla y eje Y cada medio metro (o cada metro si el rango es grande).
  const pasoY = yMax - yMin > 4 ? 1 : 0.5
  for (let v = yMin; v <= yMax + 1e-9; v += pasoY) {
    svg.append(el('line', { x1: PAD.left, x2: PAD.left + plotW, y1: y(v), y2: y(v), class: 'grilla' }))
    const t = el('text', { x: PAD.left - 8, y: y(v) + 4, class: 'eje', 'text-anchor': 'end' })
    t.textContent = `${v.toLocaleString('es-AR')} m`
    svg.append(t)
  }

  // Eje X: el primer día de cada mes (o de cada 2, 3… meses si el gráfico es angosto).
  const paso = pasoDeMeses(plotW, puntos.length / 30.4)
  puntos.forEach((p, i) => {
    if (!p.fecha.endsWith('-01')) return
    if ((Number(p.fecha.slice(5, 7)) - 1) % paso !== 0) return
    svg.append(
      el('line', { x1: x(i), x2: x(i), y1: PAD.top + plotH, y2: PAD.top + plotH + 4, class: 'eje-marca' }),
    )
    const t = el('text', { x: x(i), y: alto - 6, class: 'eje', 'text-anchor': 'middle' })
    const [anio, mes] = p.fecha.split('-')
    t.textContent =
      mes === '01'
        ? anio
        : new Date(`${p.fecha}T12:00:00Z`).toLocaleDateString('es-AR', { month: 'short', timeZone: 'UTC' })
    svg.append(t)
  })

  // Banda de lo habitual y su mediana.
  const conBanda = puntos.map((p, i) => [p, i] as const).filter(([p]) => Number.isFinite(p.habitual.p10))
  if (conBanda.length > 1) {
    const arriba = conBanda.map(([p, i]) => `${x(i)},${y(p.habitual.p90)}`)
    const abajo = conBanda.map(([p, i]) => `${x(i)},${y(p.habitual.p10)}`).reverse()
    svg.append(el('polygon', { points: [...arriba, ...abajo].join(' '), class: 'banda' }))
    svg.append(
      el('polyline', {
        points: conBanda.map(([p, i]) => `${x(i)},${y(p.habitual.p50)}`).join(' '),
        class: 'mediana',
      }),
    )
  }

  // Niveles de referencia, con nombre y número arriba de la línea, sobre el borde izquierdo
  // (a la derecha está el dato de hoy y el pronóstico, que son lo que más importa).
  // Los textos se agregan al final para que su halo quede por encima de la serie.
  const etiquetas: SVGElement[] = []
  for (const [valor, nombre] of [
    [NIVEL_ALERTA, 'Alerta'],
    [NIVEL_AGUAS_BAJAS, 'Aguas bajas'],
  ] as const) {
    svg.append(
      el('line', { x1: PAD.left, x2: PAD.left + plotW, y1: y(valor), y2: y(valor), class: 'referencia' }),
    )
    const t = el('text', { x: PAD.left + 6, y: y(valor) - 5, class: 'referencia-texto' })
    t.textContent = `${nombre} ${metros(valor)}`
    etiquetas.push(t)
  }

  // Altura medida.
  for (const tramo of tramos(puntos)) {
    if (tramo.length === 1) {
      svg.append(
        el('circle', { cx: x(tramo[0]), cy: y(puntos[tramo[0]].altura!), r: 1.5, class: 'serie-punto' }),
      )
      continue
    }
    svg.append(
      el('polyline', {
        points: tramo.map((i) => `${x(i)},${y(puntos[i].altura!)}`).join(' '),
        class: 'serie',
      }),
    )
  }

  // Pronóstico: rango y valor central.
  puntos.forEach((p, i) => {
    if (!p.pronostico) return
    svg.append(
      el('line', {
        x1: x(i),
        x2: x(i),
        y1: y(p.pronostico.min),
        y2: y(p.pronostico.max),
        class: 'prono-rango',
      }),
    )
    svg.append(el('circle', { cx: x(i), cy: y(p.pronostico.central), r: 4, class: 'prono-punto' }))
  })

  // Último dato: punto y valor (la única etiqueta directa).
  if (ultimoMedido >= 0) {
    const p = puntos[ultimoMedido]
    svg.append(el('circle', { cx: x(ultimoMedido), cy: y(p.altura!), r: 4.5, class: 'ultimo' }))
  }

  svg.append(...etiquetas)

  // Capa de interacción: línea vertical y tooltip.
  const cursor = el('line', { y1: PAD.top, y2: PAD.top + plotH, class: 'cursor', visibility: 'hidden' })
  svg.append(cursor)
  const zona = el('rect', {
    x: PAD.left,
    y: PAD.top,
    width: plotW,
    height: plotH,
    class: 'zona',
    tabindex: 0,
  })
  zona.setAttribute('aria-label', 'Recorrer los días del gráfico con las flechas')
  svg.append(zona)

  const tooltip = document.createElement('div')
  tooltip.className = 'tooltip'
  tooltip.hidden = true

  let actual = ultimoMedido >= 0 ? ultimoMedido : 0
  const mostrar = (i: number) => {
    actual = Math.max(0, Math.min(puntos.length - 1, i))
    const p = puntos[actual]
    cursor.setAttribute('x1', String(x(actual)))
    cursor.setAttribute('x2', String(x(actual)))
    cursor.setAttribute('visibility', 'visible')
    const filas: [string, string][] = []
    if (p.altura !== null) filas.push(['Altura', metros(p.altura)])
    if (p.pronostico)
      filas.push([
        'Pronóstico INA',
        `${metros(p.pronostico.central)} (${metros(p.pronostico.min)} a ${metros(p.pronostico.max)})`,
      ])
    if (p.altura === null && !p.pronostico) filas.push(['Altura', 'sin dato'])
    if (Number.isFinite(p.habitual.p50))
      filas.push(
        ['Lo habitual', metros(p.habitual.p50)],
        ['Rango habitual', `${metros(p.habitual.p10)} a ${metros(p.habitual.p90)}`],
      )
    const titulo = document.createElement('strong')
    titulo.textContent = fechaLarga(p.fecha)
    const lista = document.createElement('dl')
    for (const [k, v] of filas) {
      const dt = document.createElement('dt')
      dt.textContent = k
      const dd = document.createElement('dd')
      dd.textContent = v
      lista.append(dt, dd)
    }
    tooltip.replaceChildren(titulo, lista)
    tooltip.hidden = false
    // Del lado contrario al puntero, para no taparlo.
    const izquierda = x(actual) > ancho / 2
    tooltip.style.left = izquierda ? '' : `${x(actual) + 12}px`
    tooltip.style.right = izquierda ? `${ancho - x(actual) + 12}px` : ''
  }
  const ocultar = () => {
    cursor.setAttribute('visibility', 'hidden')
    tooltip.hidden = true
  }
  const seguir = (e: PointerEvent) => {
    const caja = svg.getBoundingClientRect()
    const px = ((e.clientX - caja.left) / caja.width) * ancho
    mostrar(Math.round(((px - PAD.left) / plotW) * (puntos.length - 1)))
  }
  // pointerdown: en pantallas táctiles un toque muestra el día; deslizar de costado lo recorre
  // (touch-action: pan-y en el CSS deja libre el scroll vertical).
  zona.addEventListener('pointerdown', seguir)
  zona.addEventListener('pointermove', seguir)
  zona.addEventListener('pointerleave', (e) => {
    if (e.pointerType === 'mouse') ocultar()
  })
  zona.addEventListener('focus', () => mostrar(actual))
  zona.addEventListener('blur', ocultar)
  zona.addEventListener('keydown', (e) => {
    const saltos: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, PageUp: -30, PageDown: 30 }
    if (e.key in saltos) {
      e.preventDefault()
      mostrar(actual + saltos[e.key])
    } else if (e.key === 'Escape') ocultar()
  })

  contenedor.replaceChildren(svg, tooltip)
}
