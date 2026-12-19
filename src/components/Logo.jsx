import { Link } from 'react-router-dom'

export function Mark({ className = 'h-8 w-8' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="0.5" y="0.5" width="31" height="31" rx="5" className="fill-surface stroke-line" />
      <path d="M10 7h8.5L23 11.5V25H10z" fill="none" className="stroke-ink" strokeWidth="1.6" />
      <path d="M13 15h7M13 18.5h4.5" className="stroke-accent" strokeWidth="1.6" />
      <rect x="12" y="20.6" width="6.5" height="2.6" fill="none" className="stroke-red" strokeWidth="1.2" />
    </svg>
  )
}

export default function Logo({ to = '/' }) {
  return (
    <Link to={to} className="flex items-center gap-2.5 rounded">
      <Mark />
      <span className="text-[1.05rem] font-bold tracking-tight [font-stretch:115%]">DocuScan</span>
    </Link>
  )
}
