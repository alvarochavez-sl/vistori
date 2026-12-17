import { NumberInput, Select, Textarea, TextInput } from '@mantine/core'
import { FileText, Plus, Trash2, Upload } from 'lucide-react'
import { useRef, useState } from 'react'

import { solicitudesService } from '@/api/service/solicitudesService'
import type { OpcionesCaptura, Solicitud } from '@/types/api/schemas'
import { dayjs, money } from '@/utils/format'
import { notifyError } from '@/utils/notify'
import { tamano } from '@/utils/solicitudes'

export type Valor = string | number | null
export type Valores = Record<string, Valor>
export interface FilaAccesorio {
  accesorio: string
  costo: number | ''
}

type Opc = { value: string; label: string }[]
const opc = (xs: { id: number; nombre: string }[]): Opc => xs.map((x) => ({ value: String(x.id), label: x.nombre }))

interface Def {
  tipo: 'texto' | 'vin' | 'largo' | 'dinero' | 'opcion' | 'fecha' | 'digitos'
  opciones?: (o: OpcionesCaptura, s: Solicitud) => Opc
  ayuda?: string
  placeholder?: string
  max?: number
}

/** Cómo se captura cada columna de la solicitud */
export const CAMPO: Record<string, Def> = {
  cliente_nombre: { tipo: 'texto', max: 160, ayuda: 'Nombre completo, como aparece en la factura.' },
  vin: { tipo: 'vin', ayuda: '17 caracteres; no lleva I, O ni Q.' },
  marca_modelo_anio: { tipo: 'texto', max: 120, placeholder: 'Mazda CX-5 2021' },
  modelo_id: { tipo: 'opcion', opciones: (o, s) => opc(o.catalogos.modelos.filter((m) => !s.marca_id || m.marca_id === s.marca_id)) },
  version_id: { tipo: 'opcion', opciones: (o) => opc(o.catalogos.versiones) },
  color: { tipo: 'texto', max: 40 },
  departamento_id: { tipo: 'opcion', opciones: (o) => opc(o.catalogos.departamentos), ayuda: 'A quién se carga. Sólo cuenta para reportes y Caja.' },
  tipo_descuento_id: { tipo: 'opcion', opciones: (o) => opc(o.catalogos.tipos_descuento) },
  garantia_tipo_id: { tipo: 'opcion', opciones: (o) => opc(o.catalogos.garantias) },
  servicio_km_id: { tipo: 'opcion', opciones: (o) => opc(o.catalogos.servicios_km) },
  refaccion: { tipo: 'texto', max: 200 },
  numero_orden: { tipo: 'digitos', max: 20, ayuda: 'Sólo dígitos.' },
  folio_mazda_care: { tipo: 'digitos', max: 4, placeholder: '0021', ayuda: 'El folio de 4 dígitos del certificado.' },
  otorgado_por: { tipo: 'texto', max: 120 },
  fecha_instalacion: { tipo: 'fecha', ayuda: 'No puede ser anterior a la fecha de la solicitud.' },
  origen_id: { tipo: 'opcion', opciones: (o) => opc(o.catalogos.agencias) },
  destino_id: { tipo: 'opcion', opciones: (o) => opc(o.catalogos.agencias) },
  link_clear_mechanic: { tipo: 'texto', max: 500, placeholder: 'https://' },
  costo_total: { tipo: 'dinero' },
  motivo: { tipo: 'largo', max: 2000 },
}

/** Orden en pantalla, en dos bloques */
export const BLOQUES: { titulo: string; campos: string[] }[] = [
  { titulo: 'Cliente y unidad', campos: ['cliente_nombre', 'vin', 'marca_modelo_anio', 'modelo_id', 'version_id', 'color'] },
  {
    titulo: 'Detalle',
    campos: [
      'departamento_id', 'tipo_descuento_id', 'garantia_tipo_id', 'servicio_km_id', 'refaccion', 'numero_orden',
      'folio_mazda_care', 'otorgado_por', 'fecha_instalacion', 'origen_id', 'destino_id', 'link_clear_mechanic',
      'costo_total', 'motivo',
    ],
  },
]

/** Campos que van en "Cliente y unidad"; el resto del caso va en Detalle */
export const UNIDAD = BLOQUES[0].campos

/**
 * Orden de Detalle para un caso, como el formulario de Jotform: los campos propios en el orden de
 * caso_campo (el motivo primero), el departamento al inicio en las órdenes internas o después del
 * motivo, y el costo total antes del link y de los documentos. Lavado no pide costo (se guarda en 0)
 * y en los casos con tabla de accesorios el total lo da la tabla.
 */
