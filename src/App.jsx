import { Link, Navigate, Route, Routes } from 'react-router-dom'
import AppShell from './components/AppShell'
import Logo from './components/Logo'
import RequireAuth from './components/RequireAuth'
import ServerStatus from './components/ServerStatus'
import { AuthProvider } from './lib/auth'
import { SignIn, SignUp } from './pages/AuthPages'
import Landing from './pages/Landing'
import Library from './pages/Library'
import NewScan from './pages/NewScan'
import Workspace from './pages/Workspace'

function NotFound() {
  return (
    <div className="mx-auto max-w-md px-5 py-24 text-center">
      <div className="flex justify-center"><Logo /></div>
      <h1 className="mt-10 text-2xl font-bold">This page does not exist</h1>
      <p className="mt-2 text-muted">The link may be mistyped, or the document was deleted.</p>
      <Link to="/" className="btn-primary mt-6">Go to the home page</Link>
    </div>
  )
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/" element={<Landing />} />
        <Route path="/signin" element={<SignIn />} />
        <Route path="/signup" element={<SignUp />} />
        <Route element={<RequireAuth><AppShell /></RequireAuth>}>
          <Route path="/documents" element={<Library />} />
          <Route path="/documents/:id" element={<Workspace />} />
          <Route path="/scan" element={<NewScan />} />
        </Route>
        <Route path="/dashboard" element={<Navigate to="/documents" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
      <ServerStatus />
    </AuthProvider>
  )
}
