import { Check, Loader2 } from 'lucide-react'
import { STAGES, stageDetail, stageIndex } from '../lib/format'

/** The four visible steps of a job, driven by the backend's progress stage. */
export default function ProgressSteps({ stage, uploadPercent, uploading }) {
  const current = uploading ? 0 : Math.max(1, stageIndex(stage))
  return (
    <ol className="space-y-3" aria-live="polite">
      {STAGES.map((step, index) => {
        const done = index < current
        const active = index === current
        return (
          <li key={step.key} className="flex items-start gap-3">
            <span className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full border text-xs font-semibold ${
              done ? 'border-ink bg-ink text-white' : active ? 'border-ink text-ink' : 'border-rule text-muted'}`}>
              {done ? <Check size={14} /> : active ? <Loader2 size={14} className="animate-spin" /> : index + 1}
            </span>
            <div>
              <p className={active || done ? 'font-medium' : 'text-muted'}>{step.label}</p>
              {active && (
                <p className="text-sm text-muted">
                  {uploading ? `${uploadPercent ?? 0}% sent` : stageDetail(stage)}
                </p>
              )}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
