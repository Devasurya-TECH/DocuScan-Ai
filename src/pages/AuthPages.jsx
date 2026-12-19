import { Loader2 } from 'lucide-react'
import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import Logo from '../components/Logo'
import { errorMessage } from '../lib/api'
import { useAuth } from '../lib/auth'

function AuthLayout({ title, intro, children, footer }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center px-5 sm:px-8"><Logo /></header>
      <main className="flex flex-1 items-start justify-center px-5 pb-16 pt-8 sm:pt-16">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
          {intro && <p className="mt-2 text-muted">{intro}</p>}
          <div className="mt-8">{children}</div>
          <div className="mt-8 border-t border-rule pt-6 text-sm text-muted">{footer}</div>
        </div>
      </main>
    </div>
  )
}

function Field({ label, hint, ...props }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input className="field mt-1.5" {...props} />
      {hint && <span className="mt-1 block text-xs text-muted">{hint}</span>}
    </label>
  )
}

export function SignIn() {
  const { user, ready, signIn } = useAuth()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [form, setForm] = useState({ username: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const next = params.get('next') || '/documents'

  if (ready && user && !user.is_guest) return <Navigate to={next} replace />

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await signIn(form.username.trim(), form.password)
      navigate(next, { replace: true })
    } catch (err) {
      setError(err.response?.status === 401 ? 'That username and password do not match.' : errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <AuthLayout title="Sign in" footer={<>No account yet? <Link to="/signup" className="font-semibold text-ink underline underline-offset-2">Create one</Link> or <Link to="/" className="font-semibold text-ink underline underline-offset-2">try it as a guest</Link>.</>}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Username" autoComplete="username" required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <Field label="Password" type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
        <button type="submit" className="btn-primary w-full py-3" disabled={busy}>
          {busy && <Loader2 size={16} className="animate-spin" />}Sign in
        </button>
      </form>
    </AuthLayout>
  )
}

export function SignUp() {
  const { user, ready, isGuest, register } = useAuth()
  const navigate = useNavigate()
  const [form, setForm] = useState({ username: '', email: '', password: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  if (ready && user && !isGuest) return <Navigate to="/documents" replace />

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      await register({ ...form, username: form.username.trim() })
      navigate('/documents', { replace: true })
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return (
    <AuthLayout
      title={isGuest ? 'Keep your documents' : 'Create an account'}
      intro={isGuest ? 'Your guest documents move into this account, so nothing is lost.' : 'Accounts keep your documents until you delete them.'}
      footer={<>Already have an account? <Link to="/signin" className="font-semibold text-ink underline underline-offset-2">Sign in</Link>.</>}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Username" autoComplete="username" required minLength={3} value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} />
        <Field label="Email (optional)" type="email" autoComplete="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        <Field label="Password" type="password" autoComplete="new-password" required minLength={8} hint="At least 8 characters, not only numbers."
          value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
        {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
        <button type="submit" className="btn-primary w-full py-3" disabled={busy}>
          {busy && <Loader2 size={16} className="animate-spin" />}{isGuest ? 'Save my account' : 'Create account'}
        </button>
      </form>
    </AuthLayout>
  )
}
