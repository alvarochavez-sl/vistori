/** Contratos de la API. Los servicios validan cada respuesta con schema.parse(). */
import { z } from 'zod'

const id = z.number().int()
const nullableStr = z.string().nullable()

// ------------------------------------------------------------------ sesión
export const rolSesionSchema = z.object({
  clave: z.string(),
  nombre: z.string(),
  agencia_id: id.nullable(),
  agencia: nullableStr,
})

export const sessionUserSchema = z.object({
  id,
  nombre: z.string(),
  correo: z.string(),
  avatar_url: nullableStr,
  agencia_id: id.nullable(),
  agencia: nullableStr,
  marca_id: id.nullable(),
  marca: nullableStr,
  es_superadmin: z.boolean(),
  roles: z.array(rolSesionSchema),
  permisos: z.object({ admin: z.boolean(), suplentes: z.boolean(), bandeja: z.boolean(), reportes: z.boolean(),
    firma_clave: z.boolean().default(false) }),
})
export type SessionUser = z.infer<typeof sessionUserSchema>

export const authConfigSchema = z.object({
  google: z.boolean(),
  dev_login: z.boolean(),
  acceso_local: z.boolean().default(false),
  dev_usuarios: z.array(z.object({ correo: z.string(), nombre: z.string(), roles: z.string() })).optional(),
})
export type AuthConfig = z.infer<typeof authConfigSchema>

// ------------------------------------------------------------------ usuarios
export const rolAsignadoSchema = z.object({
  rol_id: id,
  clave: z.string(),
  nombre: z.string(),
  agencia_id: id.nullable(),
  agencia: nullableStr,
  suplente_id: id.nullable(),
  suplente: nullableStr,
})

export const usuarioSchema = z.object({
  id,
  nombre: z.string(),
  correo: z.string(),
  activo: z.boolean(),
  es_superadmin: z.boolean(),
  avatar_url: nullableStr,
  ultimo_acceso: nullableStr,
  creado_en: z.string(),
  agencia_id: id.nullable(),
  agencia: nullableStr,
  marca_id: id.nullable(),
  marca: nullableStr,
  roles: z.array(rolAsignadoSchema),
})
export type Usuario = z.infer<typeof usuarioSchema>
export const usuariosSchema = z.array(usuarioSchema)

// ------------------------------------------------------------------ roles
export const titularSchema = z.object({
  usuario_id: id,
  nombre: z.string(),
  correo: z.string(),
  agencia_id: id.nullable(),
  agencia: nullableStr,
  suplente_id: id.nullable(),
  suplente: nullableStr,
})
export type Titular = z.infer<typeof titularSchema>

export const rolSchema = z.object({
  id,
  clave: z.string(),
  nombre: z.string(),
  que_hace: z.string(),
  casos: z.number().int(),
  pasos: z.array(z.object({ caso: z.string(), paso: z.string(), tipo: z.string() })),
  titulares: z.array(titularSchema),
})
export type Rol = z.infer<typeof rolSchema>
export const rolesSchema = z.array(rolSchema)

// ------------------------------------------------------------------ catálogos
export const campoSchema = z.object({
  nombre: z.string(),
  etiqueta: z.string(),
  tipo: z.enum(['texto', 'entero', 'ref', 'fecha']),
  requerido: z.boolean(),
  ref: nullableStr,
  max_len: z.number().nullable(),
  mayusculas: z.boolean(),
  patron: nullableStr,
  ayuda: nullableStr,
})
export type Campo = z.infer<typeof campoSchema>

export const catalogoDefSchema = z.object({
  clave: z.string(),
  titulo: z.string(),
  singular: z.string(),
  descripcion: z.string(),
  campos: z.array(campoSchema),
  uso_etiqueta: z.string().nullable(),
  por_marca: z.boolean(),
})
export type CatalogoDef = z.infer<typeof catalogoDefSchema>

export const catalogoResumenSchema = catalogoDefSchema.extend({
  total: z.number().int(),
  activos: z.number().int(),
})
export type CatalogoResumen = z.infer<typeof catalogoResumenSchema>
export const catalogosResumenSchema = z.array(catalogoResumenSchema)

