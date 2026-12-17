import { SegmentedControl } from '@mantine/core'
import { Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { solicitudesService } from '@/api/service/solicitudesService'
import { PageHeader } from '@/components/common/PageHeader'
import { Empty, ErrorState, Skel } from '@/components/common/States'
import { Tabs } from '@/components/common/Tabs'
import { Avance } from '@/components/solicitudes/Seguimiento'
import { useAuthStore } from '@/store/authStore'
import type { SolicitudResumen } from '@/types/api/schemas'
import { dayjs, money, plural } from '@/utils/format'
import { ESTADO, GRUPO, nombreSolicitud, puedeCapturar, type Grupo } from '@/utils/solicitudes'
import { tipoCorto } from '@/utils/casos'
import { useRecurso } from '@/utils/useRecurso'

/** Qué pasa con la solicitud ahora, en una línea */
function situacion(s: SolicitudResumen): string {
  switch (s.estado) {
    case 'borrador':
      return 'Sin enviar'
    case 'devuelta':
      return s.ultima_accion?.usuario ? `${s.ultima_accion.usuario} pidió cambios` : 'Pidieron cambios'
    case 'en_aprobacion':
    case 'en_cumplimiento': {
      const p = s.paso_actual
      if (!p) return 'En curso'
      const quien = p.personas.length ? p.personas.join(', ') : `${p.rol} (sin titular)`
      return `${p.nombre} · ${quien}`
    }
    case 'cerrada':
      return `Cerrada ${s.cerrado_en ? dayjs(s.cerrado_en).fromNow() : ''}`
    case 'rechazada':
      return s.ultima_accion?.usuario ? `Rechazada por ${s.ultima_accion.usuario}` : 'Rechazada'
    case 'cancelada':
      return 'Cancelada'
  }
}

export function SolicitudesPage() {
  const user = useAuthStore((s) => s.user)!
  const navigate = useNavigate()
  const [alcance, setAlcance] = useState<'mias' | 'todas'>('mias')
  const lista = useRecurso(() => solicitudesService.listar(alcance), [alcance])
  const [grupoSel, setGrupo] = useState<Grupo | null>(null)
  const [q, setQ] = useState('')
  const captura = puedeCapturar(user)

  const todas = useMemo(() => lista.data ?? [], [lista.data])
  const cuenta = (g: Exclude<Grupo, 'todas'>) => todas.filter((s) => GRUPO[g].includes(s.estado)).length
  const porAtender = cuenta('atender')
  // Abre donde hay algo que hacer: primero lo que espera al solicitante
  const grupo: Grupo = grupoSel ?? (porAtender ? 'atender' : cuenta('curso') ? 'curso' : 'todas')

  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase()
    return todas
      .filter((s) => grupo === 'todas' || GRUPO[grupo].includes(s.estado))
      .filter(
        (s) =>
          !t ||
          [s.folio, s.cliente_nombre ?? '', s.vin ?? '', s.tipo, s.subtipo ?? '', s.solicitante].some((x) =>
            x.toLowerCase().includes(t),
          ),
      )
  }, [todas, grupo, q])

  const devueltas = todas.filter((s) => s.estado === 'devuelta').length
  const enCurso = cuenta('curso')

  return (
    <>
      <PageHeader
        title={alcance === 'todas' ? 'Solicitudes' : 'Mis solicitudes'}
        lede={
          lista.data ? (
            todas.length === 0 ? (
              'Aquí verás cada solicitud que envíes y en qué paso va.'
            ) : devueltas ? (
              <>
                <strong>{plural(devueltas, 'solicitud devuelta', 'solicitudes devueltas')}</strong> para corrección
                {enCurso ? `; ${plural(enCurso, 'más en curso', 'más en curso')}` : ''}.
              </>
            ) : (
              <>
                {plural(enCurso, 'en curso', 'en curso')}
                {porAtender ? `, ${plural(porAtender, 'borrador sin enviar', 'borradores sin enviar')}` : ''}.
              </>
            )
          ) : lista.error ? null : (
            <Skel w={300} h={14} />
          )
        }
        actions={
          captura ? (
            <Link to="/solicitudes/nueva" className="btn btn-primary">
              <Plus aria-hidden="true" />
              Nueva solicitud
            </Link>
          ) : null
        }
      />

      <Tabs
        label="Estado"
        value={grupo}
        onChange={setGrupo}
        items={[
          { key: 'atender', label: 'Por atender', count: lista.data ? porAtender : undefined },
          { key: 'curso', label: 'En curso', count: lista.data ? enCurso : undefined },
          { key: 'terminadas', label: 'Terminadas', count: lista.data ? cuenta('terminadas') : undefined },
          { key: 'todas', label: 'Todas', count: lista.data ? todas.length : undefined },
        ]}
      />
      <div className="toolbar">
        <span className="count">{lista.data ? plural(visibles.length, 'solicitud', 'solicitudes') : <Skel w={90} />}</span>
        <div className="toolbar-right">
          {user.permisos.admin ? (
            <SegmentedControl
              size="xs"
              value={alcance}
              onChange={(v) => setAlcance(v as 'mias' | 'todas')}
              data={[
                { value: 'mias', label: 'Mías' },
                { value: 'todas', label: user.es_superadmin ? 'Todas' : `Todas de ${user.marca ?? 'la marca'}` },
              ]}
            />
          ) : null}
          <label className="search">
            <Search aria-hidden="true" />
            <input value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder="Folio, cliente o VIN" aria-label="Buscar solicitudes" />
          </label>
        </div>
      </div>

      <section className="panel" aria-label="Solicitudes">
        {lista.error ? (
          <ErrorState message={`No se pudieron cargar las solicitudes. ${lista.error}`} onRetry={lista.reload} />
        ) : (
          <div className="table-wrap">
            <table className="data-table responsive">
              <thead>
                <tr>
                  <th scope="col">Solicitud</th>
                  <th scope="col">Cliente</th>
                  <th scope="col" className="num">Costo</th>
                  <th scope="col">Dónde va</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {lista.data === null
                  ? Array.from({ length: 6 }, (_, i) => (
                      <tr key={i}>
                        <td><Skel w={150} /><span className="cell-sub"><Skel w={110} h={12} /></span></td>
                        <td><Skel w={140} /></td>
                        <td className="num"><Skel w={70} /></td>
                        <td><Skel w={90} h={6} /><span className="cell-sub"><Skel w={180} h={12} /></span></td>
                        <td><Skel w={80} h={20} /></td>
                      </tr>
                    ))
                  : visibles.map((s) => (
                      <tr key={s.id} className="row-link" onClick={() => navigate(`/solicitudes/${s.id}`)}>
                        <td data-ph="tl">
                          <Link to={`/solicitudes/${s.id}`} className="row-button" onClick={(e) => e.stopPropagation()}>
                            {nombreSolicitud(s)}
                          </Link>
                          <span className="cell-sub">
                            <span className="mono">{s.folio}</span>{s.subtipo ? ` · ${tipoCorto(s.tipo_clave)}` : null}
                            {alcance === 'todas' ? ` · ${s.solicitante}` : ''}
                          </span>
                        </td>
                        <td data-ph="hide">{s.cliente_nombre ?? <span className="faint">Sin capturar</span>}</td>
                        <td className="num" data-ph="br">{s.costo_total === null ? <span className="faint">—</span> : money(s.costo_total)}</td>
                        <td data-ph="bl">
                          {s.estado !== 'devuelta' ? <Avance hechos={s.pasos_hechos} total={s.pasos_total} estado={s.estado} /> : null}
                          <span className="cell-sub">{situacion(s)}</span>
                        </td>
                        <td data-ph="tr">
                          <span className={ESTADO[s.estado].pill}>{ESTADO[s.estado].label}</span>
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
            {lista.data && visibles.length === 0 ? (
              <Empty>
                {q
                  ? `Nada coincide con "${q}".`
                  : todas.length === 0
                    ? captura
                      ? 'Todavía no hay solicitudes. Empieza con "Nueva solicitud".'
                      : 'Todavía no hay solicitudes.'
                    : 'No hay solicitudes en este grupo.'}
              </Empty>
            ) : null}
          </div>
        )}
      </section>
    </>
  )
}
