import { Loader2 } from 'lucide-react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'

export function FullPageSpinner() {
  return <div className="grid min-h-screen place-items-center"><Loader2 className="animate-spin text-muted" aria-label="Loading" /></div>
}

export default function RequireAuth({ children }) {
  const { user, ready } = useAuth()
  const location = useLocation()
  if (!ready) return <FullPageSpinner />
  if (!user) return <Navigate to={`/signin?next=${encodeURIComponent(location.pathname)}`} replace />
  return children
}