export const catalogoItemSchema = z
  .object({ id, activo: z.boolean(), uso: z.number().int().nullable() })
  .catchall(z.union([z.string(), z.number(), z.boolean(), z.null()]))
export type CatalogoItem = z.infer<typeof catalogoItemSchema>

export const catalogoListaSchema = z.object({
  catalogo: catalogoDefSchema,
  items: z.array(catalogoItemSchema),
})

export const opcionSchema = z.object({ id, nombre: z.string() })
export type Opcion = z.infer<typeof opcionSchema>
export const opcionesSchema = z.array(opcionSchema)

// ------------------------------------------------------------------ parámetros
export const parametroSchema = z.object({
  clave: z.string(),
  nombre: z.string(),
  valor: z.string(),
  unidad: nullableStr,
  descripcion: nullableStr,
  minimo: z.coerce.number().nullable(),
  maximo: z.coerce.number().nullable(),
  confirmado: z.boolean(),
  actualizado_en: nullableStr,
  actualizado_por: nullableStr,
})
export type Parametro = z.infer<typeof parametroSchema>
export const parametrosSchema = z.array(parametroSchema)

// ------------------------------------------------------------------ matriz
export const pasoSchema = z.object({
  orden: z.number().int(),
  tipo: z.enum(['aprobacion', 'cumplimiento']),
  nombre: z.string(),
  rol: z.string(),
  rol_nombre: z.string(),
  usa_limite_monto: z.boolean(),
  requiere_todos: z.boolean(),
  titulares: z.number().int(),
  cubierto: z.boolean(),
})
export type Paso = z.infer<typeof pasoSchema>

export const casoSchema = z.object({
  id,
  clave: z.string(),
  subtipo: nullableStr,
  activo: z.boolean(),
  pide_departamento: z.boolean(),
  requiere_vin: z.boolean(),
  permite_costo_cero: z.boolean(),
  calcula_total: z.boolean(),
  hist_solicitudes: z.number().int().nullable(),
  hist_monto: z.coerce.number().nullable(),
  tipo_clave: z.string(),
  tipo: z.string(),
  campos: z.array(z.string()),
  pasos: z.array(pasoSchema),
  faltan: z.array(z.string()),
  listo: z.boolean(),
})
export type Caso = z.infer<typeof casoSchema>
export const matrizSchema = z.array(casoSchema)

export const pendienteSchema = z.discriminatedUnion('tipo', [
  z.object({
    tipo: z.literal('rol_sin_titular'),
    rol: z.string(),
    rol_nombre: z.string(),
    casos: z.number().int(),
    titulares: z.number().int(),
    necesarios: z.number().int(),
    solicitudes_hist: z.number().int(),
  }),
  z.object({
    tipo: z.literal('sin_suplente'),
    rol: z.string(),
    rol_nombre: z.string(),
    casos: z.number().int(),
    titulares: z.number().int(),
    sin_suplente: z.number().int(),
  }),
  z.object({
    tipo: z.literal('avisos_sin_destinatarios'),
    rol: z.string(),
    rol_nombre: z.string(),
    casos: z.number().int(),
    titulares: z.number().int(),
  }),
  z.object({
    tipo: z.literal('parametro'),
    clave: z.string(),
    nombre: z.string(),
    valor: z.string(),
    unidad: nullableStr,
  }),
  z.object({ tipo: z.literal('usuarios_sin_rol'), usuarios: z.array(z.string()) }),
])
export type Pendiente = z.infer<typeof pendienteSchema>

export const preparacionSchema = z.object({
  usuarios_activos: z.number().int(),
  casos_total: z.number().int(),
  casos_listos: z.number().int(),
  solicitudes_hist_total: z.number().int(),
  solicitudes_hist_listas: z.number().int(),
  roles_total: z.number().int(),
  roles_cubiertos: z.number().int(),
  parametros_por_confirmar: z.number().int(),
  pendientes: z.array(pendienteSchema),
})
export type Preparacion = z.infer<typeof preparacionSchema>

