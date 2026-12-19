import { Moon, Sun } from 'lucide-react'
import { useTheme } from '../lib/theme'

export default function ThemeToggle({ className = '' }) {
  const { dark, toggle } = useTheme()
  const label = dark ? 'Switch to light theme' : 'Switch to dark theme'
  return (
    <button type="button" onClick={toggle} aria-label={label} title={label}
      className={`grid h-10 w-10 place-items-center rounded text-muted transition-colors hover:bg-surface-2 hover:text-ink ${className}`}>
      {dark ? <Sun size={18} /> : <Moon size={18} />}
    </button>
  )
}
