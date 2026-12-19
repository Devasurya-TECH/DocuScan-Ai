// On Vercel set VITE_API_URL to the backend origin, e.g. https://docuscan-api.onrender.com
// Locally (and in the single-container Docker build) the API is same-origin at /api.
const origin = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '').replace(/\/api$/, '')

export const API_BASE = `${origin}/api`
