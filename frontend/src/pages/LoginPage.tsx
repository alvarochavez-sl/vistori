import { Modal, PasswordInput, Select, TextInput } from '@mantine/core'
import { useEffect, useState } from 'react'
import { Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'

import { authService } from '@/api/service/authService'
import { Mark } from '@/components/common/Mark'
import { ErrorState, Skel } from '@/components/common/States'
import { useAuthStore } from '@/store/authStore'
import { notifyError } from '@/utils/notify'
import { useRecurso } from '@/utils/useRecurso'

const ERRORES: Record<string, string> = {
  no_registrado: 'Tu cuenta de Google no está dada de alta en Vistori. Pide acceso al administrador.',
  dominio_no_permitido: 'Entra con tu correo de la empresa.',
  correo_no_verificado: 'Google no confirmó tu correo.',
  estado_invalido: 'La sesión con Google se interrumpió. Inténtalo de nuevo.',
  google_error: 'Google no respondió. Inténtalo de nuevo en un momento.',
  google_no_configurado: 'El acceso con Google aún no está configurado en este servidor.',
}

function KeyIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="7.5" cy="15.5" r="4.5" />
      <path d="M10.7 12.3 19 4m-3 0 3 3m-5 2 2.5 2.5" />
    </svg>
  )
}

function GoogleG() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  )
}

export function LoginPage() {
  const { user, hydrated, hydrate, setUser } = useAuthStore()
  const [params] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const config = useRecurso(() => authService.config(), [])
  const [correo, setCorreo] = useState<string | null>(null)
  const [entrando, setEntrando] = useState(false)
  const [accesoAbierto, setAccesoAbierto] = useState(false)
  const [accUsuario, setAccUsuario] = useState('')
  const [accClave, setAccClave] = useState('')
  const [accEntrando, setAccEntrando] = useState(false)
  const error = params.get('error')
  const destino = (location.state as { from?: string } | null)?.from ?? '/'

  useEffect(() => {
    if (!hydrated) void hydrate()
  }, [hydrated, hydrate])

  if (user) return <Navigate to={destino} replace />

  async function entrarComo() {
    if (!correo) return
    setEntrando(true)
    try {
      setUser(await authService.devLogin(correo))
      navigate(destino, { replace: true })
    } catch (e) {
      notifyError(e)
    } finally {
      setEntrando(false)
    }
  }

  async function entrarAcceso() {
    if (!accUsuario || !accClave || accEntrando) return
    setAccEntrando(true)
    try {
      setUser(await authService.acceso(accUsuario.trim(), accClave))
      navigate(destino, { replace: true })
    } catch (e) {
      notifyError(e)
    } finally {
      setAccEntrando(false)
    }
  }

  const google = config.data?.google ?? false
  const accesoLocal = config.data?.acceso_local ?? false

  return (
    <main className="login">
      <section className="login-card panel" aria-labelledby="login-title">
        <Mark size={36} />
        <h1 id="login-title">Vistori</h1>
        <p className="login-lede">
          Cortesías, órdenes internas, traslados y accesorios de Grupo Autopasión, cada uno con su ruta de aprobación.
        </p>

        {error ? <p className="notice" role="alert">{ERRORES[error] ?? 'No se pudo iniciar sesión.'}</p> : null}

        {config.loading && !config.data ? (
          <Skel w="100%" h={44} />
        ) : config.error ? (
          <ErrorState message="No se pudo contactar al servidor." onRetry={config.reload} />
        ) : (
          <>
            <a
              className="btn btn-primary login-google"
              href={google ? authService.googleLoginUrl : undefined}
              aria-disabled={!google}
              onClick={(e) => !google && e.preventDefault()}
            >
              <span className="g-badge"><GoogleG /></span>
              Entrar con Google
            </a>
            {!google ? <p className="field-help">El acceso con Google aún no está configurado en este servidor.</p> : null}
          </>
        )}

        {config.data?.dev_login ? (
          <div className="login-dev">
            <Select
              label="Entrar como (sólo desarrollo)"
              placeholder="Elige un usuario"
              searchable
              value={correo}
              onChange={setCorreo}
              data={(config.data.dev_usuarios ?? []).map((u) => ({ value: u.correo, label: `${u.nombre} · ${u.roles}` }))}
              nothingFoundMessage="Nadie con ese nombre"
            />
            <button type="button" className="btn" disabled={!correo || entrando} onClick={entrarComo}>
              {entrando ? 'Entrando…' : 'Entrar'}
            </button>
          </div>
        ) : null}
      </section>
      <p className="login-foot">El acceso lo da el administrador; Google sólo confirma quién eres.</p>

      {accesoLocal ? (
        <>
          <button
            type="button"
            className="login-key"
            aria-label="Acceso con usuario y contraseña"
            title="Acceso"
            onClick={() => setAccesoAbierto(true)}
          >
            <KeyIcon />
          </button>
          <Modal
            opened={accesoAbierto}
            onClose={() => setAccesoAbierto(false)}
            title="Acceso"
            centered
            size="sm"
          >
            <form
              onSubmit={(e) => {
                e.preventDefault()
                void entrarAcceso()
              }}
              style={{ display: 'grid', gap: 12 }}
            >
              <TextInput
                label="Usuario"
                value={accUsuario}
                onChange={(e) => setAccUsuario(e.currentTarget.value)}
                autoComplete="username"
                autoFocus
              />
              <PasswordInput
                label="Contraseña"
                value={accClave}
                onChange={(e) => setAccClave(e.currentTarget.value)}
                autoComplete="current-password"
              />
              <button type="submit" className="btn btn-primary" disabled={!accUsuario || !accClave || accEntrando}>
                {accEntrando ? 'Entrando…' : 'Entrar'}
              </button>
            </form>
          </Modal>
        </>
      ) : null}
    </main>
  )
}
