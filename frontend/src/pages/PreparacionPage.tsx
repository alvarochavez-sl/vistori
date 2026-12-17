import { ArrowRight } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'

import { matrizService } from '@/api/service/matrizService'
import { parametrosService } from '@/api/service/parametrosService'
import { PageHeader } from '@/components/common/PageHeader'
import { ErrorState, Skel } from '@/components/common/States'
import { RouteLegend, RouteLine } from '@/components/matriz/RouteLine'
import { useAuthStore } from '@/store/authStore'
import type { Caso, Pendiente, Preparacion, SessionUser } from '@/types/api/schemas'
import { tipoCorto } from '@/utils/casos'
import { int, money, plural } from '@/utils/format'
import { useRecurso } from '@/utils/useRecurso'

const FILAS_CASOS = 6
const FILAS_PENDIENTES = 6

/** El hallazgo: lo que más detiene la operación, en una frase. */
function hallazgo(p: Preparacion) {
  const top = p.pendientes[0]
  if (top?.tipo === 'rol_sin_titular') {
    return (
      <>
        <strong>{top.rol_nombre} no tiene titular</strong> y detiene {top.casos} de {p.casos_total} casos, que juntaron{' '}
        {int(top.solicitudes_hist)} de las {int(p.solicitudes_hist_total)} solicitudes de Jotform (ago 2025 – dic 2026).
      </>
    )
  }
  if (p.casos_listos === p.casos_total) {
    const params = p.parametros_por_confirmar
    return params > 0 ? (
      <>Los {p.casos_total} casos tienen su ruta cubierta; falta confirmar {plural(params, 'parámetro')}.</>
    ) : (
      <>Los {p.casos_total} casos tienen su ruta cubierta y los parámetros están confirmados.</>
    )
  }
  return <>{p.casos_listos} de {p.casos_total} casos tienen su ruta cubierta.</>
}

interface Accion {
  que: string
  porque: string
  to: string
  boton: string
  permiso: 'admin' | 'suplentes'
}

function accion(p: Pendiente): Accion {
  switch (p.tipo) {
    case 'rol_sin_titular':
      return {
        que: p.titulares === 0 ? `Asignar titular de ${p.rol_nombre}` : `Falta un titular de ${p.rol_nombre}`,
        porque: `Detiene ${plural(p.casos, 'caso')} · ${int(p.solicitudes_hist)} solicitudes en el histórico`,
        to: `/roles?rol=${p.rol}`,
        boton: 'Asignar',
        permiso: 'admin',
      }
    case 'avisos_sin_destinatarios':
      return {
        que: 'Elegir quién recibe los avisos',
        porque: 'Garantía Extendida y Mazda Care avisan a 4 personas por confirmar',
        to: `/roles?rol=${p.rol}`,
        boton: 'Elegir',
        permiso: 'admin',
      }
    case 'parametro':
      return {
        que: `Confirmar ${p.nombre.toLowerCase()}`,
        porque: `Sigue el valor de ejemplo: ${p.unidad === 'MXN' ? money(Number(p.valor)) : `${p.valor} ${p.unidad ?? ''}`}`,
        to: `/parametros#${p.clave}`,
        boton: 'Revisar',
        permiso: 'admin',
      }
    case 'sin_suplente':
      return {
        que: `Suplente para ${p.rol_nombre}`,
        porque: `${p.sin_suplente === 1 ? 'Un titular' : `${p.sin_suplente} titulares`} sin suplente · ${plural(p.casos, 'caso')}`,
        to: `/roles?rol=${p.rol}`,
        boton: 'Definir',
        permiso: 'suplentes',
      }
    case 'usuarios_sin_rol':
      return {
        que: `${plural(p.usuarios.length, 'usuario')} sin rol`,
        porque: p.usuarios.slice(0, 3).join(', ') + (p.usuarios.length > 3 ? '…' : ''),
        to: '/usuarios',
        boton: 'Ver',
        permiso: 'admin',
      }
  }
}

