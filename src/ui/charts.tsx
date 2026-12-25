import { useId, useMemo, useState, type ReactNode } from 'react'
import { cx } from './cx'

/**
 * Small, accessible SVG charts. Every chart has a text summary (aria-label) and an optional data
 * table; actual values are solid, estimates dashed, so the two are never visually conflated.
 */
export type ChartTone = 'accent' | 'info' | 'good' | 'muted' | 'warn'
const TONE: Record<ChartTone, string> = {
  accent: 'var(--accent-bright)',
  info: 'var(--info)',
  good: 'var(--good)',
  muted: 'var(--text-3)',
  warn: 'var(--warn)',
}

export interface ChartPoint {
  x: number
  y: number
  label?: string
}

export interface ChartSeries {
  id: string
  label: string
  points: ChartPoint[]
  style: 'line' | 'dashed' | 'dots'
  tone: ChartTone
  area?: boolean
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return []
  if (min === max) {
    min -= 1
    max += 1
  }
  const span = max - min
  const step0 = span / count
  const mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0
  const start = Math.ceil(min / step) * step
  const out: number[] = []
  for (let v = start; v <= max + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000)
  return out
}

export function LineChart({
  series,
  height = 200,
  ariaLabel,
  yFormat = (v) => String(Math.round(v)),
  xFormat = (v) => String(v),
  target,
  annotations = [],
  table,
}: {
  series: ChartSeries[]
  height?: number
  ariaLabel: string
  yFormat?: (v: number) => string
  xFormat?: (v: number) => string
  target?: { y: number; label: string }
  annotations?: { x: number; label: string }[]
  table?: { columns: string[]; rows: (string | number)[][] }
}) {
  const id = useId()
  const [showTable, setShowTable] = useState(false)
  const W = 600
  const H = height
  const pad = { l: 44, r: 12, t: 12, b: 24 }
  const all = series.flatMap((s) => s.points)
  const xs = all.map((p) => p.x)
  const ys = [...all.map((p) => p.y), ...(target ? [target.y] : [])]
  const xMin = Math.min(...xs)
  const xMax = Math.max(...xs)
  const yLo = Math.min(...ys)
  const yHi = Math.max(...ys)
  const yPad = (yHi - yLo) * 0.08 || 2
  const yMin = yLo - yPad
  const yMax = yHi + yPad
  const sx = (x: number) =>
    pad.l +
    (xMax === xMin ? (W - pad.l - pad.r) / 2 : ((x - xMin) / (xMax - xMin)) * (W - pad.l - pad.r))
  const sy = (y: number) => pad.t + (1 - (y - yMin) / (yMax - yMin || 1)) * (H - pad.t - pad.b)
  const yTicks = useMemo(() => niceTicks(yMin, yMax, 4), [yMin, yMax])
  const xTicks = useMemo(() => {
    if (!xs.length) return []
    const n = Math.min(4, new Set(xs).size)
    return Array.from({ length: n }, (_, i) => xMin + ((xMax - xMin) * i) / Math.max(1, n - 1))
  }, [xs, xMin, xMax])
  if (!all.length) return null
  return (
    <figure className="m-0">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="block h-auto w-full"
        role="img"
        aria-labelledby={`${id}-t`}
      >
        <title id={`${id}-t`}>{ariaLabel}</title>
        <defs>
          {series
            .filter((s) => s.area)
            .map((s) => (
              <linearGradient key={s.id} id={`${id}-${s.id}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor={TONE[s.tone]} stopOpacity="0.32" />
                <stop offset="1" stopColor={TONE[s.tone]} stopOpacity="0" />
              </linearGradient>
            ))}
        </defs>
        {yTicks.map((t) => (
          <g key={t}>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={sy(t)}
              y2={sy(t)}
              stroke="var(--line)"
              strokeWidth="1"
            />
            <text x={pad.l - 6} y={sy(t) + 4} textAnchor="end" fontSize="11" fill="var(--text-3)">
              {yFormat(t)}
            </text>
          </g>
        ))}
        {xTicks.map((t, i) => (
          <text
            key={i}
            x={sx(t)}
            y={H - 6}
            textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'}
            fontSize="11"
            fill="var(--text-3)"
          >
            {xFormat(t)}
          </text>
        ))}
        {target ? (
          <g>
            <line
              x1={pad.l}
              x2={W - pad.r}
              y1={sy(target.y)}
              y2={sy(target.y)}
              stroke="var(--good)"
              strokeDasharray="2 4"
              strokeWidth="1.5"
            />
            <text
              x={W - pad.r}
              y={sy(target.y) - 5}
              textAnchor="end"
              fontSize="11"
              fill="var(--good)"
            >
              {target.label}
            </text>
          </g>
        ) : null}
        {annotations.map((a, i) => (
          <g key={i}>
            <line
              x1={sx(a.x)}
              x2={sx(a.x)}
              y1={pad.t}
              y2={H - pad.b}
              stroke="var(--text-3)"
              strokeDasharray="3 3"
              strokeWidth="1"
            />
            <text x={sx(a.x) + 3} y={pad.t + 10} fontSize="10" fill="var(--text-3)">
              {a.label}
            </text>
          </g>
        ))}
        {series.map((s) => {
          const pts = [...s.points].sort((a, b) => a.x - b.x)
          const d = pts
            .map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`)
            .join(' ')
          return (
            <g key={s.id}>
              {s.area && pts.length > 1 ? (
                <path
                  d={`${d} L${sx(pts[pts.length - 1]!.x).toFixed(1)},${H - pad.b} L${sx(pts[0]!.x).toFixed(1)},${H - pad.b} Z`}
                  fill={`url(#${id}-${s.id})`}
                />
              ) : null}
              {s.style !== 'dots' && pts.length > 1 ? (
                <path
                  d={d}
                  fill="none"
                  stroke={TONE[s.tone]}
                  strokeWidth={s.style === 'dashed' ? 2 : 2.5}
                  strokeDasharray={s.style === 'dashed' ? '6 5' : undefined}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              ) : null}
              {(s.style === 'dots' || pts.length === 1 || s.style === 'line') &&
                pts.map((p, i) => (
                  <circle
                    key={i}
                    cx={sx(p.x)}
                    cy={sy(p.y)}
                    r={s.style === 'dots' ? 4.5 : 3}
                    fill={s.style === 'dots' ? TONE[s.tone] : 'var(--surface)'}
                    stroke={TONE[s.tone]}
                    strokeWidth="2"
                  />
                ))}
            </g>
          )
        })}
      </svg>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-text-2">
        {series.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1.5">
            <svg width="22" height="8" aria-hidden>
              {s.style === 'dots' ? (
                <circle cx="11" cy="4" r="3.5" fill={TONE[s.tone]} />
              ) : (
                <line
                  x1="1"
                  x2="21"
                  y1="4"
                  y2="4"
                  stroke={TONE[s.tone]}
                  strokeWidth="2.5"
                  strokeDasharray={s.style === 'dashed' ? '5 4' : undefined}
                />
              )}
            </svg>
            {s.label}
          </span>
        ))}
        {table ? (
          <button
            type="button"
            className="ml-auto font-semibold text-accent-ink underline-offset-2 hover:underline"
            aria-expanded={showTable}
            onClick={() => setShowTable(!showTable)}
          >
            {showTable ? 'Hide table' : 'Show as table'}
          </button>
        ) : null}
      </figcaption>
      {table && showTable ? (
        <DataTable caption={ariaLabel} columns={table.columns} rows={table.rows} />
      ) : null}
    </figure>
  )
}

