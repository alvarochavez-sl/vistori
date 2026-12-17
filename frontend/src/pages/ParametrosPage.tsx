import { NumberInput } from '@mantine/core'
import { useEffect, useState } from 'react'
import { useLocation } from 'react-router'

import { matrizService } from '@/api/service/matrizService'
import { parametrosService } from '@/api/service/parametrosService'
import { PageHeader } from '@/components/common/PageHeader'
import { ErrorState, Skel } from '@/components/common/States'
import { useAuthStore } from '@/store/authStore'
import type { Caso, Parametro } from '@/types/api/schemas'
import { int, money, plural, recency } from '@/utils/format'
import { notifyError, notifyOk } from '@/utils/notify'
import { useRecurso } from '@/utils/useRecurso'

/** Lo que produce el valor, dicho con un ejemplo concreto */
function Efecto({ p, n, casos }: { p: Parametro; n: number; casos: Caso[] | null }) {
  if (!Number.isFinite(n) || n <= 0) return <span className="faint">Escribe un valor para ver su efecto.</span>
  switch (p.clave) {
    case 'monto_limite_gg': {
      const porMonto = (casos ?? []).filter((c) => c.activo && c.pasos.some((x) => x.usa_limite_monto))
      if (casos && porMonto.length === 0) {
        return <>Este límite ya no condiciona las aprobaciones: toda solicitud nueva pasa por Gerencia General y Dirección General de Marca.</>
      }
      return (
        <>
          Una cortesía de <b>{money(n)}</b> la aprueba sólo Gerencia General; una de <b>{money(n + 1)}</b> suma a Dirección.
          {casos ? (
            <span className="cell-sub" style={{ marginTop: 6 }}>
              Aplica en {plural(porMonto.length, 'caso')}: {porMonto.map((c) => c.subtipo ?? c.tipo).join(', ')}. Se toma
              al enviar cada solicitud.
            </span>
          ) : null}
        </>
      )
    }
    case 'dias_recordatorio':
      return <>Si una solicitud llega el lunes, el aprobador recibe un recordatorio el <b>{diaHabil(n)}</b> si no ha respondido.</>
    case 'dias_escalamiento':
      return <>Si una solicitud llega el lunes y nadie responde, pasa al suplente el <b>{diaHabil(n)}</b>.</>
    case 'semaforo_amarillo_dias':
      return <>En Reportes, una solicitud enviada el lunes que sigue abierta se pinta en amarillo desde el <b>{diaHabil(n)}</b>.</>
    case 'semaforo_rojo_dias':
      return <>En Reportes, una solicitud enviada el lunes que sigue abierta se pinta en rojo desde el <b>{diaHabil(n)}</b>.</>
    case 'motivo_min_caracteres':
      return <>Un motivo necesita al menos <b>{plural(n, 'carácter', 'caracteres')}</b>; respuestas como "n/a" u "ok" no pasan.</>
    case 'dias_duplicado':
      return <>Si el mismo VIN pidió el mismo caso en los últimos <b>{plural(n, 'día')}</b>, se avisa al capturar, sin bloquear.</>
    case 'archivo_max_mb':
      return <>Cada documento que se adjunta (carta responsiva, recibo de pago) puede pesar hasta <b>{int(n)} MB</b>. Un PDF escaneado de una hoja pesa menos de 1 MB.</>
    default:
      return <>{int(n)} {p.unidad}</>
  }
}

// Días hábiles: de lunes a sábado, sin los días festivos del catálogo
const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']
function diaHabil(n: number) {
  const semanas = Math.floor(n / 6)
  const dia = DIAS[n % 6]
  return semanas === 0 ? dia : semanas === 1 ? `${dia} de la semana siguiente` : `${dia}, ${semanas} semanas después`
}

