import { useCallback, useId, useMemo, useRef, useState, type PointerEvent } from 'react'
import { DataTable, TONE, type ChartPoint, type ChartTone } from './charts'

/** Measured values are solid, estimates dashed, and what is still ahead dotted. */
export type LineStyle = 'line' | 'dashed' | 'dotted' | 'dots'

export interface ChartSeries {
  id: string
  label: string
  points: ChartPoint[]
  style: LineStyle
  tone: ChartTone
  area?: boolean
}

export interface ChartBand {
  label: string
  points: { x: number; low: number; high: number }[]
}

function niceTicks(min: number, max: number, count = 4): number[] {
  if (!Number.isFinite(min) || !Number.isFinite(max)) return []
  if (min === max) {
    min -= 1
    max += 1
  }
  const step0 = (max - min) / count
  const mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) ?? step0
  const out: number[] = []
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Math.round(v * 1000) / 1000)
  return out
}

/** The chart is drawn in real pixels, so text and lines keep their size on a phone. */
function useWidth(): [(el: HTMLElement | null) => (() => void) | undefined, number] {
  const [width, setWidth] = useState(600)
  const ref = useCallback((el: HTMLElement | null) => {
    if (!el || typeof ResizeObserver === 'undefined') return
    const read = () => setWidth((w) => (Math.abs(w - el.clientWidth) > 1 && el.clientWidth > 0 ? el.clientWidth : w))
    const watch = new ResizeObserver(read)
    watch.observe(el)
    read()
    return () => watch.disconnect()
  }, [])
  return [ref, width]
}

const DASH: Record<LineStyle, string | undefined> = { line: undefined, dashed: '6 5', dotted: '1.5 5', dots: undefined }
/** More points than this are a line; dots on each would hide it. */
const FEW_POINTS = 14
const PAD = { l: 40, r: 12, t: 16, b: 24 }
/** Words inside the plot stay readable where a line runs behind them. */
const HALO = { stroke: 'var(--surface)', strokeWidth: 4, strokeLinejoin: 'round', paintOrder: 'stroke' } as const

