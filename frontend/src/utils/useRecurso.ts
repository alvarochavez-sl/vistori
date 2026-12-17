import { useCallback, useEffect, useRef, useState } from 'react'

import { apiError } from '@/api/client'

export interface Recurso<T> {
  data: T | null
  error: string | null
  loading: boolean
  /** Momento de la última carga buena */
  updatedAt: Date | null
  reload: () => Promise<void>
  /** Reemplaza los datos locales sin pedirlos de nuevo */
  mutate: (fn: (prev: T | null) => T | null) => void
}

/** Carga un recurso de la API. Al recargar conserva los datos anteriores en pantalla. */
export function useRecurso<T>(loader: () => Promise<T>, deps: unknown[] = []): Recurso<T> {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)
  const seq = useRef(0)
  // eslint-disable-next-line react/use-memo, react-hooks/exhaustive-deps -- las dependencias las da quien llama
  const load = useCallback(loader, deps)

  const reload = useCallback(async () => {
    const n = ++seq.current
    setLoading(true)
    try {
      const result = await load()
      if (n !== seq.current) return
      setData(result)
      setError(null)
      setUpdatedAt(new Date())
    } catch (e) {
      if (n === seq.current) setError(apiError(e))
    } finally {
      if (n === seq.current) setLoading(false)
    }
  }, [load])

  useEffect(() => {
    // eslint-disable-next-line react/set-state-in-effect -- sincroniza con la API (sistema externo)
    void reload()
  }, [reload])

  return { data, error, loading, updatedAt, reload, mutate: (fn) => setData((p) => fn(p)) }
}
