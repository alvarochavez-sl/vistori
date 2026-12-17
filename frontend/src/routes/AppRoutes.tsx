import { createBrowserRouter, Navigate, RouterProvider } from 'react-router'

import { DashboardLayout } from '@/layouts/DashboardLayout'
import { LoginPage } from '@/pages/LoginPage'
import { ProtectedRoute } from '@/routes/ProtectedRoute'
import {
  BandejaPage,
  CatalogosPage,
  CertificadosPage,
  MatrizPage,
  MigracionPage,
  NuevaSolicitudPage,
  ParametrosPage,
  PreparacionPage,
  ReportesPage,
  RolesPage,
  SolicitudesPage,
  SolicitudPage,
  UsuariosPage,
} from '@/routes/lazyPages'
import { useAuthStore } from '@/store/authStore'
import { puedeCapturar } from '@/utils/solicitudes'

/** Inicio: quien aprueba entra a su bandeja; quien captura, a sus solicitudes; los demás, a la preparación. */
function Inicio() {
  const user = useAuthStore((s) => s.user)
  if (user?.permisos.bandeja) return <Navigate to="/bandeja" replace />
  if (user && puedeCapturar(user)) return <Navigate to="/solicitudes" replace />
  return <Navigate to="/preparacion" replace />
}

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: (
      <ProtectedRoute>
        <DashboardLayout />
      </ProtectedRoute>
    ),
    children: [
      { index: true, element: <Inicio /> },
      { path: 'bandeja', element: <BandejaPage /> },
      { path: 'solicitudes', element: <SolicitudesPage /> },
      { path: 'solicitudes/nueva', element: <NuevaSolicitudPage /> },
      { path: 'solicitudes/:id', element: <SolicitudPage /> },
      { path: 'certificados', element: <CertificadosPage /> },
      { path: 'reportes', element: <ProtectedRoute requiere="reportes"><ReportesPage /></ProtectedRoute> },
      { path: 'preparacion', element: <PreparacionPage /> },
      { path: 'matriz', element: <MatrizPage /> },
      { path: 'usuarios', element: <ProtectedRoute requiere="admin"><UsuariosPage /></ProtectedRoute> },
      { path: 'roles', element: <ProtectedRoute requiere="suplentes"><RolesPage /></ProtectedRoute> },
      { path: 'catalogos', element: <ProtectedRoute requiere="admin"><CatalogosPage /></ProtectedRoute> },
      { path: 'parametros', element: <ProtectedRoute requiere="admin"><ParametrosPage /></ProtectedRoute> },
      { path: 'migracion', element: <ProtectedRoute requiere="admin"><MigracionPage /></ProtectedRoute> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])

export function AppRoutes() {
  return <RouterProvider router={router} />
}
