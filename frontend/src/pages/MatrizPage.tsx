import { Switch } from '@mantine/core'
import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'

import { matrizService } from '@/api/service/matrizService'
import { parametrosService } from '@/api/service/parametrosService'
import { PageHeader } from '@/components/common/PageHeader'
import { Empty, ErrorState, Skel } from '@/components/common/States'
import { Tabs } from '@/components/common/Tabs'
import { RouteLegend, RouteLine } from '@/components/matriz/RouteLine'
import { useAuthStore } from '@/store/authStore'
import type { Caso } from '@/types/api/schemas'
import { camposDelCaso, tipoCorto } from '@/utils/casos'
import { int, money, plural } from '@/utils/format'
import { notifyError, notifyOk } from '@/utils/notify'
import { useRecurso } from '@/utils/useRecurso'

type Filtro = 'todos' | 'ACC_VENTA' | 'CORTESIA' | 'FACT_OI' | 'TRASLADO'
const TIPOS: Filtro[] = ['ACC_VENTA', 'CORTESIA', 'FACT_OI', 'TRASLADO']

function FilaCaso({ c, limite, admin, resaltado, onActivo }: {
  c: Caso
  limite: number | null
  admin: boolean
  resaltado: boolean
  onActivo: (c: Caso, activo: boolean) => void
}) {
  const campos = camposDelCaso(c)
  return (
    <tr id={`caso-${c.clave}`} aria-current={resaltado || undefined} className={resaltado ? 'is-current' : undefined}>
      <td data-ph="tl">
        <span className="cell-main">{c.subtipo ?? c.tipo}</span>
        <span className="cell-sub">
          {c.subtipo ? tipoCorto(c.tipo_clave) : 'Sin subtipo'} · <span className="mono">{c.clave}</span>
        </span>
      </td>
      <td data-ph="row">
        <RouteLine pasos={c.activo ? c.pasos : []} labeled limite={limite} />
      </td>
      <td data-ph="hide">
        <span className="cell-sub" style={{ marginTop: 0 }} title={campos.join(', ')}>
          {campos.slice(0, 4).join(', ')}
          {campos.length > 4 ? ` y ${campos.length - 4} más` : ''}
        </span>
      </td>
      <td className="num" data-ph="br">
        {c.hist_solicitudes === null ? <span className="faint">Pocas</span> : int(c.hist_solicitudes)}
        {c.hist_monto ? <span className="cell-sub">{money(c.hist_monto)}</span> : null}
      </td>
      <td data-ph="tr">
        {!c.activo ? (
          <span className="pill">Inactivo</span>
        ) : c.listo ? (
          <span className="pill pill-positive">Lista</span>
        ) : (
          <span className="pill">Falta {c.faltan.join(', ')}</span>
        )}
      </td>
      {admin ? (
        <td data-ph="bl">
          <Switch
            checked={c.activo}
            onChange={(e) => onActivo(c, e.currentTarget.checked)}
            aria-label={`${c.activo ? 'Desactivar' : 'Activar'} ${c.subtipo ?? c.tipo}`}
          />
        </td>
      ) : null}
    </tr>
  )
}

