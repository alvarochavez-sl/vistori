import { PasswordInput, Textarea, TextInput } from '@mantine/core'
import { Check, CheckCheck } from 'lucide-react'
import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'

import { apiCampos } from '@/api/client'
import { bandejaService, type AccionAprobacion } from '@/api/service/bandejaService'
import { solicitudesService } from '@/api/service/solicitudesService'
import { EmitirCertificado } from '@/components/solicitudes/EmitirCertificado'
import { useAuthStore } from '@/store/authStore'
import { useAvisosStore } from '@/store/avisosStore'
import type { Solicitud } from '@/types/api/schemas'
import { notifyError, notifyOk } from '@/utils/notify'
import { VIA } from '@/utils/solicitudes'

const HECHO: Record<AccionAprobacion, string> = {
  aprobar: 'aprobada',
  devolver: 'devuelta para corrección',
  rechazar: 'rechazada',
  hecho: 'avanzó al siguiente paso',
}

/** Al terminar: vuelve a la bandeja si de ahí vino, o refresca la solicitud. */
function useAlTerminar(onCambio: (s: Solicitud) => void) {
  const navigate = useNavigate()
  const desde = (useLocation().state as { desde?: string } | null)?.desde
  const bandeja = useAuthStore((st) => st.user?.permisos.bandeja ?? false)
  const refrescar = useAvisosStore((st) => st.refrescar)
  return (nuevo: Solicitud) => {
    void refrescar(bandeja)
    if (desde === 'bandeja') navigate('/bandeja')
    else onCambio(nuevo)
  }
}

export function Respuesta(props: { s: Solicitud; onCambio: (s: Solicitud) => void }) {
  return props.s.mi_paso?.tipo === 'cumplimiento' ? <Cumplimiento {...props} /> : <Aprobacion {...props} />
}

/**
 * Lo que ve el aprobador cuando el paso pendiente le toca: aprobar (comentario opcional),
 * devolver o rechazar (con motivo). Rechazar pide confirmación porque termina la solicitud.
 */
