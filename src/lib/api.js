import axios from 'axios'
import { API_BASE } from './config'
import { markServerOk, reportServerTrouble, whenServerReady } from './server'

export { API_BASE }

const ACCESS = 'docuscan.access'
const REFRESH = 'docuscan.refresh'

export const tokens = {
  get access() { return localStorage.getItem(ACCESS) },
  get refresh() { return localStorage.getItem(REFRESH) },
  set({ access, refresh }) {
    if (access) localStorage.setItem(ACCESS, access)
    if (refresh) localStorage.setItem(REFRESH, refresh)
  },
  clear() { localStorage.removeItem(ACCESS); localStorage.removeItem(REFRESH) },
}

const api = axios.create({ baseURL: API_BASE, timeout: 60000 })

// Hold every request until the server is awake (instant when it already is).
api.interceptors.request.use(async (config) => {
  await whenServerReady()
  if (tokens.access && !config.headers.Authorization) config.headers.Authorization = `Bearer ${tokens.access}`
  return config
})

// How a sleeping or restarting server fails: no response at all, or a gateway error.
const looksAsleep = (error) => !error.response || [502, 503, 504].includes(error.response.status)

let refreshing = null
api.interceptors.response.use(
  (response) => { markServerOk(); return response },
  async (error) => {
    const original = error.config
    if (original && looksAsleep(error) && !original._wakeRetried && error.message !== 'server-down') {
      // The server went to sleep since the last check. Wait for it, then send the request once more.
      original._wakeRetried = true
      reportServerTrouble()
      await whenServerReady()
      return api(original)
    }
    if (error.response?.status !== 401 || original._retried || !tokens.refresh || original.url?.includes('/auth/')) {
      return Promise.reject(error)
    }
    original._retried = true
    try {
      refreshing ||= axios.post(`${API_BASE}/auth/token/refresh/`, { refresh: tokens.refresh })
      const { data } = await refreshing
      tokens.set(data)
      original.headers.Authorization = `Bearer ${data.access}`
      return api(original)
    } catch (refreshError) {
      tokens.clear()
      window.dispatchEvent(new Event('docuscan:signed-out'))
      return Promise.reject(refreshError)
    } finally {
      refreshing = null
    }
  },
)

/** Turn any API error into one readable sentence. */
export function errorMessage(error, fallback = 'Something went wrong. Please try again.') {
  if (error?.message === 'server-down') return 'The server did not start. Try again in a minute.'
  if (!error?.response) return 'The server could not be reached. Check your connection and try again.'
  const data = error.response.data
  if (error.response.status === 429) return 'Too many requests. Wait a minute and try again.'
  if (typeof data === 'string' || !data) return fallback
  if (data.detail) return data.detail
  const first = Object.values(data).flat().find((value) => typeof value === 'string')
  return first || fallback
}

export default api
