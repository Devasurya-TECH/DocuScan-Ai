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
              className={`rounded-full border px-3 py-1 text-sm transition-colors ${on ? 'border-ink bg-ink text-white' : 'border-rule bg-white text-ink hover:border-ink/40'}`}>
              {option.label}
            </button>
          )
        })}
      </div>
      <p className="mt-2 text-xs text-muted">Pick every language that appears. Fewer languages read faster.</p>
    </fieldset>
  )
}
