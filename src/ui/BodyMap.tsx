import { memo } from 'react'
import type { MuscleId } from '../domain/catalog/types'
import { MUSCLE_LABEL } from '../domain/catalog/labels'

/**
 * Original, deliberately simple front/back body map (hand-built geometry, no traced artwork).
 * Regions are approximate and labelled as a visual proxy. Intensity 0..1 per muscle.
 */
type Shape =
  | { kind: 'e'; cx: number; cy: number; rx: number; ry: number; rot?: number }
  | { kind: 'p'; d: string }

const MIRROR = (s: Shape, axis: number): Shape =>
  s.kind === 'e' ? ({ ...s, cx: 2 * axis - s.cx, rot: s.rot ? -s.rot : undefined } as Shape) : s

function pair(s: Extract<Shape, { kind: 'e' }>, axis: number): Shape[] {
  return [s, MIRROR(s, axis)]
}

const FRONT_AXIS = 50
const BACK_AXIS = 150

const REGIONS: Partial<Record<MuscleId, Shape[]>> = {
  'pec-clavicular': pair({ kind: 'e', cx: 41, cy: 46, rx: 8.5, ry: 4, rot: -12 }, FRONT_AXIS),
  'pec-sternal': pair({ kind: 'e', cx: 41, cy: 54, rx: 9, ry: 6 }, FRONT_AXIS),
  'front-delt': pair({ kind: 'e', cx: 29, cy: 46, rx: 5, ry: 6.5, rot: 18 }, FRONT_AXIS),
  'side-delt': pair({ kind: 'e', cx: 25, cy: 44, rx: 3.2, ry: 5.5, rot: 20 }, FRONT_AXIS),
  biceps: pair({ kind: 'e', cx: 24, cy: 64, rx: 4.2, ry: 9, rot: 8 }, FRONT_AXIS),
  brachialis: pair({ kind: 'e', cx: 20.5, cy: 70, rx: 2.2, ry: 5, rot: 8 }, FRONT_AXIS),
  brachioradialis: pair({ kind: 'e', cx: 18.5, cy: 81, rx: 2.8, ry: 6, rot: 12 }, FRONT_AXIS),
  'forearm-flexors': pair({ kind: 'e', cx: 22, cy: 88, rx: 3.5, ry: 9, rot: 10 }, FRONT_AXIS),
  serratus: pair({ kind: 'e', cx: 35, cy: 66, rx: 3, ry: 5, rot: -10 }, FRONT_AXIS),
  abs: [{ kind: 'p', d: 'M44 62 Q50 60 56 62 L56 96 Q50 99 44 96 Z' }],
  obliques: pair({ kind: 'e', cx: 39.5, cy: 80, rx: 4, ry: 11, rot: -6 }, FRONT_AXIS),
  'hip-flexors': pair({ kind: 'e', cx: 43, cy: 104, rx: 4, ry: 5, rot: 25 }, FRONT_AXIS),
  quads: pair({ kind: 'e', cx: 40, cy: 130, rx: 7, ry: 19, rot: 4 }, FRONT_AXIS),
  adductors: pair({ kind: 'e', cx: 46.5, cy: 121, rx: 2.8, ry: 11, rot: -6 }, FRONT_AXIS),
  tibialis: pair({ kind: 'e', cx: 40, cy: 172, rx: 3, ry: 13, rot: 2 }, FRONT_AXIS),
  neck: [
    { kind: 'e', cx: 50, cy: 32, rx: 5, ry: 4 },
    { kind: 'e', cx: 150, cy: 32, rx: 5, ry: 4 },
  ],
  'upper-traps': [{ kind: 'p', d: 'M138 38 Q150 30 162 38 L158 46 Q150 42 142 46 Z' }],
  'rear-delt': pair({ kind: 'e', cx: 128, cy: 46, rx: 5, ry: 6, rot: -18 }, BACK_AXIS),
  'rotator-cuff': pair({ kind: 'e', cx: 139, cy: 52, rx: 5, ry: 4, rot: -10 }, BACK_AXIS),
  'mid-traps-rhomboids': [{ kind: 'p', d: 'M144 47 L156 47 L154 62 L146 62 Z' }],
  'lower-traps': [{ kind: 'p', d: 'M145 63 L155 63 L150 74 Z' }],
  lats: pair({ kind: 'e', cx: 137, cy: 70, rx: 6.5, ry: 12, rot: 12 }, BACK_AXIS),
  triceps: pair({ kind: 'e', cx: 124, cy: 64, rx: 4.3, ry: 9.5, rot: -8 }, BACK_AXIS),
  'forearm-extensors': pair({ kind: 'e', cx: 119, cy: 87, rx: 3.5, ry: 9.5, rot: -10 }, BACK_AXIS),
  erectors: pair({ kind: 'e', cx: 146, cy: 84, rx: 2.6, ry: 12 }, BACK_AXIS),
  'glute-med': pair({ kind: 'e', cx: 137, cy: 98, rx: 5, ry: 4, rot: -15 }, BACK_AXIS),
  'glute-max': pair({ kind: 'e', cx: 142, cy: 108, rx: 7.5, ry: 7.5 }, BACK_AXIS),
  hamstrings: pair({ kind: 'e', cx: 141, cy: 135, rx: 6.5, ry: 16 }, BACK_AXIS),
  gastrocnemius: pair({ kind: 'e', cx: 141, cy: 166, rx: 5, ry: 9 }, BACK_AXIS),
  soleus: pair({ kind: 'e', cx: 141, cy: 181, rx: 3.5, ry: 6 }, BACK_AXIS),
}

