import { useId } from 'react'
import type { BalanceTone, BodyRegionId } from '../../domain/body/muscleBalance'
import type { AreaGroupId } from '../../domain/resilience/groups'
import { art, FOCUS_POINTS, focusPoint, type Figure, type View, type ViewArt } from './anatomy'

/**
 * Anatomical body heat map (original APEX artwork), front and back, male or female.
 *  - balance: muscles filled green / yellow / red (red is also hatched, never colour alone);
 *    a dashed outline marks a sticking-point weak-spot hypothesis.
 *  - heat: muscles shaded on a blue heat ramp by how much training they get.
 *  - focus: glowing hot spots at tendon areas, with dashed rings for symptom flags.
 * Depth comes from a shaded body, a sheen over each muscle and fibre striations that follow
 * each muscle's direction. The figure sits on a contrasting panel with a strong outline.
 * Decorative for assistive tech: the list beside it is the source of truth.
 */
export type BodyHeatMode = 'focus' | 'balance' | 'heat'

const TONE_FILL: Record<BalanceTone, string> = {
  green: 'var(--heat-green)',
  yellow: 'var(--heat-yellow)',
  red: 'var(--heat-red)',
  none: 'var(--body-base)',
}
const HEAT = ['var(--hm-0)', 'var(--hm-1)', 'var(--hm-2)', 'var(--hm-3)', 'var(--hm-4)']
const MIRROR = 'translate(200 0) scale(-1 1)'
const ANGLES = Array.from({ length: 12 }, (_, i) => i * 15)
const angleKey = (a: number | undefined) => ANGLES.reduce((best, x) => (Math.abs(((((a ?? 90) - x) % 180) + 180) % 180) < Math.abs(((((a ?? 90) - best) % 180) + 180) % 180) ? x : best), 90)

export interface BodyHeatMapProps {
  figure: Figure
  mode: BodyHeatMode
  balance?: Partial<Record<BodyRegionId, { tone: BalanceTone; weakSpot: boolean }>>
  /** Heat mode: 0–1 per region (share of the most-trained region). */
  heat?: Partial<Record<BodyRegionId, number>>
  focus?: Partial<Record<AreaGroupId, { intensity: number; flagged: boolean }>>
  selected?: BodyRegionId | null
  onSelect?: (id: BodyRegionId) => void
  /** Thumbnail: one view, cropped, with only this region coloured. */
  thumbnail?: { view: View; region: BodyRegionId; box: { x: number; y: number; w: number; h: number }; tone: BalanceTone }
  className?: string
}

