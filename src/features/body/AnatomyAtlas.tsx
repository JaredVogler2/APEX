import { useId } from 'react'
import type { BalanceTone, BodyRegionId } from '../../domain/body/muscleBalance'
import type { Figure } from './anatomy'
import maleRegions from './atlas/male.json'
import femaleRegions from './atlas/female.json'
import maleArtwork from './atlas/male.webp'
import femaleArtwork from './atlas/female.webp'

interface Shape {
  id: string
  d: string
  box: number[]
}

interface ShapeTone {
  fill: string
  tone: BalanceTone | 'heat' | 'plain'
}

interface AnatomyAtlasProps {
  figure: Figure
  colorFor: (id: BodyRegionId) => ShapeTone
  selected?: BodyRegionId | null
  onSelect?: (id: BodyRegionId) => void
  weakSpot?: (id: BodyRegionId) => boolean
  thumbnail?: { region: BodyRegionId }
  className?: string
}

const ATLAS = {
  male: { ...maleRegions, image: maleArtwork },
  female: { ...femaleRegions, image: femaleArtwork },
}

function cropFor(shapes: Shape[]) {
  const left = Math.min(...shapes.map(({ box }) => box[0]!))
  const top = Math.min(...shapes.map(({ box }) => box[1]!))
  const right = Math.max(...shapes.map(({ box }) => box[0]! + box[2]!))
  const bottom = Math.max(...shapes.map(({ box }) => box[1]! + box[3]!))
  const size = Math.max(right - left, bottom - top) * 1.52
  return `${(left + right - size) / 2} ${(top + bottom - size) / 2} ${size} ${size}`
}

export function AnatomyAtlas({
  figure,
  colorFor,
  selected,
  onSelect,
  weakSpot,
  thumbnail,
  className,
}: AnatomyAtlasProps) {
  const hatch = useId()
  const atlas = ATLAS[figure]
  const preferBack = thumbnail?.region === 'calves' || thumbnail?.region === 'triceps'
  const front = atlas.front.filter((shape) => shape.id === thumbnail?.region)
  const back = atlas.back.filter((shape) => shape.id === thumbnail?.region)
  const cropped = (preferBack || !front.length) && back.length ? back : front
  if (thumbnail && !cropped.length) return null
  const shapes = thumbnail ? cropped : [...atlas.front, ...atlas.back]

  return (
    <svg
      viewBox={thumbnail ? cropFor(cropped) : '0 0 640 640'}
      className={className ?? 'isolate mx-auto block h-auto w-full max-w-[390px]'}
      aria-hidden
      data-testid={thumbnail ? 'body-thumb' : 'body-figure'}
      data-figure={figure}
    >
      <defs>
        <pattern
          id={hatch}
          width="5"
          height="5"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(35)"
        >
          <path d="M0 0V5" stroke="white" strokeOpacity="0.35" strokeWidth="1.2" />
        </pattern>
      </defs>
      <image href={atlas.image} width="640" height="640" />
      {shapes.map((shape, index) => {
        const region = shape.id as BodyRegionId
        const { fill, tone } = colorFor(region)
        return (
          <g key={index}>
            <path
              d={shape.d}
              fill={fill}
              className={onSelect ? 'cursor-pointer mix-blend-multiply' : 'mix-blend-multiply'}
              onClick={onSelect ? () => onSelect(region) : undefined}
              data-region={region}
              data-tone={tone}
            />
            {tone === 'red' ? (
              <path d={shape.d} fill={`url(#${hatch})`} pointerEvents="none" />
            ) : null}
            {selected === region || weakSpot?.(region) ? (
              <path
                d={shape.d}
                fill="none"
                stroke="var(--text)"
                strokeWidth={selected === region ? 2.8 : 1.5}
                strokeDasharray={selected === region ? undefined : '3 2'}
                pointerEvents="none"
              />
            ) : null}
          </g>
        )
      })}
    </svg>
  )
}