function Kpis({ p }: { p: Preparacion | null }) {
  const faltaRol = p?.pendientes.find((x) => x.tipo === 'rol_sin_titular')
  const sinRol = p?.pendientes.find((x) => x.tipo === 'usuarios_sin_rol')
  const cell = (label: string, value: React.ReactNode, caption: React.ReactNode, lead = false) => (
    <div className={`kpi${lead ? ' kpi-lead' : ''}`}>
      <div className="kpi-label">{label}</div>
      <div className="kpi-value num">{p ? value : <Skel w={64} h={lead ? 34 : 26} />}</div>
      <div className="kpi-caption">{p ? caption : <Skel w={140} h={12} />}</div>
    </div>
  )
  return (
    <section className="panel kpis" aria-label="Resumen">
      {cell(
        'Casos listos para capturar',
        p && <>{p.casos_listos} <span className="of">/ {p.casos_total}</span></>,
        p && <>{int(p.solicitudes_hist_listas)} de {int(p.solicitudes_hist_total)} solicitudes históricas</>,
        true,
      )}
      {cell(
        'Roles de la ruta con titular',
        p && <>{p.roles_cubiertos} <span className="of">/ {p.roles_total}</span></>,
        p && (faltaRol && faltaRol.tipo === 'rol_sin_titular' ? `Falta ${faltaRol.rol_nombre}` : 'Todos cubiertos'),
      )}
      {cell(
        'Parámetros por confirmar',
        p?.parametros_por_confirmar,
        p && (p.parametros_por_confirmar ? 'Siguen con el valor de ejemplo' : 'Todos confirmados'),
      )}
      {cell(
        'Usuarios activos',
        p?.usuarios_activos,
        p && (sinRol && sinRol.tipo === 'usuarios_sin_rol' ? `${sinRol.usuarios.length} sin rol` : 'Todos tienen rol'),
      )}
    </section>
  )
}

