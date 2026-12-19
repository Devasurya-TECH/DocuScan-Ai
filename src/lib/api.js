import axios from 'axios'

// On Vercel set VITE_API_URL to the backend origin, e.g. https://docuscan-api.onrender.com
// Locally (and in the single-container Docker build) the API is same-origin at /api.
const origin = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '').replace(/\/api$/, '')
export const API_BASE = `${origin}/api`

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

api.interceptors.request.use((config) => {
  if (tokens.access && !config.headers.Authorization) config.headers.Authorization = `Bearer ${tokens.access}`
  return config
})

let refreshing = null
api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config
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
  if (!error?.response) return 'The server could not be reached. If it was asleep, wait a few seconds and try again.'
  const data = error.response.data
  if (error.response.status === 429) return 'Too many requests. Wait a minute and try again.'
  if (typeof data === 'string' || !data) return fallback
  if (data.detail) return data.detail
  const first = Object.values(data).flat().find((value) => typeof value === 'string')
  return first || fallback
}

export default api
