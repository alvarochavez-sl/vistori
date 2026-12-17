import { NavLink } from 'react-router'

import { Mark } from '@/components/common/Mark'
import { navFor } from '@/components/layout/nav'
import { useAuthStore } from '@/store/authStore'
import { useAvisosStore } from '@/store/avisosStore'

export function scopeLabel(marca: string | null, agencia: string | null, superadmin: boolean) {
  if (superadmin && !marca) return 'Todas las marcas'
  return [marca, agencia].filter(Boolean).join(' · ') || 'Sin marca asignada'
}

/** Contenido de la navegación; se usa en la barra lateral y en el menú del teléfono. */
export function NavContent({ onNavigate }: { onNavigate?: () => void }) {
  const user = useAuthStore((s) => s.user)
  const pendientes = useAvisosStore((s) => s.pendientes)
  const vencidas = useAvisosStore((s) => s.vencidas)
  if (!user) return null
  const items = navFor(user)
  const groups = [...new Set(items.map((i) => i.group))]

  return (
    <>
      <div className="brand">
        <Mark size={26} />
        <div>
          <div className="brand-name">Vistori</div>
          <div className="brand-scope">{scopeLabel(user.marca, user.agencia, user.es_superadmin)}</div>
        </div>
      </div>
      <nav aria-label="Principal">
        {groups.map((g) => (
          <div key={g}>
            <div className="nav-group">{g}</div>
            {items
              .filter((i) => i.group === g)
              .map(({ to, label, icon: Icon, contador }) => (
                <NavLink key={to} to={to} end={to === '/'} className="nav-item" onClick={onNavigate}>
                  <Icon aria-hidden="true" />
                  {label}
                  {contador && pendientes ? (
                    <span className="count num" data-alert={vencidas > 0 || undefined} aria-label={`${pendientes} por resolver${vencidas ? `, ${vencidas} pasaron del recordatorio` : ''}`}>{pendientes}</span>
                  ) : null}
                </NavLink>
              ))}
          </div>
        ))}
      </nav>
    </>
  )
}

export function Sidebar() {
  return (
    <aside className="sidebar">
      <NavContent />
    </aside>
  )
}