// ------------------------------------------------------------------ solicitudes (Fase 2)
export const estadoSolicitudSchema = z.enum([
  'borrador', 'en_aprobacion', 'devuelta', 'en_cumplimiento', 'cerrada', 'rechazada', 'cancelada',
])
export type EstadoSolicitud = z.infer<typeof estadoSolicitudSchema>

export const estadoPasoSchema = z.enum(['en_espera', 'pendiente', 'aprobado', 'hecho', 'rechazado', 'devuelto', 'omitido'])
export type EstadoPaso = z.infer<typeof estadoPasoSchema>

const opcionMarcaSchema = z.object({ id, nombre: z.string(), marca_id: id, marca: z.string() })

export const casoCapturaSchema = z.object({
  id,
  clave: z.string(),
  subtipo: nullableStr,
  tipo_clave: z.string(),
  tipo: z.string(),
  requiere_vin: z.boolean(),
  pide_departamento: z.boolean(),
  permite_costo_cero: z.boolean(),
  calcula_total: z.boolean(),
  hist_solicitudes: z.number().int().nullable(),
  campos: z.array(z.string()),
  archivos: z.array(z.string()),
  pasos: z.array(pasoSchema),
  faltan: z.array(z.string()),
  listo: z.boolean(),
})
export type CasoCaptura = z.infer<typeof casoCapturaSchema>

export const opcionesCapturaSchema = z.object({
  casos: z.array(casoCapturaSchema),
  catalogos: z.object({
    modelos: z.array(opcionMarcaSchema),
    versiones: z.array(opcionSchema),
    servicios_km: z.array(opcionSchema.extend({ km: z.number().int() })),
    tipos_descuento: z.array(opcionSchema),
    garantias: z.array(opcionSchema),
    departamentos: z.array(opcionSchema),
    agencias: z.array(opcionSchema),
    marcas: z.array(opcionSchema),
  }),
  parametros: z.object({
    monto_limite_gg: z.coerce.number().nullable(),
    motivo_min_caracteres: z.number().int(),
    archivo_max_mb: z.number().int(),
    dias_duplicado: z.number().int(),
  }),
  etiquetas: z.record(z.string(), z.string()),
  tipos_archivo: z.record(z.string(), z.string()),
  puede_capturar: z.boolean(),
  elige_marca: z.boolean(),
})
export type OpcionesCaptura = z.infer<typeof opcionesCapturaSchema>

const pasoActualSchema = z
  .object({
    nombre: z.string(),
    tipo: z.enum(['aprobacion', 'cumplimiento']),
    rol: z.string(),
    desde: nullableStr,
    personas: z.array(z.string()),
  })
  .nullable()

const ultimaAccionSchema = z
  .object({ accion: z.string(), usuario: nullableStr, en: z.string(), comentario: nullableStr })
  .nullable()

const monto = z.coerce.number().nullable()

export const solicitudResumenSchema = z.object({
  id,
  folio: z.string(),
  estado: estadoSolicitudSchema,
  cliente_nombre: nullableStr,
  vin: nullableStr,
  costo_total: monto,
  creado_en: z.string(),
  enviado_en: nullableStr,
  actualizado_en: z.string(),
  cerrado_en: nullableStr,
  caso_clave: z.string(),
  subtipo: nullableStr,
  tipo_clave: z.string(),
  tipo: z.string(),
  solicitante: z.string(),
  agencia: nullableStr,
  paso_actual: pasoActualSchema,
  pasos_total: z.number().int(),
  pasos_hechos: z.number().int(),
  ultima_accion: ultimaAccionSchema,
})
export type SolicitudResumen = z.infer<typeof solicitudResumenSchema>
export const solicitudesSchema = z.array(solicitudResumenSchema)

