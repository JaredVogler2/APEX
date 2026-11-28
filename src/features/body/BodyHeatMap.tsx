import { useId } from 'react'
import type { AreaGroupId } from '../../domain/resilience/groups'
import type { BalanceTone, BodyRegionId } from '../../domain/body/muscleBalance'

/**
 * Original front/back body figure (APEX artwork) in two heat modes:
 *  - balance: muscle regions filled red / yellow / green (red also hatched, so it never relies
 *    on colour alone; weak-spot hypotheses get a dashed outline);
 *  - focus: blurred heat "glows" at tendon areas, sized and coloured by recent load, with dashed
 *    rings on areas that have symptom flags.
 * The figure sits on its own contrasting panel with a strong outline so it never blends into the
 * page in either theme. Decorative for assistive tech: the list beside it is the source of truth.
 */
export type BodyHeatMode = 'focus' | 'balance'

interface Shape {
  id: BodyRegionId
  d: string
  /** Draw a mirrored copy for the right side. */
  mirror?: boolean
}

const SILHOUETTE = {
  torso: 'M29 33 Q50 27 71 33 Q78 36 78 46 L73 96 Q50 105 27 96 L22 46 Q22 36 29 33 Z',
  neck: 'M45 20 Q50 23 55 20 L56 29 Q50 31 44 29 Z',
  arm: 'M23 37 Q15 40 14.5 53 L13 72 L10.5 97 Q11 103 16.5 102.5 L19.5 97 L23.5 75 L28 57 Q28 45 23 37 Z',
  leg: 'M28 96 Q38 106 49.4 105 L48.6 150 L47.4 199 Q42 204 36 200 L34 152 L30.5 124 Q28 110 28 96 Z',
}

const FRONT: Shape[] = [
  { id: 'side-delts', d: 'M23 36 Q15.5 39.5 15 50 Q18 54 21.5 51.5 Q21.5 43 24.5 36.5 Z', mirror: true },
  { id: 'front-delts', d: 'M25 35.5 Q22 42 22 51 Q26.5 54 30.5 49.5 Q31.5 41 28.5 35 Z', mirror: true },
  { id: 'chest', d: 'M30.5 38 Q40 34.5 49.4 37.5 L49.4 53.5 Q40 58 32 53 Q29 46 30.5 38 Z', mirror: true },
  { id: 'upper-traps', d: 'M44.5 28.5 Q38 32.5 30.5 34.5 Q37.5 36 45 33 Z', mirror: true },
  { id: 'biceps', d: 'M21.5 54 Q16.5 58 16 67.5 Q18 72.5 21.5 71.5 Q25.5 64 27 56 Z', mirror: true },
  { id: 'forearms', d: 'M15.5 76 Q12 86 11 96.5 Q13.5 99.5 16.5 97.5 Q20.5 88 21.5 77 Z', mirror: true },
  { id: 'abs', d: 'M41.5 57 L58.5 57 L58 91 Q50 95 42 91 Z' },
  { id: 'abs', d: 'M33.5 58 Q38 59 40.5 60 L40.5 89 Q35 87 31.5 81 Q32 70 33.5 58 Z', mirror: true },
  { id: 'quads', d: 'M31 106 Q39.5 109.5 45.5 108.5 L45 146 Q39.5 150.5 35.5 146.5 Q30.5 128 31 106 Z', mirror: true },
  { id: 'adductors', d: 'M44.5 108.5 Q48.8 108 49.4 109.5 L48.6 133 Q45.5 126 44.5 113 Z', mirror: true },
  { id: 'calves', d: 'M36.5 157 Q41.5 155 46.5 157.5 L45.5 191 Q41.5 195 37.5 191 Q35 175 36.5 157 Z', mirror: true },
]

