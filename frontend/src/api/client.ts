import axios, { AxiosError } from 'axios'

/** Cliente HTTP común: misma origen (/api), cookie de sesión incluida. */
export const client = axios.create({
  baseURL: '/api',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
})

type Unauthorized = () => void
let onUnauthorized: Unauthorized = () => {}

/** El authStore registra aquí qué hacer cuando la sesión expira. */
export function setUnauthorizedHandler(fn: Unauthorized) {
  onUnauthorized = fn
}

client.interceptors.response.use(
  (r) => r,
  (error: AxiosError) => {
    const url = error.config?.url ?? ''
    if (error.response?.status === 401 && !url.startsWith('/auth/')) onUnauthorized()
    return Promise.reject(error)
  },
)

type Detalle = string | { mensaje?: string; campos?: Record<string, string> } | { msg?: string }[] | undefined

function detalle(error: unknown): Detalle {
  return axios.isAxiosError(error) ? (error.response?.data as { detail?: Detalle } | undefined)?.detail : undefined
}

/** Errores por campo de una respuesta 422: { campo: mensaje }. */
export function apiCampos(error: unknown): Record<string, string> {
  const d = detalle(error)
  return d && typeof d === 'object' && !Array.isArray(d) && d.campos ? d.campos : {}
}

/** Mensaje legible de un error de la API (el backend responde { detail }). */
export function apiError(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const detail = detalle(error)
    if (typeof detail === 'string') return detail
    if (detail && !Array.isArray(detail) && 'mensaje' in detail && detail.mensaje) return detail.mensaje
    if (Array.isArray(detail) && detail[0]?.msg) return String(detail[0].msg)
    if (!error.response) return 'No hay conexión con el servidor.'
    return `El servidor respondió ${error.response.status}.`
  }
  return error instanceof Error ? error.message : 'Algo salió mal.'
}
