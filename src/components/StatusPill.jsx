const STYLES = {
  completed: ['border-ok/40 text-ok', 'Ready'],
  failed: ['border-red/50 text-red', 'Failed'],
  processing: ['border-accent/50 text-accent', 'Reading'],
  queued: ['border-accent/50 text-accent', 'Queued'],
}

export default function StatusPill({ status }) {
  const [style, label] = STYLES[status] || STYLES.queued
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-sm border px-2 py-0.5 font-mono text-xs ${style}`}>
      {(status === 'processing' || status === 'queued') && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {label}
    </span>
  )
}
