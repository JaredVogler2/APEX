import { useId } from 'react'
import type { BalanceTone, BodyRegionId } from '../../domain/body/muscleBalance'
import type { AreaGroupId } from '../../domain/resilience/groups'
import { AnatomyAtlas } from './AnatomyAtlas'
import { art, FOCUS_POINTS, focusPoint, type Figure, type View, type ViewArt } from './anatomy'

/**
 * Anatomical body heat map, front and back, male or female.
 *  - balance: muscles filled green / yellow / red (red is also hatched, never colour alone);
 *    a dashed outline marks a sticking-point weak-spot hypothesis.
 *  - heat: muscles shaded on a blue heat ramp by how much training they get.
 *  - focus: glowing hot spots at tendon areas, with dashed rings for symptom flags.
 * Decorative for assistive tech: the list beside it is the source of truth.
 */
export type BodyHeatMode = 'focus' | 'balance' | 'heat'

const TONE_FILL: Record<BalanceTone, string> = {
  green: '#54c675',
  yellow: '#ffc427',
  red: '#fb5850',
  none: 'transparent',
}
const HEAT = ['var(--hm-0)', 'var(--hm-1)', 'var(--hm-2)', 'var(--hm-3)', 'var(--hm-4)']
const MIRROR = 'translate(200 0) scale(-1 1)'
const ANGLES = Array.from({ length: 12 }, (_, i) => i * 15)
const angleKey = (angle = 90) => (((Math.round(angle / 15) * 15) % 180) + 180) % 180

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
  thumbnail?: { region: BodyRegionId; tone: BalanceTone }
  className?: string
}

