import { client } from '@/api/client'
import { matrizSchema, preparacionSchema } from '@/types/api/schemas'

export const matrizService = {
  async matriz() {
    const { data } = await client.get('/matriz')
    return matrizSchema.parse(data)
  },
  async preparacion() {
    const { data } = await client.get('/matriz/preparacion')
    return preparacionSchema.parse(data)
  },
  async cambiarActivoCaso(id: number, activo: boolean) {
    await client.put(`/matriz/casos/${id}/activo`, { activo })
  },
}
