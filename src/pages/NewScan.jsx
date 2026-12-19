import { AlertCircle, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import Dropzone, { validateFile } from '../components/Dropzone'
import LanguagePicker from '../components/LanguagePicker'
import ProgressSteps from '../components/ProgressSteps'
import { errorMessage } from '../lib/api'
import { getConfig, pollUntilDone, uploadDocument } from '../lib/documents'
import { prepareImage } from '../lib/prepareImage'
import { serverIsReady, useServerStatus, whenServerReady } from '../lib/server'

const SAMPLES = [
  { file: '/samples/cafe-receipt.jpg', name: 'cafe-receipt.jpg', label: 'Café receipt in low light' },
  { file: '/samples/letter.jpg', name: 'letter.jpg', label: 'Typed letter, shot at an angle' },
]

export default function NewScan() {
  const navigate = useNavigate()
  const [config, setConfig] = useState({ languages: [{ code: 'en', label: 'English' }], max_upload_mb: 15, max_pdf_pages: 10 })
  const [file, setFile] = useState(null)
  const [languages, setLanguages] = useState('en')
  const [phase, setPhase] = useState('choose') // choose | waking | uploading | processing | failed
  const [uploadPercent, setUploadPercent] = useState(0)
  const [stage, setStage] = useState('')
  const [error, setError] = useState('')
  const [documentId, setDocumentId] = useState(null)
  const poller = useRef(null)
  const server = useServerStatus()

  useEffect(() => { getConfig().then(setConfig).catch(() => {}) }, [])
  useEffect(() => () => poller.current?.stop(), [])

  const [preparing, setPreparing] = useState(false)

  const choose = async (candidate) => {
    setError('')
    if (!candidate) { setFile(null); return }
    setPreparing(true)
    // Large phone photos are shrunk on the phone first, so they upload quickly on mobile data.
    const ready = await prepareImage(candidate)
    setPreparing(false)
    const problem = validateFile(ready, config.max_upload_mb)
    if (problem) { setError(problem); return }
    setFile(ready)
  }

  const pickSample = async (sample) => {
    const response = await fetch(sample.file)
    const blob = await response.blob()
    choose(new File([blob], sample.name, { type: 'image/jpeg' }))
  }

  const start = async () => {
    setError('')
    setUploadPercent(0)
    try {
      if (!serverIsReady()) {
        setPhase('waking')
        await whenServerReady()
      }
      setPhase('uploading')
      const document = await uploadDocument(file, languages, setUploadPercent)
      setDocumentId(document.id)
      if (document.status === 'completed') { navigate(`/documents/${document.id}`); return }
      if (document.status === 'failed') { setError(document.failure_reason); setPhase('failed'); return }
      setPhase('processing')
      setStage(document.progress_stage)
      poller.current = pollUntilDone(document.id, (status) => setStage(status.progress_stage))
      const final = await poller.current.promise
      if (final.status === 'completed') navigate(`/documents/${document.id}`)
      else { setError(final.failure_reason || 'The text could not be read.'); setPhase('failed') }
    } catch (err) {
      setError(err.message === 'timeout' ? 'This is taking longer than usual. The document keeps processing; check it in your documents list.' : errorMessage(err, 'The upload failed.'))
      setPhase('failed')
    }
  }

  const busy = phase === 'waking' || phase === 'uploading' || phase === 'processing'

  return (
    <div className="mx-auto max-w-5xl">
      <h1 className="text-2xl font-bold sm:text-3xl">New scan</h1>
      <p className="mt-2 max-w-prose text-muted">
        Upload a photo or scan of a receipt, invoice, letter or printed page. PDFs are read page by page, up to {config.max_pdf_pages} pages.
      </p>

      <div className="mt-6 grid gap-8 sm:mt-8 lg:grid-cols-[1.4fr_1fr]">
        <div>
          <Dropzone file={file} onFile={choose} maxMb={config.max_upload_mb} disabled={busy || preparing} />
          {preparing && <p className="mt-3 flex items-center gap-2 text-sm text-muted" role="status"><Loader2 size={15} className="animate-spin" />Preparing the photo</p>}
          {!file && (
            <div className="mt-4 text-sm">
              <span className="text-muted">No document handy? Try a sample:</span>
              <span className="ml-1 inline-flex flex-wrap gap-x-3">
                {SAMPLES.map((sample) => (
                  <button key={sample.file} type="button" className="min-h-[36px] font-semibold text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent" onClick={() => pickSample(sample)}>
                    {sample.label}
                  </button>
                ))}
              </span>
            </div>
          )}
        </div>

        <div className="space-y-6">
          {busy ? (
            <div className="sheet p-6">
              <p className="mb-4 font-semibold">Reading {file?.name}</p>
              <ProgressSteps stage={stage} uploading={phase === 'uploading'} uploadPercent={uploadPercent}
                waking={phase === 'waking' ? server.elapsed : null} />
              <p className="mt-5 text-sm text-muted">
                {phase === 'waking'
                  ? 'The server was asleep. Your file uploads automatically as soon as it is running.'
                  : 'Most pages take a second or two.'}
              </p>
            </div>
          ) : (
            <>
              <LanguagePicker options={config.languages} value={languages} onChange={setLanguages} />
              <div>
                <p className="label mb-2">For the best result</p>
                <ul className="list-disc space-y-1 pl-5 text-sm text-muted">
                  <li>Fit the whole page in the frame, on a darker surface.</li>
                  <li>Use even light and avoid strong shadows across the text.</li>
                  <li>Hold the phone flat above the page. Small tilts are corrected.</li>
                </ul>
              </div>
              {error && (
                <div role="alert" className="flex gap-2 rounded-sm border border-red/40 bg-red/10 px-4 py-3 text-sm text-red">
                  <AlertCircle size={16} className="mt-0.5 shrink-0" />
                  <div>
                    <p>{error}</p>
                    {documentId && <Link to={`/documents/${documentId}`} className="mt-1 inline-block font-semibold underline">Open the document</Link>}
                  </div>
                </div>
              )}
              <button type="button" className="btn-primary min-h-[50px] w-full text-base" onClick={start} disabled={!file || busy || preparing}>
                {busy && <Loader2 size={18} className="animate-spin" />}Extract text
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