const SILHOUETTE = (x: number) => [
  `M${x + 50} 6 a10 11 0 1 1 -0.01 0 Z`,
  `M${x + 44} 27 h12 v8 h-12 Z`,
  `M${x + 28} 38 Q${x + 50} 33 ${x + 72} 38 L${x + 76} 48 L${x + 68} 100 Q${x + 50} 106 ${x + 32} 100 L${x + 24} 48 Z`,
  `M${x + 26} 42 Q${x + 18} 46 ${x + 17} 60 L${x + 14} 98 Q${x + 17} 102 ${x + 21} 99 L${x + 27} 62 Z`,
  `M${x + 74} 42 Q${x + 82} 46 ${x + 83} 60 L${x + 86} 98 Q${x + 83} 102 ${x + 79} 99 L${x + 73} 62 Z`,
  `M${x + 32} 98 Q${x + 41} 104 ${x + 49} 104 L${x + 47} 150 L${x + 46} 196 Q${x + 40} 200 ${x + 35} 196 L${x + 32} 150 Z`,
  `M${x + 68} 98 Q${x + 59} 104 ${x + 51} 104 L${x + 53} 150 L${x + 54} 196 Q${x + 60} 200 ${x + 65} 196 L${x + 68} 150 Z`,
]

export interface BodyMapProps {
  intensity: Partial<Record<MuscleId, number>>
  label: string
  height?: number
  /** Optional tone for highlighted regions. */
  tone?: 'accent' | 'info'
}

export const BodyMap = memo(function BodyMap({
  intensity,
  label,
  height = 220,
  tone = 'accent',
}: BodyMapProps) {
  const color = tone === 'accent' ? 'var(--accent)' : 'var(--info)'
  const highlighted = (Object.entries(intensity) as [MuscleId, number][])
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
  const desc = highlighted.length
    ? `${label}: ${highlighted.map(([m, v]) => `${MUSCLE_LABEL[m]} ${v >= 0.75 ? 'high' : v >= 0.4 ? 'moderate' : 'low'}`).join(', ')}`
    : `${label}: nothing highlighted`
  return (
    <svg
      viewBox="0 0 200 204"
      height={height}
      role="img"
      aria-label={desc}
      className="mx-auto block max-w-full"
    >
      <title>{desc}</title>
      {[0, 100].map((x) => (
        <g key={x} fill="var(--surface-2)" stroke="var(--line)" strokeWidth={0.8}>
          {SILHOUETTE(x).map((d, i) => (
            <path key={i} d={d} />
          ))}
        </g>
      ))}
      {(Object.keys(REGIONS) as MuscleId[]).map((m) => {
        const v = Math.max(0, Math.min(1, intensity[m] ?? 0))
        return (
          <g
            key={m}
            fill={v > 0 ? color : 'var(--surface-3)'}
            fillOpacity={v > 0 ? 0.25 + 0.75 * v : 0.55}
          >
            {REGIONS[m]!.map((s, i) =>
              s.kind === 'e' ? (
                <ellipse
                  key={i}
                  cx={s.cx}
                  cy={s.cy}
                  rx={s.rx}
                  ry={s.ry}
                  transform={s.rot ? `rotate(${s.rot} ${s.cx} ${s.cy})` : undefined}
                />
              ) : (
                <path key={i} d={s.d} />
              ),
            )}
          </g>
        )
      })}
      <text x="50" y="202" textAnchor="middle" fontSize="7" fill="var(--text-3)">
        Front
      </text>
      <text x="150" y="202" textAnchor="middle" fontSize="7" fill="var(--text-3)">
        Back
      </text>
    </svg>
  )
})
