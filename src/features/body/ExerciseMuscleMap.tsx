import type { CatalogExercise, MuscleId } from '../../domain/catalog/types'
import { MUSCLE_LABEL } from '../../domain/catalog/labels'
import { REGION_INFO } from '../../domain/body/muscleBalance'
import { Card } from '../../ui/primitives'
import { AnatomyAtlas } from './AnatomyAtlas'
import type { Figure } from './atlas/artwork'

const PRIMARY = '#267eea'
const SECONDARY = '#a8bbec'

// Small exercise-only regions over the same front and back anatomy plates.
const ADDITIONAL_REGIONS = {
  male: {
    tibialis:
      'M121 451 Q133 457 133 485 Q135 511 124 552 L119 572 Q114 565 116 544 Q121 513 119 483 Q116 464 121 451 Z',
    serratus:
      'M126 155 Q134 163 147 163 L149 172 L140 176 L146 184 L136 188 L142 196 L135 201 Q127 193 123 181 Z',
    'rotator-cuff': 'M403 133 Q419 128 434 134 Q427 151 414 161 Q407 157 402 149 Z',
    'hip-flexors': 'M138 238 Q152 248 177 253 L176 267 Q154 263 139 253 Z',
    neck: 'M160 69 L168 72 Q172 82 182 93 L182 103 Q171 100 159 88 Z',
  },
  female: {
    tibialis:
      'M128 448 Q141 455 138 478 Q139 497 132 524 L124 553 L120 562 Q118 547 122 525 Q129 493 123 467 Z',
    serratus:
      'M127 154 Q140 161 151 164 L149 173 L141 178 L145 186 L136 190 L138 198 Q128 193 124 181 Z',
    'rotator-cuff': 'M408 134 Q423 130 436 135 Q429 150 416 160 Q409 156 406 148 Z',
    'hip-flexors': 'M135 234 Q150 246 177 251 L176 266 Q154 263 138 253 Z',
    neck: 'M163 65 L169 70 Q172 82 182 90 L182 100 Q172 97 161 84 Z',
  },
} satisfies Record<Figure, Partial<Record<MuscleId, string>>>

export function ExerciseMuscleMap({
  exercise,
  figure,
}: {
  exercise: CatalogExercise
  figure: Figure
}) {
  function fill(muscles: readonly MuscleId[]) {
    if (muscles.some((muscle) => exercise.primary.includes(muscle))) return PRIMARY
    if (muscles.some((muscle) => exercise.secondary.includes(muscle))) return SECONDARY
    return 'transparent'
  }

  const extra = Object.entries(ADDITIONAL_REGIONS[figure]).map(([muscle, path]) => {
    const color = fill([muscle as MuscleId])
    const axis = muscle === 'rotator-cuff' ? 461 : 182
    return (
      <g key={muscle} fill={color} className="mix-blend-multiply" data-muscle={muscle}>
        <path d={path} />
        <path d={path} transform={`translate(${axis * 2} 0) scale(-1 1)`} />
      </g>
    )
  })

  return (
    <Card>
      <div role="img" aria-label={`Muscles worked by ${exercise.name}`}>
        <div className="rounded-2xl border border-line bg-[radial-gradient(ellipse_at_top,var(--surface),var(--body-panel))] px-1 pb-2 pt-3">
          <AnatomyAtlas
            figure={figure}
            colorFor={(region) => ({ fill: fill(REGION_INFO[region].muscles), tone: 'heat' })}
            overlays={extra}
            tight
            className="isolate mx-auto block h-auto w-full max-w-[380px]"
          />
          <div className="mx-auto mt-1 grid max-w-[380px] grid-cols-2 justify-items-center text-xs font-semibold text-text-2">
            <span className="rounded-full bg-surface px-2.5 py-0.5">Front</span>
            <span className="rounded-full bg-surface px-2.5 py-0.5">Back</span>
          </div>
        </div>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <MuscleList title="Primary" muscles={exercise.primary} color={PRIMARY} />
        {exercise.secondary.length > 0 ? (
          <MuscleList title="Secondary" muscles={exercise.secondary} color={SECONDARY} />
        ) : null}
      </div>
      <p className="mt-3 text-xs text-text-3">Shading shows approximate training regions.</p>
    </Card>
  )
}

function MuscleList({
  title,
  muscles,
  color,
}: {
  title: string
  muscles: readonly MuscleId[]
  color: string
}) {
  return (
    <div>
      <p className="flex items-center gap-2 font-semibold">
        <span className="size-3 rounded-sm" style={{ backgroundColor: color }} aria-hidden />
        {title}
      </p>
      <ul className="mt-0.5 pl-5 text-text-2">
        {muscles.map((muscle) => (
          <li key={muscle}>{MUSCLE_LABEL[muscle]}</li>
        ))}
      </ul>
    </div>
  )
}
