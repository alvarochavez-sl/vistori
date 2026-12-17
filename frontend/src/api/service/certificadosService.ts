import { client } from '@/api/client'
import { certificadoSchema, certificadosSchema, type TipoAceite } from '@/types/api/schemas'

export interface EmitirCertificado {
  solicitud_id: number
  nombres: string
  ap_paterno: string
  ap_materno: string | null
  modelo_id: number
  anio: number
  kms: number[]
  tipo_aceite: TipoAceite
  numero_inventario: string | null
  km_inicio: string
}

export const certificadosService = {
  async listar(q?: string) {
    const { data } = await client.get('/certificados', { params: q ? { q } : {} })
    return certificadosSchema.parse(data)
  },
  async detalle(id: number) {
    const { data } = await client.get(`/certificados/${id}`)
    return certificadoSchema.parse(data)
  },
  async emitir(valores: EmitirCertificado) {
    const { data } = await client.post('/certificados', valores)
    return certificadoSchema.parse(data)
  },
  urlPdf: (id: number) => `/api/certificados/${id}/pdf`,
}
