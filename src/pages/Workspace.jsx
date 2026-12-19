import {
  AlertCircle, Check, ChevronDown, Copy, Download, Loader2, Minus, MoreHorizontal, Plus, RotateCcw, Search, Sparkles, Trash2, Undo2,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import LanguagePicker from '../components/LanguagePicker'
import Dimensioned from '../components/Dimensioned'
import OcrOverlay, { REVIEW_THRESHOLD } from '../components/OcrOverlay'
import ProgressSteps from '../components/ProgressSteps'
import StatusPill from '../components/StatusPill'
import { errorMessage } from '../lib/api'
import {
  autocorrect, deleteDocument, downloadExport, getConfig, getDocument, pollUntilDone, renameDocument, reprocess,
  saveFields, saveText, useDocumentFile,
} from '../lib/documents'
import { FIELD_LABELS, formatDate, percent, TYPE_LABELS } from '../lib/format'

const EXPORTS = [
  { format: 'docx', mode: 'clean', label: 'Word document', note: 'Editable .docx, receipt columns kept aligned' },
  { format: 'pdf', mode: 'searchable', label: 'Searchable PDF', note: 'Looks like the scan, text can be selected and searched' },
  { format: 'pdf', mode: 'clean', label: 'Text PDF', note: 'Your edited text, typeset on A4' },
  { format: 'txt', mode: 'clean', label: 'Plain text', note: 'UTF-8 .txt file' },
]

const STRATEGY_NOTES = {
  psm6_block: 'Read row by row, which keeps receipt items and prices together.',
  psm3_columns: 'Detected side-by-side columns and read each one top to bottom.',
  psm3_auto: 'Used automatic layout analysis.',
  pdf_text_layer: 'Used the text already embedded in the PDF, so no OCR was needed.',
  model_layout: 'Used the deep-learning engine\u2019s own layout analysis.',
}

const FLAG_NOTES = {
  totals_do_not_add_up: 'Subtotal plus tax does not match the total. One of the amounts is probably misread.',
  vendor_not_found: 'No merchant name was found near the top.',
  total_not_found: 'No total amount was found.',
}

const WARNING_NOTES = {
  blurry: 'The photo looks blurry, so some characters may be misread.',
  low_resolution: 'The image is small. A closer or higher-resolution photo reads better.',
  low_contrast: 'The text has low contrast against the paper.',
}

function useClickAway(onAway) {
  const ref = useRef(null)
  useEffect(() => {
    const handler = (event) => { if (ref.current && !ref.current.contains(event.target)) onAway() }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [onAway])
  return ref
}

function Menu({ label, icon, children, align = 'right', buttonClass = 'btn-secondary', className = '' }) {
  const [open, setOpen] = useState(false)
  const close = useCallback(() => setOpen(false), [])
  const ref = useClickAway(close)
  return (
    <div ref={ref} className={`relative ${className}`} onKeyDown={(event) => event.key === 'Escape' && close()}>
      <button type="button" className={`${buttonClass} w-full`} aria-expanded={open} aria-haspopup="menu" aria-label={label || 'More actions'} onClick={() => setOpen(!open)}>
        {icon}{label}{label && <ChevronDown size={15} />}
      </button>
      {open && (
        <>
          {/* Phones: the menu opens as a sheet above the tab bar, so it can never run off the screen. */}
          <div className="fixed inset-0 z-40 bg-ink/30 sm:hidden" aria-hidden="true" onClick={close} />
          <div role="menu" onClick={close}
            className={`fixed inset-x-3 bottom-24 z-50 rounded-sm border border-line bg-surface p-1.5 shadow-xl shadow-black/20 sm:absolute sm:inset-x-auto sm:bottom-auto sm:z-20 sm:mt-2 sm:w-72 ${align === 'right' ? 'sm:right-0' : 'sm:left-0'}`}>
            {children}
          </div>
        </>
      )}
    </div>
  )
}

function MenuItem({ onClick, title, note, danger, disabled }) {
  return (
    <button type="button" role="menuitem" onClick={onClick} disabled={disabled}
      className={`block w-full rounded-sm px-3 py-2.5 text-left hover:bg-surface-2 disabled:opacity-50 ${danger ? 'text-red' : ''}`}>
      <span className="block text-sm font-semibold">{title}</span>
      {note && <span className="block text-xs text-muted">{note}</span>}
    </button>
  )
}

function Title({ doc, onRenamed }) {
  const [editing, setEditing] = useState(false)
  const [value, setValue] = useState(doc.title)
  const commit = async () => {
    setEditing(false)
    const title = value.trim()
    if (!title || title === doc.title) { setValue(doc.title); return }
    try { onRenamed(await renameDocument(doc.id, title)) } catch { setValue(doc.title) }
  }
  if (editing) {
    return (
      <input autoFocus className="field max-w-xl py-1 text-xl font-bold sm:text-2xl" value={value} aria-label="Document title"
        onChange={(e) => setValue(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { setValue(doc.title); setEditing(false) } }} />
    )
  }
  return (
    <button type="button" onClick={() => setEditing(true)} title="Rename" className="block max-w-full truncate text-left text-xl font-bold hover:underline hover:decoration-line-strong hover:decoration-2 hover:underline-offset-4 sm:text-2xl">
      {doc.title}
    </button>
  )
}

// ---------------------------------------------------------------------------
// Left: page viewer
// ---------------------------------------------------------------------------

function Viewer({ doc, onWordClick }) {
  const hasOverlay = Boolean(doc.overlay && doc.has_preview)
  const [view, setView] = useState(doc.has_preview ? 'scan' : 'original')
  const [boxes, setBoxes] = useState(true)
  const [zoom, setZoom] = useState(1)
  const preview = useDocumentFile(doc.id, 'preview', doc.has_preview)
  const original = useDocumentFile(doc.id, 'original', view === 'original')
  const isPdf = doc.file_type === 'pdf'

  const tab = (key, label) => (
    <button type="button" onClick={() => setView(key)} aria-pressed={view === key}
      className={`rounded-md px-3 py-1.5 text-sm font-medium ${view === key ? 'bg-accent text-accent-ink' : 'text-muted hover:text-ink'}`}>{label}</button>
  )

  const file = view === 'scan' ? preview : original
  return (
    <section className="sheet flex flex-col overflow-hidden lg:sticky lg:top-20 lg:max-h-[calc(100vh-6.5rem)]" aria-label="Page image">
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2">
        <div className="flex gap-1">
          {doc.has_preview && tab('scan', isPdf ? 'Page 1' : 'Cleaned scan')}
          {tab('original', isPdf ? 'Original PDF' : 'Original photo')}
        </div>
        <div className="ml-auto flex items-center gap-1">
          {view === 'scan' && hasOverlay && (
            <label className="mr-2 flex cursor-pointer items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={boxes} onChange={(e) => setBoxes(e.target.checked)} className="h-4 w-4 accent-[rgb(var(--accent))]" />
              Show OCR boxes
            </label>
          )}
          {!(view === 'original' && isPdf) && (
            <>
              <button type="button" className="btn-quiet px-2 py-1.5" onClick={() => setZoom((z) => Math.max(1, z - 0.5))} aria-label="Zoom out" disabled={zoom <= 1}><Minus size={15} /></button>
              <span className="w-11 text-center text-xs tabular-nums text-muted">{Math.round(zoom * 100)}%</span>
              <button type="button" className="btn-quiet px-2 py-1.5" onClick={() => setZoom((z) => Math.min(3, z + 0.5))} aria-label="Zoom in" disabled={zoom >= 3}><Plus size={15} /></button>
            </>
          )}
        </div>
      </div>
      <div className="min-h-[22rem] flex-1 overflow-auto p-3 sm:p-5">
        {file.loading && <div className="grid h-80 place-items-center"><Loader2 className="animate-spin text-muted" aria-label="Loading image" /></div>}
        {file.error && <p className="grid h-80 place-items-center text-center text-sm text-muted">This file is no longer stored on the server.</p>}
        {file.url && view === 'original' && isPdf && <iframe src={file.url} title="Original PDF" className="h-[70vh] w-full rounded bg-surface" />}
        {file.url && !(view === 'original' && isPdf) && (
          <div style={{ width: `${zoom * 100}%` }} className="mx-auto">
            {view === 'scan' && hasOverlay ? (
              <Dimensioned width={doc.overlay.width} height={doc.overlay.height}>
                <OcrOverlay src={file.url} width={doc.overlay.width} height={doc.overlay.height} words={doc.overlay.words}
                  showBoxes={boxes} onWordClick={onWordClick} alt="Cleaned page with OCR word boxes" />
              </Dimensioned>
            ) : (
              <img src={file.url} alt={view === 'scan' ? 'Cleaned page' : 'Original upload'} className="w-full rounded-[2px] shadow-sm" />
            )}
          </div>
        )}
      </div>
      {view === 'scan' && hasOverlay && boxes && (
        <p className="flex items-center gap-2 border-t border-line px-4 py-2 text-xs text-muted">
          <span className="h-2.5 w-4 rounded-[2px] border-[1.5px] border-[#E0481B] bg-[#E0481B]/20" aria-hidden="true" />
          Highlighted words have under {Math.round(REVIEW_THRESHOLD * 100)}% confidence. Click any word to find it in the text.
        </p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Right: text editor and details
// ---------------------------------------------------------------------------

function TextEditor({ doc, onSaved, editorRef }) {
  const [text, setText] = useState(doc.text)
  const [savedText, setSavedText] = useState(doc.text)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState(null)
  const [undo, setUndo] = useState(null)
  const [fixing, setFixing] = useState(false)
  const [finder, setFinder] = useState(false)
  const [find, setFind] = useState('')
  const [replace, setReplace] = useState('')
  const [copied, setCopied] = useState(false)
  const dirty = text !== savedText

  useEffect(() => {
    const warn = (event) => { if (dirty) { event.preventDefault(); event.returnValue = '' } }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const save = useCallback(async (value = text) => {
    setSaving(true)
    try {
      const updated = await saveText(doc.id, value)
      setSavedText(value)
      onSaved(updated)
      setNotice({ tone: 'ok', text: 'Saved. Exports now use this text.' })
    } catch (err) {
      setNotice({ tone: 'bad', text: errorMessage(err, 'Your changes could not be saved.') })
    } finally {
      setSaving(false)
    }
  }, [doc.id, onSaved, text])

  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') { event.preventDefault(); if (dirty) save() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [dirty, save])

  const edit = (next, message) => { setUndo(text); setText(next); setNotice(message ? { tone: 'info', text: message } : null) }

  const runAutofix = async () => {
    setFixing(true)
    try {
      const result = await autocorrect(doc.id, text)
      if (!result.changes.length) setNotice({ tone: 'info', text: 'Auto-fix found nothing it was confident enough to change.' })
      else {
        const sample = result.changes.slice(0, 3).map((c) => `${c.original} to ${c.replacement}`).join(', ')
        edit(result.text, `Auto-fix made ${result.changes.length} ${result.changes.length === 1 ? 'change' : 'changes'}: ${sample}${result.changes.length > 3 ? ', and more' : ''}.`)
      }
    } catch (err) {
      setNotice({ tone: 'bad', text: errorMessage(err) })
    } finally {
      setFixing(false)
    }
  }

  const pattern = find ? new RegExp(find.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi') : null
  const matches = pattern ? (text.match(pattern) || []).length : 0

  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const words = text.trim() ? text.trim().split(/\s+/).length : 0

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-center gap-1 border-b border-line px-3 py-2">
        <button type="button" className="btn-quiet py-1.5" onClick={runAutofix} disabled={fixing || !text.trim()} title="Fix common OCR errors such as 1O.5O and split words">
          {fixing ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />}Auto-fix
        </button>
        <button type="button" className="btn-quiet py-1.5" aria-pressed={finder} onClick={() => setFinder(!finder)}><Search size={15} />Find and replace</button>
        <button type="button" className="btn-quiet py-1.5" onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy'}</button>
        {undo !== null && <button type="button" className="btn-quiet py-1.5" onClick={() => { setText(undo); setUndo(null); setNotice(null) }}><Undo2 size={15} />Undo</button>}
        <button type="button" className="btn-primary ml-auto py-1.5" onClick={() => save()} disabled={!dirty || saving}>
          {saving && <Loader2 size={15} className="animate-spin" />}{dirty ? 'Save changes' : 'Saved'}
        </button>
      </div>

      {finder && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-2/60 px-3 py-2">
          <input className="field w-auto flex-1 py-1.5 text-sm" placeholder="Find" value={find} onChange={(e) => setFind(e.target.value)} aria-label="Find" />
          <input className="field w-auto flex-1 py-1.5 text-sm" placeholder="Replace with" value={replace} onChange={(e) => setReplace(e.target.value)} aria-label="Replace with" />
          <span className="w-20 text-xs text-muted">{find ? `${matches} ${matches === 1 ? 'match' : 'matches'}` : ''}</span>
          <button type="button" className="btn-secondary py-1.5" disabled={!matches} onClick={() => edit(text.replace(pattern, () => replace), `Replaced ${matches} ${matches === 1 ? 'match' : 'matches'}.`)}>Replace all</button>
        </div>
      )}

      {notice && (
        <p role="status" className={`border-b border-line px-4 py-2 text-sm ${notice.tone === 'bad' ? 'bg-red/10 text-red' : notice.tone === 'ok' ? 'bg-ok/10 text-ok' : 'bg-accent/10'}`}>{notice.text}</p>
      )}

      <textarea ref={editorRef} value={text} onChange={(e) => setText(e.target.value)} spellCheck="false" aria-label="Extracted text"
        className="min-h-[55vh] w-full resize-y border-0 bg-surface px-4 py-4 font-mono sm:px-5 text-[0.88rem] leading-relaxed text-ink focus:outline-none focus-visible:shadow-none focus-visible:outline-none"
        placeholder="No text was found. Try reprocessing with another language, or upload a sharper photo." />

      <div className="flex flex-wrap items-center gap-3 border-t border-line px-4 py-2 text-xs text-muted">
        <span>{words} words</span>
        {dirty && <span className="font-medium text-red">Unsaved changes. Press Ctrl+S to save.</span>}
        {doc.has_corrections && !dirty && (
          <button type="button" className="ml-auto underline underline-offset-2 hover:text-ink" onClick={() => { edit(doc.extracted_text, 'Restored the original OCR text. Save to keep it.') }}>
            Restore the original OCR text
          </button>
        )}
      </div>
    </div>
  )
}

function Details({ doc, onSaved }) {
  const data = doc.document_data || {}
  const fields = data.fields || {}
  // Always offer the core fields; show the rest only when something was found.
  const names = Object.keys(fields).filter((name) => ['vendor', 'date', 'total'].includes(name) || fields[name]?.value != null)
  const [values, setValues] = useState(() => Object.fromEntries(names.map((n) => [n, fields[n]?.value == null ? '' : String(fields[n].value)])))
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const changed = names.some((n) => values[n] !== (fields[n]?.value == null ? '' : String(fields[n].value)))
  const quality = doc.quality_metrics || {}
  const warnings = quality.quality?.warnings || []

  const submit = async (event) => {
    event.preventDefault()
    setSaving(true)
    try {
      onSaved(await saveFields(doc.id, values))
      setMessage('Saved.')
    } catch (err) {
      setMessage(errorMessage(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-8 p-5">
      <section>
        <h3 className="font-semibold">{TYPE_LABELS[doc.document_type] || 'Document'}</h3>
        <p className="text-sm text-muted">Detected from the wording on the page.</p>
        {names.length > 0 && (
          <form onSubmit={submit} className="mt-4 space-y-3">
            {names.map((name) => {
              const field = fields[name]
              const check = field?.value != null && field?.needs_review && !field?.verified_by_user
              return (
                <label key={name} className="grid grid-cols-[8rem_1fr] items-center gap-3">
                  <span className="text-sm text-muted">{FIELD_LABELS[name] || name}</span>
                  <span className="relative">
                    <input className={`field py-1.5 ${check ? 'border-red/60 bg-red/10' : ''}`} value={values[name]}
                      onChange={(e) => setValues({ ...values, [name]: e.target.value })} placeholder="Not found" />
                    {field?.verified_by_user && <Check size={15} className="absolute right-3 top-1/2 -translate-y-1/2 text-ok" aria-label="Confirmed by you" />}
                  </span>
                </label>
              )
            })}
            <div className="flex items-center gap-3 pt-1">
              <button type="submit" className="btn-secondary py-1.5" disabled={!changed || saving}>{saving && <Loader2 size={15} className="animate-spin" />}Confirm values</button>
              {message && <span className="text-sm text-muted">{message}</span>}
            </div>
            <p className="text-xs text-muted">Highlighted fields come from low-confidence text. Check them against the image.</p>
          </form>
        )}
      </section>

      {((data.review_flags || []).length > 0 || warnings.length > 0) && (
        <section>
          <h3 className="font-semibold">Worth checking</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-muted">
            {(data.review_flags || []).map((flag) => <li key={flag}>{FLAG_NOTES[flag] || flag}</li>)}
            {warnings.map((warning) => <li key={warning}>{WARNING_NOTES[warning] || warning}</li>)}
          </ul>
        </section>
      )}

      <section>
        <h3 className="font-semibold">How it was read</h3>
        <dl className="mt-3 grid grid-cols-[8rem_1fr] gap-x-3 gap-y-2 text-sm">
          <dt className="text-muted">Method</dt><dd>{STRATEGY_NOTES[doc.processing_strategy] || doc.processing_strategy}</dd>
          <dt className="text-muted">Engine</dt><dd className="break-words">{doc.ocr_engine}</dd>
          <dt className="text-muted">Languages</dt><dd>{(quality.languages || []).join(', ')}</dd>
          <dt className="text-muted">Confidence</dt><dd>{percent(doc.average_confidence)} average, {quality.low_confidence_words ?? 0} words under 60%</dd>
          {quality.capture && <><dt className="text-muted">Page</dt><dd>{quality.capture.mode === 'perspective_corrected' ? 'Found in the photo and straightened' : 'Used the whole image'}{quality.rotation ? `, rotated ${quality.rotation}°` : ''}</dd></>}
          <dt className="text-muted">Time</dt><dd>{doc.processing_duration?.toFixed(2)} seconds</dd>
          <dt className="text-muted">Uploaded</dt><dd>{formatDate(doc.created_at)}</dd>
        </dl>
        {doc.pages.length > 1 && (
          <table className="mt-4 w-full text-left text-sm">
            <thead className="text-muted"><tr><th className="py-1 font-medium">Page</th><th className="py-1 font-medium">Read from</th><th className="py-1 font-medium">Characters</th></tr></thead>
            <tbody className="divide-y divide-line">
              {doc.pages.map((page) => (
                <tr key={page.page}>
                  <td className="py-1.5">{page.page}</td>
                  <td className="py-1.5">{{ ocr: 'OCR', text_layer: 'PDF text', skipped: 'Skipped (page limit)' }[page.source]}</td>
                  <td className="py-1.5 tabular-nums">{page.char_count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function Workspace() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [doc, setDoc] = useState(null)
  const [error, setError] = useState('')
  const [pane, setPane] = useState('text') // phones: page | text | details; desktop shows the page alongside
  const [exporting, setExporting] = useState('')
  const [config, setConfig] = useState(null)
  const [languages, setLanguages] = useState('en')
  const [editorKey, setEditorKey] = useState(0)
  const editorRef = useRef(null)
  const poller = useRef(null)

  const load = useCallback(async () => {
    try {
      const data = await getDocument(id)
      setDoc(data)
      setLanguages(data.ocr_languages || 'en')
      return data
    } catch (err) {
      setError(err.response?.status === 404 ? 'This document does not exist, or it belongs to another account.' : errorMessage(err))
      return null
    }
  }, [id])

  const watch = useCallback(async () => {
    poller.current?.stop()
    poller.current = pollUntilDone(id, (status) => setDoc((current) => current && { ...current, ...status }))
    try { await poller.current.promise } catch { /* status shown from last poll */ }
    const fresh = await load()
    if (fresh) setEditorKey((key) => key + 1)
  }, [id, load])

  useEffect(() => {
    load().then((data) => { if (data && (data.status === 'queued' || data.status === 'processing')) watch() })
    getConfig().then(setConfig).catch(() => {})
    return () => poller.current?.stop()
  }, [load, watch])

  const uncertain = useMemo(() => {
    const seen = new Set()
    return (doc?.overlay?.words || []).filter((w) => w.confidence < REVIEW_THRESHOLD && w.text.length > 1 && !seen.has(w.text) && seen.add(w.text)).slice(0, 10)
  }, [doc])

  const findInText = useCallback((word) => {
    setPane('text')
    requestAnimationFrame(() => {
      const area = editorRef.current
      if (!area) return
      const from = area.selectionEnd || 0
      let index = area.value.indexOf(word.text, from)
      if (index < 0) index = area.value.indexOf(word.text)
      if (index < 0) return
      area.focus()
      area.setSelectionRange(index, index + word.text.length)
      const before = area.value.slice(0, index).split('\n').length
      area.scrollTop = Math.max(0, (before - 4) * 22)
    })
  }, [])

  const runExport = async (option) => {
    setExporting(option.label)
    setError('')
    try { await downloadExport(doc.id, option.format, option.mode) } catch (err) {
      let message = 'The export failed.'
      try { message = JSON.parse(await err.response.data.text()).detail || message } catch { message = errorMessage(err, message) }
      setError(message)
    } finally { setExporting('') }
  }

  const runReprocess = async () => {
    setError('')
    try {
      const status = await reprocess(doc.id, languages)
      setDoc({ ...doc, ...status })
      watch()
    } catch (err) { setError(errorMessage(err)) }
  }

  const remove = async () => {
    if (!window.confirm(`Delete "${doc.title}"? The file and its text are removed permanently.`)) return
    await deleteDocument(doc.id)
    navigate('/documents')
  }

  if (!doc) {
    return error
      ? <div className="mx-auto max-w-md py-16 text-center"><p className="text-lg font-semibold">Document not found</p><p className="mt-2 text-muted">{error}</p><Link to="/documents" className="btn-secondary mt-6">Back to your documents</Link></div>
      : <div className="grid h-80 place-items-center"><Loader2 className="animate-spin text-muted" aria-label="Loading document" /></div>
  }

  const busy = doc.status === 'queued' || doc.status === 'processing'

  return (
    <div>
      <Link to="/documents" className="annotation hover:text-ink">Your documents</Link>
      <div className="mt-2 flex flex-col gap-3 lg:flex-row lg:items-stretch">
        {/* Drawing title block */}
        <div className="grid min-w-0 flex-1 grid-cols-2 overflow-hidden rounded-sm border border-line bg-line [gap:1px] sm:grid-cols-4 lg:grid-cols-[minmax(0,1fr)_repeat(4,7.5rem)]">
          <div className="col-span-2 min-w-0 bg-surface px-4 py-3 sm:col-span-4 lg:col-span-1">
            <div className="flex min-w-0 items-center gap-3"><div className="min-w-0"><Title doc={doc} onRenamed={setDoc} /></div><StatusPill status={doc.status} /></div>
            <p className="annotation mt-1 truncate">{doc.original_filename}</p>
          </div>
          {[
            ['Type', doc.status === 'completed' ? (TYPE_LABELS[doc.document_type] || 'Document') : '—'],
            ['Pages', doc.page_count],
            ['Confidence', doc.status === 'completed' ? percent(doc.average_confidence) : '—'],
            ['Read in', doc.processing_duration ? `${doc.processing_duration.toFixed(1)} s` : '—'],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0 bg-surface px-3 py-2.5 sm:px-4">
              <p className="annotation truncate">{label}</p>
              <p className="mt-0.5 truncate font-semibold">{value}</p>
            </div>
          ))}
        </div>
        <div className="flex w-full items-center gap-2 lg:w-auto lg:flex-col lg:items-stretch lg:justify-center">
          {doc.status === 'completed' && (
            <Menu label={exporting ? `Preparing ${exporting}` : 'Export'} icon={exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />} buttonClass="btn-primary min-h-[44px] lg:w-40" className="flex-1 lg:flex-none">
              {EXPORTS.map((option) => <MenuItem key={option.label} title={option.label} note={option.note} onClick={() => runExport(option)} disabled={Boolean(exporting)} />)}
            </Menu>
          )}
          <Menu icon={<MoreHorizontal size={16} />} buttonClass="btn-secondary min-h-[44px] px-3 lg:w-40" label="">
            <MenuItem title="Read again" note="Run OCR on the page again" onClick={runReprocess} disabled={busy} />
            <MenuItem title="Delete document" danger onClick={remove} />
          </Menu>
        </div>
      </div>

      {error && <p role="alert" className="mt-4 flex items-center gap-2 rounded-lg bg-red/10 px-4 py-3 text-sm text-red"><AlertCircle size={16} />{error}</p>}

      {busy && (
        <div className="sheet mt-6 max-w-lg p-6">
          <p className="mb-4 font-semibold">Reading the document</p>
          <ProgressSteps stage={doc.progress_stage} />
        </div>
      )}

      {doc.status === 'failed' && (
        <div className="sheet mt-6 max-w-2xl p-6">
          <p className="font-semibold">The text could not be read</p>
          <p className="mt-1 text-muted">{doc.failure_reason}</p>
          {config && <div className="mt-5"><LanguagePicker options={config.languages} value={languages} onChange={setLanguages} /></div>}
          <button type="button" className="btn-primary mt-5" onClick={runReprocess}><RotateCcw size={16} />Try again</button>
        </div>
      )}

      {doc.status === 'completed' && (
        <>
          <div className="mt-5 grid grid-cols-3 rounded-sm border border-line bg-surface p-1 lg:hidden" role="tablist" aria-label="Document view">
            {[['page', 'Page'], ['text', 'Text'], ['details', 'Details']].map(([key, label]) => (
              <button key={key} type="button" role="tab" aria-selected={pane === key} onClick={() => setPane(key)}
                className={`min-h-[40px] rounded-[3px] text-sm font-semibold ${pane === key ? 'bg-accent text-accent-ink' : 'text-muted'}`}>{label}</button>
            ))}
          </div>
          <div className="mt-4 grid items-start gap-6 lg:mt-6 lg:grid-cols-2">
            <div className={pane === 'page' ? 'block' : 'hidden lg:block'}><Viewer doc={doc} onWordClick={findInText} /></div>
            <section className={`sheet overflow-hidden ${pane === 'page' ? 'hidden lg:block' : ''}`} aria-label="Text and details">
              <div className="hidden items-center gap-1 border-b border-line px-3 pt-2 lg:flex">
                {[['text', 'Text'], ['details', 'Details']].map(([key, label]) => {
                  const active = (pane === 'details' ? 'details' : 'text') === key
                  return (
                    <button key={key} type="button" onClick={() => setPane(key)} aria-pressed={active}
                      className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${active ? 'border-accent text-ink' : 'border-transparent text-muted hover:text-ink'}`}>{label}</button>
                  )
                })}
              </div>
              {uncertain.length > 0 && pane !== 'details' && (
                <div className="flex flex-wrap items-center gap-2 border-b border-line bg-red/5 px-4 py-2.5 text-sm">
                  <span className="text-muted">Check these words:</span>
                  {uncertain.map((word) => (
                    <button key={word.text} type="button" onClick={() => findInText(word)} className="redline min-h-[30px] px-1.5 font-mono text-[0.82rem] text-red hover:bg-red/25">{word.text}</button>
                  ))}
                </div>
              )}
              <div hidden={pane === 'details'}><TextEditor key={editorKey} doc={doc} onSaved={setDoc} editorRef={editorRef} /></div>
              {pane === 'details' && <Details key={doc.updated_at} doc={doc} onSaved={setDoc} />}
            </section>
          </div>
        </>
      )}

      {doc.status === 'completed' && config && (
        <details className="mt-6 text-sm">
          <summary className="cursor-pointer text-muted hover:text-ink">Wrong language? Change it and read again</summary>
          <div className="mt-3 max-w-xl"><LanguagePicker options={config.languages} value={languages} onChange={setLanguages} /></div>
          <button type="button" className="btn-secondary mt-3" onClick={runReprocess}><RotateCcw size={15} />Read again</button>
        </details>
      )}
    </div>
  )
}
