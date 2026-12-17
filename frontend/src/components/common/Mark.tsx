/** La marca de Vistori: una V hecha de la ruta que recorre cada solicitud. */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M7 8 16 24 25 8" fill="none" stroke="var(--accent)" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="7" cy="8" r="3.2" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />
      <circle cx="25" cy="8" r="3.2" fill="var(--surface)" stroke="var(--accent)" strokeWidth="2" />
      <circle cx="16" cy="24" r="4" fill="var(--accent)" />
    </svg>
  )
}
