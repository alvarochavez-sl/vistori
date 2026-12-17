import { Checkbox, Drawer, Select, Switch, TextInput } from '@mantine/core'
import { Plus, Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { z } from 'zod'

import { catalogosService } from '@/api/service/catalogosService'
import { rolesService } from '@/api/service/rolesService'
import { usuariosService } from '@/api/service/usuariosService'
import { Avatar } from '@/components/common/Avatar'
import { PageHeader } from '@/components/common/PageHeader'
import { Empty, ErrorState, Skel } from '@/components/common/States'
import { Tabs } from '@/components/common/Tabs'
import { useAuthStore } from '@/store/authStore'
import type { Opcion, Rol, SessionUser, Usuario } from '@/types/api/schemas'
import { plural, recency } from '@/utils/format'
import { notifyError, notifyOk } from '@/utils/notify'
import { useRecurso } from '@/utils/useRecurso'

type Vista = 'activos' | 'inactivos'

const formSchema = z.object({
  nombre: z.string().trim().min(3, 'Escribe nombre y apellido.'),
  correo: z.string().trim().toLowerCase().email('Escribe un correo válido.'),
})

interface RolSel {
  on: boolean
  agencia: string | null
}

interface Opciones {
  agencias: Opcion[]
  marcas: Opcion[]
  roles: Rol[]
}

function FormUsuario({ usuario, opciones, actor, onClose, onSaved }: {
  usuario: Usuario | null
  opciones: Opciones
  actor: SessionUser
  onClose: () => void
  onSaved: (u: Usuario) => void
}) {
  const nuevo = usuario === null
  const [nombre, setNombre] = useState(usuario?.nombre ?? '')
  const [correo, setCorreo] = useState(usuario?.correo ?? '')
  const [agencia, setAgencia] = useState<string | null>(usuario?.agencia_id ? String(usuario.agencia_id) : null)
  const [marca, setMarca] = useState<string | null>(
    usuario?.marca_id ? String(usuario.marca_id) : actor.marca_id ? String(actor.marca_id) : null,
  )
  const [superadmin, setSuperadmin] = useState(usuario?.es_superadmin ?? false)
  const [activo, setActivo] = useState(usuario?.activo ?? true)
  const [roles, setRoles] = useState<Record<number, RolSel>>(() => {
    const r: Record<number, RolSel> = {}
    for (const x of opciones.roles) {
      const asignado = usuario?.roles.find((y) => y.rol_id === x.id)
      r[x.id] = { on: Boolean(asignado), agencia: asignado?.agencia_id ? String(asignado.agencia_id) : null }
    }
    if (nuevo) {
      const sol = opciones.roles.find((x) => x.clave === 'SOLICITANTE')
      if (sol) r[sol.id] = { on: true, agencia: null }
    }
    return r
  })
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [guardando, setGuardando] = useState(false)

  const agencias = opciones.agencias.map((a) => ({ value: String(a.id), label: a.nombre }))
  const marcas = opciones.marcas.map((m) => ({ value: String(m.id), label: m.nombre }))
  const esYo = usuario?.id === actor.id

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    const parsed = formSchema.safeParse({ nombre, correo })
    const errs: Record<string, string> = {}
    if (!parsed.success) for (const i of parsed.error.issues) errs[String(i.path[0])] = i.message
    if (!superadmin && !marca) errs.marca = 'Elige la marca.'
    setErrores(errs)
    if (Object.keys(errs).length || !parsed.success) return

    setGuardando(true)
    try {
      const base = {
        nombre: parsed.data.nombre,
        agencia_id: agencia ? Number(agencia) : null,
        marca_id: marca ? Number(marca) : null,
        es_superadmin: superadmin,
      }
      const guardado = nuevo
        ? await usuariosService.crear({ ...base, correo: parsed.data.correo })
        : await usuariosService.actualizar(usuario.id, { ...base, activo })
      const asignados = opciones.roles
        .filter((r) => roles[r.id]?.on)
        .map((r) => ({ rol_id: r.id, agencia_id: roles[r.id].agencia ? Number(roles[r.id].agencia) : null }))
      const final = await usuariosService.asignarRoles(guardado.id, asignados)
      notifyOk(nuevo ? `${final.nombre} ya puede entrar con su cuenta de Google` : 'Cambios guardados')
      onSaved(final)
    } catch (err) {
      notifyError(err)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <form onSubmit={guardar} className="drawer-form" noValidate>
      <div className="drawer-body">
        <TextInput label="Nombre" value={nombre} onChange={(e) => setNombre(e.currentTarget.value)} error={errores.nombre} autoFocus={nuevo} />
        <TextInput
          label="Correo de Google"
          description={nuevo ? 'Con este correo entra a Vistori. No se puede cambiar después.' : undefined}
          value={correo}
          onChange={(e) => setCorreo(e.currentTarget.value)}
          error={errores.correo}
          disabled={!nuevo}
          type="email"
        />
        {actor.es_superadmin ? (
          <Select label="Marca" data={marcas} value={marca} onChange={setMarca} error={errores.marca} clearable={superadmin} placeholder={superadmin ? 'Todas' : 'Elige'} />
        ) : null}
        <Select label="Agencia" data={agencias} value={agencia} onChange={setAgencia} clearable placeholder="Sin agencia fija" />
        {actor.es_superadmin ? (
          <Switch
            label="Superusuario"
            description="Ve y administra todas las marcas."
            checked={superadmin}
            onChange={(e) => setSuperadmin(e.currentTarget.checked)}
            disabled={esYo}
          />
        ) : null}
        {!nuevo ? (
          <Switch
            label="Activo"
            description={esYo ? 'No puedes desactivar tu propio usuario.' : 'Un usuario inactivo no entra ni recibe solicitudes.'}
            checked={activo}
            onChange={(e) => setActivo(e.currentTarget.checked)}
            disabled={esYo}
          />
        ) : null}

        <fieldset className="role-picker">
          <legend className="field-label">Roles</legend>
          {opciones.roles.map((r) => {
            const sel = roles[r.id]
            const bloqueado = r.clave === 'ADMIN' && !actor.es_superadmin
            return (
              <div key={r.id} className="role-option" data-on={sel?.on || undefined}>
                <Checkbox
                  label={r.nombre}
                  description={r.que_hace}
                  checked={sel?.on ?? false}
                  disabled={bloqueado}
                  onChange={(e) => {
                    const on = e.currentTarget.checked
                    setRoles((p) => ({ ...p, [r.id]: { ...p[r.id], on } }))
                  }}
                />
                {sel?.on && r.clave !== 'ADMIN' && r.clave !== 'SOLICITANTE' ? (
                  <Select
                    size="xs"
                    data={agencias}
                    value={sel.agencia}
                    onChange={(v) => setRoles((p) => ({ ...p, [r.id]: { ...p[r.id], agencia: v } }))}
                    clearable
                    placeholder="En todas las agencias"
                    aria-label={`Agencia donde aplica ${r.nombre}`}
                  />
                ) : null}
              </div>
            )
          })}
        </fieldset>
      </div>
      <div className="drawer-foot">
        <button type="button" className="btn" onClick={onClose}>Cancelar</button>
        <button type="submit" className="btn btn-primary" disabled={guardando}>
          {guardando ? 'Guardando…' : nuevo ? 'Dar de alta' : 'Guardar cambios'}
        </button>
      </div>
    </form>
  )
}

export function UsuariosPage() {
  const actor = useAuthStore((s) => s.user)!
  const [params, setParams] = useSearchParams()
  const usuarios = useRecurso(() => usuariosService.listar(), [])
  const opciones = useRecurso<Opciones>(async () => {
    const [agencias, marcas, roles] = await Promise.all([
      catalogosService.opciones('agencias'),
      catalogosService.opciones('marcas'),
      rolesService.listar(),
    ])
    return { agencias, marcas, roles }
  }, [])
  const [vistaSel, setVista] = useState<Vista | null>(null)
  const [q, setQ] = useState('')
  const [editandoSel, setEditando] = useState<Usuario | 'nuevo' | null>(null)

  // ?u=ID abre la ficha (lo usa el buscador)
  const uParam = params.get('u')
  const desdeParam = uParam ? (usuarios.data?.find((x) => x.id === Number(uParam)) ?? null) : null
  const editando = editandoSel ?? desdeParam
  const vista: Vista = vistaSel ?? (desdeParam && !desdeParam.activo ? 'inactivos' : 'activos')

  const cerrar = () => {
    setEditando(null)
    if (uParam) setParams({}, { replace: true })
  }

  const lista = usuarios.data ?? []
  const activos = lista.filter((u) => u.activo)
  const inactivos = lista.filter((u) => !u.activo)
  const base = vista === 'activos' ? activos : inactivos
  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return base
    return base.filter((u) =>
      [u.nombre, u.correo, u.agencia ?? '', ...u.roles.map((r) => r.nombre)].some((s) => s.toLowerCase().includes(t)),
    )
  }, [base, q])
  const sinRol = activos.filter((u) => u.roles.length === 0).length

  return (
    <>
      <PageHeader
        title="Usuarios"
        lede={
          usuarios.data ? (
            <>
              {plural(activos.length, 'persona activa', 'personas activas')}
              {actor.es_superadmin ? ' en todas las marcas' : actor.marca ? ` en ${actor.marca}` : ''}
              {sinRol ? `; ${plural(sinRol, 'sin rol', 'sin rol')} todavía.` : '. Entran con su cuenta de Google.'}
            </>
          ) : usuarios.error ? null : (
            <Skel w={320} h={14} />
          )
        }
        actions={
          <button type="button" className="btn btn-primary" onClick={() => setEditando('nuevo')} disabled={!opciones.data}>
            <Plus aria-hidden="true" />
            Dar de alta
          </button>
        }
      />
      <Tabs
        label="Estado"
        value={vista}
        onChange={setVista}
        items={[
          { key: 'activos', label: 'Activos', count: usuarios.data ? activos.length : undefined },
          { key: 'inactivos', label: 'Inactivos', count: usuarios.data ? inactivos.length : undefined },
        ]}
      />
      <div className="toolbar">
        <span className="count">{usuarios.data ? plural(visibles.length, 'usuario') : <Skel w={90} />}</span>
        <label className="search">
          <Search aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder="Buscar por nombre, correo o rol" aria-label="Buscar usuarios" />
        </label>
      </div>
      <section className="panel" aria-label="Usuarios">
        {usuarios.error ? (
          <ErrorState message={`No se pudo cargar la lista. ${usuarios.error}`} onRetry={usuarios.reload} />
        ) : (
          <div className="table-wrap">
            <table className="data-table responsive">
              <thead>
                <tr>
                  <th scope="col">Persona</th>
                  <th scope="col">Roles</th>
                  <th scope="col">Agencia</th>
                  <th scope="col">Último acceso</th>
                </tr>
              </thead>
              <tbody>
                {usuarios.data === null
                  ? Array.from({ length: 8 }, (_, i) => (
                      <tr key={i}>
                        <td><span className="person"><Skel w={28} h={28} style={{ borderRadius: 99 }} /><span><Skel w={140} /><span className="cell-sub"><Skel w={180} h={12} /></span></span></span></td>
                        <td><Skel w={160} h={20} /></td>
                        <td><Skel w={80} /></td>
                        <td><Skel w={70} /></td>
                      </tr>
                    ))
                  : visibles.map((u) => (
                      <tr key={u.id} className="row-link" onClick={() => setEditando(u)}>
                        <td data-ph="tl">
                          <span className="person">
                            <Avatar id={u.id} nombre={u.nombre} src={u.avatar_url} />
                            <span>
                              <button type="button" className="cell-main row-button" onClick={(e) => { e.stopPropagation(); setEditando(u) }}>
                                {u.nombre}
                              </button>
                              <span className="cell-sub">{u.correo}</span>
                            </span>
                          </span>
                        </td>
                        <td data-ph="row">
                          {u.roles.length === 0 ? (
                            <span className="pill pill-warning">Sin rol</span>
                          ) : (
                            <span className="chip-list">
                              {u.es_superadmin ? <span className="chip">Superusuario</span> : null}
                              {u.roles.map((r) => (
                                <span key={r.rol_id} className="chip">
                                  {r.nombre}
                                  {r.agencia ? <i>{r.agencia}</i> : null}
                                </span>
                              ))}
                            </span>
                          )}
                        </td>
                        <td data-ph="hide">{u.agencia ?? <span className="faint">Todas</span>}</td>
                        <td data-ph="tr" className="muted">{recency(u.ultimo_acceso) ?? <span className="faint">Nunca</span>}</td>
                      </tr>
                    ))}
              </tbody>
            </table>
            {usuarios.data && visibles.length === 0 ? (
              <Empty>{q ? `Nadie coincide con "${q}".` : vista === 'inactivos' ? 'No hay usuarios inactivos.' : 'Aún no hay usuarios.'}</Empty>
            ) : null}
          </div>
        )}
      </section>

      <Drawer
        opened={editando !== null}
        onClose={cerrar}
        position="right"
        size={480}
        title={editando === 'nuevo' ? 'Dar de alta a una persona' : editando ? editando.nombre : ''}
      >
        {editando !== null && opciones.data ? (
          <FormUsuario
            key={editando === 'nuevo' ? 'nuevo' : editando.id}
            usuario={editando === 'nuevo' ? null : editando}
            opciones={opciones.data}
            actor={actor}
            onClose={cerrar}
            onSaved={(u) => {
              usuarios.mutate((prev) => {
                if (!prev) return prev
                return prev.some((x) => x.id === u.id) ? prev.map((x) => (x.id === u.id ? u : x)) : [...prev, u]
              })
              cerrar()
            }}
          />
        ) : opciones.error ? (
          <ErrorState message={opciones.error} onRetry={opciones.reload} />
        ) : null}
      </Drawer>
    </>
  )
}
