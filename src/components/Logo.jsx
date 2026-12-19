import { Link } from 'react-router-dom'

export function Mark({ className = 'h-7 w-7' }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect width="32" height="32" rx="7" fill="#14213D" />
      <path d="M10 7h8l5 5v13H10z" fill="#F5F6F8" />
      <rect x="12.5" y="15" width="8" height="2.6" rx="0.6" fill="#FFE14D" />
      <rect x="12.5" y="19.5" width="6" height="1.4" rx="0.5" fill="#14213D" />
    </svg>
  )
}

export default function Logo({ to = '/' }) {
  return (
    <Link to={to} className="flex items-center gap-2.5 rounded-md font-semibold tracking-tight">
      <Mark />
      <span className="text-[1.05rem]">DocuScan</span>
    </Link>
  )
}
