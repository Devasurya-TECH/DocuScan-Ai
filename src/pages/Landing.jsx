import { Github, Loader2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import benchmark from '../assets/benchmark.json'
import demo from '../assets/demo-receipt.json'
import Logo from '../components/Logo'
import OcrOverlay, { REVIEW_THRESHOLD } from '../components/OcrOverlay'
import api, { errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'

const GITHUB = 'https://github.com/Devasurya-TECH/DocuScan-Ai'

const STEPS = [
  ['Find the page', 'Locates the sheet of paper in the photo, even on a busy desk, and flattens it to a straight-on view.'],
  ['Clean the image', 'Removes shadows and uneven lighting, and turns sideways photos the right way up.'],
  ['Read the text', 'Runs Tesseract OCR, choosing a column-aware or row-by-row reading mode to suit the layout.'],
  ['Pull out the details', 'Recognises receipts, invoices and letters and extracts the merchant, date and total for you to confirm.'],
]

function HighlightedText({ text, words }) {
  const uncertain = new Set(words.filter((w) => w.confidence < REVIEW_THRESHOLD).map((w) => w.text))
  return (
    <pre className="whitespace-pre-wrap font-mono text-[0.78rem] leading-[1.55] text-ink">
      {text.split(/(\s+)/).map((token, index) => (uncertain.has(token)
        ? <mark key={index} className="rounded-sm bg-marker px-0.5 text-ink">{token}</mark>
        : token))}
    </pre>
  )
}

function DemoFigure() {
  const misread = demo.words.filter((w) => w.confidence < REVIEW_THRESHOLD).map((w) => w.text)
  return (
    <figure className="panel overflow-hidden shadow-[0_24px_60px_-28px_rgba(20,33,61,0.45)]">
      <div className="grid sm:grid-cols-[1.1fr_1fr]">
        <div className="relative flex items-center overflow-hidden border-b border-rule bg-ink-faint/50 p-4 sm:border-b-0 sm:border-r">
          <div className="demo-scan relative w-full">
            <OcrOverlay src="/demo/receipt.jpg" width={demo.width} height={demo.height} words={demo.words}
              alt="A café receipt photographed in low light, after page detection and shadow removal" />
          </div>
        </div>
        <div className="max-h-[30rem] overflow-auto p-5">
          <p className="mb-3 text-sm font-medium text-muted">Extracted text</p>
          <HighlightedText text={demo.text} words={demo.words} />
        </div>
      </div>
      <figcaption className="flex items-start gap-3 border-t border-rule px-5 py-3 text-sm text-muted">
        <span className="mt-1 h-3 w-5 shrink-0 rounded-sm bg-marker" aria-hidden="true" />
        <span>
          Highlighted words are the ones the model was unsure about. On this dim receipt that includes {misread.slice(0, 2).join(' and ')}, which
          are real misreads of 2.85 and 28.25. Real output, read in {demo.seconds.toFixed(1)} seconds.
        </span>
      </figcaption>
    </figure>
  )
}

function BenchmarkTable() {
  const max = Math.max(...benchmark.rows.map((row) => row.before))
  const bar = (value, tone) => (
    <span className="flex items-center gap-2">
      <span className={`h-2 rounded-full ${tone}`} style={{ width: `${Math.max(2, (value / max) * 100)}%` }} />
      <span className="w-12 shrink-0 tabular-nums">{(value * 100).toFixed(1)}%</span>
    </span>
  )
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full min-w-[560px] text-left text-sm">
        <thead className="border-b border-rule text-muted">
          <tr>
            <th className="px-5 py-3 font-medium">Labelled sample</th>
            <th className="w-[32%] px-5 py-3 font-medium">Original pipeline</th>
            <th className="w-[32%] px-5 py-3 font-medium">Current pipeline</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-rule">
          {benchmark.rows.map((row) => (
            <tr key={row.label}>
              <td className="px-5 py-2.5">{row.label}</td>
              <td className="px-5 py-2.5">{bar(row.before, 'bg-rule')}</td>
              <td className="px-5 py-2.5">{bar(row.after, 'bg-ink')}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="border-t-2 border-ink/80 font-semibold">
          <tr>
            <td className="px-5 py-3">Average character error rate</td>
            <td className="px-5 py-3 tabular-nums">{(benchmark.mean.before * 100).toFixed(1)}%</td>
            <td className="px-5 py-3 tabular-nums">{(benchmark.mean.after * 100).toFixed(1)}%</td>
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

  // Free hosting sleeps when idle; wake the API while the visitor reads.
  useEffect(() => { api.get('/health/').catch(() => {}) }, [])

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

  const tryButton = (
    <button type="button" onClick={tryIt} disabled={starting} className="btn-primary px-5 py-3 text-base">
      {starting && <Loader2 size={18} className="animate-spin" />}
      {starting ? 'Starting a guest session' : 'Try it now'}
    </button>
  )

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5 sm:px-8">
        <Logo />
        <nav className="flex items-center gap-1 sm:gap-2">
          <a href={GITHUB} className="btn-quiet hidden sm:inline-flex"><Github size={16} />Source</a>
          <Link to="/signin" className="btn-quiet">Sign in</Link>
        </nav>
      </header>

      <main>
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-20 pt-10 sm:px-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] lg:pt-16">
          <div>
            <h1 className="text-3xl font-bold tracking-[-0.035em] sm:text-5xl lg:text-[3.4rem] lg:leading-[1.05]">
              <span className="block">Photos of paper in.</span>
              <span className="block">Editable text out.</span>
            </h1>
            <p className="mt-6 max-w-prose text-lg text-muted">
              DocuScan finds the page in your photo, straightens it, reads it and highlights the words it is unsure about,
              so you know exactly what to check before exporting to Word or a searchable PDF.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              {tryButton}
              <Link to="/signup" className="btn-secondary px-5 py-3 text-base">Create an account</Link>
            </div>
            <p className="mt-3 text-sm text-muted">No sign-up needed. Guest documents are deleted after 24 hours.</p>
            {error && <p role="alert" className="mt-3 text-sm font-medium text-bad">{error}</p>}
          </div>
          <DemoFigure />
        </section>

        <section className="border-y border-rule bg-white">
          <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8">
            <h2 className="text-2xl font-bold tracking-tight">What happens to your photo</h2>
            <ol className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
              {STEPS.map(([title, text], index) => (
                <li key={title} className="border-t-2 border-ink pt-4">
                  <span className="text-sm font-semibold text-muted">Step {index + 1}</span>
                  <h3 className="mt-1 text-lg font-semibold">{title}</h3>
                  <p className="mt-2 text-muted">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="mx-auto grid max-w-6xl gap-10 px-5 py-16 sm:px-8 lg:grid-cols-[0.8fr_1.2fr]">
          <div>
            <h2 className="text-2xl font-bold tracking-tight">Measured against hand-checked text</h2>
            <p className="mt-4 max-w-prose text-muted">
              Every change to the pipeline is scored on photos whose correct text was typed out by hand. Character error
              rate is the share of characters that come out wrong, so lower is better.
            </p>
            <p className="mt-4 max-w-prose text-muted">
              Words recovered (bag-of-words F1) rose from {Math.round(benchmark.f1.before * 100)}% to {Math.round(benchmark.f1.after * 100)}%.
              Reading now takes about {benchmark.seconds.after.toFixed(1)} seconds per page on one CPU core, because hard pages get a second OCR pass.
            </p>
            <p className="mt-4 max-w-prose text-sm text-muted">
              These nine samples were also used to tune the pipeline, so treat the numbers as a development score rather than
              a held-out result. Run <code className="rounded bg-ink-faint px-1 font-mono text-[0.85em]">manage.py evaluate_ocr</code> to reproduce them.
            </p>
          </div>
          <BenchmarkTable />
        </section>

        <section className="border-t border-rule bg-ink text-white">
          <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-14 sm:px-8 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-2xl font-bold tracking-tight">Try it with your own receipt</h2>
              <p className="mt-2 text-white/75">Or use one of the built-in samples. Exports come out as text, Word or PDF.</p>
            </div>
            <button type="button" onClick={tryIt} disabled={starting} className="btn bg-marker px-5 py-3 text-base text-ink hover:bg-marker-deep">
              {starting && <Loader2 size={18} className="animate-spin" />}Try it now
            </button>
          </div>
        </section>
      </main>

      <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-5 py-8 text-sm text-muted sm:px-8">
        <p>Built by Devasurya M with Django, OpenCV, Tesseract and React.</p>
        <a href={GITHUB} className="inline-flex items-center gap-1.5 hover:text-ink"><Github size={15} />View the source</a>
      </footer>
    </div>
  )
}
