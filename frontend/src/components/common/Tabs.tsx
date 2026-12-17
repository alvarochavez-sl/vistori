export interface TabItem<K extends string> {
  key: K
  label: string
  count?: number
}

/** Pestañas subrayadas sobre una línea de 1px; el indicador es el único toque de color. */
export function Tabs<K extends string>({ items, value, onChange, label }: {
  items: TabItem<K>[]
  value: K
  onChange: (key: K) => void
  label: string
}) {
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {items.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          className="tab"
          aria-selected={t.key === value}
          onClick={() => onChange(t.key)}
        >
          {t.label}
          {t.count !== undefined ? <span className="n num">{t.count}</span> : null}
        </button>
      ))}
    </div>
  )
}
