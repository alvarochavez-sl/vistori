import { Select } from '@mantine/core'
import { ArrowRight } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'

import { solicitudesService } from '@/api/service/solicitudesService'
import { PageHeader } from '@/components/common/PageHeader'
import { ErrorState, Skel } from '@/components/common/States'
import { RouteLegend, RouteLine } from '@/components/matriz/RouteLine'
import { ordenDetalle, UNIDAD } from '@/components/solicitudes/Formulario'
import type { CasoCaptura, OpcionesCaptura } from '@/types/api/schemas'
import { int } from '@/utils/format'
import { notifyError } from '@/utils/notify'
import { TIPO_DESCRIPCION } from '@/utils/solicitudes'
import { useRecurso } from '@/utils/useRecurso'

interface Tipo {
  clave: string
  nombre: string
  casos: CasoCaptura[]
}

function agrupar(casos: CasoCaptura[]): Tipo[] {
  const tipos = new Map<string, Tipo>()
  for (const c of casos) {
    const t = tipos.get(c.tipo_clave) ?? { clave: c.tipo_clave, nombre: c.tipo, casos: [] }
    t.casos.push(c)
    tipos.set(c.tipo_clave, t)
  }
  // Dentro de cada tipo, primero lo que más se pide
  for (const t of tipos.values()) t.casos.sort((a, b) => (b.hist_solicitudes ?? 0) - (a.hist_solicitudes ?? 0))
  return [...tipos.values()]
}

/** Lo que pedirá el formulario, en palabras */
function camposEnPalabras(c: CasoCaptura, o: OpcionesCaptura): string[] {
  const comunes = ['Cliente']
  if (c.requiere_vin) comunes.push('VIN')
  // Mismo orden que el formulario: la unidad y luego el detalle del caso
  const unidad = c.campos.filter((k) => UNIDAD.includes(k))
  const etiqueta = (k: string) =>
    k === 'departamento_id' ? '¿A que departamento se hará el cargo?' : k === 'accesorios' ? 'Accesorios con costo y total' : (o.etiquetas[k] ?? k)
  return [...comunes, ...[...unidad, ...ordenDetalle(c)].map(etiqueta)]
}