export function MatrizPage() {
  const user = useAuthStore((s) => s.user)!
  const admin = user.permisos.admin
  const [params] = useSearchParams()
  const casoParam = params.get('caso')
  const matriz = useRecurso(() => matrizService.matriz(), [])
  const parametros = useRecurso(() => parametrosService.listar(), [])
  const limite = Number(parametros.data?.find((x) => x.clave === 'monto_limite_gg')?.valor ?? NaN) || null
  const [filtroSel, setFiltro] = useState<Filtro | null>(null)

  const casos = matriz.data
  const mostrarMonto = casos?.some((c) => c.activo && c.pasos.some((p) => p.usa_limite_monto)) ?? false
  const mostrarFirmaMultiple = casos?.some((c) => c.activo && c.pasos.some((p) => p.requiere_todos)) ?? false
  const resaltado = casoParam ?? null
  const casoResaltado = casos?.find((x) => x.clave === resaltado) ?? null
  // Si llega ?caso=, se abre en su tipo
  const filtro: Filtro = filtroSel ?? (casoResaltado ? (casoResaltado.tipo_clave as Filtro) : 'todos')

  // ...y se trae a la vista
  useEffect(() => {
    const c = casoResaltado
    if (!c) return
    requestAnimationFrame(() => document.getElementById(`caso-${c.clave}`)?.scrollIntoView({ block: 'center' }))
  }, [casoResaltado])

  const tabs = useMemo(
    () => [
      { key: 'todos' as Filtro, label: 'Todos', count: casos?.length },
      ...TIPOS.map((t) => ({ key: t, label: tipoCorto(t), count: casos?.filter((c) => c.tipo_clave === t).length })),
    ],
    [casos],
  )
  const visibles = (casos ?? []).filter((c) => filtro === 'todos' || c.tipo_clave === filtro)
  const listos = casos?.filter((c) => c.activo && c.listo).length ?? 0
  const activos = casos?.filter((c) => c.activo).length ?? 0
  const totalHist = visibles.reduce((s, c) => s + (c.hist_solicitudes ?? 0), 0)

  async function cambiarActivo(c: Caso, activo: boolean) {
    matriz.mutate((prev) => prev?.map((x) => (x.id === c.id ? { ...x, activo } : x)) ?? prev)
    try {
      await matrizService.cambiarActivoCaso(c.id, activo)
      notifyOk(`${c.subtipo ?? c.tipo}: ${activo ? 'activo' : 'inactivo'}`)
      void matriz.reload()
    } catch (e) {
      matriz.mutate((prev) => prev?.map((x) => (x.id === c.id ? { ...x, activo: !activo } : x)) ?? prev)
      notifyError(e)
    }
  }

  return (
    <>
      <PageHeader
        title="Matriz de aprobación"
        lede={
          casos ? (
            <>
              {listos} de {activos} casos activos tienen a alguien en cada paso de su ruta. La ruta se toma al enviar la
              solicitud; cambiarla no afecta las que ya van en curso.
            </>
          ) : matriz.error ? null : (
            <Skel w={460} h={14} />
          )
        }
      />
      <Tabs items={tabs} value={filtro} onChange={setFiltro} label="Tipo de solicitud" />
      <div className="toolbar">
        <span className="count">
          {casos ? `${plural(visibles.length, 'caso')} · ${int(totalHist)} solicitudes en el histórico` : <Skel w={220} />}
        </span>
      </div>
      <section className="panel" aria-label="Casos">
        {matriz.error ? (
          <ErrorState message={`No se pudo cargar la matriz. ${matriz.error}`} onRetry={matriz.reload} />
        ) : (
          <div className="table-wrap">
            <table className="data-table responsive">
              <thead>
                <tr>
                  <th scope="col">Caso</th>
                  <th scope="col">Ruta de aprobación</th>
                  <th scope="col">Qué se captura</th>
                  <th scope="col" className="num">Solicitudes</th>
                  <th scope="col">Estado</th>
                  {admin ? <th scope="col">Activo</th> : null}
                </tr>
              </thead>
              <tbody>
                {casos === null
                  ? Array.from({ length: 8 }, (_, i) => (
                      <tr key={i}>
                        <td><Skel w={170} /><span className="cell-sub"><Skel w={110} h={12} /></span></td>
                        <td><Skel w={260} h={12} /></td>
                        <td><Skel w={200} h={12} /></td>
                        <td className="num"><Skel w={36} /></td>
                        <td><Skel w={64} h={20} /></td>
                        {admin ? <td><Skel w={34} h={18} /></td> : null}
                      </tr>
                    ))
                  : visibles.map((c) => (
                      <FilaCaso
                        key={c.id}
                        c={c}
                        limite={limite}
                        admin={admin}
                        resaltado={c.clave === resaltado}
                        onActivo={cambiarActivo}
                      />
                    ))}
              </tbody>
            </table>
            {casos && visibles.length === 0 ? <Empty>No hay casos de este tipo.</Empty> : null}
          </div>
        )}
        <div className="panel-foot">
          <RouteLegend limite={limite} mostrarMonto={mostrarMonto} mostrarFirmaMultiple={mostrarFirmaMultiple} />
        </div>
      </section>
    </>
  )
}
