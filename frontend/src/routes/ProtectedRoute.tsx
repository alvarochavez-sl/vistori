import { useEffect, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'

import { Mark } from '@/components/common/Mark'
import { useAuthStore } from '@/store/authStore'

type Permiso = 'admin' | 'suplentes' | 'reportes'

/** Pide sesión (y opcionalmente un permiso) antes de mostrar la zona. */
export function ProtectedRoute({ children, requiere }: { children: ReactNode; requiere?: Permiso }) {
  const { user, hydrated, hydrate } = useAuthStore()
  const location = useLocation()

  useEffect(() => {
    if (!hydrated) void hydrate()
  }, [hydrated, hydrate])

  if (!hydrated) {
    return (
      <div style={{ display: 'grid', placeItems: 'center', height: '100svh' }} aria-busy="true">
        <Mark size={32} />
      </div>
    )
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  if (requiere && !user.permisos[requiere]) return <Navigate to="/" replace />
  return <>{children}</>
}