function FilaParametro({ p, casos, admin, onSaved }: { p: Parametro; casos: Caso[] | null; admin: boolean; onSaved: (p: Parametro) => void }) {
  const esDinero = p.unidad === 'MXN'
  const [valor, setValor] = useState<number | ''>(Number(p.valor))
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const cambiado = valor !== Number(p.valor)

  async function guardar(e: React.FormEvent) {
    e.preventDefault()
    if (valor === '') return setError('Escribe un valor.')
    if (p.minimo !== null && valor < p.minimo) return setError(`El mínimo es ${esDinero ? money(p.minimo) : int(p.minimo)}.`)
    if (p.maximo !== null && valor > p.maximo) return setError(`El máximo es ${esDinero ? money(p.maximo) : int(p.maximo)}.`)
    setError(null)
    setGuardando(true)
    try {
      const nuevo = await parametrosService.actualizar(p.clave, String(valor))
      notifyOk(`${p.nombre}: ${esDinero ? money(Number(nuevo.valor)) : `${nuevo.valor} ${nuevo.unidad ?? ''}`}`)
      onSaved(nuevo)
    } catch (err) {
      notifyError(err)
    } finally {
      setGuardando(false)
    }
  }

  return (
    <section id={p.clave} className="setting">
      <div>
        <h2>{p.nombre}</h2>
        <p className="desc">{p.descripcion}</p>
        <div className="state">
          {p.confirmado ? (
            <span className="pill pill-positive">Confirmado</span>
          ) : (
            <span className="pill pill-warning">Valor de ejemplo</span>
          )}
          {p.actualizado_en ? (
            <span>
              {p.actualizado_por ?? 'Alguien'} · {recency(p.actualizado_en)}
            </span>
          ) : null}
        </div>
      </div>
      <form className="setting-panel" onSubmit={guardar} noValidate>
        <div>
          <NumberInput
            label={esDinero ? 'Monto' : p.unidad ? p.unidad[0].toUpperCase() + p.unidad.slice(1) : 'Valor'}
            value={valor}
            onChange={(v) => setValor(v === '' ? '' : Number(v))}
            prefix={esDinero ? '$' : undefined}
            thousandSeparator=","
            decimalScale={esDinero ? 2 : 0}
            allowNegative={false}
            min={p.minimo ?? undefined}
            max={p.maximo ?? undefined}
            error={error}
            disabled={!admin}
            w={esDinero ? 200 : 140}
          />
        </div>
        <div className="preview" aria-live="polite">
          <Efecto p={p} n={valor === '' ? NaN : valor} casos={casos} />
        </div>
        {admin && (cambiado || !p.confirmado) ? (
          <div className="setting-actions">
            {!p.confirmado && !cambiado ? (
              <button type="submit" className="btn" disabled={guardando}>
                Confirmar {esDinero ? money(Number(p.valor)) : `${p.valor} ${p.unidad ?? ''}`}
              </button>
            ) : cambiado ? (
              <button type="submit" className="btn btn-primary" disabled={guardando}>
                {guardando ? 'Guardando…' : 'Guardar'}
              </button>
            ) : null}
            {cambiado ? (
              <button type="button" className="btn-text" onClick={() => { setValor(Number(p.valor)); setError(null) }}>
                Deshacer
              </button>
            ) : null}
          </div>
        ) : null}
      </form>
    </section>
  )
}

export function ParametrosPage() {
  const user = useAuthStore((s) => s.user)!
  const { hash } = useLocation()
  const params = useRecurso(() => parametrosService.listar(), [])
  const matriz = useRecurso(() => matrizService.matriz(), [])

  useEffect(() => {
    if (!params.data || !hash) return
    requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' }))
  }, [params.data, hash])

  const porConfirmar = params.data?.filter((p) => !p.confirmado).length ?? 0

  return (
    <>
      <PageHeader
        title="Parámetros"
        lede={
          params.data ? (
            porConfirmar ? (
              <>
                {plural(porConfirmar, 'parámetro sigue', 'parámetros siguen')} con el valor de ejemplo del documento de
                reglas. Confírmalos o cámbialos antes de abrir la captura.
              </>
            ) : (
              <>Todos los parámetros están confirmados. Un cambio aplica a las solicitudes que se envíen después.</>
            )
          ) : params.error ? null : (
            <Skel w={420} h={14} />
          )
        }
      />
      {params.error ? (
        <ErrorState message={`No se pudieron cargar los parámetros. ${params.error}`} onRetry={params.reload} />
      ) : params.data === null ? (
        Array.from({ length: 3 }, (_, i) => (
          <div key={i} className="setting">
            <div><Skel w={180} h={18} /><p className="desc"><Skel w="80%" h={12} /></p></div>
            <div className="setting-panel"><Skel w={160} h={32} /><Skel w="90%" h={40} /></div>
          </div>
        ))
      ) : (
        params.data.map((p) => (
          <FilaParametro
            key={`${p.clave}:${p.valor}`}
            p={p}
            casos={matriz.data}
            admin={user.permisos.admin}
            onSaved={(nuevo) => params.mutate((prev) => prev?.map((x) => (x.clave === nuevo.clave ? nuevo : x)) ?? prev)}
          />
        ))
      )}
    </>
  )
}
