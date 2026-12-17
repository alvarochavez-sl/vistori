import { NumberInput, Select, TextInput } from '@mantine/core'
import { FileBadge } from 'lucide-react'
import { useEffect, useState } from 'react'

import { apiCampos } from '@/api/client'
import { catalogosService } from '@/api/service/catalogosService'
import { certificadosService } from '@/api/service/certificadosService'
import { KMS_CERTIFICADO, type Opcion, type Solicitud, type TipoAceite } from '@/types/api/schemas'
import { notifyError, notifyOk } from '@/utils/notify'

const ACEITES: { value: TipoAceite; label: string }[] = [
  { value: 'mineral', label: 'Mineral' },
  { value: 'semisintetico', label: 'Semisintético' },
  { value: 'sintetico', label: 'Sintético' },
]

/** "María Fernanda Soto Ruiz" -> nombres, paterno, materno (una propuesta; se corrige a mano). */
function partirNombre(completo: string | null) {
  const partes = (completo ?? '').trim().split(/\s+/).filter(Boolean)
  if (partes.length < 2) return { nombres: partes[0] ?? '', paterno: '', materno: '' }
  if (partes.length === 2) return { nombres: partes[0], paterno: partes[1], materno: '' }
  return { nombres: partes.slice(0, -2).join(' '), paterno: partes[partes.length - 2], materno: partes[partes.length - 1] }
}

/**
 * Datos del certificado Mazda Care. Lo llena quien tiene el paso "Pedido y certificado";
 * al emitirlo se asigna el folio consecutivo y se genera el PDF.
 */
