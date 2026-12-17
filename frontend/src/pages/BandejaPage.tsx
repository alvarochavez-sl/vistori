import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'

import { bandejaService } from '@/api/service/bandejaService'
import { PageHeader } from '@/components/common/PageHeader'
import { Empty, ErrorState, Skel } from '@/components/common/States'
import { Tabs } from '@/components/common/Tabs'
import type { Bandeja, PasoPorResolver, Resuelta } from '@/types/api/schemas'
import { dayjs, money, plural } from '@/utils/format'
import { ESTADO, nombreSolicitud, VIA } from '@/utils/solicitudes'
import { tipoCorto } from '@/utils/casos'
import { useRecurso } from '@/utils/useRecurso'

type Vista = 'pendientes' | 'resueltas'

const RESPUESTA: Record<Resuelta['accion'], string> = {
  aprobar: 'Aprobaste',
  firmar: 'Firmaste',
  devolver: 'Devolviste',
  rechazar: 'Rechazaste',
  hecho: 'Marcaste como hecho',
  certificar: 'Emitiste el certificado',
}

/** Debajo del paso: el avance en aprobación, o qué pide el paso de cumplimiento. */
function detallePaso(p: PasoPorResolver): string {
  if (p.paso_tipo === 'cumplimiento') {
    if (p.emite_certificado) return 'Cumplimiento · emite el certificado'
    return p.referencia_etiqueta ? `Cumplimiento · captura ${p.referencia_etiqueta.toLowerCase()}` : 'Cumplimiento'
  }
  if (p.requiere_todos) return `Firmas ${p.firmas} de ${p.firmas_total}`
  return p.niveles > 1 ? `Nivel ${p.nivel} de ${p.niveles}` : 'Único nivel'
}

/** Cuánto lleva esperando, en días hábiles, contra el recordatorio y el escalamiento. */
function Espera({ p, params }: { p: PasoPorResolver; params: Bandeja['parametros'] }) {
  const nivel = p.escalado_en ? 'escalada' : p.dias_habiles >= params.dias_recordatorio ? 'tarde' : 'a-tiempo'
  const texto = p.dias_habiles === 0 ? 'Llegó hoy' : plural(p.dias_habiles, 'día hábil', 'días hábiles')
  const nota =
    nivel === 'escalada'
      ? 'Escaló al suplente'
      : nivel === 'tarde'
        ? `Escala a los ${params.dias_escalamiento}`
        : `Desde ${dayjs(p.asignado_en).format('D MMM, HH:mm')}`
  return (
    <span className="wait" data-nivel={nivel}>
      <span className="wait-main">{texto}</span>
      <span className="cell-sub">{nota}</span>
    </span>
  )
}

function resumenTipos(xs: PasoPorResolver[]): string {
  const cumplir = xs.filter((p) => p.paso_tipo === 'cumplimiento').length
  if (!cumplir) return 'tu aprobación'
  if (cumplir === xs.length) return 'que las cumplas'
  return `tu respuesta (${plural(cumplir, 'es de cumplimiento', 'son de cumplimiento')})`
}

