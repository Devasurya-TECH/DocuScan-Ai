import { FileText, ImageIcon, Loader2, Search, Trash2 } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import StatusPill from '../components/StatusPill'
import { errorMessage } from '../lib/api'
import { deleteDocument, getStats, listDocuments } from '../lib/documents'
import { formatDate, percent, TYPE_LABELS } from '../lib/format'

function Summary({ stats }) {
  if (!stats || !stats.total) return null
  const parts = [`${stats.total} ${stats.total === 1 ? 'document' : 'documents'} and ${stats.pages_processed} ${stats.pages_processed === 1 ? 'page' : 'pages'} read so far.`]
  if (stats.average_confidence != null) parts.push(`Average OCR confidence ${percent(stats.average_confidence)}.`)
  if (stats.processing) parts.push(`${stats.processing} still being read.`)
  return <p className="mt-2 text-muted">{parts.join(' ')}</p>
}

export default function Library() {
  const [documents, setDocuments] = useState([])
  const [next, setNext] = useState(null)
  const [stats, setStats] = useState(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const page = useRef(1)

  const load = useCallback(async (reset = true) => {
    setLoading(true)
    page.current = reset ? 1 : page.current + 1
    try {
      const data = await listDocuments({ search: search || undefined, status, page: page.current })
      setDocuments((current) => (reset ? data.results : [...current, ...data.results]))
      setNext(data.next)
      setError('')
    } catch (err) {
      setError(errorMessage(err, 'Your documents could not be loaded.'))
    } finally {
      setLoading(false)
    }
  }, [search, status])

  useEffect(() => {
    const timer = setTimeout(() => load(true), search ? 300 : 0)
    return () => clearTimeout(timer)
  }, [load, search])

  useEffect(() => { getStats().then(setStats).catch(() => {}) }, [documents.length])

  // Keep in-progress rows fresh without a manual reload.
  useEffect(() => {
    if (!documents.some((doc) => doc.status === 'queued' || doc.status === 'processing')) return undefined
    const timer = setTimeout(() => load(true), 2500)
    return () => clearTimeout(timer)
  }, [documents, load])

  const remove = async (doc) => {
    if (!window.confirm(`Delete "${doc.title}"? The file and its text are removed permanently.`)) return
    try {
      await deleteDocument(doc.id)
      setDocuments((items) => items.filter((item) => item.id !== doc.id))
    } catch (err) {
      setError(errorMessage(err, 'The document could not be deleted.'))
    }
  }

  const filtering = search || status !== 'all'

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold sm:text-3xl">Your documents</h1>
          <Summary stats={stats} />
        </div>
      </div>

      <div className="mt-6 flex flex-col gap-3 sm:mt-8 sm:flex-row">
        <label className="relative flex-1">
          <span className="sr-only">Search documents</span>
          <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
          <input className="field pl-10" placeholder="Search titles and text" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
        <label className="sm:w-48">
          <span className="sr-only">Filter by status</span>
          <select className="field" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            <option value="completed">Ready</option>
            <option value="processing">Reading</option>
            <option value="failed">Failed</option>
          </select>
        </label>
      </div>

      {error && <p role="alert" className="mt-4 rounded-sm border border-red/40 bg-red/10 px-4 py-3 text-sm text-red">{error}</p>}

      <div className="sheet mt-4 overflow-hidden">
        {loading && !documents.length ? (
          <div className="grid h-48 place-items-center"><Loader2 className="animate-spin text-muted" aria-label="Loading documents" /></div>
        ) : !documents.length ? (
          <div className="px-6 py-16 text-center">
            <p className="text-lg font-semibold">{filtering ? 'Nothing matches that search' : 'No documents yet'}</p>
            <p className="mx-auto mt-1 max-w-sm text-muted">
              {filtering ? 'Try another word or clear the status filter.' : 'Scan a receipt, letter or PDF and its text will appear here.'}
            </p>
            {!filtering && <Link to="/scan" className="btn-primary mt-6">New scan</Link>}
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {documents.map((doc) => (
              <li key={doc.id} className="group relative flex items-start gap-3 px-4 py-4 transition-colors hover:bg-surface-2/60 sm:items-center sm:gap-4 sm:px-5">
                <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-sm border border-line bg-surface-2 text-accent sm:mt-0" aria-hidden="true">
                  {doc.file_type === 'pdf' ? <FileText size={18} /> : <ImageIcon size={18} />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Link to={`/documents/${doc.id}`} className="truncate font-semibold after:absolute after:inset-0 after:content-['']">{doc.title}</Link>
                    <span className="sm:hidden"><StatusPill status={doc.status} /></span>
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted sm:truncate">{doc.status === 'failed' ? 'Could not be read. Open it to try again.' : doc.text_preview || 'No text found yet.'}</p>
                  <p className="annotation mt-1.5 sm:hidden">
                    {[doc.status === 'completed' && (TYPE_LABELS[doc.document_type] || 'Document'), doc.status === 'completed' && percent(doc.average_confidence), formatDate(doc.created_at)].filter(Boolean).join('   ')}
                  </p>
                </div>
                <div className="hidden w-28 text-sm text-muted md:block">
                  {doc.status === 'completed' ? `${TYPE_LABELS[doc.document_type] || 'Document'}${doc.page_count > 1 ? `, ${doc.page_count} pp` : ''}` : ''}
                </div>
                <div className="hidden w-14 text-right font-mono text-xs tabular-nums text-muted lg:block" title="Average OCR confidence">
                  {doc.status === 'completed' ? percent(doc.average_confidence) : ''}
                </div>
                <div className="hidden w-32 text-right text-sm text-muted sm:block">{formatDate(doc.created_at)}</div>
                <div className="hidden w-20 text-right sm:block"><StatusPill status={doc.status} /></div>
                <button type="button" onClick={() => remove(doc)} aria-label={`Delete ${doc.title}`}
                  className="relative z-10 grid h-10 w-10 shrink-0 place-items-center rounded text-muted hover:bg-red/10 hover:text-red sm:opacity-60 sm:group-hover:opacity-100 sm:focus:opacity-100">
                  <Trash2 size={16} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {next && (
        <div className="mt-4 text-center">
          <button type="button" className="btn-secondary" onClick={() => load(false)} disabled={loading}>
            {loading && <Loader2 size={16} className="animate-spin" />}Show more
          </button>
        </div>
      )}
    </div>
  )
}
