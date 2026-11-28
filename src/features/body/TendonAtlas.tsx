import { useId } from 'react'
import type { AreaGroupId } from '../../domain/resilience/groups'
import { FIGURE_ARTWORK, type Figure } from './atlas/artwork'
import { TENDON_ATTACHMENTS } from './atlas/tendons'

export type TendonFocus = Partial<Record<AreaGroupId, { intensity: number; flagged: boolean }>>

export type TendonStrength = Partial<Record<AreaGroupId, boolean | undefined>>

function TendonShape({
  path,
  area,
  focus,
  strength,
}: {
  path: string
  area: AreaGroupId
  focus: TendonFocus
  strength?: TendonStrength
}) {
  const shade = useId()
  const { intensity = 0, flagged = false } = focus[area] ?? {}
  const below = strength?.[area]
  const color = below === undefined ? '#c6ccd4' : below ? '#d73b43' : '#17804a'
  const loadColor =
    intensity > 0
      ? `color-mix(in srgb, #174fc5 ${Math.round(intensity * 82 + 18)}%, #d3e7fa)`
      : '#c6ccd4'
  const core = strength ? color : loadColor
  const hasValue = strength ? below !== undefined : intensity > 0
  return (
    <g
      data-strength={
        strength ? (below === undefined ? 'unknown' : below ? 'below' : 'met') : undefined
      }
      data-tendon={area}
      data-intensity={intensity}
      data-flagged={flagged}
    >
      <defs>
        <linearGradient id={shade} x1="0" y1="0.14" x2="1" y2="0.42">
          <stop stopColor={core} stopOpacity=".72" />
          <stop offset=".22" stopColor={core} />
          <stop offset=".42" stopColor={core} />
          <stop offset=".55" stopColor={core} stopOpacity=".52" />
          <stop offset=".65" stopColor={core} />
          <stop offset="1" stopColor={core} stopOpacity=".75" />
        </linearGradient>
      </defs>
      <path
        d={path}
        fill={`url(#${shade})`}
        stroke={hasValue ? core : '#8c96a3'}
        strokeWidth=".8"
        opacity={hasValue || flagged ? 1 : 0.42}
      />
      {flagged ? (
        <path
          d={path}
          fill="none"
          stroke="var(--heat-flag)"
          strokeWidth="2.5"
          strokeDasharray="4 2"
          strokeLinejoin="round"
        />
      ) : null}
    </g>
  )
}

export function TendonAtlas({
  figure,
  focus = {},
  strength,
  className,
}: {
  figure: Figure
  focus?: TendonFocus
  strength?: TendonStrength
  className?: string
}) {
  const { front, back, lumbar } = TENDON_ATTACHMENTS[figure]
  return (
    <svg
      viewBox="0 0 640 640"
      className={className ?? 'mx-auto block h-auto w-full max-w-[390px]'}
      aria-hidden
      data-testid="body-figure"
      data-figure={figure}
    >
      <image href={FIGURE_ARTWORK[figure]} width="640" height="640" />
      {(
        [
          ['front', front, 362],
          ['back', back, 920],
        ] as const
      ).map(([view, attachments, mirror]) => (
        <g key={view} data-view={view}>
          {attachments.map(([area, path]) => (
            <TendonShape key={path} path={path} area={area} focus={focus} strength={strength} />
          ))}
          <g transform={`translate(${mirror} 0) scale(-1 1)`}>
            {attachments.map(([area, path]) => (
              <TendonShape key={path} path={path} area={area} focus={focus} strength={strength} />
            ))}
          </g>
        </g>
      ))}
      <TendonShape path={lumbar} area="back" focus={focus} strength={strength} />
    </svg>
  )
}
