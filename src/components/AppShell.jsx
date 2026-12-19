import { LogOut, Plus } from 'lucide-react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import Logo from './Logo'

export default function AppShell() {
  const { user, isGuest, signOut } = useAuth()
  const navigate = useNavigate()
  const leave = () => { signOut(); navigate('/') }
  const tab = ({ isActive }) => `rounded-md px-3 py-1.5 text-sm font-medium ${isActive ? 'bg-ink-faint text-ink' : 'text-muted hover:text-ink'}`

  return (
    <div className="min-h-screen">
      {isGuest && (
        <div className="border-b border-marker-deep/40 bg-marker-wash">
          <p className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm sm:px-6">
            <span>You are using a guest session. Documents are deleted after 24 hours.</span>
            <Link to="/signup" className="font-semibold underline decoration-2 underline-offset-2">Create an account to keep them</Link>
          </p>
        </div>
      )}
      <header className="sticky top-0 z-30 border-b border-rule bg-paper/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <Logo to="/documents" />
          <nav className="ml-2 flex items-center gap-1" aria-label="Main">
            <NavLink to="/documents" end className={tab}>Documents</NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <Link to="/scan" className="btn-primary px-3 py-2 sm:px-4" aria-label="New scan"><Plus size={16} /><span className="hidden sm:inline">New scan</span></Link>
            <span className="hidden text-sm text-muted md:inline">{isGuest ? 'Guest' : user?.username}</span>
            <button type="button" onClick={leave} className="btn-quiet py-2" aria-label="Sign out" title="Sign out">
              <LogOut size={16} />
            </button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  )
}
