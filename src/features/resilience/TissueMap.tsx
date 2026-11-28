import { useId } from 'react'
import type { AreaSummary } from '../../domain/resilience/groups'
import { areaStatusLabel } from '../../domain/resilience/groups'

/**
 * Original body figure with joint markers colored by area status. Decorative: the labelled list
 * next to it is the accessible source of truth, so the SVG is aria-hidden.
 */
const POINTS: Record<AreaSummary['group']['id'], [number, number][]> = {
  shoulder: [[34, 44], [66, 44]],
  elbow: [[24, 70], [76, 70]],
  wrist: [[20, 94], [80, 94]],
  back: [[50, 86]],
  hip: [[40, 104], [60, 104]],
  groin: [[50, 113]],
  knee: [[41, 147], [59, 147]],
  achilles: [[41, 187], [59, 187]],
}
const TONE_COLOR = { good: 'var(--good)', info: 'var(--accent-bright)', warn: 'var(--warn)', bad: 'var(--bad)', neutral: 'var(--text-3)' }

export function TissueMap({ areas, className = 'max-w-[200px] lg:max-w-[250px]' }: { areas: AreaSummary[]; className?: string }) {
  const id = useId().replace(/:/g, '')
  return (
    <svg viewBox="0 0 100 206" className={`mx-auto block h-auto w-full ${className}`} aria-hidden>
      <defs>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--surface-3)" />
          <stop offset="1" stopColor="var(--surface-2)" />
        </linearGradient>
        <radialGradient id={`${id}-halo`} cx="50%" cy="45%" r="55%">
          <stop offset="0" stopColor="var(--accent-bright)" stopOpacity="0.16" />
          <stop offset="1" stopColor="var(--accent-bright)" stopOpacity="0" />
        </radialGradient>
      </defs>
      <ellipse cx="50" cy="96" rx="48" ry="100" fill={`url(#${id}-halo)`} />
      <g fill={`url(#${id}-body)`} stroke="var(--card-border)" strokeWidth="0.8" strokeLinejoin="round">
        <circle cx="50" cy="15" r="10" />
        <path d="M45 25 h10 v8 q-5 2 -10 0 Z" />
        <path d="M29 38 Q50 32 71 38 Q76 41 75 49 L68 100 Q50 107 32 100 L25 49 Q24 41 29 38 Z" />
        <path d="M27 41 Q19 45 18 59 L14 97 Q17 102 22 99 L28 62 Z" />
        <path d="M73 41 Q81 45 82 59 L86 97 Q83 102 78 99 L72 62 Z" />
        <path d="M33 98 Q42 105 49 105 L47 151 L46 198 Q41 202 35 198 L33 151 Z" />
        <path d="M67 98 Q58 105 51 105 L53 151 L54 198 Q59 202 65 198 L67 151 Z" />
      </g>
      {areas.map((a) => {
        const tone = areaStatusLabel(a.status).tone
        const flagged = tone === 'warn' || tone === 'bad'
        return POINTS[a.group.id].map(([x, y], i) => (
          <g key={`${a.group.id}-${i}`}>
            {flagged ? (
              <circle cx={x} cy={y} r="4" fill="none" stroke={TONE_COLOR[tone]} strokeWidth="1.2" className="apex-pulse" />
            ) : null}
            <circle cx={x} cy={y} r="6.5" fill={TONE_COLOR[tone]} opacity="0.18" />
            <circle cx={x} cy={y} r="3.2" fill={TONE_COLOR[tone]} />
            <circle cx={x - 0.9} cy={y - 0.9} r="1" fill="#fff" opacity="0.55" />
          </g>
        ))
      })}
    </svg>
  )
}