const BACK: Shape[] = [
  { id: 'upper-traps', d: 'M50 26 L37 35.5 Q44 40 50 45 Q56 40 63 35.5 Z' },
  { id: 'rear-delts', d: 'M24.5 36 Q16 39.5 15.5 50 Q21 54 29.5 49 Q30.5 41.5 24.5 36 Z', mirror: true },
  { id: 'upper-back', d: 'M41.5 41.5 Q50 46.5 58.5 41.5 L58.5 61 Q50 65 41.5 61 Z' },
  { id: 'lats', d: 'M30.5 46 Q37.5 48 41.5 52 L43.5 72 Q40 82 35.5 84 Q30.5 66 30.5 46 Z', mirror: true },
  { id: 'triceps', d: 'M21.5 54 Q16 58 15.8 68.5 Q18.5 73 22.5 72 Q26.5 63 27 55 Z', mirror: true },
  { id: 'forearms', d: 'M15.5 76 Q12 86 11 96.5 Q13.5 99.5 16.5 97.5 Q20.5 88 21.5 77 Z', mirror: true },
  { id: 'lower-back', d: 'M43 70 Q50 72.5 57 70 L58 93 Q50 97.5 42 93 Z' },
  { id: 'glutes', d: 'M32.5 98 Q41 96 49.4 100 L49.4 116 Q41 120 33.5 115 Q30.5 106 32.5 98 Z', mirror: true },
  { id: 'hamstrings', d: 'M32.5 120 Q41 122.5 48 120 L46.5 150 Q40.5 154.5 35 149.5 Q31.5 134 32.5 120 Z', mirror: true },
  { id: 'calves', d: 'M36 156 Q41 152.5 46.5 156 Q47.5 168 45.5 181 Q41 187 36.8 181 Q34 168 36 156 Z', mirror: true },
]

/** Tendon-area hot spots per view (left side; mirrored unless central). */
const FOCUS_POINTS: Record<'front' | 'back', { area: AreaGroupId; x: number; y: number; central?: boolean }[]> = {
  front: [
    { area: 'shoulder', x: 27, y: 41 },
    { area: 'elbow', x: 18.5, y: 73 },
    { area: 'wrist', x: 12.5, y: 99 },
    { area: 'hip', x: 33, y: 101 },
    { area: 'groin', x: 46.5, y: 111 },
    { area: 'knee', x: 41, y: 151 },
  ],
  back: [
    { area: 'shoulder', x: 24, y: 41 },
    { area: 'elbow', x: 18.5, y: 73 },
    { area: 'back', x: 50, y: 86, central: true },
    { area: 'hip', x: 36, y: 103 },
    { area: 'knee', x: 41, y: 152 },
    { area: 'achilles', x: 41.5, y: 195 },
  ],
}

const TONE_FILL: Record<BalanceTone, string> = {
  green: 'var(--heat-green)',
  yellow: 'var(--heat-yellow)',
  red: 'var(--heat-red)',
  none: 'var(--body-base)',
}

const MIRROR = 'translate(100 0) scale(-1 1)'

