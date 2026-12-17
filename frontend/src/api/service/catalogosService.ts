import { client } from '@/api/client'
import { catalogoListaSchema, catalogosResumenSchema, opcionesSchema } from '@/types/api/schemas'

export const catalogosService = {
  async resumen() {
    const { data } = await client.get('/catalogos')
    return catalogosResumenSchema.parse(data)
  },
  async listar(clave: string) {
    const { data } = await client.get(`/catalogos/${clave}`)
    return catalogoListaSchema.parse(data)
  },
  async opciones(clave: string) {
    const { data } = await client.get(`/catalogos/${clave}/opciones`)
    return opcionesSchema.parse(data)
  },
  async crear(clave: string, valores: Record<string, string | number | null>) {
    await client.post(`/catalogos/${clave}`, { valores })
  },
  async actualizar(clave: string, id: number, valores: Record<string, string | number | null>) {
    await client.patch(`/catalogos/${clave}/${id}`, { valores })
  },
  async cambiarActivo(clave: string, id: number, activo: boolean) {
    await client.put(`/catalogos/${clave}/${id}/activo`, { activo })
  },
}