export function BodyHeatMap(p: BodyHeatMapProps) {
  const uid = useId().replace(/:/g, '')
  const A = art(p.figure)
  const id = (k: string) => `${uid}-${k}`
  const views: { view: View; x: number }[] = p.thumbnail ? [{ view: p.thumbnail.view, x: 0 }] : [{ view: 'front', x: 0 }, { view: 'back', x: 212 }]
  const vb = p.thumbnail
    ? (() => {
        const b = p.thumbnail.box
        const pad = Math.max(b.w, b.h) * 0.35 + 6
        const size = Math.max(b.w, b.h) + pad * 2
        return `${b.x + b.w / 2 - size / 2} ${b.y + b.h / 2 - size / 2} ${size} ${size}`
      })()
    : '0 0 412 448'

  const regionFill = (rid: BodyRegionId): { fill: string; tone: BalanceTone | 'heat' | 'plain' } => {
    if (p.thumbnail) return rid === p.thumbnail.region ? { fill: TONE_FILL[p.thumbnail.tone], tone: p.thumbnail.tone } : { fill: 'var(--body-base)', tone: 'plain' }
    if (p.mode === 'balance') {
      const t = p.balance?.[rid]?.tone ?? 'none'
      return { fill: TONE_FILL[t], tone: t }
    }
    if (p.mode === 'heat') {
      const v = p.heat?.[rid]
      return v === undefined || v <= 0 ? { fill: 'var(--body-base)', tone: 'plain' } : { fill: HEAT[Math.min(4, Math.floor(v * 4.999))]!, tone: 'heat' }
    }
    return { fill: 'var(--body-base)', tone: 'plain' }
  }

  const draw = (v: View, a: ViewArt) => {
    const both = (key: string, d: string, mirror: boolean | undefined, props: Record<string, unknown>) => {
      const out = [<path key={key} d={d} {...props} />]
      if (mirror) out.push(<path key={`${key}-m`} d={d} transform={MIRROR} {...props} />)
      return out
    }
    return (
      <g>
        <defs>
          <clipPath id={id(`clip-${v}`)}>
            {a.body.flatMap((b, i) => both(`c${i}`, b.d, b.mirror, {}))}
          </clipPath>
        </defs>
        {/* Floor shadow */}
        {!p.thumbnail ? <ellipse cx="100" cy="437" rx="46" ry="5" fill="var(--body-outline)" opacity="0.18" filter={`url(#${id('blur')})`} /> : null}
        {/* Silhouette: outline behind, shaded fill on top (a clean union outline). */}
        <g fill="none" stroke="var(--body-outline)" strokeWidth="3" strokeLinejoin="round">
          {a.body.flatMap((b, i) => both(`o${i}`, b.d, b.mirror, {}))}
        </g>
        <g fill="var(--body-base)">{a.body.flatMap((b, i) => both(`f${i}`, b.d, b.mirror, {}))}</g>
        <rect x="0" y="0" width="200" height="440" fill={`url(#${id('bodyShade')})`} clipPath={`url(#${id(`clip-${v}`)})`} pointerEvents="none" />
        {/* Neutral muscles: anatomy only. */}
        <g>
          {a.neutral.flatMap((m, i) => [
            ...both(`n${i}`, m.d, m.mirror, { fill: 'var(--body-base)', stroke: 'var(--body-line)', strokeWidth: 0.6 }),
            ...both(`ns${i}`, m.d, m.mirror, { fill: `url(#${id(`stri-${angleKey(m.fiber)}`)})`, pointerEvents: 'none' }),
          ])}
        </g>
        {/* Mapped muscles */}
        <g strokeLinejoin="round">
          {a.regions.flatMap((r, i) => {
            const f = regionFill(r.id)
            const isSel = !p.thumbnail && p.selected === r.id
            const clickable = !!p.onSelect && !p.thumbnail && p.mode !== 'focus'
            const out = [
              ...both(`r${i}`, r.d, r.mirror, {
                fill: f.fill,
                stroke: isSel ? 'var(--text)' : 'var(--body-line)',
                strokeWidth: isSel ? 1.8 : 0.7,
                style: clickable ? { cursor: 'pointer' } : undefined,
                onClick: clickable ? () => p.onSelect!(r.id) : undefined,
                'data-region': r.id,
                'data-tone': f.tone,
              }),
              ...both(`rs${i}`, r.d, r.mirror, { fill: `url(#${id(`stri-${angleKey(r.fiber)}`)})`, pointerEvents: 'none' }),
              ...both(`rh${i}`, r.d, r.mirror, { fill: `url(#${id('sheen')})`, pointerEvents: 'none' }),
            ]
            if (f.tone === 'red') out.push(...both(`rx${i}`, r.d, r.mirror, { fill: `url(#${id('hatch')})`, pointerEvents: 'none' }))
            if (!p.thumbnail && p.mode === 'balance' && p.balance?.[r.id]?.weakSpot) out.push(...both(`rw${i}`, r.d, r.mirror, { fill: 'none', stroke: 'var(--text)', strokeWidth: 1.1, strokeDasharray: '2 1.4', pointerEvents: 'none' }))
            return out
          })}
        </g>
        <g fill="none" stroke="var(--body-line)" strokeWidth="0.8" strokeLinecap="round">
          {a.details.flatMap((d, i) => both(`d${i}`, d.d, d.mirror, {}))}
        </g>
        {a.hair ? <path d={a.hair} fill="var(--body-hair)" stroke="var(--body-outline)" strokeWidth="1" /> : null}
        {p.mode === 'focus' && !p.thumbnail ? (
          <g clipPath={`url(#${id(`clip-${v}`)})`}>
            {FOCUS_POINTS[v].flatMap((pt, i) => {
              const f = p.focus?.[pt.area]
              if (!f || f.intensity <= 0) return []
              const [x, y] = focusPoint(p.figure, pt.x, pt.y)
              const r = 9 + 16 * f.intensity
              const grad = f.intensity >= 0.66 ? 'hot' : f.intensity >= 0.33 ? 'warm' : 'cool'
              return (pt.central ? [x] : [x, 200 - x]).map((cx, j) => <circle key={`f${i}-${j}`} className="heat-blob" cx={cx} cy={y} r={r} fill={`url(#${id(grad)})`} />)
            })}
          </g>
        ) : null}
        {p.mode === 'focus' && !p.thumbnail
          ? FOCUS_POINTS[v].flatMap((pt, i) => {
              if (!p.focus?.[pt.area]?.flagged) return []
              const [x, y] = focusPoint(p.figure, pt.x, pt.y)
              return (pt.central ? [x] : [x, 200 - x]).flatMap((cx, j) => [
                <circle key={`fl${i}-${j}`} cx={cx} cy={y} r="9" fill="none" stroke="var(--heat-flag)" strokeWidth="1.6" strokeDasharray="2.6 1.8" />,
                <circle key={`fp${i}-${j}`} cx={cx} cy={y} r="5" fill="none" stroke="var(--heat-flag)" strokeWidth="1.2" className="apex-pulse" />,
              ])
            })
          : null}
      </g>
    )
  }

  return (
    <svg viewBox={vb} className={p.className ?? 'mx-auto block h-auto w-full max-w-[460px]'} aria-hidden data-testid={p.thumbnail ? 'body-thumb' : 'body-figure'} data-figure={p.figure}>
      <defs>
        <linearGradient id={id('bodyShade')} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#000" stopOpacity="0.16" />
          <stop offset="0.3" stopColor="#fff" stopOpacity="0.1" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.14" />
          <stop offset="0.7" stopColor="#fff" stopOpacity="0.1" />
          <stop offset="1" stopColor="#000" stopOpacity="0.16" />
        </linearGradient>
        <radialGradient id={id('sheen')} cx="0.38" cy="0.3" r="0.8">
          <stop offset="0" stopColor="#fff" stopOpacity="0.42" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.08" />
          <stop offset="1" stopColor="#000" stopOpacity="0.28" />
        </radialGradient>
        {ANGLES.map((a) => (
          <pattern key={a} id={id(`stri-${a}`)} width="1.9" height="1.9" patternUnits="userSpaceOnUse" patternTransform={`rotate(${a + 90})`}>
            <line x1="0" y1="0" x2="0" y2="1.9" stroke="#000" strokeOpacity="0.16" strokeWidth="0.55" />
          </pattern>
        ))}
        <pattern id={id('hatch')} width="3.2" height="3.2" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <line x1="0" y1="0" x2="0" y2="3.2" stroke="#fff" strokeOpacity="0.6" strokeWidth="1" />
        </pattern>
        <filter id={id('blur')} x="-20%" y="-200%" width="140%" height="500%">
          <feGaussianBlur stdDeviation="2.5" />
        </filter>
        {(['cool', 'warm', 'hot'] as const).map((g) => {
          const c = g === 'hot' ? 'var(--heat-3)' : g === 'warm' ? 'var(--heat-2)' : 'var(--heat-1)'
          return (
            <radialGradient key={g} id={id(g)}>
              <stop offset="0" style={{ stopColor: c, stopOpacity: 0.95 }} />
              <stop offset="0.55" style={{ stopColor: g === 'hot' ? 'var(--heat-2)' : c, stopOpacity: 0.55 }} />
              <stop offset="1" style={{ stopColor: g === 'cool' ? c : 'var(--heat-1)', stopOpacity: 0 }} />
            </radialGradient>
          )
        })}
      </defs>
      {views.map((v) => (
        <g key={v.view} transform={`translate(${v.x} 0)`}>
          {draw(v.view, A[v.view])}
        </g>
      ))}
    </svg>
  )
}
