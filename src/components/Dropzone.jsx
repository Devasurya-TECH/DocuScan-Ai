import { FileText, ImageIcon, Upload, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formatBytes } from '../lib/format'

const ACCEPT = '.jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf'

export function validateFile(file, maxMb = 15) {
  const name = file.name.toLowerCase()
  const knownType = ['image/jpeg', 'image/png', 'application/pdf'].includes(file.type)
  if (!knownType && !/\.(jpe?g|png|pdf)$/.test(name)) return 'Choose a JPG, PNG or PDF file.'
  if (file.size > maxMb * 1024 * 1024) return `This file is ${formatBytes(file.size)}. The limit is ${maxMb} MB.`
  return ''
}

export default function Dropzone({ file, onFile, maxMb, disabled }) {
  const input = useRef(null)
  const camera = useRef(null)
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
      <div className="sheet overflow-hidden">
        <div className="grid h-64 place-items-center bg-surface-2/60 p-5 sm:h-80">
          {preview
            ? <img src={preview} alt="Selected file preview" className="max-h-56 max-w-full rounded-[2px] object-contain shadow-sm sm:max-h-72" />
            : <FileText size={48} className="text-muted" aria-hidden="true" />}
        </div>
        <div className="flex items-center gap-3 border-t border-line px-4 py-3">
          {preview ? <ImageIcon size={18} className="shrink-0 text-muted" /> : <FileText size={18} className="shrink-0 text-muted" />}
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium">{file.name}</p>
            <p className="annotation">{formatBytes(file.size)}</p>
          </div>
          {!disabled && <button type="button" className="btn-quiet" onClick={() => onFile(null)} aria-label="Remove file"><X size={16} /></button>}
        </div>
      </div>
    )
  }

  return (
    <div
      onDragOver={(event) => { event.preventDefault(); setOver(true) }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => { event.preventDefault(); setOver(false); take(event.dataTransfer.files?.[0]) }}
      className={`grid min-h-[18rem] place-items-center rounded-sm border-2 border-dashed px-6 py-10 text-center transition-colors sm:min-h-[22rem] ${over ? 'border-accent bg-accent/10' : 'border-line-strong/60 bg-surface/80'}`}
    >
      <div>
        <Upload className="mx-auto text-accent" aria-hidden="true" />
        <p className="mt-3 text-lg font-semibold [font-stretch:110%]">Drop a photo or PDF here</p>
        <p className="mt-1 text-sm text-muted">JPG, PNG or PDF up to {maxMb} MB. PDFs can have several pages.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button type="button" className="btn-secondary" onClick={() => input.current?.click()} disabled={disabled}>Choose a file</button>
          <button type="button" className="btn-secondary sm:hidden" onClick={() => camera.current?.click()} disabled={disabled}>Take a photo</button>
        </div>
        <input ref={input} type="file" accept={ACCEPT} className="sr-only" tabIndex={-1}
          onChange={(event) => { take(event.target.files?.[0]); event.target.value = '' }} />
        <input ref={camera} type="file" accept="image/*" capture="environment" className="sr-only" tabIndex={-1}
          onChange={(event) => { take(event.target.files?.[0]); event.target.value = '' }} />
      </div>
    </div>
  )
}
