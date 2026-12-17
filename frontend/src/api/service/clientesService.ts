import { client } from '@/api/client'
import { busquedaClientesSchema, vehiculosClienteSchema } from '@/types/api/schemas'

/** Clientes y VIN desde QBI; la API los acota a la marca del usuario (o a marcaId si es superusuario). */
export const clientesService = {
  async buscar(q: string, marcaId: number | null, signal?: AbortSignal) {
    const { data } = await client.get('/clientes', { params: { q, marca_id: marcaId ?? undefined }, signal })
    return busquedaClientesSchema.parse(data)
  },
  async vehiculos(cuenta: string, marcaId: number | null) {
    const { data } = await client.get(`/clientes/${encodeURIComponent(cuenta)}/vehiculos`, { params: { marca_id: marcaId ?? undefined } })
    return vehiculosClienteSchema.parse(data)
  },
}
