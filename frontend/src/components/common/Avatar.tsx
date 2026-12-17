import { iniciales, tinte } from '@/utils/personas'

export function Avatar({ id, nombre, src, size = 28 }: { id: number; nombre: string; src?: string | null; size?: number }) {
  return (
    <span className="avatar" style={{ ...tinte(id), width: size, height: size, fontSize: size < 28 ? 11 : 12 }} aria-hidden="true">
      {src ? <img src={src} alt="" referrerPolicy="no-referrer" /> : iniciales(nombre)}
    </span>
  )
}