function Aprobacion({ s, onCambio }: { s: Solicitud; onCambio: (s: Solicitud) => void }) {
  const paso = s.mi_paso!
  const pasoInfo = s.pasos.find((p) => p.id === paso.id)
  const [comentario, setComentario] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<AccionAprobacion | null>(null)
  const [confirmaRechazo, setConfirmaRechazo] = useState(false)
  const [clave, setClave] = useState('')
  const [claveError, setClaveError] = useState<string | null>(null)
  const caja = useRef<HTMLTextAreaElement>(null)
  const user = useAuthStore((st) => st.user)
  const pideFirma = user?.permisos.firma_clave ?? false
  const terminar = useAlTerminar(onCambio)

  const via = VIA[paso.via]?.(paso.en_nombre_de)
  const faltan = pasoInfo?.faltan_firmas ?? []
  const firmaParcial = paso.requiere_todos && faltan.length > 1
  // Las demás firmas pendientes, sin contar la de quien está viendo (o la del titular que cubre)
  const yo = paso.via === 'titular' ? user?.nombre : `${user?.nombre} (por ${paso.en_nombre_de})`
  const otras = faltan.filter((f) => f !== yo && !(paso.via !== 'titular' && f.includes(`(por ${paso.en_nombre_de})`)))

  async function responder(accion: AccionAprobacion) {
    const texto = comentario.trim()
    if (accion !== 'aprobar' && !texto) {
      setError(accion === 'devolver' ? 'Escribe qué hay que corregir.' : 'Escribe por qué se rechaza.')
      caja.current?.focus()
      return
    }
    if (accion === 'rechazar' && !confirmaRechazo) {
      setConfirmaRechazo(true)
      return
    }
    if (accion === 'aprobar' && pideFirma && !clave) {
      setClaveError('Escribe tu contraseña para firmar.')
      return
    }
    setOcupado(accion)
    try {
      const nuevo = await bandejaService.resolver(paso.id, accion, texto || null, null, accion === 'aprobar' ? clave : null)
      const sigueAqui = nuevo.mi_paso === null && nuevo.pasos.some((p) => p.id === paso.id && p.estado === 'pendiente')
      notifyOk(sigueAqui ? `Firmaste ${s.folio}; falta la firma de los demás.` : `${s.folio} ${HECHO[accion]}.`)
      setClave('')
      terminar(nuevo)
    } catch (e) {
      const campos = apiCampos(e)
      setError(campos.comentario ?? null)
      if (campos.clave) setClaveError(campos.clave)
      notifyError(e)
      setConfirmaRechazo(false)
    } finally {
      setOcupado(null)
    }
  }

  return (
    <section className="panel form-panel respuesta" aria-labelledby="resp-h">
      <div>
        <h2 id="resp-h">Te toca responder</h2>
        <p className="muted">
          {paso.nombre}
          {via ? ` · ${via}` : ''}
          {paso.requiere_todos
            ? ` · Firman todos: ${otras.length ? `falta tu firma y la de ${otras.join(', ')}` : 'sólo falta tu firma'}`
            : ''}
        </p>
      </div>
      <Textarea
        ref={caja}
        label="Comentario"
        description="Opcional para aprobar. Para devolver o rechazar, quien la capturó lo leerá."
        value={comentario}
        onChange={(e) => {
          setComentario(e.currentTarget.value)
          if (error) setError(null)
          setConfirmaRechazo(false)
        }}
        error={error}
        maxLength={1000}
        autosize
        minRows={2}
        maxRows={6}
      />
      {pideFirma ? (
        <PasswordInput
          label="Contraseña para firmar"
          description="Confirma tu identidad para aprobar."
          value={clave}
          error={claveError}
          onChange={(e) => { setClave(e.currentTarget.value); if (claveError) setClaveError(null) }}
          maxLength={200}
          autoComplete="off"
        />
      ) : null}
      <div className="respuesta-actions">
        <button type="button" className="btn btn-primary" onClick={() => void responder('aprobar')} disabled={ocupado !== null}>
          <Check aria-hidden="true" />
          {ocupado === 'aprobar' ? 'Guardando…' : firmaParcial ? 'Firmar' : 'Aprobar'}
        </button>
        <button type="button" className="btn" onClick={() => void responder('devolver')} disabled={ocupado !== null}>
          {ocupado === 'devolver' ? 'Devolviendo…' : 'Devolver para corrección'}
        </button>
        <button
          type="button"
          className={confirmaRechazo ? 'btn btn-danger' : 'btn btn-ghost danger-text'}
          onClick={() => void responder('rechazar')}
          disabled={ocupado !== null}
        >
          {ocupado === 'rechazar' ? 'Rechazando…' : confirmaRechazo ? 'Sí, rechazar' : 'Rechazar'}
        </button>
      </div>
      <p className="cell-sub" role={confirmaRechazo ? 'alert' : undefined}>
        {confirmaRechazo
          ? 'Rechazar termina la solicitud y no se puede reabrir. Si sólo hay que corregir algo, devuélvela.'
          : 'Devolver la regresa a quien la capturó; al reenviarla empieza otra vez desde el primer nivel. Rechazar la termina.'}
      </p>
    </section>
  )
}

/**
 * Paso de cumplimiento (pedido, instalación, descuento, Caja): se marca como hecho con su
 * número de referencia, o se rechaza si no se puede cumplir. El de Mazda Care pide antes el certificado.
 */
