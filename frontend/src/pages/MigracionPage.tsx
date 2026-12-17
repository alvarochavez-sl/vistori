import { FileInput, Modal, Select } from '@mantine/core'
import { FileSpreadsheet, Upload } from 'lucide-react'
import { useEffect, useState } from 'react'

import { migracionService } from '@/api/service/migracionService'
import { PageHeader } from '@/components/common/PageHeader'
import { Empty, ErrorState, Skel } from '@/components/common/States'
import type { Lote, ResumenLote } from '@/types/api/schemas'
import { dayjs, int, money, plural } from '@/utils/format'
import { notifyError, notifyOk } from '@/utils/notify'
import { useRecurso } from '@/utils/useRecurso'

const etiquetasCuenta: [keyof ResumenLote['cuenta'], string, string][] = [
  ['lista', 'Listas', 'Se importan'],
  ['importada', 'Importadas', 'Ya en Vistori'],
  ['sin_caso', 'Sin caso', 'Falta equivalencia'],
  ['prueba', 'Pruebas', 'Se omiten'],
  ['duplicada', 'Duplicadas', 'Se omiten'],
  ['error', 'Con error', 'Se omiten'],
]

const etiquetasAviso: Record<string, string> = {
  vin: 'VIN inválido: se importa sin VIN',
  costo: 'Costo ilegible: se importa sin costo',
  sin_costo: 'Sin costo capturado',
  departamento: 'Departamento no reconocido: queda vacío',
  agencia: 'Agencia no reconocida: usa la del lote',
}

const etiquetasCampo: Record<string, string> = {
  jotform_id: 'ID de Jotform', fecha: 'Fecha', tipo: 'Tipo', subtipo: 'Subtipo', solicitante: 'Solicitante', correo: 'Correo',
  cliente: 'Cliente', vin: 'VIN', costo: 'Costo', motivo: 'Motivo', departamento: 'Departamento', agencia: 'Agencia',
  status: 'Estatus', numero_orden: 'Número de orden',
}

type Accion = 'importar' | 'deshacer' | { borrar: Lote }

