import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import api, { tokens } from './api'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const signedOut = () => setUser(null)
    window.addEventListener('docuscan:signed-out', signedOut)
    if (!tokens.access) { setReady(true); return () => window.removeEventListener('docuscan:signed-out', signedOut) }
    api.get('/auth/me/')
      .then(({ data }) => setUser(data))
      .catch(() => tokens.clear())
      .finally(() => setReady(true))
    return () => window.removeEventListener('docuscan:signed-out', signedOut)
  }, [])

  const accept = useCallback((data) => { tokens.set(data); setUser(data.user); return data.user }, [])

  const value = useMemo(() => ({
    user,
    ready,
    isGuest: Boolean(user?.is_guest),
    startGuest: async () => accept((await api.post('/auth/guest/')).data),
    register: async (form) => accept((await api.post('/auth/register/', form)).data),
    signIn: async (username, password) => {
      const { data } = await api.post('/auth/token/', { username, password })
      tokens.set(data)
      const me = await api.get('/auth/me/')
      setUser(me.data)
      return me.data
    },
    signOut: () => { tokens.clear(); setUser(null) },
  }), [user, ready, accept])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
