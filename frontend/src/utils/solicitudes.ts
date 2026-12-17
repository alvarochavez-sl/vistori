import type { EstadoPaso, EstadoSolicitud, SessionUser, SolicitudResumen } from '@/types/api/schemas'

export const ESTADO: Record<EstadoSolicitud, { label: string; pill: string }> = {
  borrador: { label: 'Borrador', pill: 'pill' },
  en_aprobacion: { label: 'En aprobación', pill: 'pill pill-progress' },
  devuelta: { label: 'Devuelta', pill: 'pill pill-warning' },
  en_cumplimiento: { label: 'En cumplimiento', pill: 'pill pill-progress' },
  cerrada: { label: 'Cerrada', pill: 'pill pill-positive' },
  rechazada: { label: 'Rechazada', pill: 'pill pill-negative' },
  cancelada: { label: 'Cancelada', pill: 'pill' },
}

export const PASO: Record<EstadoPaso, string> = {
  en_espera: 'Por llegar',
  pendiente: 'Pendiente',
  aprobado: 'Aprobado',
  hecho: 'Hecho',
  rechazado: 'Rechazado',
  devuelto: 'Devuelto',
  omitido: 'No aplica',
}

/** Verbo de la bitácora: "Andrea Zamora envió la solicitud" */
export const ACCION: Record<string, string> = {
  crear: 'creó el borrador',
  enviar: 'envió la solicitud',
  avanzar: 'avanzó la solicitud',
  aprobar: 'aprobó',
  rechazar: 'rechazó',
  devolver: 'devolvió para corrección',
  hecho: 'marcó como hecho',
  cancelar: 'canceló la solicitud',
  cerrar: 'cerró la solicitud',
  firmar: 'firmó',
  recordar: 'envió un recordatorio',
  escalar: 'escaló al suplente',
  certificar: 'emitió el certificado Mazda Care',
}

/** Grupos de la lista: lo que espera al solicitante, lo que está en curso y lo terminado */
export type Grupo = 'atender' | 'curso' | 'terminadas' | 'todas'
export const GRUPO: Record<Exclude<Grupo, 'todas'>, EstadoSolicitud[]> = {
  atender: ['borrador', 'devuelta'],
  curso: ['en_aprobacion', 'en_cumplimiento'],
  terminadas: ['cerrada', 'rechazada', 'cancelada'],
}

export const nombreSolicitud = (s: Pick<SolicitudResumen, 'tipo' | 'subtipo'>) => s.subtipo ?? s.tipo

export const puedeCapturar = (u: SessionUser) => u.roles.some((r) => r.clave === 'SOLICITANTE')

/** Para qué sirve cada tipo, en una línea (paso 1 de la captura) */
export const TIPO_DESCRIPCION: Record<string, string> = {
  ACC_VENTA: 'Accesorios que se venden con la unidad. Refacciones aprueba y genera el pedido.',
  CORTESIA: 'Algo que la agencia otorga al cliente: un descuento, un servicio, una garantía, un traslado.',
  FACT_OI: 'Un trabajo que se factura a un departamento interno.',
  TRASLADO: 'Mover una unidad entre Tijuana, Mexicali y Ensenada.',
}

export function tamano(bytes: number) {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Qué dice cada aviso de la campana: "Josefco Díaz aprobó Aprobación GG" */
export function textoAviso(a: { evento: string; actor: string | null; paso: string | null }): string {
  const quien = a.actor ?? 'Vistori'
  const paso = a.paso ?? 'el paso'
  switch (a.evento) {
    case 'enviada': return 'Enviaste la solicitud; ya está en aprobación'
    case 'paso_pendiente': return `Te toca: ${paso}`
    case 'aprobar': return `${quien} aprobó ${paso}`
    case 'aprobada': return 'Tiene todas las aprobaciones'
    case 'aviso_gmc': return 'Se aprobó (aviso de Garantía Extendida y Mazda Care)'
    case 'devolver': return `${quien} la devolvió para corrección`
    case 'rechazar': return `${quien} la rechazó`
    case 'hecho': return `${quien} marcó como hecho: ${paso}`
    case 'cerrada': return 'Terminó todos sus pasos'
    case 'certificado': return `${quien} emitió el certificado Mazda Care`
    case 'cancelada': return `${quien} la canceló; ya no necesita tu respuesta`
    case 'recordatorio': return `Sigue esperando tu respuesta: ${paso}`
    case 'escalado': return `Escaló a ti como suplente: ${paso}`
    default: return a.evento
  }
}

/** Cómo le llegó el paso a quien lo resuelve */
export const VIA: Record<string, (titular: string) => string | null> = {
  titular: () => null,
  propia: (t) => `Como suplente de ${t}, que la capturó`,
  inactivo: (t) => `Como suplente de ${t}, dado de baja`,
  escalado: (t) => `Como suplente de ${t}: escaló por falta de respuesta`,
}
