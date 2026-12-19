import { ArrowDown, ArrowRight, Github, Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import benchmark from '../assets/benchmark.json'
import demo from '../assets/demo-receipt.json'
import Dimensioned from '../components/Dimensioned'
import Logo from '../components/Logo'
import OcrOverlay, { REVIEW_THRESHOLD } from '../components/OcrOverlay'
import ThemeToggle from '../components/ThemeToggle'
import { errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'
import { formatWait, useServerStatus } from '../lib/server'

const GITHUB = 'https://github.com/Devasurya-TECH/DocuScan-Ai'

const STEPS = [
  ['Find the page', 'Locates the sheet in the photo, even on a busy desk, and flattens it to a straight-on view.'],
  ['Clean the image', 'Removes shadows and uneven light, and turns sideways photos the right way up.'],
  ['Read the text', 'Tesseract OCR, in a column-aware or row-by-row mode chosen for the layout.'],
  ['Pull out details', 'Spots receipts, invoices and letters, and extracts merchant, date and total for you to confirm.'],
]

function HighlightedText({ text, words }) {
  const uncertain = new Set(words.filter((w) => w.confidence < REVIEW_THRESHOLD).map((w) => w.text))
  return (
    <pre className="whitespace-pre-wrap font-mono text-[0.76rem] leading-[1.6] text-ink">
      {text.split(/(\s+)/).map((token, index) => (uncertain.has(token)
        ? <mark key={index} className="redline px-0.5 text-red">{token}</mark>
        : token))}
    </pre>
  )
}

function DemoSheet() {
  return (
    <figure className="sheet p-4 shadow-[0_30px_80px_-40px_rgb(var(--accent)/0.45)] sm:p-6">
      <div className="grid items-start gap-5 sm:grid-cols-[1.05fr_1fr]">
        <Dimensioned width={1126} height={1600} animate>
          <div className="scan-pass relative">
            <OcrOverlay src="/demo/receipt.jpg" width={demo.width} height={demo.height} words={demo.words}
              alt="A café receipt photographed in low light, after page detection and shadow removal" />
          </div>
        </Dimensioned>
        <div className="min-w-0 border-t border-line pt-4 sm:border-l sm:border-t-0 sm:pl-5 sm:pt-6">
          <p className="annotation mb-3">Extracted text</p>
          <HighlightedText text={demo.text} words={demo.words} />
        </div>
      </div>
      <figcaption className="mt-5 grid gap-3 border-t border-line pt-4 text-sm sm:grid-cols-[auto_1fr]">
        <span className="annotation">Revision marks</span>
        <span className="text-muted">
          Red marks are words the model was unsure about. Here they catch two real misreads, 2.85 read as 2.05 and
          28.25 read as 20.25. Real output, read in {demo.seconds.toFixed(1)} s.
        </span>
      </figcaption>
    </figure>
  )
}

function Pipeline() {
  return (
    <ol className="grid gap-3 lg:grid-cols-4 lg:gap-0">
      {STEPS.map(([title, text], index) => (
        <li key={title} className="relative flex lg:block">
          <div className="sheet flex-1 p-5 lg:mr-8 lg:h-full">
            <span className="annotation">Step {index + 1}</span>
            <h3 className="mt-2 text-lg font-bold">{title}</h3>
            <p className="mt-2 text-muted">{text}</p>
          </div>
          {index < STEPS.length - 1 && (
            <>
              <ArrowRight aria-hidden="true" size={18} className="absolute right-1.5 top-1/2 hidden -translate-y-1/2 text-line-strong lg:block" />
              <ArrowDown aria-hidden="true" size={18} className="absolute -bottom-3 left-8 z-10 bg-bg text-line-strong lg:hidden" />
            </>
          )}
        </li>
      ))}
    </ol>
  )
}

function BenchmarkTable() {
  const max = Math.max(...benchmark.rows.map((row) => row.before))
  const bar = (value, tone) => (
    <span className="flex items-center gap-3">
      <span className="h-1.5 flex-1 rounded-full bg-surface-2">
        <span className={`block h-1.5 rounded-full ${tone}`} style={{ width: `${Math.max(1.5, (value / max) * 100)}%` }} />
      </span>
      <span className="w-12 shrink-0 text-right font-mono text-xs tabular-nums">{(value * 100).toFixed(1)}%</span>
    </span>
  )
  return (
    <div className="sheet overflow-x-auto">
      <table className="w-full min-w-[520px] text-left text-sm">
        <thead className="border-b border-line">
          <tr className="annotation">
            <th className="px-5 py-3 font-normal">Labelled sample</th>
            <th className="w-[32%] px-5 py-3 font-normal">Original pipeline</th>
            <th className="w-[32%] px-5 py-3 font-normal">Current pipeline</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line/70">
          {benchmark.rows.map((row) => (
            <tr key={row.label}>
              <td className="px-5 py-2.5">{row.label}</td>
              <td className="px-5 py-2.5">{bar(row.before, 'bg-line-strong')}</td>
              <td className="px-5 py-2.5">{bar(row.after, 'bg-accent')}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-accent/60 font-semibold">
          <tr>
            <td className="px-5 py-3">Average character error rate</td>
            <td className="px-5 py-3 text-right font-mono tabular-nums">{(benchmark.mean.before * 100).toFixed(1)}%</td>
            <td className="px-5 py-3 text-right font-mono tabular-nums text-accent">{(benchmark.mean.after * 100).toFixed(1)}%</td>
          </tr>
        </tfoot>
      </table>
    </div>
  )
}

export default function Landing() {
  const { user, ready, startGuest } = useAuth()
  const navigate = useNavigate()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const server = useServerStatus()
  const waitingForServer = starting && server.status === 'waking'
  const startLabel = waitingForServer ? `Starting the server (${formatWait(server.elapsed)})` : 'Starting a guest session'

  if (ready && user && !starting) return <Navigate to="/documents" replace />

  const tryIt = async () => {
    setStarting(true)
    setError('')
    try {
      await startGuest()
      navigate('/scan')
    } catch (err) {
      setError(errorMessage(err))
      setStarting(false)
    }
  }

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line/70 bg-bg/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-8">
          <Logo />
          <nav className="flex items-center gap-1">
            <a href={GITHUB} className="btn-quiet hidden sm:inline-flex"><Github size={16} />Source</a>
            <Link to="/signin" className="btn-quiet">Sign in</Link>
            <ThemeToggle />
          </nav>
        </div>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-10 sm:px-8 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] xl:gap-14 lg:pb-24 lg:pt-16">
          <div>
            <h1 className="text-[2rem] font-extrabold leading-[1.05] [font-stretch:100%] sm:text-5xl sm:[font-stretch:110%] xl:text-[2.7rem] xl:[font-stretch:104%]">
              <span className="block">Photos of paper in.</span>
              <span className="block">Editable text out.</span>
            </h1>
            <p className="mt-6 max-w-prose text-lg text-muted">
              DocuScan finds the page in your photo, straightens it, reads it and marks the words it is unsure about,
              so you know exactly what to check before exporting to Word or a searchable PDF.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <button type="button" onClick={tryIt} disabled={starting} className="btn-primary min-h-[48px] px-6 text-base">
                {starting && <Loader2 size={18} className="animate-spin" />}
                {starting ? startLabel : 'Try it now'}
              </button>
              <Link to="/signup" className="btn-secondary min-h-[48px] px-6 text-base">Create an account</Link>
            </div>
            <p className="mt-3 text-sm text-muted">No sign-up needed. Guest documents are deleted after 24 hours.</p>
            {error && <p role="alert" className="mt-3 text-sm font-medium text-red">{error}</p>}
          </div>
          <DemoSheet />
        </section>

        <section className="border-y border-line bg-surface/60">
          <div className="mx-auto max-w-6xl px-4 py-14 sm:px-8 sm:py-20">
            <h2 className="text-2xl font-bold sm:text-3xl">What happens to your photo</h2>
            <p className="mt-3 max-w-prose text-muted">Four stages, all on a CPU. No GPU and no paid API.</p>
            <div className="mt-10"><Pipeline /></div>
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-10 px-4 py-14 sm:px-8 sm:py-20 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 className="text-2xl font-bold sm:text-3xl">Measured against hand-checked text</h2>
            <p className="mt-4 max-w-prose text-muted">
              Every change is scored on photos whose correct text was typed out by hand. Character error rate is the
              share of characters that come out wrong, so lower is better.
            </p>
            <dl className="mt-6 grid grid-cols-2 gap-px overflow-hidden rounded-sm border border-line bg-line">
              {[
                ['Words recovered', `${Math.round(benchmark.f1.before * 100)}% to ${Math.round(benchmark.f1.after * 100)}%`],
                ['Time per page', `${benchmark.seconds.after.toFixed(1)} s on 1 core`],
              ].map(([label, value]) => (
                <div key={label} className="bg-surface p-4">
                  <dt className="annotation">{label}</dt>
                  <dd className="mt-1 font-semibold">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-5 max-w-prose text-sm text-muted">
              These nine samples were also used to tune the pipeline, so treat this as a development score rather than
              a held-out result. Reproduce it with <code className="rounded-sm bg-surface-2 px-1 font-mono text-[0.85em]">manage.py evaluate_ocr</code>.
            </p>
          </div>
          <BenchmarkTable />
        </section>

        <section className="px-4 pb-16 sm:px-8">
          <div className="sheet mx-auto flex max-w-6xl flex-col gap-6 p-8 sm:p-10 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-2xl font-bold">Try it with your own receipt</h2>
              <p className="mt-2 text-muted">Or use a built-in sample. Export to Word, PDF or plain text.</p>
            </div>
            <button type="button" onClick={tryIt} disabled={starting} className="btn-primary min-h-[48px] px-6 text-base">
              {starting && <Loader2 size={18} className="animate-spin" />}{starting ? startLabel : 'Try it now'}
            </button>
          </div>
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-8 text-sm text-muted sm:px-8">
          <p>Built by Devasurya M with Django, OpenCV, Tesseract and React.</p>
          <a href={GITHUB} className="inline-flex items-center gap-1.5 hover:text-ink"><Github size={15} />View the source</a>
        </div>
      </footer>
    </div>
  )
}
