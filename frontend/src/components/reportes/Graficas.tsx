import { useEffect, useId, useRef, useState } from 'react'

/**
 * Gráficas del reporte, en SVG propio (sin librería): una serie, un eje.
 * Specs del skill dataviz: barras <= 24px con 4px redondeados en la punta y base recta,
 * rejilla de 1px recesiva, tooltip al pasar el puntero o con el foco, y vista de tabla.
 * El color de la serie es un paso del vino validado para marcas (--chart).
 */

export interface Punto {
  clave: string
  etiqueta: string
  valor: number
  /** Línea extra del tooltip (p. ej. el monto cuando la barra es el conteo) */
  detalle?: string
}

function useAncho<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [ancho, setAncho] = useState(0)
  useEffect(() => {
    if (!ref.current) return
    const ro = new ResizeObserver(([e]) => setAncho(Math.round(e.contentRect.width)))
    ro.observe(ref.current)
    return () => ro.disconnect()
  }, [])
  return [ref, ancho] as const
}

/** Escala "bonita": 0 y 3-4 marcas redondas */
function marcas(max: number): number[] {
  if (max <= 0) return [0, 1]
  const bruto = max / 4
  const pot = 10 ** Math.floor(Math.log10(bruto))
  const paso = [1, 2, 2.5, 5, 10].map((m) => m * pot).find((p) => p >= bruto) ?? bruto
  const n = Math.ceil(max / paso)
  return Array.from({ length: n + 1 }, (_, i) => i * paso)
}

export const compacto = (v: number, dinero = false) => {
  const pre = dinero ? '$' : ''
  if (Math.abs(v) >= 1_000_000) return `${pre}${(v / 1_000_000).toLocaleString('es-MX', { maximumFractionDigits: 1 })}M`
  if (Math.abs(v) >= 10_000) return `${pre}${(v / 1000).toLocaleString('es-MX', { maximumFractionDigits: 0 })}K`
  return `${pre}${v.toLocaleString('es-MX', { maximumFractionDigits: 0 })}`
}

interface Tip {
  x: number
  y: number
  p: Punto
}

function Tooltip({ tip, formato }: { tip: Tip | null; formato: (v: number) => string }) {
  if (!tip) return null
  return (
    <div className="chart-tip" style={{ left: tip.x, top: tip.y }} role="status">
      <strong>{formato(tip.p.valor)}</strong>
      <span>{tip.p.etiqueta}</span>
      {tip.p.detalle ? <span className="muted">{tip.p.detalle}</span> : null}
    </div>
  )
}