const pasoSolicitudSchema = z.object({
  id,
  ronda: z.number().int(),
  orden: z.number().int(),
  tipo: z.enum(['aprobacion', 'cumplimiento']),
  nombre: z.string(),
  estado: estadoPasoSchema,
  asignado_en: nullableStr,
  resuelto_en: nullableStr,
  comentario: nullableStr,
  rol: z.string(),
  rol_nombre: z.string(),
  resuelto_por: nullableStr,
  usa_limite_monto: z.boolean(),
  requiere_todos: z.boolean(),
  personas: z.array(z.string()),
  recordado_en: nullableStr,
  escalado_en: nullableStr,
  dias_habiles: z.number().int().nullable(),
  firmas: z.array(z.object({ titular: z.string(), firmo: z.string(), en: z.string(), comentario: nullableStr })),
  faltan_firmas: z.array(z.string()).nullable(),
  referencia: nullableStr,
  referencia_etiqueta: nullableStr,
  emite_certificado: z.boolean(),
})
export type PasoSolicitud = z.infer<typeof pasoSolicitudSchema>

const pasoPrevistoSchema = z.object({
  orden: z.number().int(),
  tipo: z.enum(['aprobacion', 'cumplimiento']),
  nombre: z.string(),
  rol: z.string(),
  rol_nombre: z.string(),
  usa_limite_monto: z.boolean(),
  requiere_todos: z.boolean(),
  personas: z.array(z.string()),
  aplica: z.boolean(),
})
export type PasoPrevisto = z.infer<typeof pasoPrevistoSchema>

export const archivoSchema = z.object({
  id,
  tipo: z.string(),
  nombre: z.string(),
  mime: z.string(),
  bytes: z.number().int(),
  subido_en: z.string(),
  subido_por: z.string(),
})
export type Archivo = z.infer<typeof archivoSchema>

export const solicitudSchema = z.object({
  id,
  folio: z.string(),
  estado: estadoSolicitudSchema,
  caso_id: id,
  caso_clave: z.string(),
  subtipo: nullableStr,
  tipo_clave: z.string(),
  tipo: z.string(),
  requiere_vin: z.boolean(),
  pide_departamento: z.boolean(),
  permite_costo_cero: z.boolean(),
  calcula_total: z.boolean(),
  solicitante_id: id,
  solicitante: z.string(),
  solicitante_correo: z.string(),
  agencia: nullableStr,
  marca_id: id.nullable(),
  marca: nullableStr,
  creado_en: z.string(),
  enviado_en: nullableStr,
  actualizado_en: z.string(),
  cerrado_en: nullableStr,
  // valores capturados
  cliente_nombre: nullableStr,
  cliente_cuenta: nullableStr.optional().default(null),
  vin: nullableStr,
  costo_total: monto,
  motivo: nullableStr,
  departamento_id: id.nullable(),
  numero_orden: nullableStr,
  fecha_instalacion: nullableStr,
  color: nullableStr,
  modelo_id: id.nullable(),
  version_id: id.nullable(),
  servicio_km_id: id.nullable(),
  refaccion: nullableStr,
  otorgado_por: nullableStr,
  folio_mazda_care: nullableStr,
  marca_modelo_anio: nullableStr,
  link_clear_mechanic: nullableStr,
  garantia_tipo_id: id.nullable(),
  tipo_descuento_id: id.nullable(),
  origen_id: id.nullable(),
  destino_id: id.nullable(),
  // etiquetas de catálogo
  departamento: nullableStr,
  modelo: nullableStr,
  version: nullableStr,
  servicio_km: nullableStr,
  garantia_tipo: nullableStr,
  tipo_descuento: nullableStr,
  origen: nullableStr,
  destino: nullableStr,
  // seguimiento
  paso_actual: pasoActualSchema,
  campos: z.array(z.string()),
  columnas: z.array(z.string()),
  archivos_permitidos: z.array(z.string()),
  accesorios: z.array(z.object({ renglon: z.number().int(), accesorio: z.string(), costo: z.coerce.number() })),
  archivos: z.array(archivoSchema),
  pasos: z.array(pasoSolicitudSchema),
  historial: z.array(
    z.object({
      id,
      accion: z.string(),
      estado_anterior: estadoSolicitudSchema.nullable(),
      estado_nuevo: estadoSolicitudSchema.nullable(),
      comentario: nullableStr,
      creado_en: z.string(),
      usuario: nullableStr,
      paso: nullableStr,
    }),
  ),
  faltan: z.array(z.string()),
  duplicados: z.array(
    z.object({ id, folio: z.string(), estado: estadoSolicitudSchema, creado_en: z.string(), solicitante: z.string() }),
  ),
  limite_monto: monto,
  ruta_prevista: z.array(pasoPrevistoSchema).nullable(),
  mi_paso: z
    .object({
      id,
      nombre: z.string(),
      tipo: z.enum(['aprobacion', 'cumplimiento']),
      requiere_todos: z.boolean(),
      via: z.enum(['titular', 'propia', 'inactivo', 'escalado']),
      en_nombre_de: z.string(),
      referencia_etiqueta: nullableStr,
      emite_certificado: z.boolean(),
    })
    .nullable(),
  valida_certificado: z.boolean(),
  certificado: z
    .object({
      id,
      folio: z.string(),
      fecha_emision: z.string(),
      activo: z.boolean(),
      servicios: z.array(z.object({ km: z.number().int(), consumido_folio: nullableStr })),
    })
    .nullable(),
  validacion_folio: z
    .object({ ok: z.boolean(), mensaje: z.string(), certificado_id: id.nullable(), km: z.number().int().nullable() })
    .nullable(),
  puede: z.object({ editar: z.boolean(), enviar: z.boolean(), cancelar: z.boolean(), resolver: z.boolean() }),
})
export type Solicitud = z.infer<typeof solicitudSchema>