export function MigracionPage() {
  const lotes = useRecurso(() => migracionService.lotes(), [])
  const [elegido, setElegido] = useState<number | null>(null)
  const [resumen, setResumen] = useState<ResumenLote | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [archivo, setArchivo] = useState<File | null>(null)
  const [aliasCaso, setAliasCaso] = useState<Record<string, string | null>>({})
  const [confirmar, setConfirmar] = useState<Accion | null>(null)

  // El lote elegido, o el más reciente; si el elegido ya no existe, también el más reciente
  const lista = lotes.data ?? []
  const loteId = lista.some((l) => l.id === elegido) ? elegido : lista[0]?.id ?? null

  useEffect(() => {
    if (loteId === null) return
    let vivo = true
    migracionService.resumen(loteId).then((r) => { if (vivo) setResumen(r) }).catch((e) => notifyError(e))
    return () => { vivo = false }
  }, [loteId])

  // Sin lotes no hay resumen que mostrar (p. ej. tras borrar el último)
  const vista = loteId !== null && resumen?.lote.id === loteId ? resumen : null

  async function cargar() {
    if (!archivo) return
    setOcupado(true)
    try {
      const r = await migracionService.cargar(archivo)
      setResumen(r)
      setElegido(r.lote.id)
      setArchivo(null)
      await lotes.reload()
      notifyOk('Archivo cargado: revisa el lote antes de importar')
    } catch (e) {
      notifyError(e)
    } finally {
      setOcupado(false)
    }
  }

  async function ejecutar() {
    const accion = confirmar
    if (!accion || loteId === null) return
    setOcupado(true)
    try {
      if (accion === 'importar') {
        const r = await migracionService.importar(loteId)
        setResumen(r.resumen)
        notifyOk(`${plural(r.importadas, 'solicitud importada', 'solicitudes importadas')}${r.usuarios_creados ? `; ${plural(r.usuarios_creados, 'usuario inactivo creado', 'usuarios inactivos creados')}` : ''}`)
      } else if (accion === 'deshacer') {
        const r = await migracionService.deshacer(loteId)
        setResumen(r.resumen)
        notifyOk(plural(r.borradas, 'solicitud borrada', 'solicitudes borradas'))
      } else {
        await migracionService.borrar(accion.borrar.id)
        setElegido(null)
        setResumen(null)
        notifyOk('Lote borrado')
      }
      setConfirmar(null)
      await lotes.reload()
    } catch (e) {
      notifyError(e)
    } finally {
      setOcupado(false)
    }
  }

  async function guardarAlias(texto: string) {
    const casoId = aliasCaso[texto]
    if (!casoId || loteId === null) return
    try {
      await migracionService.asignar(texto, Number(casoId))
      setResumen(await migracionService.resumen(loteId))
      notifyOk('Equivalencia guardada para este y los siguientes lotes')
    } catch (e) {
      notifyError(e)
    }
  }

  const textoConfirmar = !confirmar ? null
    : typeof confirmar === 'object'
      ? {
          titulo: `¿Borrar el lote "${confirmar.borrar.archivo}"?`,
          cuerpo: 'Se borran sus renglones cargados. Las equivalencias guardadas se conservan.',
          boton: 'Sí, borrar',
          peligro: true,
        }
    : !vista ? null
    : confirmar === 'importar'
      ? {
          titulo: `¿Importar ${plural(vista.cuenta.lista, 'renglón', 'renglones')}?`,
          cuerpo: `Se crean como solicitudes históricas con folio JF-, en orden de fecha.${vista.solicitantes.nuevos.length ? ` También se dan de alta ${plural(vista.solicitantes.nuevos.length, 'usuario inactivo', 'usuarios inactivos')} para los solicitantes que no existen.` : ''} No pasan por aprobación ni envían avisos.`,
          boton: 'Sí, importar',
          peligro: false,
        }
      : {
          titulo: '¿Deshacer la importación?',
          cuerpo: `Se borran las ${plural(vista.lote.importadas, 'solicitud', 'solicitudes')} creadas por este lote y los usuarios inactivos que ya no tengan solicitudes. El lote queda cargado para volver a importarlo.`,
          boton: 'Sí, deshacer',
          peligro: true,
        }

  return (
    <>
      <PageHeader
        title="Migración de Jotform"
        lede="Carga el export de Jotform, revisa qué se va a importar y asigna equivalencias antes de crear las solicitudes históricas."
      />

      <section className="panel" style={{ marginBottom: 16 }}>
        <div className="upload-row">
          <FileInput
            label="Export de Jotform"
            description="Excel (.xlsx) o CSV, hasta 20 MB"
            placeholder="Elige el archivo"
            accept=".xlsx,.csv"
            leftSection={<FileSpreadsheet size={16} aria-hidden="true" />}
            value={archivo}
            onChange={setArchivo}
            clearable
          />
          <button type="button" className="btn btn-primary" onClick={() => void cargar()} disabled={!archivo || ocupado}>
            <Upload aria-hidden="true" /> {ocupado && archivo ? 'Cargando…' : 'Cargar y revisar'}
          </button>
        </div>
      </section>

      {lotes.error ? <ErrorState message={`No se pudieron cargar los lotes. ${lotes.error}`} onRetry={lotes.reload} /> : null}
      {lotes.data === null && !lotes.error ? (
        <section className="panel" style={{ padding: 20 }}><Skel w="40%" h={18} /></section>
      ) : lista.length ? (
        <section className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-head"><h2>Lotes</h2><span className="meta">Elige uno para revisarlo</span></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Archivo</th><th>Cargado</th><th className="num">Renglones</th><th className="num">Importadas</th><th></th></tr></thead>
              <tbody>
                {lista.map((x) => (
                  <tr key={x.id} className="lote-row" data-on={x.id === loteId || undefined}>
                    <td>
                      <button type="button" className="btn-text" aria-pressed={x.id === loteId} onClick={() => setElegido(x.id)}>{x.archivo}</button>
                      <span className="cell-sub">{x.marca} · {x.agencia}</span>
                    </td>
                    <td>{dayjs(x.cargado_en).format('D MMM YYYY, HH:mm')}<span className="cell-sub">{x.cargado_por}</span></td>
                    <td className="num">{int(x.filas)}</td>
                    <td className="num">{x.importadas ? int(x.importadas) : <span className="muted">Sin importar</span>}</td>
                    <td className="num">
                      {!x.importadas ? <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmar({ borrar: x })}>Borrar</button> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : lotes.data ? <Empty>Todavía no hay lotes. Carga el export de Jotform para empezar.</Empty> : null}

      {vista ? (
        <>
          <section className="panel kpis" style={{ marginBottom: 16, '--kpi-cols': 6 } as React.CSSProperties} aria-label="Resultado de la revisión">
            {etiquetasCuenta.map(([clave, label, nota]) => (
              <div className="kpi" key={clave}>
                <div className="kpi-label">{label}</div>
                <div className="kpi-value">{int(vista.cuenta[clave])}</div>
                <div className="kpi-caption">{nota}</div>
              </div>
            ))}
          </section>

          <div className="overview">
            <div className="stack">
              <section className="panel">
                <div className="panel-head">
                  <h2>Qué se importa</h2>
                  <span className="meta">
                    {vista.desde && vista.hasta ? `${dayjs(vista.desde).format('D MMM YYYY')} al ${dayjs(vista.hasta).format('D MMM YYYY')}` : plural(vista.total, 'renglón', 'renglones')}
                  </span>
                </div>
                {vista.faltan_campos.length ? (
                  <div className="notice" role="alert" style={{ margin: '0 20px 12px' }}>
                    Faltan columnas necesarias: {vista.faltan_campos.map((c) => etiquetasCampo[c] ?? c).join(', ')}
                  </div>
                ) : null}
                {vista.por_caso.length ? (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Caso en Vistori</th><th className="num">Renglones</th><th className="num">Monto</th></tr></thead>
                      <tbody>
                        {vista.por_caso.map((x) => (
                          <tr key={x.caso_id}>
                            <td>{x.caso}{!x.activo ? <span className="cell-sub">Caso inactivo: se conserva sólo como histórico</span> : null}</td>
                            <td className="num">{int(x.filas)}</td>
                            <td className="num">{money(x.monto)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : <Empty>No hay renglones listos para importar.</Empty>}
                {Object.keys(vista.estados).length ? (
                  <p className="panel-note">
                    Entran como {Object.entries(vista.estados).map(([e, n]) => `${int(n)} ${e === 'rechazada' ? 'rechazadas' : 'cerradas'}`).join(' y ')}. Las rechazadas no suman al costo en los reportes.
                  </p>
                ) : null}
              </section>

              {vista.errores.length ? (
                <section className="panel">
                  <div className="panel-head"><h2>Renglones con error</h2><span className="meta">No se importan</span></div>
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th className="num">Fila</th><th>Motivo</th></tr></thead>
                      <tbody>{vista.errores.map((x) => <tr key={x.fila}><td className="num">{x.fila}</td><td>{x.error}</td></tr>)}</tbody>
                    </table>
                  </div>
                </section>
              ) : null}

              <section className="panel">
                <div className="panel-head"><h2>Columnas del archivo</h2><span className="meta">{plural(vista.columnas.filter((c) => c.campo).length, 'reconocida', 'reconocidas')} de {vista.columnas.length}</span></div>
                <ul className="col-list">
                  {vista.columnas.map((c) => (
                    <li key={c.encabezado} data-off={!c.campo || undefined}>
                      <span>{c.encabezado}</span>
                      <span>{c.campo ? etiquetasCampo[c.campo] ?? c.campo : 'Se ignora'}</span>
                    </li>
                  ))}
                </ul>
              </section>
            </div>

            <aside className="stack">
              <section className="panel action-panel">
                {vista.lote.importadas ? (
                  <>
                    <p className="cell-sub" style={{ marginTop: 0 }}>Importado el {dayjs(vista.lote.importado_en).format('D MMM YYYY, HH:mm')}.</p>
                    <button type="button" className="btn" disabled={ocupado} onClick={() => setConfirmar('deshacer')}>Deshacer importación</button>
                  </>
                ) : (
                  <>
                    <button type="button" className="btn btn-primary" disabled={ocupado || vista.cuenta.lista === 0} onClick={() => setConfirmar('importar')}>
                      Importar {plural(vista.cuenta.lista, 'renglón', 'renglones')}
                    </button>
                    {vista.cuenta.sin_caso ? <p className="cell-sub" style={{ margin: 0 }}>Asigna las equivalencias para sumar los {int(vista.cuenta.sin_caso)} sin caso.</p> : null}
                  </>
                )}
              </section>

              {vista.sin_caso.length ? (
                <section className="panel">
                  <div className="panel-head"><h2>Equivalencias</h2><span className="meta">Tipo de Jotform → caso</span></div>
                  <div className="alias-list">
                    {vista.sin_caso.map((x) => (
                      <div key={x.texto} className="alias-item">
                        <div>
                          <b>{x.tipo}{x.subtipo ? ` · ${x.subtipo}` : ''}</b>
                          <span className="cell-sub">{plural(x.filas, 'renglón', 'renglones')}; ejemplo en la fila {x.ejemplo}</span>
                        </div>
                        <Select
                          aria-label={`Caso para ${x.tipo} ${x.subtipo}`}
                          placeholder="Elige el caso"
                          searchable
                          data={vista.casos.map((c) => ({ value: String(c.id), label: c.activo ? c.nombre : `${c.nombre} (inactivo)` }))}
                          value={aliasCaso[x.texto] ?? null}
                          onChange={(v) => setAliasCaso((a) => ({ ...a, [x.texto]: v }))}
                        />
                        <button type="button" className="btn btn-sm" disabled={!aliasCaso[x.texto]} onClick={() => void guardarAlias(x.texto)}>Guardar equivalencia</button>
                      </div>
                    ))}
                  </div>
                </section>
              ) : null}

              <section className="panel">
                <div className="panel-head"><h2>Solicitantes</h2></div>
                <dl className="dl">
                  <dt>Ya existen en Vistori</dt><dd>{int(vista.solicitantes.existentes)}</dd>
                  <dt>Se crean inactivos</dt><dd>{int(vista.solicitantes.nuevos.length)}</dd>
                </dl>
                {vista.solicitantes.nuevos.length ? (
                  <ul className="col-list">
                    {vista.solicitantes.nuevos.map((u) => (
                      <li key={`${u.nombre}|${u.correo ?? ''}`}><span>{u.nombre}</span><span>{plural(u.filas, 'renglón', 'renglones')}</span></li>
                    ))}
                  </ul>
                ) : null}
              </section>

              {Object.keys(vista.avisos).length ? (
                <section className="panel">
                  <div className="panel-head"><h2>Avisos</h2><span className="meta">Se importan igual</span></div>
                  <dl className="dl">
                    {Object.entries(vista.avisos).map(([k, n]) => (
                      <div key={k} style={{ display: 'contents' }}><dt>{etiquetasAviso[k] ?? k}</dt><dd>{int(n)}</dd></div>
                    ))}
                  </dl>
                </section>
              ) : null}
            </aside>
          </div>
        </>
      ) : loteId !== null ? (
        <section className="panel" style={{ padding: 20 }}><Skel w="50%" h={18} /><Skel w="100%" h={120} style={{ marginTop: 16 }} /></section>
      ) : null}

      <Modal opened={!!textoConfirmar} onClose={() => !ocupado && setConfirmar(null)} title={textoConfirmar?.titulo} size={460}>
        {textoConfirmar ? (
          <div className="modal-form">
            <p className="muted">{textoConfirmar.cuerpo}</p>
            <div className="modal-foot">
              <button type="button" className="btn" onClick={() => setConfirmar(null)} disabled={ocupado}>No, volver</button>
              <button type="button" className={`btn ${textoConfirmar.peligro ? 'btn-danger' : 'btn-primary'}`} onClick={() => void ejecutar()} disabled={ocupado}>
                {ocupado ? 'Un momento…' : textoConfirmar.boton}
              </button>
            </div>
          </div>
        ) : null}
      </Modal>
    </>
  )
}