export function LineChart({
  series,
  band,
  height = 200,
  ariaLabel,
  yFormat = (v) => String(Math.round(v)),
  xFormat = (v) => String(v),
  target,
  annotations = [],
  table,
}: {
  series: ChartSeries[]
  band?: ChartBand
  height?: number
  ariaLabel: string
  yFormat?: (v: number) => string
  xFormat?: (v: number) => string
  target?: { y: number; label: string }
  annotations?: { x: number; label: string }[]
  table?: { columns: string[]; rows: (string | number)[][] }
}) {
  const id = useId()
  const [ref, W] = useWidth()
  const svg = useRef<SVGSVGElement>(null)
  const [showTable, setShowTable] = useState(false)
  const [at, setAt] = useState<number | null>(null)
  const H = height
  const sorted = useMemo(() => series.map((s) => ({ ...s, points: [...s.points].sort((a, b) => a.x - b.x) })), [series])
  const all = sorted.flatMap((s) => s.points)
  if (!all.length) return null

  const xs = [...all.map((p) => p.x), ...(band?.points.map((p) => p.x) ?? [])]
  const ys = [...all.map((p) => p.y), ...(target ? [target.y] : []), ...(band?.points.flatMap((p) => [p.low, p.high]) ?? [])]
  const [xMin, xMax, yLo, yHi] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  const yPad = (yHi - yLo) * 0.08 || 2
  const [yMin, yMax] = [yLo - yPad, yHi + yPad]
  const right = W - PAD.r
  const sx = (x: number) => (xMax === xMin ? (PAD.l + right) / 2 : PAD.l + ((x - xMin) / (xMax - xMin)) * (right - PAD.l))
  const sy = (y: number) => PAD.t + (1 - (y - yMin) / (yMax - yMin || 1)) * (H - PAD.t - PAD.b)
  const path = (points: readonly { x: number; y: number }[]) => points.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')
  const yTicks = niceTicks(yMin, yMax, 4)
  const labels = Math.min(new Set(xs).size, Math.max(2, Math.floor((right - PAD.l) / 90) + 1), 5)
  const xTicks = Array.from({ length: labels }, (_, i) => xMin + ((xMax - xMin) * i) / Math.max(1, labels - 1))

  /** The day under the finger: the nearest one that has a value. */
  const move = (e: PointerEvent) => {
    const box = svg.current?.getBoundingClientRect()
    if (!box) return
    const x = xMin + ((e.clientX - box.left - PAD.l) / Math.max(1, right - PAD.l)) * (xMax - xMin)
    setAt(all.reduce((best, p) => (Math.abs(p.x - x) < Math.abs(best - x) ? p.x : best), all[0]!.x))
  }
  const here = at === null ? [] : sorted.flatMap((s) => s.points.filter((p) => p.x === at).map((p) => ({ s, p })))
  const range = at === null ? undefined : band?.points.find((p) => p.x === at)

  return (
    <figure className="m-0">
      <div ref={ref} className="relative">
        <svg
          ref={svg}
          width={W}
          height={H}
          viewBox={`0 0 ${W} ${H}`}
          className="block max-w-full touch-pan-y"
          role="img"
          aria-labelledby={`${id}-t`}
          onPointerMove={move}
          onPointerDown={move}
          onPointerLeave={() => setAt(null)}
          onPointerCancel={() => setAt(null)}
        >
          <title id={`${id}-t`}>{ariaLabel}</title>
          <defs>
            {sorted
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
              <line x1={PAD.l} x2={right} y1={sy(t)} y2={sy(t)} stroke="var(--line)" strokeWidth="1" />
              <text x={PAD.l - 6} y={sy(t) + 4} textAnchor="end" fontSize="11" fill="var(--text-2)">
                {yFormat(t)}
              </text>
            </g>
          ))}
          {xTicks.map((t, i) => (
            <text key={i} x={sx(t)} y={H - 6} textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'} fontSize="11" fill="var(--text-2)">
              {xFormat(t)}
            </text>
          ))}
          {band && band.points.length > 1 ? (
            <path
              d={`${path(band.points.map((p) => ({ x: p.x, y: p.high })))} ${path([...band.points].reverse().map((p) => ({ x: p.x, y: p.low }))).replace('M', 'L')} Z`}
              fill="var(--accent-bright)"
              fillOpacity="0.16"
            />
          ) : null}
          {target ? (
            <g>
              <line x1={PAD.l} x2={right} y1={sy(target.y)} y2={sy(target.y)} stroke="var(--good)" strokeDasharray="2 4" strokeWidth="1.5" />
            </g>
          ) : null}
          {annotations.map((a, i) => (
            <g key={i}>
              <line x1={sx(a.x)} x2={sx(a.x)} y1={PAD.t} y2={H - PAD.b} stroke="var(--text-3)" strokeDasharray="3 3" strokeWidth="1" />
              <text x={sx(a.x) + (sx(a.x) > right - 60 ? -4 : 4)} y={H - PAD.b - 6} textAnchor={sx(a.x) > right - 60 ? 'end' : 'start'} fontSize="11" fill="var(--text-2)" {...HALO}>
                {a.label}
              </text>
            </g>
          ))}
          {/* The label sits on the left, where the line of a goal still ahead is far below. */}
          {target ? (
            <text x={PAD.l + 4} y={sy(target.y) - 5} fontSize="11" fontWeight="600" fill="var(--text-2)" {...HALO}>
              {target.label}
            </text>
          ) : null}
          {sorted.map((s) => {
            const pts = s.points
            if (!pts.length) return null
            const d = path(pts)
            const marks = s.style === 'dots' || pts.length === 1 || (s.style === 'line' && pts.length <= FEW_POINTS) ? pts : []
            return (
              <g key={s.id}>
                {s.area && pts.length > 1 ? <path d={`${d} L${sx(pts.at(-1)!.x).toFixed(1)},${H - PAD.b} L${sx(pts[0]!.x).toFixed(1)},${H - PAD.b} Z`} fill={`url(#${id}-${s.id})`} /> : null}
                {s.style !== 'dots' && pts.length > 1 ? (
                  <path d={d} fill="none" stroke={TONE[s.tone]} strokeWidth="2" strokeDasharray={DASH[s.style]} strokeLinejoin="round" strokeLinecap="round" />
                ) : null}
                {marks.map((p, i) => (
                  <circle key={i} cx={sx(p.x)} cy={sy(p.y)} r="4.5" fill={TONE[s.tone]} stroke="var(--surface)" strokeWidth="2" />
                ))}
              </g>
            )
          })}
          {at !== null ? (
            <g aria-hidden>
              <line x1={sx(at)} x2={sx(at)} y1={PAD.t} y2={H - PAD.b} stroke="var(--text-2)" strokeWidth="1" />
              {here.map(({ s, p }) => (
                <circle key={s.id} cx={sx(p.x)} cy={sy(p.y)} r="5" fill={TONE[s.tone]} stroke="var(--surface)" strokeWidth="2" />
              ))}
            </g>
          ) : null}
        </svg>
        {at !== null && here.length ? (
          <div
            aria-hidden
            className="num pointer-events-none absolute top-0 z-10 w-max max-w-[70%] rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[12px] leading-snug shadow-lg"
            style={sx(at) > W / 2 ? { right: W - sx(at) + 10 } : { left: sx(at) + 10 }}
          >
            <p className="font-semibold">{xFormat(at)}</p>
            {here.map(({ s, p }) => (
              <p key={s.id} className="text-text-2">
                {s.label} <span className="font-semibold text-text">{yFormat(p.y)}</span>
              </p>
            ))}
            {range ? (
              <p className="text-text-2">
                {band!.label} <span className="font-semibold text-text">{yFormat(range.low)}–{yFormat(range.high)}</span>
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
      <figcaption className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-text-2">
        {sorted
          .filter((s) => s.points.length)
          .map((s) => (
            <span key={s.id} className="inline-flex items-center gap-1.5">
              <svg width="22" height="8" aria-hidden>
                {s.style === 'dots' ? (
                  <circle cx="11" cy="4" r="3.5" fill={TONE[s.tone]} />
                ) : (
                  <line x1="2" x2="20" y1="4" y2="4" stroke={TONE[s.tone]} strokeWidth="2" strokeLinecap="round" strokeDasharray={s.style === 'line' ? undefined : s.style === 'dashed' ? '5 4' : '1.5 4'} />
                )}
              </svg>
              {s.label}
            </span>
          ))}
        {band && band.points.length > 1 ? (
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-5 rounded-sm" style={{ background: 'color-mix(in srgb, var(--accent-bright) 24%, var(--surface))' }} aria-hidden />
            {band.label}
          </span>
        ) : null}
        {table ? (
          <button type="button" className="ml-auto min-h-11 font-semibold text-accent-ink underline-offset-2 hover:underline" aria-expanded={showTable} onClick={() => setShowTable(!showTable)}>
            {showTable ? 'Hide table' : 'Show as table'}
          </button>
        ) : null}
      </figcaption>
      {table && showTable ? <DataTable caption={ariaLabel} columns={table.columns} rows={table.rows} /> : null}
    </figure>
  )
}
