import { Modal, Textarea } from '@mantine/core'
import { Check, CircleAlert, FileBadge, Send } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'

import { apiCampos } from '@/api/client'
import { certificadosService } from '@/api/service/certificadosService'
import { solicitudesService, type ValoresSolicitud } from '@/api/service/solicitudesService'
import { PageHeader } from '@/components/common/PageHeader'
import { ErrorState, Skel } from '@/components/common/States'
import {
  Accesorios, Campo, Documentos, ordenDetalle, type FilaAccesorio, UNIDAD, type Valores,
} from '@/components/solicitudes/Formulario'
import { Respuesta } from '@/components/solicitudes/Respuesta'
import { RutaPrevista, Seguimiento } from '@/components/solicitudes/Seguimiento'
import type { OpcionesCaptura, Solicitud } from '@/types/api/schemas'
import { dayjs, longDate, money } from '@/utils/format'
import { notifyError, notifyOk } from '@/utils/notify'
import { useAvisosStore } from '@/store/avisosStore'
import { ACCION, ESTADO, nombreSolicitud } from '@/utils/solicitudes'
import { useRecurso } from '@/utils/useRecurso'
import { ClienteYVin } from '@/components/solicitudes/ClienteQbi'

/** Orden en pantalla: Cliente y unidad, luego Detalle según el caso */
const ordenPantalla = (s: Solicitud) => [...UNIDAD, ...ordenDetalle(s)]

function valoresDe(s: Solicitud): Valores {
  const v: Valores = {}
  for (const c of s.columnas) {
    const x = (s as unknown as Record<string, unknown>)[c]
    v[c] = typeof x === 'string' || typeof x === 'number' ? x : null
  }
  return v
}

function filasDe(s: Solicitud): FilaAccesorio[] {
  return s.accesorios.length ? s.accesorios.map((a) => ({ accesorio: a.accesorio, costo: a.costo })) : [{ accesorio: '', costo: '' }]
}

const filaLlena = (f: FilaAccesorio) => f.accesorio.trim() !== '' || f.costo !== ''

/** Lo que falta para enviar, calculado con lo que hay en pantalla (la API lo vuelve a revisar al enviar). */
function faltanLocal(s: Solicitud, v: Valores, filas: FilaAccesorio[], minMotivo: number): string[] {
  const vacio = (k: string) => v[k] === null || v[k] === '' || v[k] === undefined
  const f: string[] = []
  if (vacio('cliente_nombre')) f.push('cliente_nombre')
  if (s.requiere_vin && (vacio('vin') || String(v.vin).length !== 17)) f.push('vin')
  if (s.pide_departamento && vacio('departamento_id')) f.push('departamento_id')
  if (!s.calcula_total && !s.permite_costo_cero && (vacio('costo_total') || (v.costo_total === 0 && !s.permite_costo_cero))) f.push('costo_total')
  for (const c of s.campos) {
    if (c === 'accesorios') {
      if (!filas.some((x) => x.accesorio.trim() && typeof x.costo === 'number' && x.costo > 0)) f.push(c)
    } else if (c.startsWith('archivo:')) {
      if (!s.archivos.some((a) => `archivo:${a.tipo}` === c)) f.push(c)
    } else if (c === 'motivo') {
      if (String(v.motivo ?? '').trim().length < minMotivo) f.push(c)
    } else if (vacio(c)) {
      f.push(c)
    }
  }
  // En el orden en que aparecen en pantalla
  const orden = ordenPantalla(s)
  const lugar = (c: string) => {
    const i = orden.indexOf(c)
    return i >= 0 ? i : 1000
  }
  return f.sort((a, b) => lugar(a) - lugar(b))
}

function enfocar(campo: string) {
  const el = document.getElementById(`campo-${campo}`)
  el?.scrollIntoView({ block: 'center' })
  const foco = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? el : el?.querySelector<HTMLElement>('input, textarea, button')
  foco?.focus()
}