/** Columnas por categoría ordenada (meses). */
export function Columnas({ datos, formato, dinero = false, alto = 220, titulo }: {
  datos: Punto[]
  formato: (v: number) => string
  dinero?: boolean
  alto?: number
  titulo: string
}) {
  const [ref, ancho] = useAncho<HTMLDivElement>()
  const [tip, setTip] = useState<Tip | null>(null)
  const izq = 48
  const abajo = 26
  const arriba = 10
  const alturaPlot = alto - abajo - arriba
  const ticks = marcas(Math.max(...datos.map((d) => d.valor), 0))
  const max = ticks[ticks.length - 1] || 1
  const banda = datos.length ? (ancho - izq) / datos.length : 0
  const grosor = Math.max(4, Math.min(24, banda * 0.62))
  const y = (v: number) => arriba + alturaPlot - (v / max) * alturaPlot
  // Etiquetas del eje X: todas si caben, si no una de cada n
  const cada = Math.max(1, Math.ceil(46 / Math.max(banda, 1)))

  function mostrar(i: number, el: Element) {
    const r = el.getBoundingClientRect()
    const base = ref.current!.getBoundingClientRect()
    setTip({ x: r.left - base.left + r.width / 2, y: r.top - base.top, p: datos[i] })
  }

  return (
    <div ref={ref} className="chart" onPointerLeave={() => setTip(null)}>
      {ancho > 0 ? (
        <svg width={ancho} height={alto} role="img" aria-label={titulo}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={izq} x2={ancho} y1={y(t)} y2={y(t)} className="chart-grid" />
              <text x={izq - 8} y={y(t)} dy="0.32em" textAnchor="end" className="chart-axis">{compacto(t, dinero)}</text>
            </g>
          ))}
          {datos.map((d, i) => {
            const cx = izq + banda * i + banda / 2
            const h = Math.max(0, y(0) - y(d.valor))
            const r = Math.min(4, h, grosor / 2)
            const x0 = cx - grosor / 2
            const top = y(d.valor)
            const path = h > 0
              ? `M${x0},${y(0)} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + grosor - r} Q${x0 + grosor},${top} ${x0 + grosor},${top + r} V${y(0)} Z`
              : ''
            return (
              <g key={d.clave}>
                {/* El blanco del puntero es toda la banda, no sólo la barra */}
                <rect
                  x={izq + banda * i}
                  y={arriba}
                  width={banda}
                  height={alturaPlot}
                  className="chart-hit"
                  tabIndex={0}
                  aria-label={`${d.etiqueta}: ${formato(d.valor)}${d.detalle ? `, ${d.detalle}` : ''}`}
                  onPointerEnter={(e) => mostrar(i, e.currentTarget.nextElementSibling ?? e.currentTarget)}
                  onFocus={(e) => mostrar(i, e.currentTarget.nextElementSibling ?? e.currentTarget)}
                  onBlur={() => setTip(null)}
                />
                {path ? <path d={path} className="chart-bar" data-on={tip?.p.clave === d.clave || undefined} /> : <rect x={x0} y={y(0)} width={grosor} height={0} />}
                {i % cada === 0 ? (
                  <text x={cx} y={alto - 8} textAnchor="middle" className="chart-axis">{d.etiqueta}</text>
                ) : null}
              </g>
            )
          })}
          <line x1={izq} x2={ancho} y1={y(0)} y2={y(0)} className="chart-base" />
        </svg>
      ) : (
        <div style={{ height: alto }} />
      )}
      <Tooltip tip={tip} formato={formato} />
    </div>
  )
}

/** Barras horizontales con el valor en la punta (agencias, subtipos). */
export function Barras({ datos, formato, titulo }: { datos: Punto[]; formato: (v: number) => string; titulo: string }) {
  const max = Math.max(...datos.map((d) => d.valor), 0) || 1
  const id = useId()
  return (
    <ul className="hbars" aria-label={titulo}>
      {datos.map((d) => (
        <li key={d.clave} aria-describedby={`${id}-${d.clave}`}>
          <span className="hbar-label">{d.etiqueta}</span>
          <span className="hbar-track">
            <span className="hbar" style={{ width: `${(d.valor / max) * 100}%` }} />
            <span className="hbar-value num">{formato(d.valor)}</span>
          </span>
          {d.detalle ? <span id={`${id}-${d.clave}`} className="cell-sub hbar-detail">{d.detalle}</span> : null}
        </li>
      ))}
    </ul>
  )
}

/** Alterna gráfica y tabla: la tabla es la vista accesible con todos los valores. */
export function ConTabla({ titulo, nota, grafica, tabla, accion }: {
  titulo: string
  nota?: React.ReactNode
  grafica: React.ReactNode
  tabla: React.ReactNode
  accion?: React.ReactNode
}) {
  const [verTabla, setVerTabla] = useState(false)
  const hid = useId()
  return (
    <section className="panel chart-panel" aria-labelledby={hid}>
      <div className="chart-head">
        <div>
          <h2 id={hid}>{titulo}</h2>
          {nota ? <p className="cell-sub">{nota}</p> : null}
        </div>
        <div className="chart-actions">
          {accion}
          <button type="button" className="btn btn-ghost btn-sm" aria-pressed={verTabla} onClick={() => setVerTabla((v) => !v)}>
            {verTabla ? 'Ver gráfica' : 'Ver tabla'}
          </button>
        </div>
      </div>
      {verTabla ? <div className="table-wrap">{tabla}</div> : grafica}
    </section>
  )
}
