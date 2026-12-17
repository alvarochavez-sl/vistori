import { client } from '@/api/client'
import { opcionesSchema, rolesSchema } from '@/types/api/schemas'

export const rolesService = {
  async listar() {
    const { data } = await client.get('/roles')
    return rolesSchema.parse(data)
  },
  async candidatos() {
    const { data } = await client.get('/roles/candidatos')
    return opcionesSchema.parse(data)
  },
  async asignarSuplente(rolId: number, usuarioId: number, suplenteId: number | null) {
    await client.put(`/roles/${rolId}/titulares/${usuarioId}/suplente`, { suplente_id: suplenteId })
  },
}

