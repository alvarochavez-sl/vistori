import type { ReactNode } from 'react'

interface Props {
  title: string
  /** Una línea sobre los datos: el hallazgo, el alcance o el periodo */
  lede?: ReactNode
  actions?: ReactNode
}

export function PageHeader({ title, lede, actions }: Props) {
  return (
    <header className="title-row">
      <div>
        <h1>{title}</h1>
        {lede ? <p className="lede">{lede}</p> : null}
      </div>
      {actions ? <div className="title-actions">{actions}</div> : null}
    </header>
  )
}
