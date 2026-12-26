import { useState } from 'react'
import { Link } from '../../app/router'
import captions from '../../assets/exercises/captions.json'
import phases from '../../assets/exercises/phases.json'
import { howTo, rangeNote } from '../../domain/catalog/catalog'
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

const phaseViews: Readonly<
  Record<string, { main: string; alternate: string; alternateFirst: boolean; caption: string } | undefined>
> = phases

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
  const [extraViewFor, setExtraViewFor] = useState<string | null>(null)
  const src = exerciseArtwork(exercise.id)
  const phase = phaseViews[exercise.id]
  const extraView = exerciseArtwork(`${exercise.id}-${phase ? 'alternate' : 'alignment'}`)
  const showingExtra = !!extraView && extraViewFor === exercise.id
  const caption = showingExtra
    ? (phase?.caption ?? 'Follow the line from the shoulders through the hips to the ankles.')
    : (captions as Record<string, string | undefined>)[exercise.id]
  const alt = phase
    ? `${exercise.name} — ${showingExtra ? phase.alternate : phase.main}`
    : showingExtra
      ? `${exercise.name} with a line connecting the shoulders, hips, and ankles`
      : `Movement illustration for ${exercise.name}`
  const resilience = exercise.resilience
  const how = howTo(exercise)
  const range = rangeNote(exercise)
  return (
    <div className="space-y-3 text-[15px]">
      {src ? (
        <figure className="overflow-hidden rounded-2xl border border-line bg-surface-2">
          <img
            src={showingExtra ? extraView : src}
            alt={alt}
            width={900}
            height={666}
            decoding="async"
            data-asset-slot={`exercise-${exercise.id}`}
            className="block h-auto w-full"
          />
          {caption || extraView ? (
            <figcaption className="space-y-2 px-3.5 py-3 text-sm font-medium text-text">
              {caption ? <p>{caption}</p> : null}
              {phase && extraView ? (
                <div className="flex flex-wrap gap-2" role="group" aria-label="Movement positions">
                  {(phase.alternateFirst ? [true, false] : [false, true]).map((alternate) => (
                    <button
                      key={alternate ? phase.alternate : phase.main}
                      type="button"
                      aria-pressed={showingExtra === alternate}
                      onClick={() => setExtraViewFor(alternate ? exercise.id : null)}
                      className={cx(
                        'min-h-11 flex-1 rounded-xl border px-3 text-sm font-semibold',
                        showingExtra === alternate
                          ? 'border-accent-ink bg-accent-soft text-accent-ink'
                          : 'border-line bg-surface text-text',
                      )}
                    >
                      {alternate ? phase.alternate : phase.main}
                    </button>
                  ))}
                </div>
              ) : extraView ? (
                <button
                  type="button"
                  aria-pressed={showingExtra}
                  onClick={() => setExtraViewFor(showingExtra ? null : exercise.id)}
                  className="flex min-h-11 items-center gap-2 rounded-lg text-sm font-semibold text-accent-ink"
                >
                  <Icon name="activity" size={16} /> Body alignment
                </button>
              ) : null}
            </figcaption>
          ) : null}
        </figure>
      ) : null}
      {how ? <p>{how}</p> : <p className="text-text-2">You haven’t noted how you do this one.</p>}
      {exercise.equipment.length ? (
        <p className="text-sm text-text-2">
          <span className="font-semibold text-text">Equipment</span>{' '}
          {exercise.equipment.map((kind) => EQUIPMENT_LABEL[kind]).join(', ')}
        </p>
      ) : null}
      {range ? (
        <p className="text-sm text-text-2">
          <span className="font-semibold text-text">Range</span> {range}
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
