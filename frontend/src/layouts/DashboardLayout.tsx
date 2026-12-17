import { Drawer } from '@mantine/core'
import { useMediaQuery } from '@mantine/hooks'
import { Menu as MenuIcon } from 'lucide-react'
import { Suspense, useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router'

import { AccountMenu } from '@/components/layout/AccountMenu'
import { Avisos } from '@/components/layout/Avisos'
import { Finder } from '@/components/layout/Finder'
import { NavContent, Sidebar } from '@/components/layout/Sidebar'
import { useAuthStore } from '@/store/authStore'
import { useAvisosStore } from '@/store/avisosStore'

const CADA_MINUTO = 60_000

/** Contadores de la bandeja y de avisos: al navegar y cada minuto. */
function useAvisos() {
  const { pathname } = useLocation()
  const bandeja = useAuthStore((s) => s.user?.permisos.bandeja ?? false)
  const refrescar = useAvisosStore((s) => s.refrescar)
  useEffect(() => {
    void refrescar(bandeja)
  }, [pathname, bandeja, refrescar])
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refrescar(bandeja)
    }, CADA_MINUTO)
    return () => window.clearInterval(t)
  }, [bandeja, refrescar])
}

export function DashboardLayout() {
  const isMobile = useMediaQuery('(max-width: 1100px)')
  const [sidebarVisible, setSidebarVisible] = useState(true)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const closeMobileMenu = () => setMobileMenuOpen(false)
  const menuOpen = isMobile ? mobileMenuOpen : sidebarVisible
  const toggleMenu = () => {
    if (isMobile) setMobileMenuOpen((open) => !open)
    else setSidebarVisible((visible) => !visible)
  }
  useAvisos()

  return (
    <div className={`app${sidebarVisible ? '' : ' sidebar-hidden'}`}>
      <Sidebar />
      <header className="topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="btn btn-ghost menu-button"
            onClick={toggleMenu}
            aria-label={menuOpen ? 'Ocultar menú' : 'Mostrar menú'}
            aria-expanded={menuOpen}
            aria-controls="navigation-drawer"
            style={{ height: 40, width: 40, padding: 0 }}
          >
            <MenuIcon />
          </button>
        </div>
        <Finder />
        <div className="topbar-right">
          <Avisos />
          <AccountMenu />
        </div>
      </header>
      <main className="sheet">
        <div className="canvas">
          <Suspense fallback={null}>
            <Outlet />
          </Suspense>
        </div>
      </main>
      <Drawer id="navigation-drawer" opened={isMobile && mobileMenuOpen} onClose={closeMobileMenu} size={280} padding={12} withCloseButton={false} aria-label="Menú">
        <div className="sidebar" style={{ display: 'flex', padding: 0 }}>
          <NavContent onNavigate={closeMobileMenu} />
        </div>
      </Drawer>
    </div>
  )
}