export function ordenDetalle(c: {
  tipo_clave: string
  campos: string[]
  pide_departamento: boolean
  calcula_total: boolean
  permite_costo_cero: boolean
}): string[] {
  const out = c.campos.filter((k) => !UNIDAD.includes(k))
  if (!c.calcula_total && !c.permite_costo_cero) {
    const i = out.findIndex((k) => k === 'link_clear_mechanic' || k.startsWith('archivo:'))
    out.splice(i < 0 ? out.length : i, 0, 'costo_total')
  }
  if (c.pide_departamento) {
    const m = out.indexOf('motivo')
    out.splice(c.tipo_clave === 'FACT_OI' || m < 0 ? 0 : m + 1, 0, 'departamento_id')
  }
  return out
}

/** Error de formato que se puede decir mientras se escribe (el resto lo dice la API) */
export function errorLocal(campo: string, v: Valor): string | null {
  if (v === null || v === '') return null
  if (campo === 'vin' && typeof v === 'string') {
    if (/[IOQ]/i.test(v)) return 'El VIN no usa las letras I, O ni Q.'
    if (/[^A-Z0-9]/i.test(v)) return 'El VIN sólo lleva letras y números.'
    if (v.length > 17) return 'El VIN lleva 17 caracteres.'
  }
  if (campo === 'link_clear_mechanic' && typeof v === 'string' && v.length > 8 && !/^https?:\/\//i.test(v)) {
    return 'Empieza con https://'
  }
  return null
}

export function Campo({ nombre, etiqueta, valor, error, onChange, s, opciones, minMotivo }: {
  nombre: string
  etiqueta: string
  valor: Valor
  error?: string
  onChange: (v: Valor) => void
  s: Solicitud
  opciones: OpcionesCaptura
  minMotivo: number
}) {
  const def = CAMPO[nombre] ?? { tipo: 'texto' }
  const id = `campo-${nombre}`
  const local = errorLocal(nombre, valor)
  const comun = { id, label: etiqueta, error: error ?? local ?? undefined, description: def.ayuda, placeholder: def.placeholder }
  const texto = typeof valor === 'string' ? valor : valor === null ? '' : String(valor)

  switch (def.tipo) {
    case 'opcion':
      return (
        <Select
          {...comun}
          data={def.opciones?.(opciones, s) ?? []}
          value={valor === null ? null : String(valor)}
          onChange={(v) => onChange(v ? Number(v) : null)}
          searchable
          clearable
          nothingFoundMessage="Sin coincidencias"
        />
      )
    case 'dinero':
      return (
        <NumberInput
          {...comun}
          description={s.permite_costo_cero ? 'Este caso admite costo 0.' : 'En pesos, con IVA.'}
          value={valor === null ? '' : Number(valor)}
          onChange={(v) => onChange(v === '' ? null : Number(v))}
          prefix="$"
          thousandSeparator=","
          decimalScale={2}
          fixedDecimalScale
          allowNegative={false}
          w={220}
        />
      )
    case 'largo': {
      const n = texto.trim().length
      return (
        <Textarea
          {...comun}
          description={n < minMotivo ? `Al menos ${minMotivo} caracteres (${n} de ${minMotivo}).` : `${n} caracteres.`}
          value={texto}
          onChange={(e) => onChange(e.currentTarget.value)}
          autosize
          minRows={3}
          maxLength={def.max}
        />
      )
    }
    case 'fecha':
      return (
        <TextInput
          {...comun}
          type="date"
          min={dayjs(s.creado_en).format('YYYY-MM-DD')}
          value={texto}
          onChange={(e) => onChange(e.currentTarget.value || null)}
          w={220}
        />
      )
    case 'vin':
      return (
        <TextInput
          {...comun}
          description={`${def.ayuda} ${texto.length ? `${texto.length} de 17.` : ''}`}
          value={texto}
          onChange={(e) => onChange(e.currentTarget.value.toUpperCase().replace(/\s/g, '') || null)}
          maxLength={17}
          autoComplete="off"
          spellCheck={false}
          classNames={{ input: 'mono' }}
        />
      )
    case 'digitos':
      return (
        <TextInput
          {...comun}
          value={texto}
          onChange={(e) => onChange(e.currentTarget.value.replace(/\D/g, '') || null)}
          inputMode="numeric"
          maxLength={def.max}
          w={220}
        />
      )
    default:
      return <TextInput {...comun} value={texto} onChange={(e) => onChange(e.currentTarget.value || null)} maxLength={def.max} />
  }
}

