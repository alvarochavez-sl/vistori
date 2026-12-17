import { Menu, useComputedColorScheme, useMantineColorScheme } from '@mantine/core'
import { LogOut, Moon, Sun } from 'lucide-react'
import { useNavigate } from 'react-router'

import { Avatar } from '@/components/common/Avatar'
import { useAuthStore } from '@/store/authStore'

export function AccountMenu() {
  const user = useAuthStore((s) => s.user)
  const signOut = useAuthStore((s) => s.signOut)
  const { setColorScheme } = useMantineColorScheme()
  const isDark = useComputedColorScheme('light') === 'dark'
  const navigate = useNavigate()
  if (!user) return null
  const rolPrincipal = user.es_superadmin ? 'Superusuario' : (user.roles[0]?.nombre ?? 'Sin rol')

  function cambiarTema() {
    const tema = isDark ? 'light' : 'dark'
    setColorScheme(tema)
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', tema === 'dark' ? '#101316' : '#f9fbfc')
  }

  return (
    <Menu position="bottom-end" width={240} offset={6}>
      <Menu.Target>
        <button type="button" className="btn btn-ghost" style={{ height: 36, paddingLeft: 6 }} aria-label="Cuenta">
          <Avatar id={user.id} nombre={user.nombre} src={user.avatar_url} size={26} />
          <span className="hidden sm:inline">{user.nombre.split(' ')[0]}</span>
        </button>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>
          <b style={{ color: 'var(--text)', fontWeight: 500 }}>{user.nombre}</b>
          <br />
          {user.correo}
          <br />
          {rolPrincipal}
        </Menu.Label>
        <Menu.Divider />
        <Menu.Item leftSection={isDark ? <Sun size={14} /> : <Moon size={14} />} onClick={cambiarTema}>
          {isDark ? 'Usar tema claro' : 'Usar tema oscuro'}
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          leftSection={<LogOut size={14} />}
          onClick={async () => {
            await signOut()
            navigate('/login', { replace: true })
          }}
        >
          Cerrar sesión
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  )
}
