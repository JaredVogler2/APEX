import { useId, type ReactNode } from 'react'
import { cx } from './cx'

/**
 * Small, accessible SVG charts. Every chart has a text summary (aria-label) and an optional data
 * table; actual values are solid, estimates dashed, so the two are never visually conflated.
 */
export type ChartTone = 'accent' | 'info' | 'good' | 'muted' | 'warn'
export const TONE: Record<ChartTone, string> = {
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
  target,
}: {
  bars: { label: string; value: number; tone?: ChartTone }[]
  ariaLabel: string
  height?: number
  format?: (v: number) => string
  /** A dashed line to reach. Name it below the chart: in the plot its name would run into the bars. */
  target?: number
}) {
  if (!bars.length) return null
  const max = Math.max(1, ...bars.map((b) => b.value), target ?? 0)
  return (
    <div role="img" aria-label={ariaLabel} className="@container">
      <div className="relative flex items-end gap-1.5" style={{ height }} aria-hidden>
        {target ? <div className="absolute inset-x-0 border-t-2 border-dashed border-good" style={{ bottom: `${(target / max) * (height - 18) - 1}px` }} /> : null}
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