/** Accesorios con costo: 1 a N renglones; el total no se edita a mano. */
export function Accesorios({ filas, onChange, error }: { filas: FilaAccesorio[]; onChange: (f: FilaAccesorio[]) => void; error?: string }) {
  const total = filas.reduce((s, f) => s + (typeof f.costo === 'number' ? f.costo : 0), 0)
  const set = (i: number, cambio: Partial<FilaAccesorio>) => onChange(filas.map((f, j) => (j === i ? { ...f, ...cambio } : f)))
  return (
    <div id="campo-accesorios" className="acc">
      <table className="data-table bare acc-table">
        <thead>
          <tr>
            <th scope="col">Accesorio</th>
            <th scope="col" className="num">Costo</th>
            <th scope="col"><span className="sr-only">Quitar</span></th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f, i) => (
            <tr key={i}>
              <td>
                <TextInput
                  value={f.accesorio}
                  onChange={(e) => set(i, { accesorio: e.currentTarget.value })}
                  placeholder="Tapetes, película, portabicicletas…"
                  aria-label={`Accesorio ${i + 1}`}
                  maxLength={160}
                />
              </td>
              <td className="num">
                <NumberInput
                  value={f.costo}
                  onChange={(v) => set(i, { costo: v === '' ? '' : Number(v) })}
                  prefix="$"
                  thousandSeparator=","
                  decimalScale={2}
                  allowNegative={false}
                  aria-label={`Costo del accesorio ${i + 1}`}
                  w={160}
                />
              </td>
              <td>
                <button
                  type="button"
                  className="icon-btn"
                  onClick={() => onChange(filas.filter((_, j) => j !== i))}
                  aria-label={`Quitar accesorio ${i + 1}`}
                  disabled={filas.length === 1}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td>
              <button type="button" className="btn-text" onClick={() => onChange([...filas, { accesorio: '', costo: '' }])}>
                <Plus aria-hidden="true" /> Agregar accesorio
              </button>
            </td>
            <td className="num acc-total">
              <span className="muted">Total</span> <strong className="num">{money(total)}</strong>
            </td>
            <td />
          </tr>
        </tfoot>
      </table>
      {error ? <p className="field-error">{error}</p> : null}
    </div>
  )
}

/** Un renglón por documento que pide el caso; se sube al elegirlo. */
export function Documentos({ s, etiquetas, maxMb, onCambio, tipos }: {
  s: Solicitud
  etiquetas: Record<string, string>
  maxMb: number
  onCambio: (s: Solicitud) => void
  /** Sólo estos tipos (por omisión, todos los que permite el caso) */
  tipos?: string[]
}) {
  const [subiendo, setSubiendo] = useState<string | null>(null)
  const inputs = useRef<Record<string, HTMLInputElement | null>>({})

  async function subir(tipo: string, file: File | undefined) {
    if (!file) return
    if (file.size > maxMb * 1024 * 1024) {
      notifyError(new Error(`El archivo pesa ${tamano(file.size)}; el máximo es ${maxMb} MB.`))
      return
    }
    setSubiendo(tipo)
    try {
      onCambio(await solicitudesService.subirArchivo(s.id, tipo, file))
    } catch (e) {
      notifyError(e)
    } finally {
      setSubiendo(null)
      const input = inputs.current[tipo]
      if (input) input.value = ''
    }
  }

  async function quitar(archivoId: number) {
    try {
      onCambio(await solicitudesService.borrarArchivo(s.id, archivoId))
    } catch (e) {
      notifyError(e)
    }
  }

  return (
    <ul className="docs">
      {s.archivos_permitidos.filter((tipo) => !tipos || tipos.includes(tipo)).map((tipo) => {
        const subidos = s.archivos.filter((a) => a.tipo === tipo)
        const requerido = tipo !== 'otro'
        const nombre = requerido ? (etiquetas[`archivo:${tipo}`] ?? tipo) : 'Otros documentos'
        return (
          <li key={tipo} id={`campo-archivo:${tipo}`} className="doc">
            <div className="doc-head">
              <span className="cell-main">{nombre}</span>
              <span className="cell-sub">{requerido ? 'Obligatorio · PDF o imagen' : 'Opcional · hasta 10'} · máx. {maxMb} MB</span>
            </div>
            {subidos.map((a) => (
              <div key={a.id} className="doc-file">
                <FileText aria-hidden="true" />
                <a href={solicitudesService.urlArchivo(s.id, a.id)} target="_blank" rel="noreferrer">{a.nombre}</a>
                <span className="muted">{tamano(a.bytes)}</span>
                <button type="button" className="icon-btn" onClick={() => void quitar(a.id)} aria-label={`Quitar ${a.nombre}`}>
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            ))}
            <label className="btn doc-upload" aria-disabled={subiendo === tipo || undefined}>
              <Upload aria-hidden="true" />
              {subiendo === tipo ? 'Subiendo…' : subidos.length && requerido ? 'Reemplazar' : 'Subir archivo'}
              <input
                ref={(el) => {
                  inputs.current[tipo] = el
                }}
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={subiendo !== null}
                onChange={(e) => void subir(tipo, e.currentTarget.files?.[0])}
              />
            </label>
          </li>
        )
      })}
    </ul>
  )
}