export function BodyHeatMap({
  mode,
  balance,
  focus,
  selected,
  onSelect,
}: {
  mode: BodyHeatMode
  balance?: Partial<Record<BodyRegionId, { tone: BalanceTone; weakSpot: boolean }>>
  focus?: Partial<Record<AreaGroupId, { intensity: number; flagged: boolean }>>
  selected?: BodyRegionId | null
  onSelect?: (id: BodyRegionId) => void
}) {
  const uid = useId().replace(/:/g, '')
  const clip = (view: string) => `${uid}-clip-${view}`

  const view = (name: 'front' | 'back', shapes: Shape[]) => (
    <g>
      <defs>
        <clipPath id={clip(name)}>
          <path d={SILHOUETTE.torso} />
          <path d={SILHOUETTE.neck} />
          <circle cx="50" cy="13" r="9" />
          <path d={SILHOUETTE.arm} />
          <path d={SILHOUETTE.arm} transform={MIRROR} />
          <path d={SILHOUETTE.leg} />
          <path d={SILHOUETTE.leg} transform={MIRROR} />
        </clipPath>
      </defs>
      {/* Silhouette: solid base + strong outline for contrast on any background. */}
      <g fill="var(--body-base)" stroke="var(--body-outline)" strokeWidth="1.1" strokeLinejoin="round">
        <circle cx="50" cy="13" r="9" />
        <path d={SILHOUETTE.neck} />
        <path d={SILHOUETTE.arm} />
        <path d={SILHOUETTE.arm} transform={MIRROR} />
        <path d={SILHOUETTE.leg} />
        <path d={SILHOUETTE.leg} transform={MIRROR} />
        <path d={SILHOUETTE.torso} />
        <ellipse cx="13.5" cy="106" rx="3.4" ry="5" />
        <ellipse cx="86.5" cy="106" rx="3.4" ry="5" />
        <ellipse cx="41.5" cy="205" rx="6" ry="3" />
        <ellipse cx="58.5" cy="205" rx="6" ry="3" />
      </g>
      {/* Muscle regions. */}
      <g strokeLinejoin="round">
        {shapes.flatMap((s, i) => {
          const b = mode === 'balance' ? balance?.[s.id] : undefined
          const tone = b?.tone ?? 'none'
          const isSel = mode === 'balance' && selected === s.id
          const common = {
            d: s.d,
            fill: mode === 'balance' ? TONE_FILL[tone] : 'var(--body-base)',
            fillOpacity: mode === 'balance' && tone !== 'none' ? 0.92 : 1,
            stroke: isSel ? 'var(--text)' : 'var(--body-line)',
            strokeWidth: isSel ? 1.6 : 0.7,
            style: onSelect && mode === 'balance' ? { cursor: 'pointer' } : undefined,
            onClick: onSelect && mode === 'balance' ? () => onSelect(s.id) : undefined,
            'data-region': s.id,
            'data-tone': tone,
          }
          const out = [<path key={`${name}-${i}`} {...common} />]
          if (s.mirror) out.push(<path key={`${name}-${i}-m`} {...common} transform={MIRROR} />)
          if (mode === 'balance' && tone === 'red') {
            out.push(<path key={`${name}-${i}-h`} d={s.d} fill={`url(#${uid}-hatch)`} pointerEvents="none" />)
            if (s.mirror) out.push(<path key={`${name}-${i}-hm`} d={s.d} fill={`url(#${uid}-hatch)`} transform={MIRROR} pointerEvents="none" />)
          }
          if (mode === 'balance' && b?.weakSpot) {
            const ring = { d: s.d, fill: 'none', stroke: 'var(--text)', strokeWidth: 1.1, strokeDasharray: '2 1.4', pointerEvents: 'none' as const }
            out.push(<path key={`${name}-${i}-w`} {...ring} />)
            if (s.mirror) out.push(<path key={`${name}-${i}-wm`} {...ring} transform={MIRROR} />)
          }
          return out
        })}
      </g>
      {/* Tendon focus heat. */}
      {mode === 'focus' ? (
        <g clipPath={`url(#${clip(name)})`}>
          {FOCUS_POINTS[name].flatMap((p, i) => {
            const f = focus?.[p.area]
            if (!f || f.intensity <= 0) return []
            const r = 6 + 11 * f.intensity
            const grad = f.intensity >= 0.66 ? 'hot' : f.intensity >= 0.33 ? 'warm' : 'cool'
            const pts = p.central ? [p.x] : [p.x, 100 - p.x]
            return pts.map((x, j) => <circle key={`${name}-f-${i}-${j}`} className="heat-blob" cx={x} cy={p.y} r={r} fill={`url(#${uid}-${grad})`} />)
          })}
        </g>
      ) : null}
      {mode === 'focus'
        ? FOCUS_POINTS[name].flatMap((p, i) => {
            if (!focus?.[p.area]?.flagged) return []
            const pts = p.central ? [p.x] : [p.x, 100 - p.x]
            return pts.flatMap((x, j) => [
              <circle key={`${name}-flag-${i}-${j}`} cx={x} cy={p.y} r="6.5" fill="none" stroke="var(--heat-flag)" strokeWidth="1.4" strokeDasharray="2.2 1.6" />,
              <circle key={`${name}-pulse-${i}-${j}`} cx={x} cy={p.y} r="4" fill="none" stroke="var(--heat-flag)" strokeWidth="1" className="apex-pulse" />,
            ])
          })
        : null}
    </g>
  )

  return (
    <svg viewBox="0 0 212 222" className="mx-auto block h-auto w-full max-w-[420px]" aria-hidden>
      <defs>
        <pattern id={`${uid}-hatch`} width="3" height="3" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="3" stroke="var(--body-panel)" strokeWidth="1" strokeOpacity="0.75" />
        </pattern>
        {(['cool', 'warm', 'hot'] as const).map((g) => {
          const c = g === 'hot' ? 'var(--heat-3)' : g === 'warm' ? 'var(--heat-2)' : 'var(--heat-1)'
          return (
            <radialGradient key={g} id={`${uid}-${g}`}>
              <stop offset="0" style={{ stopColor: c, stopOpacity: 0.95 }} />
              <stop offset="0.55" style={{ stopColor: g === 'hot' ? 'var(--heat-2)' : c, stopOpacity: 0.55 }} />
              <stop offset="1" style={{ stopColor: g === 'cool' ? c : 'var(--heat-1)', stopOpacity: 0 }} />
            </radialGradient>
          )
        })}
      </defs>
      {view('front', FRONT)}
      <g transform="translate(112 0)">{view('back', BACK)}</g>
      <text x="50" y="219" textAnchor="middle" fontSize="7" fontWeight="600" fill="var(--text-2)">Front</text>
      <text x="162" y="219" textAnchor="middle" fontSize="7" fontWeight="600" fill="var(--text-2)">Back</text>
    </svg>
  )
}