// ------------------------------------------------------------------ bandeja (Fase 3)
export const viaSchema = z.enum(['titular', 'propia', 'inactivo', 'escalado'])
export type Via = z.infer<typeof viaSchema>

export const pasoPorResolverSchema = z.object({
  paso_id: id,
  paso: z.string(),
  paso_tipo: z.enum(['aprobacion', 'cumplimiento']),
  referencia_etiqueta: nullableStr,
  emite_certificado: z.boolean(),
  ronda: z.number().int(),
  asignado_en: z.string(),
  recordado_en: nullableStr,
  escalado_en: nullableStr,
  dias_habiles: z.number().int(),
  requiere_todos: z.boolean(),
  via: viaSchema,
  en_nombre_de: z.string(),
  firmas: z.number().int(),
  firmas_total: z.number().int(),
  niveles: z.number().int(),
  nivel: z.number().int(),
  id,
  folio: z.string(),
  estado: estadoSolicitudSchema,
  cliente_nombre: nullableStr,
  vin: nullableStr,
  costo_total: monto,
  enviado_en: nullableStr,
  motivo: nullableStr,
  subtipo: nullableStr,
  tipo: z.string(),
  tipo_clave: z.string(),
  solicitante: z.string(),
  agencia: nullableStr,
})
export type PasoPorResolver = z.infer<typeof pasoPorResolverSchema>

export const resueltaSchema = z.object({
  historial_id: id,
  accion: z.enum(['aprobar', 'firmar', 'devolver', 'rechazar', 'hecho', 'certificar']),
  comentario: nullableStr,
  resuelto_en: z.string(),
  paso: nullableStr,
  id,
  folio: z.string(),
  estado: estadoSolicitudSchema,
  cliente_nombre: nullableStr,
  costo_total: monto,
  subtipo: nullableStr,
  tipo: z.string(),
  tipo_clave: z.string(),
  solicitante: z.string(),
})
export type Resuelta = z.infer<typeof resueltaSchema>

export const bandejaSchema = z.object({
  pendientes: z.array(pasoPorResolverSchema),
  resueltas: z.array(resueltaSchema),
  parametros: z.object({ dias_recordatorio: z.number().int(), dias_escalamiento: z.number().int() }),
})
export type Bandeja = z.infer<typeof bandejaSchema>