function Cumplimiento({ s, onCambio }: { s: Solicitud; onCambio: (s: Solicitud) => void }) {
  const paso = s.mi_paso!
  const [referencia, setReferencia] = useState('')
  const [comentario, setComentario] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState<'hecho' | 'rechazar' | null>(null)
  const [confirmaRechazo, setConfirmaRechazo] = useState(false)
  const [clave, setClave] = useState('')
  const [claveError, setClaveError] = useState<string | null>(null)
  const caja = useRef<HTMLTextAreaElement>(null)
  const pideFirma = useAuthStore((st) => st.user?.permisos.firma_clave ?? false)
  const terminar = useAlTerminar(onCambio)
  const via = VIA[paso.via]?.(paso.en_nombre_de)
  const faltaCertificado = paso.emite_certificado && !s.certificado
  const etiqueta = paso.referencia_etiqueta ?? 'Referencia'

  async function responder(accion: 'hecho' | 'rechazar') {
    const texto = comentario.trim()
    if (accion === 'rechazar' && !texto) {
      setError('Escribe por qué no se puede cumplir.')
      caja.current?.focus()
      return
    }
    if (accion === 'rechazar' && !confirmaRechazo) {
      setConfirmaRechazo(true)
      return
    }
    if (accion === 'hecho' && pideFirma && !clave) {
      setClaveError('Escribe tu contraseña para firmar.')
      return
    }
    setOcupado(accion)
    try {
      const nuevo = await bandejaService.resolver(paso.id, accion, texto || null, referencia.trim() || null,
        accion === 'hecho' ? clave : null)
      notifyOk(
        accion === 'rechazar'
          ? `${s.folio} rechazada.`
          : nuevo.estado === 'cerrada'
            ? `${s.folio} cerrada: era el último paso.`
            : `${paso.nombre} listo en ${s.folio}.`,
      )
      setClave('')
      terminar(nuevo)
    } catch (e) {
      const campos = apiCampos(e)
      setError(campos.comentario ?? null)
      if (campos.clave) setClaveError(campos.clave)
      notifyError(e)
      setConfirmaRechazo(false)
    } finally {
      setOcupado(null)
    }
  }

  return (
    <section className="panel form-panel respuesta" aria-labelledby="resp-h">
      <div>
        <h2 id="resp-h">Te toca: {paso.nombre}</h2>
        <p className="muted">
          La solicitud ya está aprobada. Márcalo como hecho cuando esté listo{via ? ` · ${via}` : ''}.
        </p>
      </div>

      {faltaCertificado ? (
        <EmitirCertificado s={s} onEmitido={() => void solicitudesService.detalle(s.id).then(onCambio).catch(notifyError)} />
      ) : null}

      {paso.emite_certificado && s.certificado ? (
        <p className="tl-note">
          Certificado <span className="mono">{s.certificado.folio}</span> emitido. Captura el número de pedido y marca el paso como hecho.
        </p>
      ) : null}

      <div className="form-grid">
        <TextInput
          label={etiqueta}
          description="Queda en el historial de la solicitud."
          value={referencia}
          maxLength={60}
          disabled={faltaCertificado}
          onChange={(e) => setReferencia(e.currentTarget.value)}
        />
      </div>
      <Textarea
        ref={caja}
        label="Comentario"
        description="Opcional para marcar como hecho. Para rechazar, quien la capturó lo leerá."
        value={comentario}
        onChange={(e) => {
          setComentario(e.currentTarget.value)
          if (error) setError(null)
          setConfirmaRechazo(false)
        }}
        error={error}
        maxLength={1000}
        autosize
        minRows={2}
        maxRows={6}
      />
      {pideFirma ? (
        <PasswordInput
          label="Contraseña para firmar"
          description="Confirma tu identidad para marcar el paso como hecho."
          value={clave}
          error={claveError}
          disabled={faltaCertificado}
          onChange={(e) => { setClave(e.currentTarget.value); if (claveError) setClaveError(null) }}
          maxLength={200}
          autoComplete="off"
        />
      ) : null}
      <div className="respuesta-actions">
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void responder('hecho')}
          disabled={ocupado !== null || faltaCertificado}
        >
          <CheckCheck aria-hidden="true" />
          {ocupado === 'hecho' ? 'Guardando…' : 'Marcar como hecho'}
        </button>
        <button
          type="button"
          className={confirmaRechazo ? 'btn btn-danger' : 'btn btn-ghost danger-text'}
          onClick={() => void responder('rechazar')}
          disabled={ocupado !== null}
        >
          {ocupado === 'rechazar' ? 'Rechazando…' : confirmaRechazo ? 'Sí, rechazar' : 'Rechazar'}
        </button>
      </div>
      <p className="cell-sub" role={confirmaRechazo ? 'alert' : undefined}>
        {confirmaRechazo
          ? 'Rechazar termina la solicitud aunque ya esté aprobada, y no se puede reabrir.'
          : faltaCertificado
            ? 'Emite primero el certificado; después podrás marcar el paso como hecho.'
            : 'Al marcarlo como hecho avisa al siguiente responsable; si es el último paso, la solicitud se cierra.'}
      </p>
    </section>
  )
}
