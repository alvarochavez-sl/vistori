import { client } from '@/api/client'
import { lotesSchema, resumenLoteSchema } from '@/types/api/schemas'
import { z } from 'zod'

export const migracionService = {
  async lotes() {
    const { data } = await client.get('/migracion/lotes')
    return lotesSchema.parse(data)
  },
  async cargar(archivo: File) {
    const form = new FormData()
    form.append('archivo', archivo)
    const { data } = await client.post('/migracion/lotes', form, { headers: { 'Content-Type': 'multipart/form-data' } })
    return resumenLoteSchema.parse(data)
  },
  async resumen(id: number) {
    const { data } = await client.get(`/migracion/lotes/${id}`)
    return resumenLoteSchema.parse(data)
  },
  async asignar(texto: string, casoId: number) {
    await client.post('/migracion/alias', { texto, caso_id: casoId })
  },
  async importar(id: number) {
    const { data } = await client.post(`/migracion/lotes/${id}/importar`)
    return z.object({ importadas: z.number(), usuarios_creados: z.number(), resumen: resumenLoteSchema }).parse(data)
  },
  async deshacer(id: number) {
    const { data } = await client.post(`/migracion/lotes/${id}/deshacer`)
    return z.object({ borradas: z.number(), resumen: resumenLoteSchema }).parse(data)
  },
  async borrar(id: number) {
    await client.delete(`/migracion/lotes/${id}`)
  },
}
