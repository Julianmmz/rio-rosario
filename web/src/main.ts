import './style.css'
import { cargarAlturaDiaria, cargarPronostico } from './datos'
import { dibujarGrafico } from './grafico'
import {
  NIVEL_AGUAS_BAJAS,
  NIVEL_ALERTA,
  agruparPorDia,
  describirRango,
  fechaCorta,
  fechaLarga,
  habitual,
  metros,
  pronosticoVigente,
  puntosDelGrafico,
  rangoHistorico,
  type PuntoGrafico,
} from './rio'
import { currentTheme, initTheme } from './theme'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

function texto(id: string, valor: string) {
  $(id).textContent = valor
}

function tabla(puntos: PuntoGrafico[]) {
  const cuerpo = $('tabla-cuerpo')
  const filas = puntos
    .filter((p) => p.altura !== null)
    .slice(-30)
    .reverse()
    .map((p) => {
      const tr = document.createElement('tr')
      const diferencia = p.altura! - p.habitual.p50
      for (const valor of [
        fechaCorta(p.fecha),
        metros(p.altura!),
        Number.isFinite(p.habitual.p50) ? metros(p.habitual.p50) : '—',
        Number.isFinite(diferencia) ? `${diferencia >= 0 ? '+' : '−'}${metros(Math.abs(diferencia))}` : '—',
      ]) {
        const td = document.createElement('td')
        td.textContent = valor
        tr.append(td)
      }
      return tr
    })
  cuerpo.replaceChildren(...filas)
}

function botonTema() {
  const oscuro = currentTheme() === 'dark'
  const boton = $('tema')
  boton.textContent = oscuro ? '☀️' : '🌙'
  boton.setAttribute('aria-label', oscuro ? 'Pasar a modo claro' : 'Pasar a modo oscuro')
  boton.title = boton.getAttribute('aria-label')!
}

async function iniciar() {
  // Los colores son variables CSS: cambiar de tema no redibuja nada, solo el ícono del botón.
  const tema = initTheme(botonTema)
  botonTema()
  $('tema').addEventListener('click', () => tema.toggle())

  try {
    const [serie, prono] = await Promise.all([cargarAlturaDiaria(), cargarPronostico()])
    if (serie.length === 0) throw new Error('la serie está vacía')
    const ultimo = serie[serie.length - 1]
    const porDia = agruparPorDia(serie, Number(ultimo.fecha.slice(0, 4)))
    const h = habitual(porDia, ultimo.fecha)

    texto('altura', metros(ultimo.altura))
    texto('fecha', `Escala de Rosario, ${fechaLarga(ultimo.fecha)}`)
    texto('contexto', describirRango(rangoHistorico(porDia, ultimo.fecha, ultimo.altura)))
    texto('habitual', `${metros(h.p10)} a ${metros(h.p90)}`)

    const alerta = NIVEL_ALERTA - ultimo.altura
    texto('alerta', alerta > 0 ? `faltan ${metros(alerta)}` : `superado por ${metros(-alerta)}`)
    texto('alerta-detalle', `Nivel de alerta: ${metros(NIVEL_ALERTA)}`)
    const bajas = ultimo.altura - NIVEL_AGUAS_BAJAS
    texto('bajas', bajas > 0 ? `${metros(bajas)} por encima` : `${metros(-bajas)} por debajo`)
    texto('bajas-detalle', `Aguas bajas: ${metros(NIVEL_AGUAS_BAJAS)}`)

    const proximo = prono ? pronosticoVigente(prono, ultimo.fecha)[0] : undefined
    if (proximo) {
      texto('prono', metros(proximo.central))
      texto(
        'prono-detalle',
        `Para el ${fechaCorta(proximo.fecha)}, entre ${metros(proximo.min)} y ${metros(proximo.max)}`,
      )
    } else {
      texto('prono', '—')
      texto('prono-detalle', 'Sin pronóstico vigente')
    }

    const puntos = puntosDelGrafico(serie, porDia, prono)
    const grafico = $('grafico')
    const alto = () => (grafico.clientWidth < 600 ? 260 : 320)
    dibujarGrafico(grafico, puntos, alto())
    // Solo se redibuja si cambia el ancho (no por cambios de alto, que no dependen del gráfico).
    let ancho = grafico.clientWidth
    new ResizeObserver(() => {
      if (grafico.clientWidth === ancho) return
      ancho = grafico.clientWidth
      dibujarGrafico(grafico, puntos, alto())
    }).observe(grafico)
    tabla(puntos)
    document.body.classList.remove('cargando')
  } catch (error) {
    console.error(error)
    texto('contexto', 'No se pudieron cargar los datos. Probá recargar la página en un rato.')
    $('contexto').classList.add('error')
  }
}

void iniciar()
