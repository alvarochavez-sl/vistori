import { AlertCircle } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'

/** Barra gris del tamaño real del valor que va a ocupar (sin brillo animado). */
export function Skel({ w, h = 14, style }: { w: number | string; h?: number; style?: CSSProperties }) {
  return <span className="skel" style={{ width: w, height: h, ...style }} aria-hidden="true" />
}

/** Error dentro del bloque que falló, con reintento. */
export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="error-box" role="alert">
      <AlertCircle />
      <span>{message}</span>
      {onRetry ? (
        <button type="button" className="btn-text" style={{ marginLeft: 'auto' }} onClick={onRetry}>
          Reintentar
        </button>
      ) : null}
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>
}