function Pendientes({ filas, params }: { filas: PasoPorResolver[]; params: Bandeja['parametros'] }) {
  const navigate = useNavigate()
  return (
    <table className="data-table responsive">
      <thead>
        <tr>
          <th scope="col">Solicitud</th>
          <th scope="col">Cliente</th>
          <th scope="col" className="num">Costo</th>
          <th scope="col">Te toca</th>
          <th scope="col">Esperando</th>
        </tr>
      </thead>
      <tbody>
        {filas.map((p) => {
          const via = VIA[p.via]?.(p.en_nombre_de)
          return (
            <tr key={p.paso_id} className="row-link" onClick={() => navigate(`/solicitudes/${p.id}`, { state: { desde: 'bandeja' } })}>
              <td data-ph="tl">
                <Link to={`/solicitudes/${p.id}`} state={{ desde: 'bandeja' }} className="row-button" onClick={(e) => e.stopPropagation()}>
                  {nombreSolicitud(p)}
                </Link>
                <span className="cell-sub">
                  <span className="mono">{p.folio}</span>
                  {p.subtipo ? ` · ${tipoCorto(p.tipo_clave)}` : ''} · {p.solicitante}
                  {p.agencia ? `, ${p.agencia}` : ''}
                </span>
              </td>
              <td data-ph="hide">
                {p.cliente_nombre}
                {p.ronda > 1 ? <span className="cell-sub">Corregida y reenviada</span> : null}
              </td>
              <td className="num" data-ph="tr">{p.costo_total === null ? <span className="faint">—</span> : money(p.costo_total)}</td>
              <td data-ph="bl">
                {p.paso}
                <span className="cell-sub">
                  {detallePaso(p)}
                  {via ? ` · ${via}` : ''}
                </span>
              </td>
              <td data-ph="br">
                <Espera p={p} params={params} />
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

function Resueltas({ filas }: { filas: Resuelta[] }) {
  const navigate = useNavigate()
  return (
    <table className="data-table responsive">
      <thead>
        <tr>
          <th scope="col">Solicitud</th>
          <th scope="col">Tu respuesta</th>
          <th scope="col" className="num">Costo</th>
          <th scope="col">Cuándo</th>
          <th scope="col">Ahora</th>
        </tr>
      </thead>
      <tbody>
        {filas.map((r) => (
          <tr key={r.historial_id} className="row-link" onClick={() => navigate(`/solicitudes/${r.id}`)}>
            <td data-ph="tl">
              <Link to={`/solicitudes/${r.id}`} className="row-button" onClick={(e) => e.stopPropagation()}>
                {nombreSolicitud(r)}
              </Link>
              <span className="cell-sub">
                <span className="mono">{r.folio}</span> · {r.solicitante}
              </span>
            </td>
            <td data-ph="bl">
              {RESPUESTA[r.accion]}
              {r.paso ? <span className="muted"> · {r.paso}</span> : null}
              {r.comentario ? <span className="cell-sub">“{r.comentario}”</span> : null}
            </td>
            <td className="num" data-ph="hide">{r.costo_total === null ? <span className="faint">—</span> : money(r.costo_total)}</td>
            <td data-ph="br">{dayjs(r.resuelto_en).fromNow()}</td>
            <td data-ph="tr">
              <span className={ESTADO[r.estado].pill}>{ESTADO[r.estado].label}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

type Buscable = { folio: string; cliente_nombre: string | null; solicitante: string; tipo: string; subtipo: string | null }
function filtrar<T extends Buscable>(xs: T[], q: string): T[] {
  const t = q.trim().toLowerCase()
  if (!t) return xs
  return xs.filter((x) => [x.folio, x.cliente_nombre ?? '', x.solicitante, x.tipo, x.subtipo ?? ''].some((v) => v.toLowerCase().includes(t)))
}

export function BandejaPage() {
  const bandeja = useRecurso(() => bandejaService.listar(), [])
  const [vistaSel, setVista] = useState<Vista | null>(null)
  const [q, setQ] = useState('')
  const b = bandeja.data
  const vista: Vista = vistaSel ?? (b && b.pendientes.length === 0 && b.resueltas.length ? 'resueltas' : 'pendientes')

  const pendientes = useMemo(() => filtrar(b?.pendientes ?? [], q), [b, q])
  const resueltas = useMemo(() => filtrar(b?.resueltas ?? [], q), [b, q])

  const tarde = b ? b.pendientes.filter((p) => p.dias_habiles >= b.parametros.dias_recordatorio).length : 0
  const visibles = vista === 'pendientes' ? pendientes : resueltas

  return (
    <>
      <PageHeader
        title="Bandeja"
        lede={
          b ? (
            b.pendientes.length === 0 ? (
              'Nada pendiente. Cuando una solicitud llegue a tu paso, para aprobarla o para cumplirla, aparecerá aquí y en tus avisos.'
            ) : (
              <>
                <strong>{plural(b.pendientes.length, 'solicitud espera', 'solicitudes esperan')}</strong>{' '}
                {resumenTipos(b.pendientes)}
                {tarde ? `; ${plural(tarde, 'pasó', 'pasaron')} del recordatorio de ${plural(b.parametros.dias_recordatorio, 'día hábil', 'días hábiles')}` : ''}.
                {' '}La más antigua va primero.
              </>
            )
          ) : bandeja.error ? null : (
            <Skel w={320} h={14} />
          )
        }
      />

      <Tabs
        label="Bandeja"
        value={vista}
        onChange={setVista}
        items={[
          { key: 'pendientes', label: 'Pendientes', count: b ? b.pendientes.length : undefined },
          { key: 'resueltas', label: 'Resueltas', count: b ? b.resueltas.length : undefined },
        ]}
      />
      <div className="toolbar">
        <span className="count">
          {b ? (vista === 'resueltas' ? 'Últimos 60 días' : plural(visibles.length, 'solicitud', 'solicitudes')) : <Skel w={90} />}
        </span>
        <label className="search">
          <Search aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Folio, cliente o solicitante" aria-label="Buscar" />
        </label>
      </div>

      <section className="panel" aria-label={vista === 'pendientes' ? 'Pendientes' : 'Resueltas'}>
        {bandeja.error ? (
          <ErrorState message={bandeja.error} onRetry={() => void bandeja.reload()} />
        ) : !b ? (
          <table className="data-table">
            <tbody>
              {Array.from({ length: 4 }, (_, i) => (
                <tr key={i}>
                  <td><Skel w={160} /><span className="cell-sub"><Skel w={200} h={12} /></span></td>
                  <td><Skel w={110} /></td>
                  <td className="num"><Skel w={70} /></td>
                  <td><Skel w={120} /></td>
                  <td><Skel w={80} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="table-wrap">
            {visibles.length ? (
              vista === 'pendientes' ? <Pendientes filas={pendientes} params={b.parametros} /> : <Resueltas filas={resueltas} />
            ) : (
              <div style={{ padding: 16 }}>
                <Empty>
                  {q
                    ? `Nada coincide con "${q}".`
                    : vista === 'pendientes'
                      ? 'No tienes nada pendiente.'
                      : 'No has resuelto solicitudes en los últimos 60 días.'}
                </Empty>
              </div>
            )}
          </div>
        )}
      </section>
    </>
  )
}