export function EmitirCertificado({ s, onEmitido }: { s: Solicitud; onEmitido: () => void }) {
  const inicial = partirNombre(s.cliente_nombre)
  const [nombres, setNombres] = useState(inicial.nombres)
  const [paterno, setPaterno] = useState(inicial.paterno)
  const [materno, setMaterno] = useState(inicial.materno)
  const [modelo, setModelo] = useState<string | null>(s.modelo_id ? String(s.modelo_id) : null)
  const [anio, setAnio] = useState<number | ''>(() => new Date().getFullYear())
  const [inventario, setInventario] = useState('')
  const [kmInicio, setKmInicio] = useState('Nuevo')
  const [aceite, setAceite] = useState<TipoAceite | null>(null)
  const [kms, setKms] = useState<number[]>([])
  const [modelos, setModelos] = useState<Opcion[]>([])
  const [errores, setErrores] = useState<Record<string, string>>({})
  const [ocupado, setOcupado] = useState(false)

  useEffect(() => {
    catalogosService.opciones('modelos').then(setModelos).catch(() => setModelos([]))
  }, [])

  function limpia(k: string) {
    setErrores((e) => {
      if (!(k in e)) return e
      const resto = { ...e }
      delete resto[k]
      return resto
    })
  }

  function alternar(km: number) {
    setKms((xs) => (xs.includes(km) ? xs.filter((x) => x !== km) : [...xs, km].sort((a, b) => a - b)))
    limpia('kms')
  }

  async function emitir() {
    const faltan: Record<string, string> = {}
    if (!nombres.trim()) faltan.nombres = 'Falta este dato.'
    if (!paterno.trim()) faltan.ap_paterno = 'Falta este dato.'
    if (!modelo) faltan.modelo_id = 'Elige el modelo.'
    if (anio === '') faltan.anio = 'Falta el año.'
    if (!aceite) faltan.tipo_aceite = 'Elige el tipo de aceite.'
    if (!kms.length) faltan.kms = 'Marca al menos un servicio.'
    setErrores(faltan)
    if (Object.keys(faltan).length) return
    setOcupado(true)
    try {
      const c = await certificadosService.emitir({
        solicitud_id: s.id,
        nombres: nombres.trim(),
        ap_paterno: paterno.trim(),
        ap_materno: materno.trim() || null,
        modelo_id: Number(modelo),
        anio: Number(anio),
        kms,
        tipo_aceite: aceite!,
        numero_inventario: inventario.trim() || null,
        km_inicio: kmInicio.trim() || 'Nuevo',
      })
      notifyOk(`Certificado ${c.folio} emitido.`)
      window.open(certificadosService.urlPdf(c.id), '_blank', 'noopener')
      onEmitido()
    } catch (e) {
      setErrores(apiCampos(e))
      notifyError(e)
    } finally {
      setOcupado(false)
    }
  }


  return (
    <div className="certificado-form" role="group" aria-labelledby="cert-h">
      <div>
        <h3 id="cert-h">Certificado Mazda Care</h3>
        <p className="muted">
          Revisa los datos del cliente y marca los servicios del plan. El folio se asigna al emitir y no se puede cambiar.
        </p>
      </div>
      <div className="form-grid">
        <TextInput label="Nombre(s)" required value={nombres} maxLength={120} error={errores.nombres}
          onChange={(e) => { setNombres(e.currentTarget.value); limpia('nombres') }} />
        <TextInput label="Apellido paterno" required value={paterno} maxLength={80} error={errores.ap_paterno}
          onChange={(e) => { setPaterno(e.currentTarget.value); limpia('ap_paterno') }} />
        <TextInput label="Apellido materno" value={materno} maxLength={80}
          onChange={(e) => setMaterno(e.currentTarget.value)} />
        <TextInput label="VIN" value={s.vin ?? ''} readOnly description="Sale de la solicitud." classNames={{ input: 'mono' }} />
        <Select label="Modelo" required data={modelos.map((m) => ({ value: String(m.id), label: m.nombre }))} value={modelo}
          onChange={(v) => { setModelo(v); limpia('modelo_id') }} error={errores.modelo_id} searchable />
        <NumberInput label="Año" required value={anio} min={2000} max={2100} allowDecimal={false} error={errores.anio}
          onChange={(v) => { setAnio(typeof v === 'number' ? v : ''); limpia('anio') }} />
        <TextInput label="Número de inventario" value={inventario} maxLength={40}
          onChange={(e) => setInventario(e.currentTarget.value)} />
        <TextInput label="Kilometraje de inicio" value={kmInicio} maxLength={20} description="“Nuevo” o los kilómetros con que llega."
          onChange={(e) => setKmInicio(e.currentTarget.value)} />
      </div>

      <fieldset className="km-set">
        <legend className="field-label">Tipo de aceite</legend>
        <div className="seg" role="radiogroup" aria-label="Tipo de aceite">
          {ACEITES.map((a) => (
            <button key={a.value} type="button" role="radio" aria-checked={aceite === a.value} data-on={aceite === a.value || undefined}
              onClick={() => { setAceite(a.value); limpia('tipo_aceite') }}>
              {a.label}
            </button>
          ))}
        </div>
        {errores.tipo_aceite ? <p className="field-error">{errores.tipo_aceite}</p> : null}
      </fieldset>

      <fieldset className="km-set">
        <legend className="field-label">Servicios incluidos</legend>
        <div className="km-grid">
          {KMS_CERTIFICADO.map((km) => (
            <button key={km} type="button" role="checkbox" aria-checked={kms.includes(km)} data-on={kms.includes(km) || undefined}
              onClick={() => alternar(km)}>
              <span className="km-box" aria-hidden="true" />
              {(km / 1000).toLocaleString('es-MX')},000 km
            </button>
          ))}
        </div>
        {errores.kms ? <p className="field-error">{errores.kms}</p> : (
          <p className="field-help">{kms.length ? `${kms.length} de 8 servicios.` : 'Cada servicio se podrá facturar una sola vez.'}</p>
        )}
      </fieldset>

      <div className="respuesta-actions">
        <button type="button" className="btn btn-primary" onClick={() => void emitir()} disabled={ocupado}>
          <FileBadge aria-hidden="true" />
          {ocupado ? 'Emitiendo…' : 'Emitir certificado'}
        </button>
      </div>
    </div>
  )
}
