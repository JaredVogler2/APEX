import { useState } from 'react'
import { Link } from '../../app/router'
import captions from '../../assets/exercises/captions.json'
import { EQUIPMENT_LABEL, MODE_LABEL } from '../../domain/catalog/labels'
import type { CatalogExercise } from '../../domain/catalog/types'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Sheet } from '../../ui/Sheet'

const images = import.meta.glob<string>('../../assets/exercises/*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
})

export function exerciseArtwork(id: string) {
  return images[`../../assets/exercises/${id}.webp`]
}

export function ExerciseThumbnail({ id, className }: { id: string; className?: string }) {
  const src = exerciseArtwork(id)
  if (!src) return null
  return (
    <img
      src={src}
      alt=""
      width={56}
      height={44}
      loading="lazy"
      decoding="async"
      className={cx('h-11 w-14 shrink-0 rounded-lg border border-line object-cover', className)}
    />
  )
}

export function ExerciseTechnique({ exercise }: { exercise: CatalogExercise }) {
  const [alignmentFor, setAlignmentFor] = useState<string | null>(null)
  const src = exerciseArtwork(exercise.id)
  const alignment = exerciseArtwork(`${exercise.id}-alignment`)
  const showingAlignment = !!alignment && alignmentFor === exercise.id
  const caption = (captions as Record<string, string | undefined>)[exercise.id]
  const resilience = exercise.resilience
  return (
    <div className="space-y-3 text-[15px]">
      {src ? (
        <figure className="overflow-hidden rounded-2xl bg-surface-2">
          <img
            src={showingAlignment ? alignment : src}
            alt={
              showingAlignment
                ? `${exercise.name} with a line connecting the shoulders, hips, and ankles`
                : `Movement illustration for ${exercise.name}`
            }
            width={760}
            height={562}
            decoding="async"
            data-asset-slot={`exercise-${exercise.id}`}
            className="block h-auto w-full"
          />
          {showingAlignment || caption || alignment ? (
            <figcaption className="px-3.5 py-2.5 text-sm font-medium text-text">
              {showingAlignment
                ? 'Use the line to see how the shoulders, hips, and ankles align in this position.'
                : caption}
              {alignment ? (
                <button
                  type="button"
                  aria-pressed={showingAlignment}
                  onClick={() => setAlignmentFor(showingAlignment ? null : exercise.id)}
                  className="mt-1 flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-accent-ink"
                >
                  <Icon name="activity" size={16} /> Body alignment
                </button>
              ) : null}
            </figcaption>
          ) : null}
        </figure>
      ) : null}
      <p>{exercise.action}</p>
      {exercise.equipment.length ? (
        <p className="text-sm text-text-2">
          <span className="font-semibold text-text">Equipment</span>{' '}
          {exercise.equipment.map((kind) => EQUIPMENT_LABEL[kind]).join(', ')}
        </p>
      ) : null}
      {exercise.rom ? (
        <p className="text-sm text-text-2">
          <span className="font-semibold text-text">Range</span> {exercise.rom}
        </p>
      ) : null}
      {exercise.cues.length ? (
        <ul className="space-y-1.5 text-sm">
          {exercise.cues.map((cue) => (
            <li key={cue} className="flex gap-2">
              <Icon name="check" size={17} className="mt-0.5 shrink-0 text-good" />
              {cue}
            </li>
          ))}
        </ul>
      ) : null}
      {resilience ? (
        <p className="rounded-xl bg-info-soft p-3 text-sm text-text">
          <span className="font-semibold">{MODE_LABEL[resilience.mode]}</span>
          {resilience.holdSec ? ` · default hold ${resilience.holdSec} s` : ''}
          {resilience.tempo
            ? ` · tempo ${resilience.tempo.ecc}-${resilience.tempo.pauseBottom}-${resilience.tempo.con}-${resilience.tempo.pauseTop}`
            : ''}
          {resilience.angleNote ? ` · ${resilience.angleNote}` : ''}
        </p>
      ) : null}
    </div>
  )
}

export function ExerciseGuideSheet({
  exercise,
  onClose,
}: {
  exercise?: CatalogExercise
  onClose: () => void
}) {
  return (
    <Sheet
      open={!!exercise}
      onClose={onClose}
      title={exercise ? `How to · ${exercise.name}` : undefined}
    >
      {exercise ? (
        <div className="space-y-3 pt-2">
          <ExerciseTechnique exercise={exercise} />
          {exercise.cautions.length > 0 ? (
            <details className="rounded-xl border border-line px-3 text-sm">
              <summary className="min-h-11 cursor-pointer py-3 font-semibold">Cautions</summary>
              <ul className="list-disc space-y-1 pb-3 pl-4 text-text-2">
                {exercise.cautions.map((caution) => (
                  <li key={caution}>{caution}</li>
                ))}
              </ul>
            </details>
          ) : null}
          <Link
            to={{ name: 'exercise', id: exercise.id }}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-2 text-sm font-semibold text-accent-ink"
          >
            Exercise details <Icon name="chevronRight" size={16} />
          </Link>
        </div>
      ) : null}
    </Sheet>
  )
}
