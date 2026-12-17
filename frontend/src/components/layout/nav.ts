import { ChartColumn, DatabaseZap, FileBadge, FileText, Inbox, Library, ListChecks, Route, SlidersHorizontal, UserCog, Users, type LucideIcon } from 'lucide-react'

import type { SessionUser } from '@/types/api/schemas'
import { puedeCapturar } from '@/utils/solicitudes'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
  group: 'Operación' | 'Administración'
  visible: (u: SessionUser) => boolean
  /** Muestra un número junto a la etiqueta */
  contador?: 'bandeja'
}

export const NAV: NavItem[] = [
  { to: '/bandeja', label: 'Bandeja', icon: Inbox, group: 'Operación', visible: (u) => u.permisos.bandeja, contador: 'bandeja' },
  { to: '/solicitudes', label: 'Solicitudes', icon: FileText, group: 'Operación', visible: (u) => puedeCapturar(u) || u.permisos.admin },
  { to: '/certificados', label: 'Certificados', icon: FileBadge, group: 'Operación', visible: (u) => u.permisos.admin || u.permisos.bandeja },
  { to: '/reportes', label: 'Reportes', icon: ChartColumn, group: 'Operación', visible: (u) => u.permisos.reportes },
  { to: '/preparacion', label: 'Preparación', icon: ListChecks, group: 'Operación', visible: () => true },
  { to: '/matriz', label: 'Matriz de aprobación', icon: Route, group: 'Operación', visible: () => true },
  { to: '/usuarios', label: 'Usuarios', icon: Users, group: 'Administración', visible: (u) => u.permisos.admin },
  { to: '/roles', label: 'Roles y suplentes', icon: UserCog, group: 'Administración', visible: (u) => u.permisos.suplentes },
  { to: '/catalogos', label: 'Catálogos', icon: Library, group: 'Administración', visible: (u) => u.permisos.admin },
  { to: '/parametros', label: 'Parámetros', icon: SlidersHorizontal, group: 'Administración', visible: (u) => u.permisos.admin },
  { to: '/migracion', label: 'Migración de Jotform', icon: DatabaseZap, group: 'Administración', visible: (u) => u.permisos.admin },
]

export const navFor = (u: SessionUser) => NAV.filter((n) => n.visible(u))