function CasosPanel({ casos, limite, error, onRetry }: { casos: Caso[] | null; limite: number | null; error: string | null; onRetry: () => void }) {
  const activos = (casos ?? []).filter((c) => c.activo)
  const mostrarMonto = activos.some((c) => c.pasos.some((p) => p.usa_limite_monto))
  const mostrarFirmaMultiple = activos.some((c) => c.pasos.some((p) => p.requiere_todos))
  const ordenados = [...activos].sort((a, b) => (b.hist_solicitudes ?? 0) - (a.hist_solicitudes ?? 0))
  const visibles = ordenados.slice(0, FILAS_CASOS)

  return (
    <section className="panel" aria-labelledby="casos-h">
      <div className="panel-head">
        <h2 id="casos-h">Casos con más solicitudes</h2>
        <span className="meta">Solicitudes en Jotform, ago 2025 – dic 2026</span>
      </div>
      {error ? (
        <ErrorState message={`No se pudo cargar la matriz. ${error}`} onRetry={onRetry} />
      ) : (
        <div className="table-wrap">
          <table className="data-table responsive">
            <thead>
              <tr>
                <th scope="col">Caso</th>
                <th scope="col">Ruta de aprobación</th>
                <th scope="col" className="num">Solicitudes</th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              {casos === null
                ? Array.from({ length: FILAS_CASOS }, (_, i) => (
                    <tr key={i}>
                      <td><Skel w={170} /><span className="cell-sub"><Skel w={90} h={12} /></span></td>
                      <td><Skel w={120} h={10} /></td>
                      <td className="num"><Skel w={32} /></td>
                      <td><Skel w={70} h={20} /></td>
                    </tr>
                  ))
                : visibles.map((c) => (
                    <tr key={c.clave}>
                      <td data-ph="tl">
                        <span className="cell-main">{c.subtipo ?? c.tipo}</span>
                        <span className="cell-sub">{c.subtipo ? tipoCorto(c.tipo_clave) : 'Sin subtipo'}</span>
                      </td>
                      <td data-ph="bl"><RouteLine pasos={c.pasos} limite={limite} /></td>
                      <td className="num" data-ph="br">
                        {c.hist_solicitudes === null ? <span className="dash">Pocas</span> : int(c.hist_solicitudes)}
                      </td>
                      <td data-ph="tr">
                        {c.listo ? (
                          <span className="pill pill-positive">Lista</span>
                        ) : (
                          <span className="pill">Falta {c.faltan.join(', ')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="panel-foot">
        <RouteLegend limite={limite} mostrarMonto={mostrarMonto} mostrarFirmaMultiple={mostrarFirmaMultiple} />
        <Link to="/matriz" className="btn" style={{ flex: 'none' }}>
          Ver los {activos.length || 18} casos
        </Link>
      </div>
    </section>
  )
}

function PendientesRail({ p, user, error, onRetry }: { p: Preparacion | null; user: SessionUser; error: string | null; onRetry: () => void }) {
  const [todos, setTodos] = useState(false)
  const lista = p?.pendientes ?? []
  const visibles = todos ? lista : lista.slice(0, FILAS_PENDIENTES)

  return (
    <aside aria-labelledby="pend-h">
      <h2 id="pend-h" className="rail-heading">
        Pendientes {p ? <span className="muted num" style={{ fontWeight: 400 }}>{lista.length}</span> : null}
      </h2>
      <div className="panel" style={{ padding: '4px 20px' }}>
        {error ? (
          <ErrorState message={error} onRetry={onRetry} />
        ) : p === null ? (
          <ul className="todo-list">
            {Array.from({ length: 4 }, (_, i) => (
              <li key={i}><Skel w="70%" /><Skel w={56} h={32} /><span className="why"><Skel w="55%" h={12} /></span></li>
            ))}
          </ul>
        ) : lista.length === 0 ? (
          <p style={{ padding: '14px 0' }}>Nada pendiente: Vistori puede recibir solicitudes.</p>
        ) : (
          <ul className="todo-list">
            {visibles.map((x, i) => {
              const a = accion(x)
              const puede = user.permisos[a.permiso]
              return (
                <li key={i}>
                  <span className="what">{a.que}</span>
                  {puede ? (
                    <Link to={a.to} className="btn" style={{ gridRow: 'span 2' }}>
                      {a.boton}
                    </Link>
                  ) : (
                    <span style={{ gridRow: 'span 2' }} />
                  )}
                  <span className="why">{a.porque}</span>
                </li>
              )
            })}
          </ul>
        )}
        {lista.length > FILAS_PENDIENTES ? (
          <div style={{ padding: '4px 0 14px' }}>
            <button type="button" className="btn-text" onClick={() => setTodos((v) => !v)}>
              {todos ? 'Ver menos' : `Ver los ${lista.length} pendientes`}
            </button>
          </div>
        ) : null}
      </div>
    </aside>
  )
}

export function PreparacionPage() {
  const user = useAuthStore((s) => s.user)!
  const prep = useRecurso(() => matrizService.preparacion(), [])
  const matriz = useRecurso(() => matrizService.matriz(), [])
  const params = useRecurso(() => parametrosService.listar(), [])
  const limite = Number(params.data?.find((x) => x.clave === 'monto_limite_gg')?.valor ?? NaN) || null

  const top = prep.data?.pendientes[0]
  const topAccion = top ? accion(top) : null
  const reload = () => {
    void prep.reload()
    void matriz.reload()
  }

  return (
    <>
      <PageHeader
        title="Preparación para operar"
        lede={prep.data ? hallazgo(prep.data) : prep.error ? 'No se pudo calcular la preparación.' : <Skel w={420} h={14} />}
        actions={
          topAccion && user.permisos[topAccion.permiso] ? (
            <Link to={topAccion.to} className="btn btn-primary">
              {topAccion.que}
              <ArrowRight aria-hidden="true" />
            </Link>
          ) : null
        }
      />
      <div className="overview">
        <div className="stack">
          <Kpis p={prep.data} />
          <CasosPanel casos={matriz.data} limite={limite} error={matriz.error} onRetry={reload} />
        </div>
        <PendientesRail p={prep.data} user={user} error={prep.error} onRetry={reload} />
      </div>
    </>
  )
}
