import { client } from '@/api/client'
import { opcionesCapturaSchema, solicitudesSchema, solicitudSchema } from '@/types/api/schemas'

/** Valores del formulario tal como los recibe la API (todo opcional en un borrador). */
export type ValoresSolicitud = Record<string, string | number | null | { accesorio: string; costo: number | string }[]>

export const solicitudesService = {
  async opciones() {
    const { data } = await client.get('/solicitudes/opciones')
    return opcionesCapturaSchema.parse(data)
  },
  async listar(alcance: 'mias' | 'todas' = 'mias') {
    const { data } = await client.get('/solicitudes', { params: { alcance } })
    return solicitudesSchema.parse(data)
  },
  async detalle(id: number) {
    const { data } = await client.get(`/solicitudes/${id}`)
    return solicitudSchema.parse(data)
  },
  async crear(casoId: number, valores: ValoresSolicitud = {}, marcaId?: number | null) {
    const { data } = await client.post('/solicitudes', { caso_id: casoId, marca_id: marcaId ?? null, ...valores })
    return solicitudSchema.parse(data)
  },
  async guardar(id: number, valores: ValoresSolicitud) {
    const { data } = await client.patch(`/solicitudes/${id}`, valores)
    return solicitudSchema.parse(data)
  },
  async enviar(id: number) {
    const { data } = await client.post(`/solicitudes/${id}/enviar`)
    return solicitudSchema.parse(data)
  },
  async cancelar(id: number, comentario: string | null) {
    const { data } = await client.post(`/solicitudes/${id}/cancelar`, { comentario })
    return solicitudSchema.parse(data)
  },
  async subirArchivo(id: number, tipo: string, archivo: File) {
    const form = new FormData()
    form.append('tipo', tipo)
    form.append('archivo', archivo)
    const { data } = await client.post(`/solicitudes/${id}/archivos`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return solicitudSchema.parse(data)
  },
  async borrarArchivo(id: number, archivoId: number) {
    const { data } = await client.delete(`/solicitudes/${id}/archivos/${archivoId}`)
    return solicitudSchema.parse(data)
  },
  urlArchivo: (id: number, archivoId: number) => `/api/solicitudes/${id}/archivos/${archivoId}`,
}
