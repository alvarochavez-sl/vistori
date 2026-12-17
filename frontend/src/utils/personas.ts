/** Cada persona tiene un tinte pálido estable (identidad, no dato). */
const TINTES: [string, string][] = [
  ['#e8eef9', '#24406e'],
  ['#e9f4ec', '#20532f'],
  ['#f6ecdf', '#6a4314'],
  ['#ece9f6', '#3f3566'],
  ['#e5f2f3', '#1d4d52'],
  ['#f7e8ee', '#6b2741'],
  ['#eef0e2', '#4b5320'],
  ['#f2ebe6', '#5a3b2a'],
]

export function tinte(id: number): { background: string; color: string } {
  const [background, color] = TINTES[Math.abs(id) % TINTES.length]
  return { background, color }
}

export function iniciales(nombre: string): string {
  const partes = nombre.trim().split(/\s+/)
  return ((partes[0]?.[0] ?? '') + (partes.length > 1 ? partes[partes.length - 1][0] : '')).toUpperCase()
}