// ---------------------------------------------------------------------------
// Borrador o devuelta: el formulario
// ---------------------------------------------------------------------------
function Captura({ s, opciones, onCambio }: { s: Solicitud; opciones: OpcionesCaptura; onCambio: (s: Solicitud) => void }) {
  const [valores, setValores] = useState<Valores>(() => valoresDe(s))
  const [filas, setFilas] = useState<FilaAccesorio[]>(() => filasDe(s))
  const [sucio, setSucio] = useState(false)
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [ocupado, setOcupado] = useState<'guardar' | 'enviar' | null>(null)
  const [intento, setIntento] = useState(false)
  const minMotivo = opciones.parametros.motivo_min_caracteres
  const et = opciones.etiquetas

  // Aviso al salir con cambios sin guardar
  useEffect(() => {
    if (!sucio) return
    const h = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', h)
    return () => window.removeEventListener('beforeunload', h)
  }, [sucio])

  const set = (k: string, v: Valores[string]) => {
    setValores((p) => ({ ...p, [k]: v }))
    setErrores((p) => {
      if (!p[k]) return p
      const { [k]: _, ...resto } = p
      return resto
    })
    setSucio(true)
  }

  const faltan = faltanLocal(s, valores, filas, minMotivo)
  const totalAcc = filas.reduce((t, f) => t + (typeof f.costo === 'number' ? f.costo : 0), 0)

  function payload(): ValoresSolicitud {
    const p: ValoresSolicitud = {}
    for (const c of s.columnas) p[c] = valores[c] ?? null
    if (s.calcula_total) {
      p.accesorios = filas.filter(filaLlena).map((f) => ({ accesorio: f.accesorio, costo: f.costo === '' ? 0 : f.costo }))
    }
    return p
  }

  async function guardar(avisar = true): Promise<Solicitud | null> {
    setOcupado('guardar')
    try {
      const nuevo = await solicitudesService.guardar(s.id, payload())
      setSucio(false)
      setErrores({})
      onCambio(nuevo)
      if (avisar) notifyOk('Borrador guardado')
      return nuevo
    } catch (e) {
      setErrores(apiCampos(e))
      notifyError(e)
      return null
    } finally {
      setOcupado(null)
    }
  }

  async function enviar() {
    setIntento(true)
    if (faltan.length) {
      enfocar(faltan[0])
      return
    }
    const guardado = sucio ? await guardar(false) : s
    if (!guardado) return
    setOcupado('enviar')
    try {
      const enviado = await solicitudesService.enviar(s.id)
      const p = enviado.paso_actual
      notifyOk(`${enviado.folio} enviada${p ? `: ahora la tiene ${p.personas.join(', ') || p.rol}` : ''}`)
      setSucio(false)
      onCambio(enviado)
    } catch (e) {
      setErrores(apiCampos(e))
      notifyError(e)
    } finally {
      setOcupado(null)
    }
  }

  const errorDe = (c: string) => errores[c] ?? (intento && faltan.includes(c) ? 'Falta este dato.' : undefined)
  const campo = (c: string) => (
    <Campo
      nombre={c}
      etiqueta={et[c] ?? c}
      valor={valores[c] ?? null}
      error={errorDe(c)}
      onChange={(v) => set(c, v)}
      s={s}
      opciones={opciones}
      minMotivo={minMotivo}
    />
  )
  const devolucion = s.estado === 'devuelta' ? [...s.historial].reverse().find((h) => h.accion === 'devolver') : null

  return (
    <>
      <PageHeader
        title={nombreSolicitud(s)}
        lede={
          <>
            <span className="mono">{s.folio}</span> · {s.subtipo ? `${s.tipo} · ` : ''}
            {s.estado === 'devuelta' ? 'devuelta para corrección' : `borrador creado ${dayjs(s.creado_en).fromNow()}`}
            {sucio ? <span className="unsaved"> · cambios sin guardar</span> : null}
          </>
        }
        actions={
          <>
            <button type="button" className="btn" onClick={() => void guardar()} disabled={!sucio || ocupado !== null}>
              {ocupado === 'guardar' ? 'Guardando…' : 'Guardar'}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => void enviar()} disabled={ocupado !== null}>
              <Send aria-hidden="true" />
              {ocupado === 'enviar' ? 'Enviando…' : s.estado === 'devuelta' ? 'Reenviar' : 'Enviar'}
            </button>
          </>
        }
      />
      <div className="overview">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault()
            void guardar()
          }}
          noValidate
        >
          {devolucion ? (
            <div className="notice" role="status">
              <strong>{devolucion.usuario ?? 'Un aprobador'} la devolvió</strong> {dayjs(devolucion.creado_en).fromNow()}:{' '}
              “{devolucion.comentario}”. Corrige y vuelve a enviarla; la aprobación empieza otra vez desde el primer nivel.
            </div>
          ) : null}
          <section className="panel form-panel" aria-labelledby="b-unidad">
            <h2 id="b-unidad">Cliente y unidad</h2>
            <div className="form-grid">
              {UNIDAD.filter((c) => s.columnas.includes(c)).map((c) => c === 'vin' ? null : c === 'cliente_nombre' ? (
                <ClienteYVin
                  key={c}
                  s={s}
                  valores={valores}
                  set={set}
                  errorDe={errorDe}
                  etiquetas={et}
                  opciones={opciones}
                  minMotivo={minMotivo}
                />
              ) : (
                <div key={c}>{campo(c)}</div>
              ))}
            </div>
          </section>
          <section className="panel form-panel" aria-labelledby="b-detalle">
            <h2 id="b-detalle">Detalle</h2>
            <div className="form-grid">
              {ordenDetalle(s).map((c) => c === 'accesorios' ? (
                <div key={c} className="span-2 detalle-bloque">
                  <span className="detalle-label">Accesorios</span>
                  <span className="cell-sub">El total de la solicitud es la suma de los renglones.</span>
                  <Accesorios
                    filas={filas}
                    onChange={(f) => {
                      setFilas(f)
                      setSucio(true)
                    }}
                    error={errorDe('accesorios') ?? Object.entries(errores).find(([k]) => k.startsWith('accesorios'))?.[1]}
                  />
                </div>
              ) : c.startsWith('archivo:') ? (
                <div key={c} className="span-2 detalle-doc">
                  <Documentos s={s} etiquetas={et} maxMb={opciones.parametros.archivo_max_mb} onCambio={onCambio} tipos={[c.slice(8)]} />
                  {errorDe(c) ? <p className="field-error">{errorDe(c)}</p> : null}
                </div>
              ) : (
                <div key={c} className={c === 'motivo' || c === 'link_clear_mechanic' ? 'span-2' : undefined}>{campo(c)}</div>
              ))}
            </div>
          </section>
          <section className="panel form-panel" aria-labelledby="b-docs">
            <h2 id="b-docs">Documentos adicionales</h2>
            <p className="muted form-lede">Opcional: cotizaciones, fotos o lo que ayude a quien aprueba.</p>
            <Documentos s={s} etiquetas={et} maxMb={opciones.parametros.archivo_max_mb} onCambio={onCambio} tipos={['otro']} />
          </section>
          <button type="submit" hidden>Guardar</button>
        </form>

        <aside className="stack rail" aria-label="Antes de enviar">
          <section>
            <h2 className="rail-heading">
              {faltan.length ? <>Falta para enviar <span className="muted num" style={{ fontWeight: 400 }}>{faltan.length}</span></> : 'Lista para enviar'}
            </h2>
            <div className="panel rail-panel">
              {faltan.length ? (
                <ul className="checklist">
                  {faltan.map((f) => (
                    <li key={f}>
                      <button type="button" className="row-button" onClick={() => enfocar(f)}>
                        {et[f] ?? f}
                      </button>
                      {f === 'motivo' ? <span className="cell-sub">Al menos {minMotivo} caracteres</span> : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="ready"><Check aria-hidden="true" /> Todo completo. Revisa la ruta y envíala.</p>
              )}
              {s.calcula_total ? (
                <div className="rail-total"><span className="muted">Total</span> <strong className="num">{money(totalAcc)}</strong></div>
              ) : null}
            </div>
          </section>

          {s.valida_certificado && s.validacion_folio ? (
            <div className={s.validacion_folio.ok ? 'folio-check' : 'folio-check folio-check-bad'} role="status">
              {s.validacion_folio.ok ? <Check aria-hidden="true" /> : <CircleAlert aria-hidden="true" />}
              <span>
                {s.validacion_folio.mensaje}
                <span className="cell-sub">Con lo guardado. Al enviar se aparta el servicio para esta orden.</span>
              </span>
            </div>
          ) : null}

          {s.duplicados.length ? (
            <div className="notice" role="status">
              Este VIN ya tiene {s.duplicados.length === 1 ? 'otra solicitud' : `${s.duplicados.length} solicitudes`} de este tipo en los
              últimos {opciones.parametros.dias_duplicado} días:{' '}
              {s.duplicados.map((d, i) => (
                <span key={d.id}>
                  {i ? ', ' : ''}
                  <Link to={`/solicitudes/${d.id}`} className="mono">{d.folio}</Link> ({d.solicitante}, {dayjs(d.creado_en).format('D MMM')})
                </span>
              ))}
              . Puedes enviarla igual si no es un duplicado.
            </div>
          ) : null}

          {s.ruta_prevista ? (
            <section>
              <h2 className="rail-heading">Por dónde pasará</h2>
              <div className="panel rail-panel">
                <RutaPrevista pasos={s.ruta_prevista} limite={s.limite_monto} />
                {s.ruta_prevista.some((p) => p.usa_limite_monto) ? (
                  <p className="cell-sub" style={{ marginTop: 8 }}>
                    Con el costo guardado. Si rebasa {s.limite_monto ? money(s.limite_monto) : 'el límite'}, también aprueba Dirección.
                  </p>
                ) : null}
              </div>
            </section>
          ) : null}
          <Cancelar s={s} onCambio={onCambio} />
        </aside>
      </div>
    </>
  )
}

// ---------------------------------------------------------------------------
// Enviada: el seguimiento
// ---------------------------------------------------------------------------
function valorLegible(s: Solicitud, c: string): React.ReactNode {
  const r = s as unknown as Record<string, unknown>
  const etiqueta = c.endsWith('_id') ? r[c.replace(/_id$/, '')] : null
  const v = etiqueta ?? r[c]
  if (v === null || v === undefined || v === '') return <span className="faint">—</span>
  if (c === 'costo_total') return money(Number(v))
  if (c === 'fecha_instalacion') return longDate(String(v))
  if (c === 'vin') return <span className="mono">{String(v)}</span>
  if (c === 'link_clear_mechanic') return <a href={String(v)} target="_blank" rel="noreferrer">{String(v)}</a>
  return String(v)
}

function Detalle({ s, etiquetas, onCambio }: { s: Solicitud; etiquetas: Record<string, string>; onCambio: (s: Solicitud) => void }) {
  const p = s.paso_actual
  const columnas = ordenPantalla(s).filter((c) => s.columnas.includes(c))
  return (
    <>
      <PageHeader
        title={nombreSolicitud(s)}
        lede={
          <>
            <span className="mono">{s.folio}</span> · {s.subtipo ? `${s.tipo} · ` : ''}
            {p ? (
              <>
                {p.nombre}: <strong>{p.personas.length ? p.personas.join(', ') : `${p.rol} (sin titular)`}</strong>
                {p.desde ? `, desde ${dayjs(p.desde).fromNow()}` : ''}
              </>
            ) : (
              ESTADO[s.estado].label.toLowerCase()
            )}
          </>
        }
      />
      <div className="overview">
        <div className="stack">
          {s.puede.resolver && s.mi_paso ? <Respuesta s={s} onCambio={onCambio} /> : null}
          <section className="panel form-panel" aria-labelledby="seg-h">
            <div className="panel-head-inline">
              <h2 id="seg-h">Seguimiento</h2>
              <span className={ESTADO[s.estado].pill}>{ESTADO[s.estado].label}</span>
            </div>
            <Seguimiento s={s} />
          </section>
          <section className="panel form-panel" aria-labelledby="datos-h">
            <h2 id="datos-h">Lo que se capturó</h2>
            <dl className="facts">
              {columnas.map((c) => (
                <div key={c} className={c === 'motivo' ? 'span-2' : undefined}>
                  <dt>{etiquetas[c] ?? c}</dt>
                  <dd>{valorLegible(s, c)}</dd>
                </div>
              ))}
            </dl>
            {s.accesorios.length ? (
              <table className="data-table bare" style={{ marginTop: 16 }}>
                <thead><tr><th scope="col">Accesorio</th><th scope="col" className="num">Costo</th></tr></thead>
                <tbody>
                  {s.accesorios.map((a) => (
                    <tr key={a.renglon}><td>{a.accesorio}</td><td className="num">{money(a.costo)}</td></tr>
                  ))}
                </tbody>
              </table>
            ) : null}
            {s.archivos.length ? (
              <ul className="docs" style={{ marginTop: 16 }}>
                {s.archivos.map((a) => (
                  <li key={a.id} className="doc-file">
                    <a href={solicitudesService.urlArchivo(s.id, a.id)} target="_blank" rel="noreferrer">{a.nombre}</a>
                    <span className="muted">{etiquetas[`archivo:${a.tipo}`] ?? 'Otro documento'}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </div>
        <aside className="stack rail" aria-label="Resumen">
          <div className="panel rail-panel">
            <dl className="facts single">
              <div><dt>Costo total</dt><dd className="num">{s.costo_total === null ? '—' : money(s.costo_total)}</dd></div>
              <div><dt>Solicitante</dt><dd>{s.solicitante}</dd></div>
              <div><dt>Agencia</dt><dd>{s.agencia ?? '—'}</dd></div>
              <div><dt>Enviada</dt><dd>{s.enviado_en ? dayjs(s.enviado_en).format('D MMM YYYY, HH:mm') : '—'}</dd></div>
              {s.cerrado_en ? <div><dt>Terminó</dt><dd>{dayjs(s.cerrado_en).format('D MMM YYYY, HH:mm')}</dd></div> : null}
            </dl>
          </div>
          {s.certificado ? <CertificadoResumen c={s.certificado} /> : null}
          <section>
            <h2 className="rail-heading">Bitácora</h2>
            <ol className="log">
              {[...s.historial].reverse().map((h) => (
                <li key={h.id}>
                  <span>
                    <strong>{h.usuario ?? 'Vistori'}</strong> {ACCION[h.accion] ?? h.accion}
                    {h.paso ? ` · ${h.paso}` : ''}
                  </span>
                  <time className="cell-sub" dateTime={h.creado_en}>{dayjs(h.creado_en).format('D MMM, HH:mm')}</time>
                  {h.comentario ? <span className="cell-sub">“{h.comentario}”</span> : null}
                </li>
              ))}
            </ol>
          </section>
          <Cancelar s={s} onCambio={onCambio} />
        </aside>
      </div>
    </>
  )
}

function CertificadoResumen({ c }: { c: NonNullable<Solicitud['certificado']> }) {
  const usados = c.servicios.filter((x) => x.consumido_folio).length
  return (
    <section>
      <h2 className="rail-heading">Certificado Mazda Care</h2>
      <div className="panel rail-panel cert-card">
        <div className="cert-head">
          <span className="cert-folio mono">{c.folio}</span>
          <span className="cell-sub">
            Emitido el {dayjs(c.fecha_emision).format('D MMM YYYY')}
            {c.activo ? '' : ' · cancelado'}
          </span>
        </div>
        <ul className="km-list" aria-label="Servicios incluidos">
          {c.servicios.map((x) => (
            <li key={x.km} data-usado={x.consumido_folio ? true : undefined}>
              <span className="num">{(x.km / 1000).toLocaleString('es-MX')}K</span>
              <span className="cell-sub">{x.consumido_folio ? `usado en ${x.consumido_folio}` : 'disponible'}</span>
            </li>
          ))}
        </ul>
        <p className="cell-sub">{usados} de {c.servicios.length} servicios usados.</p>
        <a className="btn btn-block" href={certificadosService.urlPdf(c.id)} target="_blank" rel="noreferrer">
          <FileBadge aria-hidden="true" /> Ver certificado (PDF)
        </a>
      </div>
    </section>
  )
}

function Cancelar({ s, onCambio }: { s: Solicitud; onCambio: (s: Solicitud) => void }) {
  const [abierto, setAbierto] = useState(false)
  const [comentario, setComentario] = useState('')
  const [ocupado, setOcupado] = useState(false)
  if (!s.puede.cancelar) return null

  async function confirmar() {
    setOcupado(true)
    try {
      onCambio(await solicitudesService.cancelar(s.id, comentario.trim() || null))
      notifyOk(`${s.folio} cancelada`)
      setAbierto(false)
    } catch (e) {
      notifyError(e)
    } finally {
      setOcupado(false)
    }
  }

  return (
    <>
      <button type="button" className="btn-text danger-text" onClick={() => setAbierto(true)}>
        Cancelar solicitud
      </button>
      <Modal opened={abierto} onClose={() => setAbierto(false)} title={`¿Cancelar ${s.folio}?`} size={440}>
        <div className="modal-form">
          <p className="muted">
            {s.estado === 'borrador'
              ? 'El borrador queda cancelado y no se puede reabrir.'
              : 'Se retira de la aprobación y nadie más la recibe. Una solicitud cancelada no se reabre.'}
          </p>
          <Textarea label="Motivo (opcional)" value={comentario} onChange={(e) => setComentario(e.currentTarget.value)} maxLength={500} autosize minRows={2} />
          <div className="modal-foot">
            <button type="button" className="btn" onClick={() => setAbierto(false)}>No, volver</button>
            <button type="button" className="btn btn-danger" onClick={() => void confirmar()} disabled={ocupado}>
              {ocupado ? 'Cancelando…' : 'Sí, cancelar'}
            </button>
          </div>
        </div>
      </Modal>
    </>
  )
}

export function SolicitudPage() {
  const { id } = useParams()
  const solicitudId = Number(id)
  const leer = useAvisosStore((st) => st.leer)
  useEffect(() => {
    void leer({ solicitudId })
  }, [solicitudId, leer])
  const solicitud = useRecurso(() => solicitudesService.detalle(solicitudId), [solicitudId])
  const opciones = useRecurso(() => solicitudesService.opciones(), [])
  const s = solicitud.data
  const onCambio = (nuevo: Solicitud) => solicitud.mutate(() => nuevo)
  // El formulario se reinicia cuando el servidor devuelve valores nuevos (guardar, enviar)
  const llave = useMemo(() => (s ? `${s.id}:${s.actualizado_en}:${s.estado}` : ''), [s])

  if (solicitud.error || opciones.error) {
    return (
      <>
        <PageHeader title="Solicitud" />
        <ErrorState message={solicitud.error ?? opciones.error ?? ''} onRetry={() => { void solicitud.reload(); void opciones.reload() }} />
        <p style={{ marginTop: 16 }}><Link to="/solicitudes" className="btn-text">Volver a mis solicitudes</Link></p>
      </>
    )
  }
  if (!s || !opciones.data) {
    return (
      <>
        <header className="title-row"><div><Skel w={260} h={26} /><p className="lede"><Skel w={340} h={14} /></p></div></header>
        <div className="overview">
          <div className="stack"><div className="panel form-panel"><Skel w="40%" h={18} /><Skel w="100%" h={36} /><Skel w="100%" h={36} /></div></div>
          <div className="panel rail-panel"><Skel w="60%" /><Skel w="80%" /></div>
        </div>
      </>
    )
  }
  return s.puede.editar ? (
    <Captura key={llave} s={s} opciones={opciones.data} onCambio={onCambio} />
  ) : (
    <Detalle s={s} etiquetas={opciones.data.etiquetas} onCambio={onCambio} />
  )
}
