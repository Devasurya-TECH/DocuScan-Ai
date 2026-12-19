export const STAGES = [
  { key: 'upload', label: 'Uploading' },
  { key: 'page', label: 'Finding the page' },
  { key: 'ocr', label: 'Reading the text' },
  { key: 'understand', label: 'Picking out key details' },
]

/** Map a backend progress_stage to one of the four visible steps. */
export function stageIndex(stage = '') {
  if (stage.startsWith('page_') || stage === 'recognising_text') return 2
  if (stage === 'understanding_document' || stage === 'completed') return 3
  if (['reading_file', 'detecting_page', 'starting'].includes(stage)) return 1
  return 0
}

export function stageDetail(stage = '') {
  const page = /^page_(\d+)_of_(\d+)$/.exec(stage)
  if (page) return `Page ${page[1]} of ${page[2]}`
  return { queued: 'Waiting for a free worker', starting: 'Starting', reading_file: 'Opening the file', detecting_page: 'Looking for the page edges', recognising_text: 'Running OCR', understanding_document: 'Looking for totals, dates and names' }[stage] || ''
}

export const TYPE_LABELS = {
  receipt: 'Receipt', invoice: 'Invoice', letter: 'Letter', form: 'Form', general_document: 'Document',
}

export const FIELD_LABELS = {
  vendor: 'Merchant', date: 'Date', invoice_number: 'Invoice no.', receipt_number: 'Receipt no.',
  subtotal: 'Subtotal', tax: 'Tax', discount: 'Discount', total: 'Total', currency: 'Currency',
}

export const percent = (value) => (value == null ? '—' : `${Math.round(value * 100)}%`)

export function formatDate(value) {
  if (!value) return ''
  return new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(value))
}

export function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