export function BodyHeatMap(p: BodyHeatMapProps) {
  const uid = useId().replace(/:/g, '')
  const A = art(p.figure)
  const id = (k: string) => `${uid}-${k}`
  const regionFill = (
    region: BodyRegionId,
  ): { fill: string; tone: BalanceTone | 'heat' | 'plain' } => {
    const tone = p.thumbnail?.tone ?? p.balance?.[region]?.tone ?? 'none'
    if (p.mode === 'balance') return { fill: TONE_FILL[tone], tone }

    const value = p.heat?.[region] ?? 0
    if (value <= 0) return { fill: 'transparent', tone: 'plain' }
    const color = HEAT[Math.min(4, Math.floor(value * 5))]
    return { fill: `color-mix(in srgb, ${color} 80%, white)`, tone: 'heat' }
  }

  if (p.mode !== 'focus') {
    return (
      <AnatomyAtlas
        figure={p.figure}
        colorFor={regionFill}
        selected={p.selected}
        onSelect={p.thumbnail ? undefined : p.onSelect}
        weakSpot={
          p.mode === 'balance' && !p.thumbnail
            ? (region) => !!p.balance?.[region]?.weakSpot
            : undefined
        }
        thumbnail={p.thumbnail}
        className={p.className}
      />
    )
  }

  const draw = (v: View, a: ViewArt) => {
    const both = (
      key: string,
      d: string,
      mirror: boolean | undefined,
      props: Record<string, unknown>,
    ) => {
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
        <ellipse
          cx="100"
          cy="437"
          rx="46"
          ry="5"
          fill="var(--body-outline)"
          opacity="0.18"
          filter={`url(#${id('blur')})`}
        />
        {/* Silhouette: outline behind, shaded fill on top (a clean union outline). */}
        <g fill="none" stroke="var(--body-outline)" strokeWidth="2.1" strokeLinejoin="round">
          {a.body.flatMap((b, i) => both(`o${i}`, b.d, b.mirror, {}))}
        </g>
        <g fill="var(--body-base)">
          {a.body.flatMap((b, i) => [
            ...both(`f${i}`, b.d, b.mirror, {}),
            ...both(`fs${i}`, b.d, b.mirror, {
              fill: `url(#${id('bodyShade')})`,
              pointerEvents: 'none',
            }),
          ])}
        </g>
        {/* Neutral muscles: anatomy only. */}
        <g>
          {a.neutral.flatMap((m, i) => [
            ...both(`n${i}`, m.d, m.mirror, {
              fill: 'var(--body-base)',
              stroke: 'var(--body-line)',
              strokeWidth: 0.6,
            }),
            ...both(`ns${i}`, m.d, m.mirror, {
              fill: `url(#${id(`stri-${angleKey(m.fiber)}`)})`,
              pointerEvents: 'none',
            }),
          ])}
        </g>
        {/* Mapped muscles */}
        <g strokeLinejoin="round">
          {a.regions.flatMap((r, i) => [
            ...both(`r${i}`, r.d, r.mirror, {
              fill: 'var(--body-base)',
              stroke: 'var(--body-line)',
              strokeWidth: 0.6,
            }),
            ...both(`rs${i}`, r.d, r.mirror, {
              fill: `url(#${id(`stri-${angleKey(r.fiber)}`)})`,
              pointerEvents: 'none',
            }),
            ...both(`rh${i}`, r.d, r.mirror, {
              fill: `url(#${id('sheen')})`,
              pointerEvents: 'none',
            }),
          ])}
        </g>
        <g fill="none" stroke="var(--body-line)" strokeWidth="0.8" strokeLinecap="round">
          {a.details.flatMap((d, i) => both(`d${i}`, d.d, d.mirror, {}))}
        </g>
        {a.hair ? (
          <path d={a.hair} fill="var(--body-hair)" stroke="var(--body-outline)" strokeWidth="1" />
        ) : null}
        <g clipPath={`url(#${id(`clip-${v}`)})`}>
          {FOCUS_POINTS[v].flatMap((pt, i) => {
            const f = p.focus?.[pt.area]
            if (!f || f.intensity <= 0) return []
            const [x, y] = focusPoint(p.figure, pt.x, pt.y)
            const r = 9 + 16 * f.intensity
            const grad = f.intensity >= 0.66 ? 'hot' : f.intensity >= 0.33 ? 'warm' : 'cool'
            return (pt.central ? [x] : [x, 200 - x]).map((cx, j) => (
              <circle
                key={`f${i}-${j}`}
                className="heat-blob"
                cx={cx}
                cy={y}
                r={r}
                fill={`url(#${id(grad)})`}
              />
            ))
          })}
        </g>
        {FOCUS_POINTS[v].flatMap((pt, i) => {
          if (!p.focus?.[pt.area]?.flagged) return []
          const [x, y] = focusPoint(p.figure, pt.x, pt.y)
          return (pt.central ? [x] : [x, 200 - x]).flatMap((cx, j) => [
            <circle
              key={`fl${i}-${j}`}
              cx={cx}
              cy={y}
              r="9"
              fill="none"
              stroke="var(--heat-flag)"
              strokeWidth="1.6"
              strokeDasharray="2.6 1.8"
            />,
            <circle
              key={`fp${i}-${j}`}
              cx={cx}
              cy={y}
              r="5"
              fill="none"
              stroke="var(--heat-flag)"
              strokeWidth="1.2"
              className="apex-pulse"
            />,
          ])
        })}
      </g>
    )
  }

  return (
    <svg
      viewBox="0 0 412 448"
      className={p.className ?? 'mx-auto block h-auto w-full max-w-[460px]'}
      aria-hidden
      data-testid="body-figure"
      data-figure={p.figure}
    >
      <defs>
        <linearGradient id={id('bodyShade')} x1="0%" y1="24%" x2="100%" y2="66%">
          <stop offset="0" stopColor="#0f172a" stopOpacity="0.43" />
          <stop offset="0.22" stopColor="#fff" stopOpacity="0.1" />
          <stop offset="0.42" stopColor="#fff" stopOpacity="0.43" />
          <stop offset="0.64" stopColor="#fff" stopOpacity="0.1" />
          <stop offset="1" stopColor="#0f172a" stopOpacity="0.48" />
        </linearGradient>
        <radialGradient id={id('sheen')} cx="0.43" cy="0.39" r="0.72" fx="0.36" fy="0.25">
          <stop offset="0" stopColor="#fff" stopOpacity="0.46" />
          <stop offset="0.32" stopColor="#fff" stopOpacity="0.18" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.84" stopColor="#101824" stopOpacity="0.35" />
          <stop offset="1" stopColor="#101824" stopOpacity="0.58" />
        </radialGradient>
        {ANGLES.map((a) => (
          <pattern
            key={a}
            id={id(`stri-${a}`)}
            width="1.9"
            height="1.9"
            patternUnits="userSpaceOnUse"
            patternTransform={`rotate(${a + 90})`}
          >
            <line
              x1="0"
              y1="0"
              x2="0"
              y2="1.9"
              stroke="#000"
              strokeOpacity="0.24"
              strokeWidth="0.48"
            />
          </pattern>
        ))}
        <filter id={id('blur')} x="-20%" y="-200%" width="140%" height="500%">
          <feGaussianBlur stdDeviation="2.5" />
        </filter>
        {(['cool', 'warm', 'hot'] as const).map((g) => {
          const c = g === 'hot' ? 'var(--heat-3)' : g === 'warm' ? 'var(--heat-2)' : 'var(--heat-1)'
          return (
            <radialGradient key={g} id={id(g)}>
              <stop offset="0" style={{ stopColor: c, stopOpacity: 0.95 }} />
              <stop
                offset="0.55"
                style={{ stopColor: g === 'hot' ? 'var(--heat-2)' : c, stopOpacity: 0.55 }}
              />
              <stop
                offset="1"
                style={{ stopColor: g === 'cool' ? c : 'var(--heat-1)', stopOpacity: 0 }}
              />
            </radialGradient>
          )
        })}
      </defs>
      {draw('front', A.front)}
      <g transform="translate(212 0)">{draw('back', A.back)}</g>
    </svg>
  )
}
