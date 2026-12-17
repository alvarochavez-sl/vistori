import { create } from 'zustand'

import { setUnauthorizedHandler } from '@/api/client'
import { authService } from '@/api/service/authService'
import type { SessionUser } from '@/types/api/schemas'

interface AuthState {
  user: SessionUser | null
  /** true mientras se consulta /auth/me por primera vez */
  hydrating: boolean
  hydrated: boolean
  hydrate: () => Promise<void>
  setUser: (user: SessionUser) => void
  signOut: () => Promise<void>
  /** La sesión expiró: limpia sin llamar al servidor */
  expire: () => void
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  hydrating: false,
  hydrated: false,

  async hydrate() {
    if (get().hydrating) return
    set({ hydrating: true })
    try {
      const user = await authService.me()
      set({ user })
    } catch {
      set({ user: null })
    } finally {
      set({ hydrating: false, hydrated: true })
    }
  },

  setUser(user) {
    set({ user, hydrated: true })
  },

  async signOut() {
    try {
      await authService.logout()
    } finally {
      set({ user: null })
    }
  },

  expire() {
    set({ user: null })
  },
}))

setUnauthorizedHandler(() => useAuthStore.getState().expire())
