import { Loader2 } from 'lucide-react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { useServerStatus } from '../lib/server'

export function FullPageSpinner() {
  const { status } = useServerStatus()
  return (
    <div className="grid min-h-screen place-items-center px-6 text-center">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="animate-spin text-muted" aria-hidden="true" />
        <p className="text-sm text-muted">{status === 'waking' ? 'Waiting for the server to start' : 'Loading'}</p>
      </div>
    </div>
  )
}

export default function RequireAuth({ children }) {
  const { user, ready } = useAuth()
  const location = useLocation()
  if (!ready) return <FullPageSpinner />
  if (!user) return <Navigate to={`/signin?next=${encodeURIComponent(location.pathname)}`} replace />
  return children
}
