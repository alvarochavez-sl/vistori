import { client } from '@/api/client'
import { opcionesReporteSchema, tableroSchema } from '@/types/api/schemas'

export interface FiltrosReporte {
  desde?: string
  hasta?: string
  tipo?: string
  caso_id?: number
  departamento_id?: number
  solicitante_id?: number
  agencia_id?: number
  estado?: string[]
}

/** Query string con los filtros puestos; `estado` se repite (estado=a&estado=b). */
export function queryFiltros(f: FiltrosReporte): URLSearchParams {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(f)) {
    if (v === undefined || v === null || v === '') continue
    if (Array.isArray(v)) v.forEach((x) => q.append(k, x))
    else q.set(k, String(v))
  }
  return q
}

export const reportesService = {
  async opciones() {
    const { data } = await client.get('/reportes/opciones')
    return opcionesReporteSchema.parse(data)
  },
  async tablero(f: FiltrosReporte) {
    const { data } = await client.get(`/reportes?${queryFiltros(f)}`)
    return tableroSchema.parse(data)
  },
  urlExportar: (f: FiltrosReporte) => `/api/reportes/exportar?${queryFiltros(f)}`,
}
