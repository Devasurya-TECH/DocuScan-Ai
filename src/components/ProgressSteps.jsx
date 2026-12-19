import { Check, Loader2 } from 'lucide-react'
import { STAGES, stageDetail, stageIndex } from '../lib/format'
import { EXPECTED_SECONDS, formatWait } from '../lib/server'

/**
 * The visible steps of a job, driven by the backend's progress stage.
 * `waking` (seconds waited) adds a first step while a sleeping server starts.
 */
export default function ProgressSteps({ stage, uploadPercent, uploading, waking = null }) {
  const isWaking = waking !== null
  const current = isWaking ? -1 : uploading ? 0 : Math.max(1, stageIndex(stage))
  return (
    <ol className="relative space-y-4" aria-live="polite">
      <span className="absolute bottom-3 left-[11px] top-3 w-px bg-line" aria-hidden="true" />
      {isWaking && (
        <li className="relative flex items-start gap-3">
          <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border border-accent bg-surface text-accent">
            <Loader2 size={13} className="animate-spin" />
          </span>
          <div>
            <p className="font-medium">Starting the server</p>
            <p className="annotation mt-0.5 tabular-nums">{formatWait(waking)} of about {formatWait(EXPECTED_SECONDS)}</p>
          </div>
        </li>
      )}
      {STAGES.map((step, index) => {
        const done = index < current
        const active = index === current
        return (
          <li key={step.key} className="relative flex items-start gap-3">
            <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border font-mono text-xs ${
              done ? 'border-accent bg-accent text-accent-ink' : active ? 'border-accent bg-surface text-accent' : 'border-line bg-surface text-muted'}`}>
              {done ? <Check size={13} /> : active ? <Loader2 size={13} className="animate-spin" /> : index + 1}
            </span>
            <div>
              <p className={active || done ? 'font-medium' : 'text-muted'}>{step.label}</p>
              {active && <p className="annotation mt-0.5">{uploading ? `${uploadPercent ?? 0}% sent` : stageDetail(stage) || 'Working'}</p>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
