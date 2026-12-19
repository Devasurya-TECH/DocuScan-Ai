import { useCallback, useEffect, useState } from 'react'

const KEY = 'docuscan.theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

function apply(dark) {
  document.documentElement.classList.toggle('dark', dark)
}

/** Light/dark theme: follows the system until the user picks one. */
export function useTheme() {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'))

  useEffect(() => {
    const query = media()
    const follow = (event) => { if (!localStorage.getItem(KEY)) { apply(event.matches); setDark(event.matches) } }
    query.addEventListener('change', follow)
    return () => query.removeEventListener('change', follow)
  }, [])

  const toggle = useCallback(() => {
    setDark((current) => {
      const next = !current
      apply(next)
      localStorage.setItem(KEY, next ? 'dark' : 'light')
      return next
    })
  }, [])

  return { dark, toggle }
}
