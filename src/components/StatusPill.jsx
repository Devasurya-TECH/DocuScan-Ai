const STYLES = {
  completed: ['bg-ok/10 text-ok', 'Ready'],
  failed: ['bg-bad/10 text-bad', 'Failed'],
  processing: ['bg-ink-faint text-ink', 'Reading'],
  queued: ['bg-ink-faint text-ink', 'Queued'],
}

export default function StatusPill({ status }) {
  const [style, label] = STYLES[status] || STYLES.queued
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${style}`}>
      {(status === 'processing' || status === 'queued') && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {label}
    </span>
  )
}
