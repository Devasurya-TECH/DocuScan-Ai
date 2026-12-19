/**
 * Wraps a page image like a technical drawing: dimension lines with end
 * ticks along the top and left edges, labelled with the size in pixels.
 */
export default function Dimensioned({ width, height, animate = false, children }) {
  const lineClass = `stroke-line-strong ${animate ? 'draw-in' : ''}`
  return (
    <div className="grid grid-cols-[1.25rem_minmax(0,1fr)] grid-rows-[1.25rem_auto] gap-1.5 self-start">
      <div />
      <div className="relative">
        <svg className="absolute inset-0 h-full w-full overflow-visible" preserveAspectRatio="none" aria-hidden="true">
          <line x1="0" y1="10" x2="100%" y2="10" className={lineClass} strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1="0.5" y1="4" x2="0.5" y2="16" className="stroke-line-strong" strokeWidth="1" />
          <line x1="99.9%" y1="4" x2="99.9%" y2="16" className="stroke-line-strong" strokeWidth="1" />
        </svg>
        {width && <span className="annotation absolute left-1/2 top-0 -translate-x-1/2 bg-surface px-1.5 leading-5">{width} px</span>}
      </div>
      <div className="relative">
        <svg className="absolute inset-0 h-full w-full overflow-visible" preserveAspectRatio="none" aria-hidden="true">
          <line x1="10" y1="0" x2="10" y2="100%" className={lineClass} strokeWidth="1" vectorEffect="non-scaling-stroke" />
          <line x1="4" y1="0.5" x2="16" y2="0.5" className="stroke-line-strong" strokeWidth="1" />
          <line x1="4" y1="99.9%" x2="16" y2="99.9%" className="stroke-line-strong" strokeWidth="1" />
        </svg>
        {height && (
          <span className="annotation absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 -rotate-90 whitespace-nowrap bg-surface px-1.5 leading-5">{height} px</span>
        )}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  )
}
