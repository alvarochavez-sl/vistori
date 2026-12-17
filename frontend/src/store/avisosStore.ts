import { create } from 'zustand'

import { bandejaService } from '@/api/service/bandejaService'
import { notificacionesService } from '@/api/service/notificacionesService'
import type { Aviso } from '@/types/api/schemas'

interface AvisosState {
  /** Pasos que me toca resolver y cuántos pasaron del recordatorio */
  pendientes: number
  vencidas: number
  avisos: Aviso[]
  noLeidas: number
  /** Vuelve a pedir los contadores (al navegar, cada minuto y tras resolver) */
  refrescar: (bandeja: boolean) => Promise<void>
  leer: (opts?: { ids?: number[]; solicitudId?: number }) => Promise<void>
}

export const useAvisosStore = create<AvisosState>((set) => ({
  pendientes: 0,
  vencidas: 0,
  avisos: [],
  noLeidas: 0,

  async refrescar(bandeja) {
    try {
      const [avisos, resumen] = await Promise.all([
        notificacionesService.listar(),
        bandeja ? bandejaService.resumen() : Promise.resolve({ pendientes: 0, vencidas: 0 }),
      ])
      set({ avisos: avisos.avisos, noLeidas: avisos.no_leidas, ...resumen })
    } catch {
      // Un contador que no carga no debe interrumpir la pantalla
    }
  },

  async leer(opts = {}) {
    const ahora = new Date().toISOString()
    const toca = (a: Aviso) =>
      !a.leido_en && (opts.ids ? opts.ids.includes(a.id) : opts.solicitudId ? a.solicitud_id === opts.solicitudId : true)
    set((s) => ({ avisos: s.avisos.map((a) => (toca(a) ? { ...a, leido_en: ahora } : a)) }))
    try {
      set({ noLeidas: await notificacionesService.leer(opts) })
    } catch {
      // se reintenta en el siguiente refresco
    }
  },
}))
