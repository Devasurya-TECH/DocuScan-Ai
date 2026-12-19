import { useEffect, useState } from 'react'
import api from './api'

export const getConfig = async () => (await api.get('/config/')).data
export const listDocuments = async (params) => (await api.get('/documents/', { params })).data
export const getStats = async () => (await api.get('/documents/stats/')).data
export const getDocument = async (id) => (await api.get(`/documents/${id}/`)).data
export const getStatus = async (id) => (await api.get(`/documents/${id}/status/`)).data
export const deleteDocument = (id) => api.delete(`/documents/${id}/`)
export const renameDocument = async (id, title) => (await api.patch(`/documents/${id}/`, { title })).data
export const saveText = async (id, text) => (await api.put(`/documents/${id}/text/`, { text })).data
export const saveFields = async (id, fields) => (await api.patch(`/documents/${id}/fields/`, { fields })).data
export const autocorrect = async (id, text) => (await api.post(`/documents/${id}/autocorrect/`, { text })).data
export const reprocess = async (id, languages) => (await api.post(`/documents/${id}/reprocess/`, languages ? { languages } : {})).data

export async function uploadDocument(file, languages, onProgress) {
  const form = new FormData()
  form.append('file', file)
  form.append('languages', languages)
  const { data } = await api.post('/documents/upload/', form, {
    timeout: 5 * 60 * 1000, // slow mobile connections
    onUploadProgress: (event) => event.total && onProgress?.(Math.round((event.loaded / event.total) * 100)),
  })
  return data
}

/** Download an export; the browser saves it with the server's filename. */
export async function downloadExport(id, format, mode = 'clean') {
  const response = await api.post(`/documents/${id}/export/`, { format, mode }, { responseType: 'blob', timeout: 120000 })
  const disposition = response.headers['content-disposition'] || ''
  const filename = /filename="([^"]+)"/.exec(disposition)?.[1] || `document.${format}`
  const url = URL.createObjectURL(response.data)
  const link = Object.assign(document.createElement('a'), { href: url, download: filename })
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
}

/** Poll a document until it finishes; resolves with the final status. */
export function pollUntilDone(id, onUpdate, { interval = 1200, timeout = 10 * 60 * 1000 } = {}) {
  let stopped = false
  const started = Date.now()
  const promise = new Promise((resolve, reject) => {
    const tick = async () => {
      if (stopped) return
      try {
        const status = await getStatus(id)
        onUpdate?.(status)
        if (status.status === 'completed' || status.status === 'failed') return resolve(status)
      } catch (error) {
        if (error.response?.status === 404) return reject(error)
      }
      if (Date.now() - started > timeout) return reject(new Error('timeout'))
      setTimeout(tick, interval)
    }
    tick()
  })
  return { promise, stop: () => { stopped = true } }
}

/** Fetch an owner-only file with the auth header and expose it as an object URL. */
export function useDocumentFile(id, kind, enabled = true) {
  const [state, setState] = useState({ url: '', error: false, loading: enabled })
  useEffect(() => {
    if (!enabled) { setState({ url: '', error: false, loading: false }); return undefined }
    let url = ''
    let cancelled = false
    setState({ url: '', error: false, loading: true })
    api.get(`/documents/${id}/file/${kind}/`, { responseType: 'blob' })
      .then(({ data }) => {
        if (cancelled) return
        url = URL.createObjectURL(data)
        setState({ url, error: false, loading: false })
      })
      .catch(() => !cancelled && setState({ url: '', error: true, loading: false }))
    return () => { cancelled = true; if (url) URL.revokeObjectURL(url) }
  }, [id, kind, enabled])
  return state
}