export function DataTable({
  caption,
  columns,
  rows,
}: {
  caption: string
  columns: string[]
  rows: (string | number)[][]
}) {
  return (
    // Focusable so keyboard users can scroll the table region.
    <div
      className="mt-3 max-h-72 overflow-auto rounded-xl border border-line"
      tabIndex={0}
      role="region"
      aria-label={`${caption} (table)`}
    >
      <table className="w-full text-left text-[13px]">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 bg-surface-2">
          <tr>
            {columns.map((c) => (
              <th key={c} scope="col" className="px-3 py-2 font-semibold text-text-2">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line">
              {r.map((v, j) => (
                <td key={j} className="num px-3 py-1.5">
                  {v}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function Sparkline({
  points,
  tone = 'accent',
  dashed,
  height = 56,
  ariaLabel,
}: {
  points: number[]
  tone?: ChartTone
  dashed?: boolean
  height?: number
  ariaLabel: string
}) {
  const id = useId()
  if (points.length < 2) return null
  const W = 160
  const H = height
  const lo = Math.min(...points)
  const hi = Math.max(...points)
  const sx = (i: number) => 2 + (i / (points.length - 1)) * (W - 4)
  const sy = (v: number) => 4 + (1 - (v - lo) / (hi - lo || 1)) * (H - 8)
  const d = points
    .map((v, i) => `${i ? 'L' : 'M'}${sx(i).toFixed(1)},${sy(v).toFixed(1)}`)
    .join(' ')
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="block h-auto w-full"
      role="img"
      aria-label={ariaLabel}
    >
      <defs>
        <linearGradient id={`${id}-g`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={TONE[tone]} stopOpacity="0.35" />
          <stop offset="1" stopColor={TONE[tone]} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={`${d} L${sx(points.length - 1)},${H} L${sx(0)},${H} Z`} fill={`url(#${id}-g)`} />
      <path
        d={d}
        fill="none"
        stroke={TONE[tone]}
        strokeWidth="2.5"
        strokeDasharray={dashed ? '5 4' : undefined}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle
        cx={sx(points.length - 1)}
        cy={sy(points[points.length - 1]!)}
        r="3.5"
        fill={TONE[tone]}
      />
    </svg>
  )
}

export function BarChart({
  bars,
  ariaLabel,
  height = 120,
  format = (v) => String(Math.round(v)),
}: {
  bars: { label: string; value: number; tone?: ChartTone }[]
  ariaLabel: string
  height?: number
  format?: (v: number) => string
}) {
  if (!bars.length) return null
  const max = Math.max(1, ...bars.map((b) => b.value))
  return (
    <div role="img" aria-label={ariaLabel} className="@container">
      <div className="flex items-end gap-1.5" style={{ height }} aria-hidden>
        {bars.map((b, i) => (
          <div key={i} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
            <span className="num text-[10px] text-text-3">{b.value ? format(b.value) : ''}</span>
            <div
              className="w-full rounded-t-md"
              style={{
                height: `${Math.max(2, (b.value / max) * (height - 18))}px`,
                background: TONE[b.tone ?? 'accent'],
                opacity: b.value ? 0.9 : 0.25,
              }}
            />
          </div>
        ))}
      </div>
      {/* Where the names don't fit next to each other, every second one goes; the newest always stays. */}
      <div className="mt-1 flex gap-1.5" aria-hidden>
        {bars.map((b, i) => (
          <span key={i} className={cx('flex min-w-0 flex-1 justify-center whitespace-nowrap text-[10px] text-text-3', bars.length > 5 && (bars.length - i) % 2 === 0 && '@max-[22rem]:invisible')}>
            {b.label}
          </span>
        ))}
      </div>
    </div>
  )
}

/** Ring with an actual value (solid) and optional estimate (faint) — e.g. lift tiles. */
export function Ring({
  actual,
  estimate,
  size = 64,
  stroke = 7,
  children,
  label,
}: {
  actual: number | null
  estimate?: number | null
  size?: number
  stroke?: number
  children?: ReactNode
  label: string
}) {
  const r = (size - stroke) / 2
  const C = 2 * Math.PI * r
  const a = actual === null ? 0 : Math.max(0, Math.min(1, actual))
  const e = estimate == null ? 0 : Math.max(0, Math.min(1, estimate))
  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
    >
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        className="-rotate-90"
        aria-hidden
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--surface-3)"
          strokeWidth={stroke}
        />
        {e > a ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--accent-bright)"
            strokeOpacity="0.35"
            strokeWidth={stroke}
            strokeDasharray={`${C * e} ${C}`}
            strokeLinecap="round"
          />
        ) : null}
        {a > 0 ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={a >= 1 ? 'var(--good)' : 'var(--accent-bright)'}
            strokeWidth={stroke}
            strokeDasharray={`${C * a} ${C}`}
            strokeLinecap="round"
          />
        ) : null}
      </svg>
      <div className={cx('absolute inset-0 flex items-center justify-center text-center')}>
        {children}
      </div>
    </div>
  )
}

/**
 * One value against a typical range, like a lab report. The range sits in the same place on every
 * row, so a dot to its left always means "below". The text next to it must say the numbers.
 */
export function RangeBar({ value, low, high, format, tone = 'accent' }: { value: number; low: number; high: number; format: (v: number) => string; tone?: ChartTone }) {
  const at = Math.min(97, Math.max(3, 30 + ((value - low) / (high - low)) * 40))
  return (
    <div aria-hidden className="num relative h-10 text-[13px] text-text-2">
      <span className="absolute inset-x-0 top-[9px] h-0.5 rounded-full bg-surface-3" />
      <span className="absolute left-[30%] top-1 h-3 w-[40%] rounded-full" style={{ background: 'color-mix(in srgb, var(--accent-bright) 38%, var(--surface))' }} />
      <span className="absolute top-0 size-5 -translate-x-1/2 rounded-full border-[3px] border-surface" style={{ left: `${at}%`, background: TONE[tone] }} />
      <span className="absolute bottom-0 left-[30%] -translate-x-1/2">{format(low)}</span>
      <span className="absolute bottom-0 left-[70%] -translate-x-1/2">{format(high)}</span>
    </div>
  )
}