export const resumenBandejaSchema = z.object({ pendientes: z.number().int(), vencidas: z.number().int() })

// ------------------------------------------------------------------ avisos
export const avisoSchema = z.object({
  id,
  evento: z.string(),
  comentario: nullableStr,
  creado_en: z.string(),
  leido_en: nullableStr,
  actor: nullableStr,
  paso: nullableStr,
  solicitud_id: id,
  folio: z.string(),
  estado: estadoSolicitudSchema,
  cliente_nombre: nullableStr,
  costo_total: monto,
  subtipo: nullableStr,
  tipo: z.string(),
})
export type Aviso = z.infer<typeof avisoSchema>
export const avisosSchema = z.object({ avisos: z.array(avisoSchema), no_leidas: z.number().int() })

// ------------------------------------------------------------------ certificados (Fase 4)
export const KMS_CERTIFICADO = [10000, 20000, 30000, 40000, 50000, 60000, 70000, 80000] as const
export const tipoAceiteSchema = z.enum(['mineral', 'semisintetico', 'sintetico'])
export type TipoAceite = z.infer<typeof tipoAceiteSchema>

const servicioCertificadoSchema = z.object({
  km: z.number().int(),
  consumido_por: id.nullable(),
  consumido_folio: nullableStr,
  consumido_en: nullableStr,
})
export type ServicioCertificado = z.infer<typeof servicioCertificadoSchema>

export const certificadoResumenSchema = z.object({
  id,
  folio: z.string(),
  fecha_emision: z.string(),
  activo: z.boolean(),
  vin: z.string(),
  anio: z.number().int(),
  cliente: z.string(),
  modelo: z.string(),
  agencia: nullableStr,
  solicitud_id: id,
  solicitud_folio: z.string(),
  servicios: z.array(servicioCertificadoSchema),
})
export type CertificadoResumen = z.infer<typeof certificadoResumenSchema>
export const certificadosSchema = z.array(certificadoResumenSchema)

export const certificadoSchema = certificadoResumenSchema.omit({ cliente: true }).extend({
  cliente_nombres: z.string(),
  cliente_ap_paterno: z.string(),
  cliente_ap_materno: nullableStr,
  numero_inventario: nullableStr,
  km_inicio: z.string(),
  tipo_aceite: tipoAceiteSchema.nullable(),
  concesionario_nombre: nullableStr,
  emitido_por: z.string(),
  gerente_general: nullableStr,
})
export type Certificado = z.infer<typeof certificadoSchema>

// ------------------------------------------------------------------ reportes (Fase 5)
const numero = z.coerce.number()
const serieSchema = z.object({ solicitudes: z.number().int(), monto: numero })
export const opcionesReporteSchema = z.object({
  tipos: z.array(z.object({ id: z.string(), nombre: z.string() })),
  casos: z.array(z.object({ id, tipo: z.string(), nombre: z.string(), activo: z.boolean() })),
  departamentos: z.array(z.object({ id, nombre: z.string() })),
  agencias: z.array(z.object({ id, nombre: z.string() })),
  solicitantes: z.array(z.object({ id, nombre: z.string(), activo: z.boolean() })),
})
export type OpcionesReporte = z.infer<typeof opcionesReporteSchema>

export const semaforoSchema = z.enum(['verde', 'amarillo', 'rojo'])
export type Semaforo = z.infer<typeof semaforoSchema>

