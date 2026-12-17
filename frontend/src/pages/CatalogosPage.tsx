import { Modal, NumberInput, Select, Switch, TextInput } from '@mantine/core'
import { Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'

import { catalogosService } from '@/api/service/catalogosService'
import { PageHeader } from '@/components/common/PageHeader'
import { Empty, ErrorState, Skel } from '@/components/common/States'
import { useAuthStore } from '@/store/authStore'
import type { Campo, CatalogoDef, CatalogoItem, Opcion } from '@/types/api/schemas'
import { dayjs, int, plural } from '@/utils/format'
import { notifyError, notifyOk } from '@/utils/notify'
import { useRecurso } from '@/utils/useRecurso'

type Valor = string | number | null

/** "2027-01-01" -> "viernes 1 ene 2027" */
const fechaLarga = (iso: string) => dayjs(iso).format('dddd D MMM YYYY')

function valorCelda(item: CatalogoItem, c: Campo): string {
  const v = c.tipo === 'ref' ? item[`${c.nombre}_nombre`] : item[c.nombre]
  if (v === null || v === undefined || v === '') return '—'
  if (c.tipo === 'fecha' && typeof v === 'string') return fechaLarga(v)
  return c.tipo === 'entero' && typeof v === 'number' ? int(v) : String(v)
}

/** Valida un campo con las mismas reglas que la API */
function validar(c: Campo, v: Valor): string | null {
  if (v === null || v === '') return c.requerido ? `Falta ${c.etiqueta.toLowerCase()}.` : null
  if (typeof v === 'string') {
    if (c.max_len && v.length > c.max_len) return `Máximo ${c.max_len} caracteres.`
    if (c.patron && !new RegExp(c.patron).test(v)) return c.ayuda ? `Formato: ${c.ayuda}` : 'Formato no válido.'
  }
  return null
}

function FormRegistro({ def, item, refs, marcaFija, onClose, onSaved }: {
  def: CatalogoDef
  item: CatalogoItem | null
  refs: Record<string, Opcion[]>
  marcaFija: number | null
  onClose: () => void
  onSaved: () => void
}) {
  const [valores, setValores] = useState<Record<string, Valor>>(() => {
    const v: Record<string, Valor> = {}
    for (const c of def.campos) {
      const actual = item?.[c.nombre]
      v[c.nombre] = typeof actual === 'string' || typeof actual === 'number' ? actual : null
      if (!item && c.nombre === 'marca_id' && marcaFija) v[c.nombre] = marcaFija
    }
    return v
  })
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [guardando, setGuardando] = useState(false)

  const set = (k: string, v: Valor) => setValores((p) => ({ ...p, [k]: v }))

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    const errs: Record<string, string> = {}
    const limpio: Record<string, Valor> = {}
    for (const c of def.campos) {
      let v = valores[c.nombre]
      if (typeof v === 'string') {
        v = v.trim().replace(/\s+/g, ' ')
        if (c.mayusculas) v = v.toUpperCase()
      }
      limpio[c.nombre] = v === '' ? null : v
      const err = validar(c, limpio[c.nombre])
      if (err) errs[c.nombre] = err
    }
    setErrores(errs)
    if (Object.keys(errs).length) return
    setGuardando(true)
    try {
      if (item) await catalogosService.actualizar(def.clave, item.id, limpio)
      else await catalogosService.crear(def.clave, limpio)
      notifyOk(item ? 'Cambios guardados' : `${def.singular[0].toUpperCase()}${def.singular.slice(1)} agregado`)
      onSaved()
    } catch (err) {
      notifyError(err)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={guardar} noValidate className="modal-form">
      {def.campos.map((c, i) => {
        const comun = { label: c.etiqueta, error: errores[c.nombre], description: c.ayuda ?? undefined, autoFocus: i === 0 }
        if (c.tipo === 'ref') {
          const ops = (refs[c.ref ?? ''] ?? []).map((o) => ({ value: String(o.id), label: o.nombre }))
          return (
            <Select
              key={c.nombre}
              {...comun}
              data={ops}
              value={valores[c.nombre] === null ? null : String(valores[c.nombre])}
              onChange={(v) => set(c.nombre, v ? Number(v) : null)}
              disabled={c.nombre === 'marca_id' && marcaFija !== null}
              searchable
            />
          )
        }
        if (c.tipo === 'fecha') {
          return (
            <TextInput
              key={c.nombre}
              {...comun}
              type="date"
              value={(valores[c.nombre] as string | null) ?? ''}
              onChange={(e) => set(c.nombre, e.currentTarget.value || null)}
              min="2000-01-01"
              max="2100-12-31"
            />
          )
        }
        if (c.tipo === 'entero') {
          return (
            <NumberInput
              key={c.nombre}
              {...comun}
              value={valores[c.nombre] ?? ''}
              onChange={(v) => set(c.nombre, v === '' ? null : Number(v))}
              thousandSeparator=","
              allowDecimal={false}
              allowNegative={false}
            />
          )
        }
        return (
          <TextInput
            key={c.nombre}
            {...comun}
            value={(valores[c.nombre] as string | null) ?? ''}
            onChange={(e) => set(c.nombre, e.currentTarget.value)}
            maxLength={c.max_len ?? undefined}
            styles={c.mayusculas ? { input: { textTransform: 'uppercase' } } : undefined}
          />
        )
      })}
      <div className="modal-foot">
        <button type="button" className="btn" onClick={onClose}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={guardando}>
          {guardando ? 'Guardando…' : item ? 'Guardar cambios' : 'Agregar'}
        </button>
      </div>
    </form>
  )
}

export function CatalogosPage() {
  const user = useAuthStore((s) => s.user)!
  const [params, setParams] = useSearchParams()
  const resumen = useRecurso(() => catalogosService.resumen(), [])
  const clave = params.get('c') ?? resumen.data?.[0]?.clave ?? null
  const lista = useRecurso(() => (clave ? catalogosService.listar(clave) : Promise.resolve(null)), [clave])
  const def = lista.data?.catalogo ?? resumen.data?.find((c) => c.clave === clave) ?? null
  const refsNecesarias = useMemo(() => [...new Set((def?.campos ?? []).flatMap((c) => (c.ref ? [c.ref] : [])))], [def])
  const refs = useRecurso(async () => {
    const pares = await Promise.all(refsNecesarias.map(async (r) => [r, await catalogosService.opciones(r)] as const))
    return Object.fromEntries(pares) as Record<string, Opcion[]>
  }, [refsNecesarias.join(',')])
  const [q, setQ] = useState('')
  const [editando, setEditando] = useState<CatalogoItem | 'nuevo' | null>(null)

  const items = useMemo(() => lista.data?.items ?? [], [lista.data])
  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t || !def) return items
    return items.filter((it) => def.campos.some((c) => valorCelda(it, c).toLowerCase().includes(t)))
  }, [items, q, def])

  async function cambiarActivo(it: CatalogoItem, activo: boolean) {
    if (!def) return
    lista.mutate((p) => (p ? { ...p, items: p.items.map((x) => (x.id === it.id ? { ...x, activo } : x)) } : p))
    try {
      await catalogosService.cambiarActivo(def.clave, it.id, activo)
      void resumen.reload()
    } catch (e) {
      notifyError(e)
      void lista.reload()
    }
  }

  const marcaFija = user.es_superadmin ? null : user.marca_id
  const inactivos = items.filter((x) => !x.activo).length

  return (
    <>
      <PageHeader
        title="Catálogos"
        lede={
          def ? (
            <>
              {def.descripcion} Un valor que ya se usó no se borra: se desactiva y deja de ofrecerse en el formulario.
            </>
          ) : resumen.error ? null : (
            <Skel w={420} h={14} />
          )
        }
        actions={
          def ? (
            <button type="button" className="btn btn-primary" onClick={() => setEditando('nuevo')}>
              <Plus aria-hidden="true" />
              Agregar {def.singular}
            </button>
          ) : null
        }
      />
      {resumen.error ? (
        <ErrorState message={`No se pudieron cargar los catálogos. ${resumen.error}`} onRetry={resumen.reload} />
      ) : (
        <>
          <div className="catalog-layout">
            <nav className="subnav" aria-label="Catálogos">
              {resumen.data
                ? resumen.data.map((c) => (
                  <button
                    key={c.clave}
                    type="button"
                    className="subnav-item"
                    aria-current={c.clave === clave ? 'page' : undefined}
                    onClick={() => {
                      setQ('')
                      setParams({ c: c.clave }, { replace: true })
                    }}
                  >
                    <span>{c.titulo}</span>
                    <span className="n num">{c.activos}</span>
                  </button>
                ))
                : Array.from({ length: 9 }, (_, i) => (
                  <span key={i} className="subnav-item"><Skel w={140} /></span>
                ))}
            </nav>
            <div className="catalog-main">
              <div className="toolbar" style={{ marginTop: 0 }}>
                <span className="count">
                  {lista.data ? (
                    <>
                      {plural(items.length - inactivos, 'activo')}
                      {inactivos ? `, ${plural(inactivos, 'inactivo')}` : ''}
                      {def?.por_marca && !user.es_superadmin && user.marca ? ` · sólo ${user.marca}` : ''}
                    </>
                  ) : (
                    <Skel w={120} />
                  )}
                </span>
                <label className="search">
                  <Search aria-hidden="true" />
                  <input value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder="Buscar" aria-label="Buscar en el catálogo" />
                </label>
              </div>
              <section className="panel" aria-label={def?.titulo ?? 'Catálogo'}>
                {lista.error ? (
                  <ErrorState message={`No se pudo cargar el catálogo. ${lista.error}`} onRetry={lista.reload} />
                ) : (
                  <div className="table-wrap">
                    <table className="data-table responsive">
                      <thead>
                        <tr>
                          {(def?.campos ?? [{ nombre: 'n', etiqueta: 'Nombre' } as Campo]).map((c) => (
                            <th key={c.nombre} scope="col" className={c.tipo === 'entero' ? 'num' : undefined}>{c.etiqueta}</th>
                          ))}
                          {def && def.uso_etiqueta === null ? null : <th scope="col" className="num">{def?.uso_etiqueta ?? 'Uso'}</th>}
                          <th scope="col">Activo</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lista.data === null || !def
                          ? Array.from({ length: 6 }, (_, i) => (
                            <tr key={i}>
                              <td><Skel w={140} /></td>
                              <td className="num"><Skel w={24} /></td>
                              <td><Skel w={34} h={18} /></td>
                            </tr>
                          ))
                          : visibles.map((it) => (
                            <tr key={it.id} className="row-link" data-inactive={!it.activo || undefined} onClick={() => setEditando(it)}>
                              {def.campos.map((c, i) => (
                                <td
                                  key={c.nombre}
                                  className={c.tipo === 'entero' ? 'num' : c.nombre === 'clave' || c.nombre === 'rfc' ? 'mono' : undefined}
                                  data-ph={i === 0 ? 'tl' : i === 1 ? 'bl' : 'hide'}
                                >
                                  {i === 0 ? (
                                    <button type="button" className="row-button cell-main" onClick={(e) => { e.stopPropagation(); setEditando(it) }}>
                                      {valorCelda(it, c)}
                                    </button>
                                  ) : (
                                    valorCelda(it, c)
                                  )}
                                </td>
                              ))}
                              {def.uso_etiqueta === null ? null : (
                                <td className="num" data-ph="br">{it.uso ? int(it.uso) : <span className="faint">0</span>}</td>
                              )}
                              <td data-ph="tr" onClick={(e) => e.stopPropagation()}>
                                <Switch
                                  checked={it.activo}
                                  onChange={(e) => void cambiarActivo(it, e.currentTarget.checked)}
                                  aria-label={`${it.activo ? 'Desactivar' : 'Activar'} ${valorCelda(it, def.campos[def.campos.length > 1 && def.campos[0].tipo === 'ref' ? 1 : 0])}`}
                                />
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    {lista.data && visibles.length === 0 ? (
                      <Empty>{q ? `Nada coincide con "${q}".` : `Aún no hay ${def?.titulo.toLowerCase()}.`}</Empty>
                    ) : null}
                  </div>
                )}
              </section>
            </div>
          </div>
        </>
      )}

      <Modal
        opened={editando !== null && def !== null}
        onClose={() => setEditando(null)}
        title={def ? (editando === 'nuevo' ? `Agregar ${def.singular}` : `Editar ${def.singular}`) : ''}
        size={def && def.campos.length > 3 ? 560 : 440}
      >
        {def && editando !== null ? (
          refs.error ? (
            <ErrorState message={refs.error} onRetry={refs.reload} />
          ) : (
            <FormRegistro
              key={editando === 'nuevo' ? 'nuevo' : editando.id}
              def={def}
              item={editando === 'nuevo' ? null : editando}
              refs={refs.data ?? {}}
              marcaFija={marcaFija}
              onClose={() => setEditando(null)}
              onSaved={() => {
                setEditando(null)
                void lista.reload()
                void resumen.reload()
              }}
            />
          )
        ) : null}
      </Modal>
    </>
  )
}
