import { MultiSelect, Select, TextInput } from '@mantine/core'
import { CircleCheck, Clock, Download, TriangleAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'

import { reportesService, type FiltrosReporte } from '@/api/service/reportesService'
import { PageHeader } from '@/components/common/PageHeader'
import { Empty, ErrorState, Skel } from '@/components/common/States'
import { Barras, Columnas, ConTabla, compacto, type Punto } from '@/components/reportes/Graficas'
import type { Semaforo, Tablero } from '@/types/api/schemas'
import { dayjs, int, money, plural } from '@/utils/format'
import { useRecurso } from '@/utils/useRecurso'

const etiquetasEstado: Record<string, string> = {
  borrador: 'Borrador',
  en_aprobacion: 'En aprobación',
  en_cumplimiento: 'En cumplimiento',
  cerrada: 'Cerrada',
  devuelta: 'Devuelta',
  rechazada: 'Rechazada',
  cancelada: 'Cancelada',
}
const estadosFiltro = ['en_aprobacion', 'en_cumplimiento', 'cerrada', 'devuelta', 'rechazada', 'cancelada']

const semaforo: Record<Semaforo, { pill: string; label: string; Icono: typeof Clock }> = {
  verde: { pill: 'pill-positive', label: 'A tiempo', Icono: CircleCheck },
  amarillo: { pill: 'pill-warning', label: 'Por vencer', Icono: Clock },
  rojo: { pill: 'pill-negative', label: 'Vencida', Icono: TriangleAlert },
}

const mesCorto = (m: string) => dayjs(`${m}-01`).format('MMM YY')
const mesLargo = (m: string) => dayjs(`${m}-01`).format('MMMM YYYY')

/** Meses consecutivos entre el primero y el último con datos: un mes sin solicitudes es un cero real. */
function mesesContinuos(meses: string[]): string[] {
  if (!meses.length) return []
  const orden = [...meses].sort()
  const fin = dayjs(`${orden[orden.length - 1]}-01`)
  const out: string[] = []
  for (let m = dayjs(`${orden[0]}-01`); !m.isAfter(fin); m = m.add(1, 'month')) out.push(m.format('YYYY-MM'))
  return out
}

function Filtros({ filtros, set, limpiar, opciones }: {
  filtros: FiltrosReporte
  set: <K extends keyof FiltrosReporte>(k: K, v: FiltrosReporte[K]) => void
  limpiar: () => void
  opciones: ReturnType<typeof useOpciones>
}) {
  const activos = Object.values(filtros).filter((v) => v !== undefined && v !== '' && (!Array.isArray(v) || v.length)).length
  const o = opciones.data
  const casos = (o?.casos ?? [])
    .filter((c) => !filtros.tipo || c.tipo === filtros.tipo)
    .map((c) => ({ value: String(c.id), label: c.activo ? c.nombre : `${c.nombre} (inactivo)` }))
  const num = (v: string | null) => (v ? Number(v) : undefined)
  return (
    <section className="panel filters" aria-label="Filtros">
      <TextInput type="date" label="Desde" value={filtros.desde ?? ''} max={filtros.hasta} onChange={(e) => set('desde', e.currentTarget.value || undefined)} />
      <TextInput type="date" label="Hasta" value={filtros.hasta ?? ''} min={filtros.desde} onChange={(e) => set('hasta', e.currentTarget.value || undefined)} />
      <Select
        label="Tipo"
        placeholder="Todos"
        clearable
        data={(o?.tipos ?? []).map((t) => ({ value: t.id, label: t.nombre }))}
        value={filtros.tipo ?? null}
        onChange={(v) => { set('tipo', v ?? undefined); set('caso_id', undefined) }}
      />
      <Select label="Subtipo" placeholder="Todos" clearable searchable data={casos} value={filtros.caso_id ? String(filtros.caso_id) : null} onChange={(v) => set('caso_id', num(v))} />
      <Select
        label="Agencia"
        placeholder="Todas"
        clearable
        data={(o?.agencias ?? []).map((a) => ({ value: String(a.id), label: a.nombre }))}
        value={filtros.agencia_id ? String(filtros.agencia_id) : null}
        onChange={(v) => set('agencia_id', num(v))}
      />
      <Select
        label="¿A que departamento se hará el cargo?"
        placeholder="Todos"
        clearable
        searchable
        data={(o?.departamentos ?? []).map((d) => ({ value: String(d.id), label: d.nombre }))}
        value={filtros.departamento_id ? String(filtros.departamento_id) : null}
        onChange={(v) => set('departamento_id', num(v))}
      />
      <Select
        label="Solicitante"
        placeholder="Todos"
        clearable
        searchable
        data={(o?.solicitantes ?? []).map((s) => ({ value: String(s.id), label: s.activo ? s.nombre : `${s.nombre} (inactivo)` }))}
        value={filtros.solicitante_id ? String(filtros.solicitante_id) : null}
        onChange={(v) => set('solicitante_id', num(v))}
      />
      <MultiSelect
        label="Estado"
        placeholder={filtros.estado?.length ? undefined : 'Aprobadas'}
        clearable
        data={estadosFiltro.map((e) => ({ value: e, label: etiquetasEstado[e] }))}
        value={filtros.estado ?? []}
        onChange={(v) => set('estado', v.length ? v : undefined)}
      />
      <div className="filters-foot">
        <span className="cell-sub">{activos ? plural(activos, 'filtro activo', 'filtros activos') : 'Sin filtros: todo el histórico'}</span>
        {activos ? <button type="button" className="btn btn-ghost btn-sm" onClick={limpiar}>Limpiar filtros</button> : null}
      </div>
    </section>
  )
}

function useOpciones() {
  return useRecurso(() => reportesService.opciones(), [])
}

function Indicadores({ t, filtrandoEstado }: { t: Tablero; filtrandoEstado: boolean }) {
  const i = t.indicadores
  const contados = t.estados_contados.map((e) => etiquetasEstado[e].toLowerCase()).join(' y ')
  return (
    <section className="panel kpis" aria-label="Indicadores">
      <div className="kpi kpi-lead">
        <div className="kpi-label">Solicitudes</div>
        <div className="kpi-value">{int(i.solicitudes)}</div>
        <div className="kpi-caption">{filtrandoEstado ? `Estados: ${contados}` : `Aprobadas: ${contados}`}</div>
      </div>
      <div className="kpi">
        <div className="kpi-label">Costo total</div>
        <div className="kpi-value">{money(i.costo_total)}</div>
        <div className="kpi-caption">{i.promedio === null ? 'Sin montos capturados' : `Promedio ${money(i.promedio)}`}</div>
      </div>
      <div className="kpi">
        <div className="kpi-label">Solicitantes</div>
        <div className="kpi-value">{int(i.solicitantes)}</div>
        <div className="kpi-caption">{i.historicas ? `${plural(i.historicas, 'migrada', 'migradas')} de Jotform` : 'Sin histórico de Jotform'}</div>
      </div>
      <div className="kpi">
        <div className="kpi-label">Periodo con datos</div>
        <div className="kpi-value kpi-value-sm">{i.primera ? dayjs(i.primera).format('D MMM YYYY') : 'Sin datos'}</div>
        <div className="kpi-caption">{i.ultima ? `al ${dayjs(i.ultima).format('D MMM YYYY')}` : 'Ajusta los filtros'}</div>
      </div>
    </section>
  )
}

function PorMes({ t }: { t: Tablero }) {
  const meses = mesesContinuos(t.por_mes.map((m) => m.mes))
  const datos = new Map(t.por_mes.map((m) => [m.mes, m]))
  const filas = meses.map((m) => ({ mes: m, solicitudes: datos.get(m)?.solicitudes ?? 0, monto: datos.get(m)?.monto ?? 0 }))
  const conteo: Punto[] = filas.map((f) => ({ clave: f.mes, etiqueta: mesCorto(f.mes), valor: f.solicitudes, detalle: money(f.monto) }))
  const monto: Punto[] = filas.map((f) => ({ clave: f.mes, etiqueta: mesCorto(f.mes), valor: f.monto, detalle: plural(f.solicitudes, 'solicitud', 'solicitudes') }))
  const tabla = (
    <table className="data-table">
      <thead><tr><th>Mes</th><th className="num">Solicitudes</th><th className="num">Monto</th></tr></thead>
      <tbody>
        {filas.map((f) => (
          <tr key={f.mes}><td className="cap">{mesLargo(f.mes)}</td><td className="num">{int(f.solicitudes)}</td><td className="num">{money(f.monto)}</td></tr>
        ))}
      </tbody>
    </table>
  )
  if (!filas.length) {
    return (
      <section className="panel"><div className="panel-head"><h2>Tendencia por mes</h2></div><Empty>No hay solicitudes con estos filtros.</Empty></section>
    )
  }
  return (
    <div className="chart-pair">
      <ConTabla titulo="Solicitudes por mes" nota="Por fecha de captura" grafica={<Columnas datos={conteo} formato={int} titulo="Solicitudes por mes" />} tabla={tabla} />
      <ConTabla titulo="Monto por mes" nota="Suma del costo capturado" grafica={<Columnas datos={monto} formato={money} dinero titulo="Monto por mes" />} tabla={tabla} />
    </div>
  )
}

function PorAgencia({ t }: { t: Tablero }) {
  const datos: Punto[] = t.por_agencia.map((a) => ({ clave: a.agencia, etiqueta: a.agencia, valor: a.solicitudes, detalle: money(a.monto) }))
  return (
    <ConTabla
      titulo="Por agencia"
      nota="Solicitudes y monto"
      grafica={datos.length ? <Barras datos={datos} formato={int} titulo="Solicitudes por agencia" /> : <Empty>Sin datos.</Empty>}
      tabla={
        <table className="data-table">
          <thead><tr><th>Agencia</th><th className="num">Solicitudes</th><th className="num">Monto</th></tr></thead>
          <tbody>{t.por_agencia.map((a) => <tr key={a.agencia}><td>{a.agencia}</td><td className="num">{int(a.solicitudes)}</td><td className="num">{money(a.monto)}</td></tr>)}</tbody>
        </table>
      }
    />
  )
}

function PorEstado({ t }: { t: Tablero }) {
  const contados = new Set<string>(t.estados_contados)
  return (
    <section className="panel">
      <div className="panel-head"><h2>Por estado</h2><span className="meta">Todas las enviadas</span></div>
      <div className="table-wrap">
        <table className="data-table">
          <thead><tr><th>Estado</th><th className="num">Solicitudes</th><th className="num">Monto</th></tr></thead>
          <tbody>
            {t.por_estado.map((x) => (
              <tr key={x.estado} data-off={!contados.has(x.estado) || undefined}>
                <td>{etiquetasEstado[x.estado]}{!contados.has(x.estado) ? <span className="cell-sub">Fuera del costo total</span> : null}</td>
                <td className="num">{int(x.solicitudes)}</td>
                <td className="num">{money(x.monto)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {t.por_estado.length === 0 ? <Empty>Sin solicitudes enviadas.</Empty> : null}
      </div>
      <p className="panel-note">Rechazadas, canceladas y las que siguen en aprobación se ven aquí, pero no suman al costo total de arriba.</p>
    </section>
  )
}

/** Regla 3: cortesías por subtipo y mes. */
function Cortesias({ t }: { t: Tablero }) {
  const meses = mesesContinuos(t.cortesias.map((c) => c.mes))
  const subtipos = [...new Set(t.cortesias.map((c) => c.subtipo ?? 'Sin subtipo'))].sort()
  const celda = new Map(t.cortesias.map((c) => [`${c.subtipo ?? 'Sin subtipo'}|${c.mes}`, c]))
  const total = (s: string) => t.cortesias.filter((c) => (c.subtipo ?? 'Sin subtipo') === s)
  return (
    <section className="panel">
      <div className="panel-head"><h2>Cortesías por subtipo y mes</h2><span className="meta">Cantidad; el monto aparece abajo</span></div>
      {subtipos.length ? (
        <div className="table-wrap">
          <table className="data-table matrix">
            <thead>
              <tr>
                <th>Subtipo</th>
                {meses.map((m) => <th key={m} className="num cap">{mesCorto(m)}</th>)}
                <th className="num">Total</th>
              </tr>
            </thead>
            <tbody>
              {subtipos.map((s) => {
                const filas = total(s)
                return (
                  <tr key={s}>
                    <td>{s}</td>
                    {meses.map((m) => {
                      const c = celda.get(`${s}|${m}`)
                      return (
                        <td key={m} className="num" data-off={!c || undefined}>
                          {c ? <>{int(c.cantidad)}<span className="cell-sub">{compacto(c.monto, true)}</span></> : '0'}
                        </td>
                      )
                    })}
                    <td className="num strong">
                      {int(filas.reduce((a, c) => a + c.cantidad, 0))}
                      <span className="cell-sub">{money(filas.reduce((a, c) => a + c.monto, 0))}</span>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      ) : <Empty>No hay cortesías con estos filtros.</Empty>}
    </section>
  )
}

/** Regla 4: órdenes internas por subtipo y departamento de cargo. */
function Internas({ t }: { t: Tablero }) {
  const grupos = new Map<string, Tablero['internas']>()
  for (const x of t.internas) {
    const k = x.subtipo ?? 'Sin subtipo'
    grupos.set(k, [...(grupos.get(k) ?? []), x])
  }
  return (
    <section className="panel">
      <div className="panel-head"><h2>Órdenes internas por subtipo y departamento</h2><span className="meta">Departamento al que se carga</span></div>
      {grupos.size ? (
        <div className="table-wrap">
          <table className="data-table grouped">
            <thead><tr><th>Subtipo</th><th>Departamento</th><th className="num">Órdenes</th><th className="num">Monto</th></tr></thead>
            <tbody>
              {[...grupos.entries()].map(([sub, filas]) =>
                filas.map((x, i) => (
                  <tr key={`${sub}|${x.departamento}`} data-group-start={i === 0 || undefined}>
                    <td>{i === 0 ? sub : ''}</td>
                    <td>{x.departamento}</td>
                    <td className="num">{int(x.cantidad)}</td>
                    <td className="num">{money(x.monto)}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      ) : <Empty>No hay órdenes internas con estos filtros.</Empty>}
    </section>
  )
}

function Abiertas({ t }: { t: Tablero }) {
  const cuenta = { verde: 0, amarillo: 0, rojo: 0 }
  t.abiertas.forEach((a) => { cuenta[a.nivel] += 1 })
  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Tabla de control</h2>
        <span className="meta">
          Abiertas: {int(t.abiertas.length)} · por vencer desde {t.semaforo.amarillo} y vencidas desde {t.semaforo.rojo} días hábiles
        </span>
      </div>
      {t.abiertas.length ? (
        <>
          <div className="legend control-legend">
            {(['rojo', 'amarillo', 'verde'] as const).map((n) => {
              const { pill, label, Icono } = semaforo[n]
              return <span key={n} className={`pill ${pill}`}><Icono aria-hidden="true" />{label}: {int(cuenta[n])}</span>
            })}
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Folio</th><th>Solicitud</th><th>Solicitante</th><th>Paso actual</th><th className="num">Costo</th><th>Tiempo</th></tr>
              </thead>
              <tbody>
                {t.abiertas.map((x) => {
                  const { pill, label, Icono } = semaforo[x.nivel]
                  return (
                    <tr key={x.id}>
                      <td><Link className="mono btn-text" to={`/solicitudes/${x.id}`}>{x.folio}</Link><span className="cell-sub">{etiquetasEstado[x.estado]}</span></td>
                      <td>{x.tipo}{x.subtipo ? ` · ${x.subtipo}` : ''}{x.cliente_nombre ? <span className="cell-sub">{x.cliente_nombre}</span> : null}</td>
                      <td>{x.solicitante}<span className="cell-sub">{x.agencia ?? 'Sin agencia'}</span></td>
                      <td>{x.paso ?? 'Sin paso activo'}</td>
                      <td className="num">{x.costo_total === null ? '' : money(x.costo_total)}</td>
                      <td>
                        <span className={`pill ${pill}`}><Icono aria-hidden="true" />{label}</span>
                        <span className="cell-sub">{x.dias === null ? 'Sin enviar' : plural(x.dias, 'día hábil', 'días hábiles')}</span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      ) : <Empty>No hay solicitudes abiertas con estos filtros.</Empty>}
    </section>
  )
}

export function ReportesPage() {
  const opciones = useOpciones()
  const [filtros, setFiltros] = useState<FiltrosReporte>({})
  const tablero = useRecurso(() => reportesService.tablero(filtros), [filtros])
  const set = <K extends keyof FiltrosReporte>(clave: K, valor: FiltrosReporte[K]) => setFiltros((a) => ({ ...a, [clave]: valor }))
  const urlExportar = useMemo(() => reportesService.urlExportar(filtros), [filtros])
  const t = tablero.data

  return (
    <>
      <PageHeader
        title="Reportes"
        lede="Indicadores de las solicitudes aprobadas, su tendencia y el control de las que siguen abiertas."
        actions={
          <a className="btn" href={urlExportar} download>
            <Download aria-hidden="true" />
            Exportar Excel
          </a>
        }
      />

      <Filtros filtros={filtros} set={set} limpiar={() => setFiltros({})} opciones={opciones} />

      {tablero.error ? (
        <ErrorState message={`No se pudieron cargar los reportes. ${tablero.error}`} onRetry={tablero.reload} />
      ) : !t ? (
        <div className="stack">
          <section className="panel kpis">{[0, 1, 2, 3].map((i) => <div className="kpi" key={i}><Skel w={90} /><Skel w={140} h={30} style={{ marginTop: 8 }} /></div>)}</section>
          <section className="panel" style={{ padding: 20 }}><Skel w="40%" h={18} /><Skel w="100%" h={200} style={{ marginTop: 16 }} /></section>
        </div>
      ) : (
        <div className="stack report">
          <Indicadores t={t} filtrandoEstado={!!filtros.estado?.length} />
          <PorMes t={t} />
          <div className="chart-pair">
            <PorAgencia t={t} />
            <PorEstado t={t} />
          </div>
          <Abiertas t={t} />
          <Cortesias t={t} />
          <Internas t={t} />
        </div>
      )}
    </>
  )
}
