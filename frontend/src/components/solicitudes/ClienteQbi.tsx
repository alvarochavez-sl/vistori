import { Loader, Select, TextInput } from '@mantine/core'
import { useEffect, useMemo, useState } from 'react'

import { apiError } from '@/api/client'
import { clientesService } from '@/api/service/clientesService'
import { Campo, type Valor, type Valores } from '@/components/solicitudes/Formulario'
import type { ClienteQbi, OpcionesCaptura, Solicitud, VehiculoQbi } from '@/types/api/schemas'
import { plural } from '@/utils/format'

const OTRO_VIN = '__otro__'

function describeVehiculo(v: VehiculoQbi) {
  return [[v.modelo, v.anio].filter(Boolean).join(' '), v.color, v.placas ? `placas ${v.placas}` : null].filter(Boolean).join(' · ')
}

/**
 * Cliente y VIN desde QBI. El cliente se busca por nombre, RFC o teléfono y sólo aparecen los que tienen
 * un vehículo de la marca; al elegirlo, el VIN se escoge entre sus vehículos (uno solo se llena solo).
 * Si el cliente no está en QBI, o QBI no responde, se escribe a mano como antes.
 */
export function ClienteYVin({ s, valores, set, errorDe, etiquetas, opciones, minMotivo }: {
  s: Solicitud
  valores: Valores
  set: (k: string, v: Valor) => void
  errorDe: (c: string) => string | undefined
  etiquetas: Record<string, string>
  opciones: OpcionesCaptura
  minMotivo: number
}) {
  const nombre = typeof valores.cliente_nombre === 'string' ? valores.cliente_nombre : ''
  const cuenta = typeof valores.cliente_cuenta === 'string' ? valores.cliente_cuenta : null
  const vin = typeof valores.vin === 'string' ? valores.vin : ''
  const pideVin = s.columnas.includes('vin')

  // A mano: ya hay un nombre sin cuenta (capturado antes o fuera de QBI)
  const [manual, setManual] = useState(() => !!nombre && !cuenta)
  const [busqueda, setBusqueda] = useState(nombre)
  const [estado, setEstado] = useState<{ cargando: boolean; error: string | null; hayMas: boolean; revisados: number; marca: string | null }>({
    cargando: false, error: null, hayMas: false, revisados: 0, marca: null,
  })
  const [clientes, setClientes] = useState<ClienteQbi[]>([])
  const [vehiculos, setVehiculos] = useState<VehiculoQbi[] | null>(null)
  const [vinOtro, setVinOtro] = useState(false)
  // El texto que quedó al elegir un cliente: no se vuelve a buscar
  const [elegida, setElegida] = useState(nombre)

  // Búsqueda con espera de 400 ms; se cancela la anterior
  useEffect(() => {
    if (manual) return
    const q = busqueda.trim()
    if (q.length < 3 || q === elegida) return
    const ctrl = new AbortController()
    const t = window.setTimeout(() => {
      setEstado((e) => ({ ...e, cargando: true, error: null }))
      clientesService.buscar(q, s.marca_id, ctrl.signal)
        .then((r) => {
          setClientes(r.clientes)
          setEstado({ cargando: false, error: null, hayMas: r.hay_mas, revisados: r.revisados, marca: r.marca })
        })
        .catch((e) => {
          if (ctrl.signal.aborted) return
          setClientes([])
          setEstado((x) => ({ ...x, cargando: false, error: apiError(e) }))
        })
    }, 400)
    return () => { ctrl.abort(); window.clearTimeout(t) }
  }, [busqueda, elegida, manual, s.marca_id])

  // Solicitud ya guardada con cuenta: trae sus vehículos para el selector de VIN
  useEffect(() => {
    if (manual || !cuenta || vehiculos !== null || !pideVin) return
    let vivo = true
    clientesService.vehiculos(cuenta, s.marca_id)
      .then((r) => {
        if (!vivo) return
        setVehiculos(r.vehiculos)
        if (vin && !r.vehiculos.some((v) => v.vin === vin)) setVinOtro(true)
      })
      .catch(() => { if (vivo) { setVehiculos([]); setVinOtro(true) } })
    return () => { vivo = false }
  }, [cuenta, manual, pideVin, s.marca_id, vehiculos, vin])

  const data = useMemo(() => {
    const xs = clientes.map((c) => ({ value: c.cuenta, label: c.nombre }))
    if (cuenta && !xs.some((x) => x.value === cuenta)) xs.unshift({ value: cuenta, label: nombre || cuenta })
    return xs
  }, [clientes, cuenta, nombre])
  const porCuenta = useMemo(() => new Map(clientes.map((c) => [c.cuenta, c])), [clientes])

  function elegirVehiculo(v: VehiculoQbi | null) {
    set('vin', v?.vin ?? null)
    if (!v) return
    // El modelo sale del VIN: se guarda en la solicitud aunque el caso no lo pida como campo
    // visible (p. ej. Mazda Care), para que llegue solo al certificado. Si QBI no coincide con
    // el catálogo, modelo_id viene null y se elige a mano más adelante.
    if (v.modelo_id) set('modelo_id', v.modelo_id)
    // Datos de la unidad que el caso pida y estén vacíos
    if (s.columnas.includes('marca_modelo_anio') && !valores.marca_modelo_anio) {
      set('marca_modelo_anio', [v.marca, v.modelo, v.anio].filter(Boolean).join(' ').slice(0, 120) || null)
    }
    if (s.columnas.includes('color') && !valores.color && v.color) set('color', v.color.slice(0, 40))
  }

  function elegirCliente(valor: string | null) {
    const c = valor ? porCuenta.get(valor) : null
    if (!valor || !c) {
      if (!valor) {
        set('cliente_cuenta', null)
        set('cliente_nombre', null)
        setVehiculos(null)
        setElegida('')
      }
      return
    }
    setElegida(c.nombre)
    set('cliente_cuenta', c.cuenta)
    set('cliente_nombre', c.nombre.slice(0, 160))
    setVehiculos(c.vehiculos)
    setVinOtro(false)
    if (pideVin) {
      const validos = c.vehiculos.filter((v) => v.vin_valido)
      if (validos.length === 1) elegirVehiculo(validos[0])
      else if (!c.vehiculos.some((v) => v.vin === vin)) set('vin', null)
    }
  }

  function aMano() {
    setManual(true)
    set('cliente_cuenta', null)
    setVehiculos(null)
    setVinOtro(false)
  }

  function aQbi() {
    setManual(false)
    setBusqueda(nombre)
    setElegida('')
  }

  const marca = estado.marca ?? s.marca ?? null
  const q = busqueda.trim()
  const vacio = estado.cargando
    ? 'Buscando en QBI…'
    : estado.error
      ? estado.error
      : q.length < 3
        ? 'Escribe al menos 3 letras'
        : `Ningún cliente${marca ? ` con un ${marca}` : ''} coincide${estado.revisados ? `; se revisaron ${estado.revisados}` : ''}`

  const toggle = (texto: string, accion: () => void) => (
    <button type="button" className="btn-text link-inline" onClick={accion}>{texto}</button>
  )

  const campoCliente = manual ? (
    <TextInput
      id="campo-cliente_nombre"
      label={etiquetas.cliente_nombre ?? 'Cliente'}
      description={<>Nombre completo, como aparece en la factura. {toggle('Buscar en QBI', aQbi)}</>}
      error={errorDe('cliente_nombre')}
      value={nombre}
      onChange={(e) => set('cliente_nombre', e.currentTarget.value || null)}
      maxLength={160}
    />
  ) : (
    <Select
      id="campo-cliente_nombre"
      label={etiquetas.cliente_nombre ?? 'Cliente'}
      description={
        <>
          {marca ? `Clientes con un ${marca} en QBI` : 'Clientes en QBI'}; busca por nombre, RFC o teléfono.
          {estado.hayMas && !cuenta ? ' Hay más coincidencias: agrega el apellido o el RFC.' : ''} {toggle('¿No aparece? Escríbelo a mano', aMano)}
        </>
      }
      error={errorDe('cliente_nombre') ?? (estado.error && q.length >= 3 ? estado.error : undefined)}
      placeholder="Nombre, RFC o teléfono"
      searchable
      clearable
      data={data}
      value={cuenta}
      onChange={elegirCliente}
      searchValue={busqueda}
      onSearchChange={setBusqueda}
      filter={({ options }) => options}
      nothingFoundMessage={vacio}
      rightSection={estado.cargando ? <Loader size={14} /> : undefined}
      renderOption={({ option }) => {
        const c = porCuenta.get(option.value)
        return (
          <div className="opt-cliente">
            <span>{option.label}</span>
            {c ? (
              <span className="cell-sub">
                Cuenta {c.cuenta}{c.rfc ? ` · ${c.rfc}` : ''}{c.localidad ? ` · ${c.localidad}` : ''} · {plural(c.vehiculos.length, 'vehículo', 'vehículos')}
              </span>
            ) : null}
          </div>
        )
      }}
      comboboxProps={{ withinPortal: true }}
      maxDropdownHeight={320}
    />
  )

  let campoVin: React.ReactNode = null
  if (pideVin) {
    const lista = vehiculos ?? []
    if (!manual && cuenta && lista.length && !vinOtro) {
      campoVin = (
        <Select
          id="campo-vin"
          label={etiquetas.vin ?? 'VIN'}
          description={`${plural(lista.length, 'vehículo', 'vehículos')} del cliente${marca ? ` (${marca})` : ''}.`}
          error={errorDe('vin')}
          placeholder="Elige el vehículo"
          data={[
            ...lista.map((v) => ({ value: v.vin, label: v.vin, disabled: !v.vin_valido })),
            { value: OTRO_VIN, label: 'Otro VIN: escribirlo' },
          ]}
          value={lista.some((v) => v.vin === vin) ? vin : null}
          onChange={(x) => {
            if (x === OTRO_VIN) { setVinOtro(true); set('vin', null); return }
            elegirVehiculo(lista.find((v) => v.vin === x) ?? null)
          }}
          renderOption={({ option }) => {
            const v = lista.find((y) => y.vin === option.value)
            return v ? (
              <div className="opt-cliente">
                <span className="mono">{v.vin}</span>
                <span className="cell-sub">{describeVehiculo(v) || 'Sin datos de la unidad'}{v.vin_valido ? '' : ' · VIN incompleto en QBI'}</span>
              </div>
            ) : <span>{option.label}</span>
          }}
          classNames={{ input: 'mono' }}
          comboboxProps={{ withinPortal: true }}
        />
      )
    } else {
      campoVin = (
        <div className="vin-manual">
          <Campo nombre="vin" etiqueta={etiquetas.vin ?? 'VIN'} valor={valores.vin ?? null} error={errorDe('vin')} onChange={(v) => set('vin', v)} s={s} opciones={opciones} minMotivo={minMotivo} />
          {!manual && cuenta && lista.length ? toggle('Elegir de sus vehículos', () => { setVinOtro(false); set('vin', null) }) : null}
          {!manual && cuenta && vehiculos !== null && !lista.length ? <span className="cell-sub">QBI no tiene vehículos de este cliente; escribe el VIN.</span> : null}
        </div>
      )
    }
  }

  const unidad = !manual && pideVin && vin ? (vehiculos ?? []).find((v) => v.vin === vin) : undefined

  return (
    <>
      <div className="span-2">{campoCliente}</div>
      {campoVin ? (
        <div>
          {campoVin}
          {unidad && describeVehiculo(unidad) ? <span className="cell-sub vin-unidad">{describeVehiculo(unidad)}</span> : null}
        </div>
      ) : null}
    </>
  )
}
