import { ordenDetalle, UNIDAD } from '@/components/solicitudes/Formulario'
import type { Caso } from '@/types/api/schemas'

/** "Cortesía · Descuento", "Traslado" */
export const nombreCaso = (c: Pick<Caso, 'tipo' | 'subtipo'>) => (c.subtipo ? `${c.tipo} · ${c.subtipo}` : c.tipo)

/** Nombre corto para tablas: el tipo abreviado como lo dice la gente de la agencia */
const TIPO_CORTO: Record<string, string> = {
  ACC_VENTA: 'Accesorios para venta',
  CORTESIA: 'Cortesía',
  FACT_OI: 'Orden interna',
  TRASLADO: 'Traslado',
}
export const tipoCorto = (clave: string) => TIPO_CORTO[clave] ?? clave

/** Etiquetas de los campos que pide cada caso (caso_campo.campo) */
export const CAMPOS: Record<string, string> = {
  fecha_instalacion: 'Fecha de instalación',
  color: 'Color',
  accesorios: 'Accesorios con costo',
  motivo: 'Motivo',
  modelo_id: 'Modelo',
  version_id: 'Versión',
  tipo_descuento_id: 'Tipo de descuento',
  garantia_tipo_id: 'Garantía a otorgar',
  numero_orden: 'Número de orden',
  refaccion: 'Refacción',
  servicio_km_id: 'Servicio',
  otorgado_por: 'Quién otorgó',
  departamento_id: 'Departamento de cargo',
  costo_total: 'Costo total',
  origen_id: 'Origen',
  destino_id: 'Destino',
  'archivo:carta_responsiva': 'Carta responsiva',
  'archivo:recibo_pago': 'Recibo de pago',
  'archivo:evidencia_mazda_care': 'Evidencia Mazda Care',
  marca_modelo_anio: 'Marca, modelo y año',
  link_clear_mechanic: 'Link de Clear Mechanic',
  folio_mazda_care: 'Folio del certificado',
}

/** Campos comunes según las banderas del caso, más los propios */
export function camposDelCaso(c: Caso): string[] {
  const comunes = ['Cliente']
  if (c.requiere_vin) comunes.push('VIN')
  const unidad = c.campos.filter((k) => UNIDAD.includes(k))
  return [...comunes, ...[...unidad, ...ordenDetalle(c)].map((k) => CAMPOS[k] ?? k)]
}
