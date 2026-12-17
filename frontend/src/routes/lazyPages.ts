import { lazy } from 'react'

/** Carga diferida de páginas con export nombrado. */
function lazyNamed<M extends Record<string, unknown>, K extends keyof M>(loader: () => Promise<M>, name: K) {
  return lazy(async () => ({ default: (await loader())[name] as React.ComponentType }))
}

export const PreparacionPage = lazyNamed(() => import('@/pages/PreparacionPage'), 'PreparacionPage')
export const MatrizPage = lazyNamed(() => import('@/pages/MatrizPage'), 'MatrizPage')
export const UsuariosPage = lazyNamed(() => import('@/pages/UsuariosPage'), 'UsuariosPage')
export const RolesPage = lazyNamed(() => import('@/pages/RolesPage'), 'RolesPage')
export const CatalogosPage = lazyNamed(() => import('@/pages/CatalogosPage'), 'CatalogosPage')
export const ParametrosPage = lazyNamed(() => import('@/pages/ParametrosPage'), 'ParametrosPage')
export const SolicitudesPage = lazyNamed(() => import('@/pages/SolicitudesPage'), 'SolicitudesPage')
export const NuevaSolicitudPage = lazyNamed(() => import('@/pages/NuevaSolicitudPage'), 'NuevaSolicitudPage')
export const SolicitudPage = lazyNamed(() => import('@/pages/SolicitudPage'), 'SolicitudPage')
export const CertificadosPage = lazyNamed(() => import('@/pages/CertificadosPage'), 'CertificadosPage')
export const ReportesPage = lazyNamed(() => import('@/pages/ReportesPage'), 'ReportesPage')
export const MigracionPage = lazyNamed(() => import('@/pages/MigracionPage'), 'MigracionPage')
export const BandejaPage = lazyNamed(() => import('@/pages/BandejaPage'), 'BandejaPage')
