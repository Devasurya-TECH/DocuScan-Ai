import { FileText, ImageIcon, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatBytes } from '../lib/format'

const ACCEPT = '.jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf'

export function validateFile(file, maxMb = 15) {
  const name = file.name.toLowerCase()
  if (!/\.(jpe?g|png|pdf)$/.test(name)) return 'Choose a JPG, PNG or PDF file.'
  if (file.size > maxMb * 1024 * 1024) return `This file is ${formatBytes(file.size)}. The limit is ${maxMb} MB.`
  return ''
}

export default function Dropzone({ file, onFile, maxMb, disabled }) {
  const input = useRef(null)
  const [over, setOver] = useState(false)
  const [preview, setPreview] = useState('')

  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) { setPreview(''); return undefined }
    const url = URL.createObjectURL(file)
    setPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [file])

  const take = (candidate) => candidate && onFile(candidate)

  if (file) {
    return (
      <div className="panel overflow-hidden">
        <div className="grid h-72 place-items-center bg-ink-faint/60 p-4">
          {preview
            ? <img src={preview} alt="Selected file preview" className="max-h-64 max-w-full rounded object-contain shadow-sm" />
            : <FileText size={48} className="text-muted" aria-hidden="true" />}
        </div>
        <div className="flex items-center gap-3 border-t border-rule px-4 py-3">
          {preview ? <ImageIcon size={18} className="text-muted" /> : <FileText size={18} className="text-muted" />}
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{file.name}</p>
            <p className="text-xs text-muted">{formatBytes(file.size)}</p>
          </div>
          {!disabled && (
            <button type="button" className="btn-quiet" onClick={() => onFile(null)} aria-label="Remove file"><X size={16} /></button>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      onDragOver={(event) => { event.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); setOver(false); take(event.dataTransfer.files?.[0]) }}
      className={`grid h-80 place-items-center rounded-xl border-2 border-dashed px-6 text-center transition-colors ${over ? 'border-ink bg-marker-wash' : 'border-rule bg-white'}`}
    >
      <div>
        <Upload className="mx-auto text-muted" aria-hidden="true" />
        <p className="mt-3 text-lg font-semibold">Drop a photo or PDF here</p>
        <p className="mt-1 text-sm text-muted">JPG, PNG or PDF up to {maxMb} MB. PDFs can have several pages.</p>
        <button type="button" className="btn-secondary mt-5" onClick={() => input.current?.click()} disabled={disabled}>Choose a file</button>
        <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1}
          onChange={(event) => { take(event.target.files?.[0]); event.target.value = '' }} />
      </div>
    </div>
  )
}
