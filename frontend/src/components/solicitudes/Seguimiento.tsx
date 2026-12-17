import { Check, CornerUpLeft, X } from 'lucide-react'

import type { PasoPrevisto, PasoSolicitud, Solicitud } from '@/types/api/schemas'
import { dayjs, money } from '@/utils/format'
import { PASO } from '@/utils/solicitudes'

/** Avance compacto para la lista: un segmento por paso que aplica. */
export function Avance({ hechos, total, estado }: { hechos: number; total: number; estado: string }) {
  if (total === 0) return null
  const terminal = estado === 'rechazada' || estado === 'cancelada'
  return (
    <span className="progress" role="img" aria-label={`${hechos} de ${total} pasos`}>
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className="progress-seg"
          data-on={i < hechos || undefined}
          data-now={(!terminal && i === hechos) || undefined}
          data-stop={(terminal && i === hechos) || undefined}
        />
      ))}
    </span>
  )
}

function cuando(iso: string | null) {
  if (!iso) return null
  const d = dayjs(iso)
  return <time dateTime={iso} title={d.format('D MMM YYYY, HH:mm')}>{d.fromNow()}</time>
}

function Icono({ estado }: { estado: PasoSolicitud['estado'] }) {
  if (estado === 'aprobado' || estado === 'hecho') return <Check aria-hidden="true" />
  if (estado === 'rechazado') return <X aria-hidden="true" />
  if (estado === 'devuelto') return <CornerUpLeft aria-hidden="true" />
  return null
}

/**
 * La línea de tiempo de una solicitud enviada: un renglón por paso de la ronda vigente.
 * Círculo = aprobación, rombo = cumplimiento; relleno = resuelto; anillo = le toca ahora.
 */
export function Seguimiento({ s }: { s: Solicitud }) {
  const enviada = [...s.historial].reverse().find((h) => h.accion === 'enviar')
  return (
    <ol className="timeline">
      <li className="tl-item" data-estado="hecho">
        <span className="tl-node" data-kind="inicio" aria-hidden="true"><Check /></span>
        <div className="tl-body">
          <div className="tl-title">Enviada</div>
          <div className="tl-meta">
            {enviada?.usuario ?? s.solicitante} · {cuando(enviada?.creado_en ?? s.enviado_en)}
          </div>
        </div>
      </li>
      {s.pasos.map((p) => {
        const quien =
          p.estado === 'pendiente'
            ? p.personas.length
              ? `Lo tiene ${p.personas.join(', ')}`
              : 'Nadie tiene este rol todavía'
            : p.resuelto_por
        return (
          <li key={p.id} className="tl-item" data-estado={p.estado}>
            <span className="tl-node" data-kind={p.tipo} aria-hidden="true">
              <Icono estado={p.estado} />
            </span>
            <div className="tl-body">
              <div className="tl-title">
                {p.nombre}
                <span className="tl-state">{PASO[p.estado]}</span>
              </div>
              <div className="tl-meta">
                {p.rol_nombre}
                {quien ? <> · {quien}</> : null}
                {p.estado === 'pendiente' && p.asignado_en ? (
                  <>
                    {' · '}desde {cuando(p.asignado_en)}
                    {p.dias_habiles ? ` (${p.dias_habiles} ${p.dias_habiles === 1 ? 'día hábil' : 'días hábiles'})` : ''}
                  </>
                ) : null}
                {p.resuelto_en ? <> · {cuando(p.resuelto_en)}</> : null}
              </div>
              {p.firmas.length || (p.faltan_firmas && p.faltan_firmas.length) ? (
                <div className="tl-note">
                  {p.firmas.map((f) => (f.firmo === f.titular ? `Firmó ${f.firmo}` : `Firmó ${f.firmo} por ${f.titular}`)).join(' · ')}
                  {p.firmas.length && p.faltan_firmas?.length ? ' · ' : ''}
                  {p.faltan_firmas?.length ? `Falta: ${p.faltan_firmas.join(', ')}` : ''}
                </div>
              ) : null}
              {p.estado === 'pendiente' && p.escalado_en ? (
                <div className="tl-note tl-alert">Escaló a los suplentes {cuando(p.escalado_en)} por falta de respuesta.</div>
              ) : p.estado === 'pendiente' && p.recordado_en ? (
                <div className="tl-note">Se envió un recordatorio {cuando(p.recordado_en)}.</div>
              ) : null}
              {p.estado === 'omitido' && p.usa_limite_monto ? (
                <div className="tl-note">
                  El costo no rebasa {s.limite_monto ? money(s.limite_monto) : 'el límite'}: basta con el nivel anterior.
                </div>
              ) : null}
              {p.referencia ? (
                <div className="tl-note">
                  {p.referencia_etiqueta ?? 'Referencia'}: <span className="mono">{p.referencia}</span>
                </div>
              ) : null}
              {p.comentario ? <blockquote className="tl-comment">{p.comentario}</blockquote> : null}
            </div>
          </li>
        )
      })}
    </ol>
  )
}

/** La ruta que tomará un borrador si se envía con el costo actual. */
export function RutaPrevista({ pasos, limite }: { pasos: PasoPrevisto[]; limite: number | null }) {
  const primero = pasos.find((p) => p.aplica)
  return (
    <ol className="timeline compact">
      {pasos.map((p) => {
        const sinNadie = p.personas.length === 0
        return (
          <li key={p.orden} className="tl-item" data-estado={p.aplica ? (p === primero ? 'siguiente' : 'en_espera') : 'omitido'}>
            <span className="tl-node" data-kind={p.tipo} data-gap={(p.aplica && sinNadie) || undefined} aria-hidden="true" />
            <div className="tl-body">
              <div className="tl-title">{p.nombre}</div>
              <div className="tl-meta">
                {!p.aplica
                  ? `No aplica: el costo no rebasa ${limite ? money(limite) : 'el límite'}`
                  : sinNadie
                    ? `${p.rol_nombre} · sin titular todavía`
                    : `${p.personas.join(', ')}${p.requiere_todos ? ' · firman todos' : ''}`}
              </div>
            </div>
          </li>
        )
      })}
    </ol>
  )
}
