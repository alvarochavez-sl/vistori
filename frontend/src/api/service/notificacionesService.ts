import { client } from '@/api/client'
import { avisosSchema } from '@/types/api/schemas'

export const notificacionesService = {
  async listar() {
    const { data } = await client.get('/notificaciones')
    return avisosSchema.parse(data)
  },
  /** Sin argumentos marca todos; con solicitudId, los de esa solicitud. */
  async leer(opts: { ids?: number[]; solicitudId?: number } = {}) {
    const { data } = await client.post('/notificaciones/leer', { ids: opts.ids ?? null, solicitud_id: opts.solicitudId ?? null })
    return (data as { no_leidas: number }).no_leidas
  },
}
