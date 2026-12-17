import { client } from '@/api/client'
import { parametroSchema, parametrosSchema } from '@/types/api/schemas'

export const parametrosService = {
  async listar() {
    const { data } = await client.get('/parametros')
    return parametrosSchema.parse(data)
  },
  async actualizar(clave: string, valor: string) {
    const { data } = await client.put(`/parametros/${clave}`, { valor })
    return parametroSchema.parse(data)
  },
}

