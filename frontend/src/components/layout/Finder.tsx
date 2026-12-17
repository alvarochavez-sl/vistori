import { Spotlight, spotlight, type SpotlightActionData } from '@mantine/spotlight'
import { Search } from 'lucide-react'
import { useMemo } from 'react'
import { useNavigate } from 'react-router'

import { matrizService } from '@/api/service/matrizService'
import { usuariosService } from '@/api/service/usuariosService'
import { Avatar } from '@/components/common/Avatar'
import { navFor } from '@/components/layout/nav'
import { useAuthStore } from '@/store/authStore'
import { nombreCaso } from '@/utils/casos'
import { useRecurso } from '@/utils/useRecurso'

/** Buscador rápido (Ctrl+K): páginas, personas y casos. */
export function Finder() {
  const user = useAuthStore((s) => s.user)
  const navigate = useNavigate()
  const esAdmin = !!user?.permisos.admin
  const usuarios = useRecurso(() => (esAdmin ? usuariosService.listar() : Promise.resolve([])), [esAdmin])
  const casos = useRecurso(() => matrizService.matriz(), [])

  const actions = useMemo(() => {
    if (!user) return []
    const groups = [
      {
        group: 'Páginas',
        actions: navFor(user).map<SpotlightActionData>((n) => ({
          id: `nav:${n.to}`,
          label: n.label,
          leftSection: <n.icon size={16} strokeWidth={1.5} color="var(--muted)" />,
          onClick: () => navigate(n.to),
        })),
      },
      {
        group: 'Personas',
        actions: (usuarios.data ?? []).map<SpotlightActionData>((u) => ({
          id: `u:${u.id}`,
          label: u.nombre,
          description: u.correo,
          keywords: u.roles.map((r) => r.nombre),
          leftSection: <Avatar id={u.id} nombre={u.nombre} size={24} />,
          onClick: () => navigate(`/usuarios?u=${u.id}`),
        })),
      },
      {
        group: 'Casos',
        actions: (casos.data ?? [])
          .filter((c) => c.activo)
          .map<SpotlightActionData>((c) => ({
            id: `c:${c.clave}`,
            label: nombreCaso(c),
            description: c.pasos.map((p) => p.rol_nombre).join(' → '),
            onClick: () => navigate(`/matriz?caso=${c.clave}`),
          })),
      },
    ]
    return groups.filter((g) => g.actions.length > 0)
  }, [user, usuarios.data, casos.data, navigate])

  return (
    <>
      <button type="button" className="finder" onClick={() => spotlight.open()} aria-label="Buscar páginas, personas o casos">
        <Search aria-hidden="true" />
        <span>Buscar persona, caso o página</span>
        <kbd>Ctrl K</kbd>
      </button>
      <Spotlight
        actions={actions}
        shortcut={['mod + K']}
        nothingFound="Nada coincide."
        limit={12}
        searchProps={{ placeholder: 'Buscar persona, caso o página', leftSection: <Search size={16} /> }}
        scrollable
        maxHeight={420}
      />
    </>
  )
}
