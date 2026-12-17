import { Select } from '@mantine/core'
import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router'

import { rolesService } from '@/api/service/rolesService'
import { usuariosService } from '@/api/service/usuariosService'
import { Avatar } from '@/components/common/Avatar'
import { PageHeader } from '@/components/common/PageHeader'
import { ErrorState, Skel } from '@/components/common/States'
import { useAuthStore } from '@/store/authStore'
import type { Opcion, Rol, Titular, Usuario } from '@/types/api/schemas'
import { plural } from '@/utils/format'
import { notifyError, notifyOk } from '@/utils/notify'
import { useRecurso } from '@/utils/useRecurso'

/** Roles que aparecen en alguna ruta: sin titular detienen casos */
const necesarios = (r: Rol) => (r.clave === 'REFACCIONES' ? 2 : 1)

function estadoRol(r: Rol) {
  if (r.clave === 'SOLICITANTE' || r.clave === 'ADMIN') return null
  if (r.clave === 'AVISO_GMC') {
    return r.titulares.length ? (
      <span className="pill pill-positive">{plural(r.titulares.length, 'destinatario')}</span>
    ) : (
      <span className="pill pill-warning">Sin destinatarios</span>
    )
  }
  const n = necesarios(r)
  if (r.titulares.length < n) {
    return (
      <span className="pill pill-negative">
        {r.titulares.length === 0 ? 'Sin titular' : `${r.titulares.length} de ${n} titulares`}
        {r.casos ? ` · detiene ${plural(r.casos, 'caso')}` : ''}
      </span>
    )
  }
  const sinSup = r.titulares.filter((t) => !t.suplente_id).length
  return sinSup ? (
    <span className="pill pill-warning">{sinSup === 1 && r.titulares.length === 1 ? 'Sin suplente' : `${sinSup} sin suplente`}</span>
  ) : (
    <span className="pill pill-positive">Cubierto</span>
  )
}

function FilaTitular({ rol, t, candidatos, puedeSuplentes, onSuplente }: {
  rol: Rol
  t: Titular
  candidatos: Opcion[]
  puedeSuplentes: boolean
  onSuplente: (rol: Rol, t: Titular, suplente: number | null) => void
}) {
  const data = candidatos.filter((c) => c.id !== t.usuario_id).map((c) => ({ value: String(c.id), label: c.nombre }))
  const conSuplente = rol.clave !== 'SOLICITANTE' && rol.clave !== 'ADMIN' && rol.clave !== 'AVISO_GMC'
  return (
    <li className="holder">
      <Avatar id={t.usuario_id} nombre={t.nombre} size={28} />
      <span className="holder-name">
        <span className="cell-main">{t.nombre}</span>
        <span className="cell-sub">{t.agencia ?? 'Todas las agencias'}</span>
      </span>
      {conSuplente ? (
        puedeSuplentes ? (
          <Select
            size="xs"
            className="holder-sup"
            data={data}
            value={t.suplente_id ? String(t.suplente_id) : null}
            onChange={(v) => onSuplente(rol, t, v ? Number(v) : null)}
            placeholder="Sin suplente"
            clearable
            searchable
            aria-label={`Suplente de ${t.nombre} como ${rol.nombre}`}
          />
        ) : (
          <span className="holder-sup cell-sub">{t.suplente ? `Suplente: ${t.suplente}` : 'Sin suplente'}</span>
        )
      ) : null}
    </li>
  )
}

function AgregarTitular({ rol, usuarios, onAdded }: { rol: Rol; usuarios: Usuario[]; onAdded: () => void }) {
  const [abierto, setAbierto] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const yaTienen = new Set(rol.titulares.map((t) => t.usuario_id))
  const data = usuarios
    .filter((u) => u.activo && !yaTienen.has(u.id))
    .map((u) => ({ value: String(u.id), label: u.nombre }))

  async function agregar(v: string | null) {
    const u = usuarios.find((x) => x.id === Number(v))
    if (!u) return
    setGuardando(true)
    try {
      const roles = [
        ...u.roles.map((r) => ({ rol_id: r.rol_id, agencia_id: r.agencia_id })),
        { rol_id: rol.id, agencia_id: null },
      ]
      await usuariosService.asignarRoles(u.id, roles)
      notifyOk(`${u.nombre} ahora es ${rol.nombre}`)
      setAbierto(false)
      onAdded()
    } catch (e) {
      notifyError(e)
    } finally {
      setGuardando(false)
    }
  }

  if (!abierto) {
    return (
      <button type="button" className="btn-text" onClick={() => setAbierto(true)}>
        {rol.clave === 'AVISO_GMC' ? 'Agregar destinatario' : 'Agregar titular'}
      </button>
    )
  }
  return (
    <Select
      size="xs"
      data={data}
      onChange={(v) => void agregar(v)}
      placeholder="Elige a la persona"
      searchable
      autoFocus
      disabled={guardando}
      onBlur={() => setAbierto(false)}
      aria-label={`Agregar titular a ${rol.nombre}`}
      nothingFoundMessage="Nadie más disponible"
    />
  )
}

