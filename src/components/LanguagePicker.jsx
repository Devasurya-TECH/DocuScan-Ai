/** Toggle up to three OCR languages. English is the default. */
export default function LanguagePicker({ options, value, onChange }) {
  const selected = value.split(',').filter(Boolean)
  const toggle = (code) => {
    const next = selected.includes(code) ? selected.filter((item) => item !== code) : [...selected, code].slice(-3)
    onChange((next.length ? next : ['en']).join(','))
  }
  return (
    <fieldset>
      <legend className="label mb-2">Languages in the document</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => {
          const on = selected.includes(option.code)
          return (
            <button key={option.code} type="button" aria-pressed={on} onClick={() => toggle(option.code)}
              className={`min-h-[38px] rounded-sm border px-3 text-sm transition-colors ${on ? 'border-accent bg-accent/15 font-semibold text-accent' : 'border-line bg-surface text-ink hover:border-line-strong'}`}>
              {option.label}
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-muted">Pick every language that appears. Fewer languages read faster.</p>
    </fieldset>
  )
}
