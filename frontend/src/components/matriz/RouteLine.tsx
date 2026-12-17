import { Tooltip } from '@mantine/core'
import { Fragment } from 'react'

import type { Paso } from '@/types/api/schemas'
import { money } from '@/utils/format'

interface Props {
  pasos: Paso[]
  /** Muestra el nombre del rol junto a cada nodo */
  labeled?: boolean
  limite?: number | null
}

function describe(p: Paso, limite?: number | null): string {
  const partes = [`${p.orden}. ${p.nombre} · ${p.rol_nombre}`]
  if (p.usa_limite_monto) partes.push(limite ? `Sólo si el costo rebasa ${money(limite)}` : 'Sólo si rebasa el límite de monto')
  if (p.requiere_todos) partes.push('Firman todos los titulares')
  partes.push(
    p.cubierto
      ? `${p.titulares} ${p.titulares === 1 ? 'titular' : 'titulares'}`
      : p.titulares === 0
        ? 'Sin titular asignado'
        : `${p.titulares} de 2 titulares`,
  )
  return partes.join(' · ')
}

/**
 * La ruta de una solicitud: círculos = aprobación, rombos = cumplimiento.
 * Hueco con borde = paso que sólo aplica por monto; rojo = rol sin titular.
 */
export function RouteLine({ pasos, labeled = false, limite }: Props) {
  if (pasos.length === 0) return <span className="faint">Sin ruta (caso inactivo)</span>
  return (
    <div className={`route${labeled ? ' labeled' : ''}`} aria-label={pasos.map((p) => p.rol_nombre).join(', luego ')}>
      {pasos.map((p, i) => (
        <Fragment key={p.orden}>
          {i > 0 ? <span className="route-link" data-cond={p.usa_limite_monto ? 'monto' : undefined} /> : null}
          <Tooltip label={describe(p, limite)} withArrow={false} openDelay={250} multiline maw={280}>
            <span className="route-step" tabIndex={0}>
              <span
                className="route-node"
                data-kind={p.tipo}
                data-cond={p.usa_limite_monto ? 'monto' : undefined}
                data-gap={!p.cubierto || undefined}
                data-dual={p.requiere_todos || undefined}
              />
              {labeled ? (
                <span className="route-label" data-gap={!p.cubierto || undefined}>
                  {p.rol_nombre}
                </span>
              ) : null}
            </span>
          </Tooltip>
        </Fragment>
      ))}
    </div>
  )
}

export function RouteLegend({
  limite,
  mostrarMonto = true,
  mostrarFirmaMultiple = true,
}: {
  limite?: number | null
  mostrarMonto?: boolean
  mostrarFirmaMultiple?: boolean
}) {
  return (
    <div className="legend">
      <span><span className="route-node" /> Aprobación</span>
      <span><span className="route-node" data-kind="cumplimiento" /> Cumplimiento</span>
      {mostrarMonto ? <span><span className="route-node" data-cond="monto" /> Sólo arriba de {limite ? money(limite) : 'el límite'}</span> : null}
      {mostrarFirmaMultiple ? <span><span className="route-node" data-dual="true" /> Firman los dos</span> : null}
      <span><span className="route-node" data-gap="true" /> Rol sin titular</span>
    </div>
  )
}
