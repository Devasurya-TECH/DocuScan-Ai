import { Files, LogOut, Plus, ScanLine } from 'lucide-react'
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import Logo from './Logo'
import ThemeToggle from './ThemeToggle'

export default function AppShell() {
  const { user, isGuest, signOut } = useAuth()
  const navigate = useNavigate()
  const leave = () => { signOut(); navigate('/') }
  const topTab = ({ isActive }) => `rounded px-3 py-2 text-sm font-medium transition-colors ${isActive ? 'bg-surface-2 text-ink' : 'text-muted hover:text-ink'}`
  const bottomTab = ({ isActive }) => `flex flex-1 flex-col items-center gap-0.5 py-1.5 text-xs font-medium ${isActive ? 'text-accent' : 'text-muted'}`

  return (
    <div className="min-h-screen pb-20 md:pb-0">
      {isGuest && (
        <div className="border-b border-line bg-surface/90">
          <p className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 text-sm sm:px-6">
            <span className="text-muted">Guest session. Documents are deleted after 24 hours.</span>
            <Link to="/signup" className="font-semibold text-accent underline decoration-accent/40 underline-offset-4 hover:decoration-accent">Create an account to keep them</Link>
          </p>
        </div>
      )}
      <header className="sticky top-0 z-30 border-b border-line bg-bg/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <Logo to="/documents" />
          <nav className="ml-3 hidden items-center gap-1 md:flex" aria-label="Main">
            <NavLink to="/documents" end className={topTab}>Documents</NavLink>
            <NavLink to="/scan" className={topTab}>New scan</NavLink>
          </nav>
          <div className="ml-auto flex items-center gap-1">
            <Link to="/scan" className="btn-primary mr-1 hidden md:inline-flex"><Plus size={16} />New scan</Link>
            <span className="annotation mr-1 hidden lg:inline">{isGuest ? 'guest' : user?.username}</span>
            <ThemeToggle />
            <button type="button" onClick={leave} className="grid h-10 w-10 place-items-center rounded text-muted hover:bg-surface-2 hover:text-ink" aria-label="Sign out" title="Sign out">
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>

      {/* Phones: thumb-reachable tab bar */}
      <nav aria-label="Main" className="pb-safe fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-bg/95 backdrop-blur-md md:hidden">
        <NavLink to="/documents" end className={bottomTab}><Files size={20} />Documents</NavLink>
        <NavLink to="/scan" className={bottomTab}><ScanLine size={20} />New scan</NavLink>
      </nav>
    </div>
  )
}
