import { Popover } from '@mantine/core'
import { Bell } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { useAvisosStore } from '@/store/avisosStore'
import { dayjs } from '@/utils/format'
import { nombreSolicitud, textoAviso } from '@/utils/solicitudes'

/** La campana: avisos de cambios en las solicitudes propias y en las que me tocan. */
export function Avisos() {
  const { avisos, noLeidas, leer } = useAvisosStore()
  const [abierto, setAbierto] = useState(false)
  const navigate = useNavigate()

  return (
    <Popover opened={abierto} onChange={setAbierto} position="bottom-end" width={380} offset={6}
      styles={{ dropdown: { padding: 0, boxShadow: 'none', border: '1px solid var(--border)', borderRadius: 12 } }}>
      <Popover.Target>
        <button
          type="button"
          className="btn btn-ghost bell"
          onClick={() => setAbierto((o) => !o)}
          aria-label={noLeidas ? `Avisos, ${noLeidas} sin leer` : 'Avisos'}
          aria-expanded={abierto}
        >
          <Bell aria-hidden="true" />
          {noLeidas ? <span className="bell-n num">{noLeidas > 9 ? '9+' : noLeidas}</span> : null}
        </button>
      </Popover.Target>
      <Popover.Dropdown>
        <div className="avisos-head">
          <h2>Avisos</h2>
          {noLeidas ? (
            <button type="button" className="btn-text" onClick={() => void leer()}>Marcar todo como leído</button>
          ) : null}
        </div>
        {avisos.length === 0 ? (
          <p className="avisos-empty muted">Aquí aparecen las aprobaciones, devoluciones y lo que te toca resolver.</p>
        ) : (
          <ul className="avisos">
            {avisos.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  className="aviso"
                  data-unread={!a.leido_en || undefined}
                  onClick={() => {
                    setAbierto(false)
                    void leer({ solicitudId: a.solicitud_id })
                    navigate(`/solicitudes/${a.solicitud_id}`)
                  }}
                >
                  <span className="aviso-text">{textoAviso(a)}</span>
                  {a.comentario && (a.evento === 'devolver' || a.evento === 'rechazar') ? (
                    <span className="aviso-comment">“{a.comentario}”</span>
                  ) : null}
                  <span className="aviso-meta">
                    <span className="mono">{a.folio}</span> · {nombreSolicitud(a)} · {dayjs(a.creado_en).fromNow()}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Popover.Dropdown>
    </Popover>
  )
}