export const tableroSchema = z.object({
  estados_contados: z.array(estadoSolicitudSchema),
  indicadores: z.object({
    solicitudes: z.number().int(),
    costo_total: numero,
    promedio: monto,
    solicitantes: z.number().int(),
    historicas: z.number().int(),
    primera: nullableStr,
    ultima: nullableStr,
  }),
  por_estado: z.array(serieSchema.extend({ estado: estadoSolicitudSchema })),
  por_mes: z.array(serieSchema.extend({ mes: z.string() })),
  por_agencia: z.array(serieSchema.extend({ agencia: z.string() })),
  cortesias: z.array(z.object({ subtipo: nullableStr, mes: z.string(), cantidad: z.number().int(), monto: numero })),
  internas: z.array(z.object({ subtipo: nullableStr, departamento: z.string(), cantidad: z.number().int(), monto: numero })),
  abiertas: z.array(
    z.object({
      id,
      folio: z.string(),
      estado: estadoSolicitudSchema,
      cliente_nombre: nullableStr,
      costo_total: monto,
      enviado_en: nullableStr,
      tipo: z.string(),
      subtipo: nullableStr,
      solicitante: z.string(),
      agencia: nullableStr,
      dias: z.number().int().nullable(),
      paso: nullableStr,
      nivel: semaforoSchema,
    }),
  ),
  semaforo: z.object({ amarillo: z.number().int(), rojo: z.number().int() }),
})
export type Tablero = z.infer<typeof tableroSchema>

// ------------------------------------------------------------------ migración de Jotform (Fase 5)
export const loteSchema = z.object({
  id,
  archivo: z.string(),
  cargado_en: z.string(),
  importado_en: nullableStr,
  cargado_por: z.string(),
  importado_por: nullableStr,
  marca: z.string(),
  agencia: z.string(),
  filas: z.number().int(),
  importadas: z.number().int(),
})
export type Lote = z.infer<typeof loteSchema>
export const lotesSchema = z.array(loteSchema)

export const resumenLoteSchema = z.object({
  lote: z.object({
    id,
    archivo: z.string(),
    marca: z.string(),
    agencia: z.string(),
    cargado_en: z.string(),
    importado_en: nullableStr,
    importadas: z.number().int(),
  }),
  columnas: z.array(z.object({ encabezado: z.string(), campo: nullableStr })),
  faltan_campos: z.array(z.string()),
  total: z.number().int(),
  cuenta: z.object({
    lista: z.number().int(),
    importada: z.number().int(),
    sin_caso: z.number().int(),
    prueba: z.number().int(),
    duplicada: z.number().int(),
    error: z.number().int(),
  }),
  estados: z.record(z.string(), z.number().int()),
  desde: nullableStr,
  hasta: nullableStr,
  por_caso: z.array(z.object({ caso_id: id, caso: z.string(), activo: z.boolean(), filas: z.number().int(), monto: numero })),
  sin_caso: z.array(
    z.object({ texto: z.string(), tipo: z.string(), subtipo: z.string(), filas: z.number().int(), ejemplo: z.number().int() }),
  ),
  solicitantes: z.object({
    existentes: z.number().int(),
    nuevos: z.array(z.object({ nombre: z.string(), correo: nullableStr, filas: z.number().int() })),
  }),
  avisos: z.record(z.string(), z.number().int()),
  errores: z.array(z.object({ fila: z.number().int(), error: z.string() })),
  casos: z.array(z.object({ id, nombre: z.string(), activo: z.boolean() })),
})
export type ResumenLote = z.infer<typeof resumenLoteSchema>

// ------------------------------------------------------------------ clientes de QBI
export const vehiculoQbiSchema = z.object({
  vin: z.string(),
  vin_valido: z.boolean(),
  marca: nullableStr,
  modelo: nullableStr,
  modelo_id: id.nullable(),
  anio: nullableStr,
  color: nullableStr,
  placas: nullableStr,
})
export type VehiculoQbi = z.infer<typeof vehiculoQbiSchema>

export const clienteQbiSchema = z.object({
  cuenta: z.string(),
  nombre: z.string(),
  rfc: nullableStr,
  localidad: nullableStr,
  vehiculos: z.array(vehiculoQbiSchema),
})
export type ClienteQbi = z.infer<typeof clienteQbiSchema>

export const busquedaClientesSchema = z.object({
  marca: nullableStr,
  clientes: z.array(clienteQbiSchema),
  revisados: z.number().int(),
  hay_mas: z.boolean(),
})
export const vehiculosClienteSchema = z.object({ cuenta: z.string(), marca: nullableStr, vehiculos: z.array(vehiculoQbiSchema) })
