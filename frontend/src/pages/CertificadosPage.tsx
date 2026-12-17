import { Search } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'

import { certificadosService } from '@/api/service/certificadosService'
import { PageHeader } from '@/components/common/PageHeader'
import { Empty, ErrorState, Skel } from '@/components/common/States'
import { KMS_CERTIFICADO, type CertificadoResumen } from '@/types/api/schemas'
import { dayjs, plural } from '@/utils/format'
import { useRecurso } from '@/utils/useRecurso'

/** Los 8 servicios del plan: incluido, usado (con la orden que lo facturó) o no incluido. */
function Servicios({ c }: { c: CertificadoResumen }) {
  const porKm = new Map(c.servicios.map((s) => [s.km, s]))
  const usados = c.servicios.filter((s) => s.consumido_folio)
  return (
    <>
      <span className="km-strip" aria-label={`${c.servicios.length} servicios incluidos, ${usados.length} usados`}>
        {KMS_CERTIFICADO.map((km) => {
          const s = porKm.get(km)
          const estado = !s ? 'fuera' : s.consumido_folio ? 'usado' : 'libre'
          return (
            <span key={km} data-estado={estado} title={!s ? `${km / 1000}K no incluido` : s.consumido_folio ? `${km / 1000}K usado en ${s.consumido_folio}` : `${km / 1000}K disponible`}>
              {km / 1000}
            </span>
          )
        })}
      </span>
      <span className="cell-sub">
        {usados.length ? `${plural(usados.length, 'usado', 'usados')} de ${c.servicios.length}` : `${plural(c.servicios.length, 'servicio', 'servicios')}, ninguno usado`}
      </span>
    </>
  )
}

export function CertificadosPage() {
  const lista = useRecurso(() => certificadosService.listar(), [])
  const [q, setQ] = useState('')
  const visibles = useMemo(() => {
    const t = q.trim().toLowerCase()
    const xs = lista.data ?? []
    if (!t) return xs
    return xs.filter((c) => [c.folio, c.vin, c.cliente, c.solicitud_folio].some((v) => v.toLowerCase().includes(t)))
  }, [lista.data, q])
  const total = lista.data?.length ?? 0
  const disponibles = (lista.data ?? []).reduce((n, c) => n + c.servicios.filter((s) => !s.consumido_folio).length, 0)

  return (
    <>
      <PageHeader
        title="Certificados Mazda Care"
        lede={
          lista.data ? (
            total ? (
              <>
                <strong>{plural(total, 'certificado emitido', 'certificados emitidos')}</strong> con{' '}
                {plural(disponibles, 'servicio por usar', 'servicios por usar')}. Se emiten desde el paso “Pedido y certificado” de una
                cortesía Mazda Care, y cada servicio se aparta al enviar la orden interna que lo factura.
              </>
            ) : (
              'Todavía no hay certificados. Se emiten desde el paso “Pedido y certificado” de una cortesía Mazda Care ya aprobada.'
            )
          ) : lista.error ? null : (
            <Skel w={360} h={14} />
          )
        }
      />

      <div className="toolbar">
        <span className="count">{lista.data ? plural(visibles.length, 'certificado', 'certificados') : <Skel w={90} />}</span>
        <label className="search">
          <Search aria-hidden="true" />
          <input value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder="Folio, VIN o cliente" aria-label="Buscar certificados" />
        </label>
      </div>

      <section className="panel" aria-label="Certificados">
        {lista.error ? (
          <ErrorState message={`No se pudieron cargar los certificados. ${lista.error}`} onRetry={lista.reload} />
        ) : (
          <div className="table-wrap">
            <table className="data-table responsive">
              <thead>
                <tr>
                  <th scope="col">Folio</th>
                  <th scope="col">Cliente</th>
                  <th scope="col">Unidad</th>
                  <th scope="col">Servicios (miles de km)</th>
                  <th scope="col">Emitido</th>
                </tr>
              </thead>
              <tbody>
                {lista.data === null
                  ? Array.from({ length: 5 }, (_, i) => (
                      <tr key={i}>
                        <td><Skel w={60} /><span className="cell-sub"><Skel w={90} h={12} /></span></td>
                        <td><Skel w={150} /></td>
                        <td><Skel w={120} /><span className="cell-sub"><Skel w={140} h={12} /></span></td>
                        <td><Skel w={200} h={20} /></td>
                        <td><Skel w={80} /></td>
                      </tr>
                    ))
                  : visibles.map((c) => (
                      <tr key={c.id}>
                        <td data-ph="tl">
                          <a className="row-button mono cert-link" href={certificadosService.urlPdf(c.id)} target="_blank" rel="noreferrer">
                            {c.folio}
                          </a>
                          <span className="cell-sub">
                            <Link to={`/solicitudes/${c.solicitud_id}`} className="mono">{c.solicitud_folio}</Link>
                            {c.activo ? '' : ' · cancelado'}
                          </span>
                        </td>
                        <td data-ph="hide">{c.cliente}</td>
                        <td data-ph="tr">
                          {c.modelo} {c.anio}
                          <span className="cell-sub mono">{c.vin}</span>
                        </td>
                        <td data-ph="bl"><Servicios c={c} /></td>
                        <td data-ph="br">
                          {dayjs(c.fecha_emision).format('D MMM YYYY')}
                          {c.agencia ? <span className="cell-sub">{c.agencia}</span> : null}
                        </td>
                      </tr>
                    ))}
              </tbody>
            </table>
            {lista.data && visibles.length === 0 ? (
              <Empty>{q ? `Nada coincide con "${q}".` : 'Todavía no hay certificados emitidos.'}</Empty>
            ) : null}
          </div>
        )}
      </section>
    </>
  )
}