export function RolesPage() {
  const user = useAuthStore((s) => s.user)!
  const admin = user.permisos.admin
  const [params] = useSearchParams()
  const rolParam = params.get('rol')
  const roles = useRecurso(() => rolesService.listar(), [])
  const candidatos = useRecurso(() => rolesService.candidatos(), [])
  const usuarios = useRecurso(() => (admin ? usuariosService.listar() : Promise.resolve([] as Usuario[])), [admin])

  useEffect(() => {
    if (!roles.data || !rolParam) return
    requestAnimationFrame(() => document.getElementById(`rol-${rolParam}`)?.scrollIntoView({ block: 'start' }))
  }, [roles.data, rolParam])

  async function cambiarSuplente(rol: Rol, t: Titular, suplente: number | null) {
    const nombre = candidatos.data?.find((c) => c.id === suplente)?.nombre ?? null
    roles.mutate((prev) =>
      prev?.map((r) =>
        r.id !== rol.id
          ? r
          : { ...r, titulares: r.titulares.map((x) => (x.usuario_id === t.usuario_id ? { ...x, suplente_id: suplente, suplente: nombre } : x)) },
      ) ?? prev,
    )
    try {
      await rolesService.asignarSuplente(rol.id, t.usuario_id, suplente)
      notifyOk(suplente ? `${nombre} cubre a ${t.nombre}` : `${t.nombre} queda sin suplente`)
    } catch (e) {
      notifyError(e)
      void roles.reload()
    }
  }

  const ruta = (roles.data ?? []).filter((r) => r.casos > 0 && r.clave !== 'SOLICITANTE')
  const sinTitular = ruta.filter((r) => r.titulares.length < necesarios(r))

  return (
    <>
      <PageHeader
        title="Roles y suplentes"
        lede={
          roles.data ? (
            sinTitular.length ? (
              <>
                {sinTitular.map((r) => r.nombre).join(' y ')} {sinTitular.length === 1 ? 'no tiene' : 'no tienen'} titular
                suficiente. Las solicitudes se enrutan al rol, nunca a un correo fijo; el suplente recibe lo que llegue cuando
                el titular se ausenta.
              </>
            ) : (
              <>Cada rol de la ruta tiene titular. El suplente recibe lo que llegue cuando el titular se ausenta.</>
            )
          ) : roles.error ? null : (
            <Skel w={460} h={14} />
          )
        }
      />
      {roles.error ? (
        <ErrorState message={`No se pudieron cargar los roles. ${roles.error}`} onRetry={roles.reload} />
      ) : roles.data === null ? (
        Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="setting">
            <div><Skel w={160} h={18} /><p className="desc"><Skel w="90%" h={12} /></p></div>
            <div className="setting-panel"><Skel w="60%" /><Skel w="45%" /></div>
          </div>
        ))
      ) : (
        roles.data.map((r) => (
          <section key={r.id} id={`rol-${r.clave}`} className="setting" aria-current={r.clave === rolParam || undefined}>
            <div>
              <h2>{r.nombre}</h2>
              <p className="desc">{r.que_hace}</p>
              <div className="state">
                {estadoRol(r)}
                {r.casos ? (
                  <Link to={`/matriz?caso=${r.pasos[0]?.caso ?? ''}`} className="muted">
                    Aparece en {plural(r.casos, 'caso')}
                  </Link>
                ) : null}
              </div>
            </div>
            <div className="setting-panel">
              {r.clave === 'SOLICITANTE' ? (
                <p className="muted">
                  {plural(r.titulares.length, 'persona puede', 'personas pueden')} capturar solicitudes.{' '}
                  {admin ? <Link to="/usuarios" className="btn-text">Ver usuarios</Link> : null}
                </p>
              ) : (
                <>
                  {r.titulares.length ? (
                    <ul className="holders">
                      {r.titulares.map((t) => (
                        <FilaTitular
                          key={t.usuario_id}
                          rol={r}
                          t={t}
                          candidatos={candidatos.data ?? []}
                          puedeSuplentes={user.permisos.suplentes}
                          onSuplente={cambiarSuplente}
                        />
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">
                      {r.clave === 'CAJA'
                        ? 'La persona de Caja está por definir. Mientras no haya titular, ningún caso puede cerrarse.'
                        : r.clave === 'AVISO_GMC'
                          ? 'Las cuatro personas que reciben el aviso están por confirmar.'
                          : 'Nadie tiene este rol todavía.'}
                    </p>
                  )}
                  {admin && usuarios.data ? (
                    <div>
                      <AgregarTitular rol={r} usuarios={usuarios.data} onAdded={() => { void roles.reload(); void usuarios.reload() }} />
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </section>
        ))
      )}
    </>
  )
}
