import { CheckCircle2, Loader2, RefreshCw, ServerCrash, X } from 'lucide-react'
import { useEffect } from 'react'
import {
  EXPECTED_SECONDS, SLOW_SECONDS, checkServer, dismissReadyMessage, formatWait, useServerStatus, watchServer,
} from '../lib/server'

/**
 * A small panel pinned to the bottom of the screen that explains a cold start:
 * why the app isn't responding yet, how long it has waited, and when it's ready.
 * Hidden when the server answers straight away.
 */
export default function ServerStatus() {
  const { status, elapsed, wokeUp, pending, queued } = useServerStatus()

  useEffect(() => watchServer(), [])

  useEffect(() => {
    if (!wokeUp) return undefined
    const timer = setTimeout(dismissReadyMessage, 7000)
    return () => clearTimeout(timer)
  }, [wokeUp])

  const waking = status === 'waking'
  const down = status === 'down'
  const ready = status === 'ready' && wokeUp
  if (!waking && !down && !ready) return null

  const slow = waking && elapsed >= SLOW_SECONDS
  const progress = Math.min(1, elapsed / EXPECTED_SECONDS)

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex justify-center px-3 md:bottom-5 md:justify-end md:px-5">
      <section
        aria-labelledby="server-status-title"
        className={`sheet pointer-events-auto w-full max-w-md p-4 shadow-[0_24px_60px_-30px_rgb(var(--ink)/0.55)] ${ready ? 'border-ok/50' : down ? 'border-red/50' : ''}`}
      >
        <div className="flex items-start gap-3">
          <span className="mt-0.5 shrink-0" aria-hidden="true">
            {waking && <Loader2 size={20} className="animate-spin text-accent" />}
            {down && <ServerCrash size={20} className="text-red" />}
            {ready && <CheckCircle2 size={20} className="text-ok" />}
          </span>

          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="server-status-title" className="text-base font-bold [font-stretch:100%]" role="status" aria-live="polite">
                {waking && (slow ? 'Still starting the server' : 'Starting the server')}
                {down && 'The server did not start'}
                {ready && 'Server is ready'}
              </h2>
              {waking && (
                <span className="shrink-0 font-mono text-sm tabular-nums text-ink" aria-hidden="true">
                  {formatWait(elapsed)}
                  {!slow && <span className="text-muted"> / ~{formatWait(EXPECTED_SECONDS)}</span>}
                </span>
              )}
              {ready && (
                <button type="button" onClick={dismissReadyMessage} className="-m-2 grid h-9 w-9 shrink-0 place-items-center rounded text-muted hover:text-ink" aria-label="Close">
                  <X size={16} />
                </button>
              )}
            </div>

            <p className="mt-1 text-sm text-muted">
              {waking && !slow && 'It runs on free hosting, which puts it to sleep after 15 minutes without visitors. Waking it up usually takes about a minute.'}
              {slow && 'This is taking longer than usual. It keeps trying on its own, so there is no need to refresh.'}
              {down && 'It may be restarting after an update. Try again in a minute.'}
              {ready && (queued
                ? `Started in ${formatWait(elapsed)}. Your request is going through now.`
                : `Started in ${formatWait(elapsed)}. You can upload documents now.`)}
            </p>

            {waking && pending > 0 && (
              <p className="mt-2 text-sm font-medium text-ink">Your request is queued and will continue automatically.</p>
            )}

            {waking && (
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
                <div
                  className={`h-full rounded-full bg-accent transition-[width] duration-1000 ease-linear ${progress >= 1 ? 'animate-pulse' : ''}`}
                  style={{ width: `${Math.max(4, progress * 100)}%` }}
                />
              </div>
            )}

            {down && (
              <button type="button" onClick={checkServer} className="btn-secondary mt-3">
                <RefreshCw size={15} />Try again
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  )
}
