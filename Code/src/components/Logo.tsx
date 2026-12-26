import { useId } from 'react'

// Vivex mark: a bold layered V inside an open shield rim, with a chevron crown.
export function Logo({ className }: { className?: string }) {
  const raw = useId()
  const id = raw.replace(/[^a-zA-Z0-9_-]/g, '')
  const blade = `vx-blade-${id}`
  const rim = `vx-rim-${id}`
  const crown = `vx-crown-${id}`
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden>
      <defs>
        <linearGradient id={blade} x1="32" y1="6" x2="32" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffb45f" />
          <stop offset="0.52" stopColor="#ff7a2b" />
          <stop offset="1" stopColor="#ff4a12" />
        </linearGradient>
        <linearGradient id={rim} x1="12" y1="22" x2="52" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ff8a3d" />
          <stop offset="1" stopColor="#ff4d16" />
        </linearGradient>
        <linearGradient id={crown} x1="32" y1="10" x2="32" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#ffc27e" />
          <stop offset="1" stopColor="#ff6a22" />
        </linearGradient>
      </defs>
      <path
        d="M12.5 24 L20.5 47.5 L32 58 L43.5 47.5 L51.5 24"
        stroke={`url(#${rim})`}
        strokeWidth="4.4"
        strokeLinejoin="miter"
      />
      <path d="M7 8 L19 11.5 L32 41 L45 11.5 L57 8 L32.4 59 Z" fill={`url(#${blade})`} />
      <path d="M23 17.6 L32 11.6 L41 17.6 L41 22.8 L32 17.2 L23 22.8 Z" fill={`url(#${crown})`} />
    </svg>
  )
}