function Resumen({ caso, opciones, marca, setMarca, creando, onEmpezar }: {
  caso: CasoCaptura | null
  opciones: OpcionesCaptura
  marca: string | null
  setMarca: (v: string | null) => void
  creando: boolean
  onEmpezar: () => void
}) {
  if (!caso) {
    return (
      <aside className="panel choice-summary" aria-live="polite">
        <p className="muted">Elige el tipo y, si aplica, el subtipo. Aquí verás qué vas a capturar y por dónde pasará la solicitud.</p>
      </aside>
    )
  }
  const limite = opciones.parametros.monto_limite_gg
  const sinTitular = caso.faltan
  return (
    <aside className="panel choice-summary" aria-live="polite">
      <div>
        <h2>{caso.subtipo ? `${caso.tipo} · ${caso.subtipo}` : caso.tipo}</h2>
        {caso.hist_solicitudes ? (
          <p className="muted">{int(caso.hist_solicitudes)} solicitudes así en Jotform desde agosto de 2025.</p>
        ) : null}
      </div>
      <div>
        <h3 className="field-label">Vas a capturar</h3>
        <ul className="chip-list">
          {camposEnPalabras(caso, opciones).map((x) => (
            <li key={x} className="chip">{x}</li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="field-label">Por dónde pasa</h3>
        <RouteLine pasos={caso.pasos} labeled limite={limite} />
        <div style={{ marginTop: 10 }}>
          <RouteLegend
            limite={limite}
            mostrarMonto={caso.pasos.some((p) => p.usa_limite_monto)}
            mostrarFirmaMultiple={caso.pasos.some((p) => p.requiere_todos)}
          />
        </div>
      </div>
      {sinTitular.length ? (
        <p className="notice">
          {sinTitular.join(' y ')} todavía no {sinTitular.length === 1 ? 'tiene' : 'tienen'} titular. Puedes capturar y
          enviar; la solicitud se detendrá en ese paso hasta que el administrador lo asigne.
        </p>
      ) : null}
      {opciones.elige_marca ? (
        <Select
          label="Marca"
          description="Tu usuario ve todas las marcas; elige a cuál pertenece esta solicitud."
          data={opciones.catalogos.marcas.map((m) => ({ value: String(m.id), label: m.nombre }))}
          value={marca}
          onChange={setMarca}
        />
      ) : null}
      <button
        type="button"
        className="btn btn-primary btn-block"
        onClick={onEmpezar}
        disabled={creando || (opciones.elige_marca && !marca)}
      >
        {creando ? 'Creando borrador…' : 'Empezar a capturar'}
        <ArrowRight aria-hidden="true" />
      </button>
    </aside>
  )
}

export function NuevaSolicitudPage() {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const opciones = useRecurso(() => solicitudesService.opciones(), [])
  const [marca, setMarca] = useState<string | null>(null)
  const [creando, setCreando] = useState(false)

  const tipos = useMemo(() => agrupar(opciones.data?.casos ?? []), [opciones.data])
  const tipoClave = params.get('tipo')
  const tipo = tipos.find((t) => t.clave === tipoClave) ?? null
  const casoClave = params.get('caso')
  // Un tipo sin subtipos tiene un solo caso: queda elegido con el tipo
  const caso = tipo ? (tipo.casos.length === 1 ? tipo.casos[0] : (tipo.casos.find((c) => c.clave === casoClave) ?? null)) : null

  const elegir = (t: string, c?: string) => setParams(c ? { tipo: t, caso: c } : { tipo: t }, { replace: true })

  async function empezar() {
    if (!caso) return
    setCreando(true)
    try {
      const s = await solicitudesService.crear(caso.id, {}, marca ? Number(marca) : null)
      navigate(`/solicitudes/${s.id}`, { replace: true })
    } catch (e) {
      notifyError(e)
      setCreando(false)
    }
  }

  if (opciones.data && !opciones.data.puede_capturar) {
    return (
      <>
        <PageHeader title="Nueva solicitud" />
        <p className="empty">
          Tu usuario no tiene el rol Solicitante. Pide al administrador que te lo asigne para capturar solicitudes.{' '}
          <Link to="/solicitudes" className="btn-text">Volver</Link>
        </p>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title="Nueva solicitud"
        lede="Elige qué vas a pedir. Se guarda como borrador desde el primer momento; la envías cuando esté completa."
      />
      {opciones.error ? (
        <ErrorState message={`No se pudieron cargar los tipos de solicitud. ${opciones.error}`} onRetry={opciones.reload} />
      ) : (
        <div className="overview">
          <div className="stack">
            <fieldset className="choice-group">
              <legend className="rail-heading">1. Tipo</legend>
              {opciones.data === null
                ? Array.from({ length: 4 }, (_, i) => (
                    <div key={i} className="choice"><Skel w={180} h={16} /><Skel w="80%" h={12} /></div>
                  ))
                : tipos.map((t) => (
                    <label key={t.clave} className="choice" data-on={t.clave === tipo?.clave || undefined}>
                      <input
                        type="radio"
                        name="tipo"
                        value={t.clave}
                        checked={t.clave === tipo?.clave}
                        onChange={() => elegir(t.clave)}
                      />
                      <span className="choice-title">
                        {t.nombre}
                        {t.casos.length > 1 ? <span className="choice-n num">{t.casos.length} subtipos</span> : null}
                      </span>
                      <span className="choice-desc">{TIPO_DESCRIPCION[t.clave] ?? ''}</span>
                    </label>
                  ))}
            </fieldset>

            {tipo && tipo.casos.length > 1 ? (
              <fieldset className="choice-group">
                <legend className="rail-heading">2. Subtipo de {tipo.nombre.toLowerCase()}</legend>
                <div className="choice-grid">
                  {tipo.casos.map((c) => (
                    <label key={c.clave} className="choice compact" data-on={c.clave === caso?.clave || undefined}>
                      <input
                        type="radio"
                        name="caso"
                        value={c.clave}
                        checked={c.clave === caso?.clave}
                        onChange={() => elegir(tipo.clave, c.clave)}
                      />
                      <span className="choice-title">{c.subtipo}</span>
                      <span className="choice-desc">
                        {c.hist_solicitudes ? `${int(c.hist_solicitudes)} en el histórico` : 'Pocas en el histórico'}
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : null}
          </div>
          {opciones.data ? (
            <Resumen caso={caso} opciones={opciones.data} marca={marca} setMarca={setMarca} creando={creando} onEmpezar={empezar} />
          ) : (
            <aside className="panel choice-summary"><Skel w="70%" /><Skel w="90%" h={40} /></aside>
          )}
        </div>
      )}
    </>
  )
}
