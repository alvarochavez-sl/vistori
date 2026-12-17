import { client } from '@/api/client'
import { bandejaSchema, resumenBandejaSchema, solicitudSchema } from '@/types/api/schemas'

export type AccionAprobacion = 'aprobar' | 'devolver' | 'rechazar' | 'hecho'

export const bandejaService = {
  async listar() {
    const { data } = await client.get('/bandeja')
    return bandejaSchema.parse(data)
  },
  async resumen() {
    const { data } = await client.get('/bandeja/resumen')
    return resumenBandejaSchema.parse(data)
  },
  async resolver(pasoId: number, accion: AccionAprobacion, comentario: string | null, referencia: string | null = null,
                 clave: string | null = null) {
    const { data } = await client.post(`/bandeja/pasos/${pasoId}/resolver`, { accion, comentario, referencia, clave })
    return solicitudSchema.parse(data)
  },
}
