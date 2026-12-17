import dayjs from 'dayjs'
import 'dayjs/locale/es-mx'
import relativeTime from 'dayjs/plugin/relativeTime'

dayjs.extend(relativeTime)
dayjs.locale('es-mx')

const mxn = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN', minimumFractionDigits: 2 })
const entero = new Intl.NumberFormat('es-MX', { maximumFractionDigits: 0 })

/** $25,000.00 */
export const money = (n: number) => mxn.format(n)
/** 1,232 */
export const int = (n: number) => entero.format(n)

/** "Hoy", "Ayer", "hace 6 días", o la fecha si pasó más de un mes */
export function recency(iso: string | null): string | null {
  if (!iso) return null
  const d = dayjs(iso)
  const days = dayjs().startOf('day').diff(d.startOf('day'), 'day')
  if (days <= 0) return `Hoy, ${d.format('HH:mm')}`
  if (days === 1) return `Ayer, ${d.format('HH:mm')}`
  if (days < 30) return `Hace ${days} días`
  return d.format('D MMM YYYY')
}

export const longDate = (iso: string) => dayjs(iso).format('D [de] MMMM [de] YYYY')

/** Singular o plural: plural(1, 'caso') → "1 caso"; plural(3, 'rol', 'roles') → "3 roles" */
export function plural(n: number, uno: string, varios = `${uno}s`) {
  return `${int(n)} ${n === 1 ? uno : varios}`
}

export { dayjs }
