import { useState } from 'react'
import { Link } from '../../app/router'
import { getExercise } from '../../domain/catalog/catalog'
import type { GoalPriority } from '../../domain/strength/goalPriorities'
import type { LiftGroup } from '../../domain/strength/goals'
import { cx } from '../../ui/cx'
import { Badge } from '../../ui/primitives'

const LIFT_NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const

export function GoalEvidenceMap({ priority }: { priority: GoalPriority }) {
  const [picked, setPicked] = useState<LiftGroup | null>(null)
  const selected = picked && priority.lifts.includes(picked) ? picked : priority.lifts[0]
  if (!selected) return null

  const signals = priority.signals.filter((signal) => signal.lift === selected)
  return (
    <div className="rounded-2xl border border-line bg-surface-2/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Evidence map</p>
        <Badge tone={priority.confidence === 'supported' ? 'accent' : 'neutral'}>
          {priority.confidence === 'supported' ? 'Multiple signs' : 'Possible contributor'}
        </Badge>
      </div>
      <div className="relative mt-3 pt-4">
        <div className="absolute left-1/2 top-0 h-2 border-l border-line" aria-hidden />
        {priority.lifts.length > 1 ? (
          <div
            className="absolute top-2 border-t border-line"
            style={{ insetInline: `${50 / priority.lifts.length}%` }}
            aria-hidden
          />
        ) : null}
        <div className="flex gap-1.5" role="group" aria-label="Lifts linked to this priority">
          {priority.lifts.map((lift) => (
            <div key={lift} className="relative flex min-w-0 flex-1">
              <div className="absolute -top-2 left-1/2 h-2 border-l border-line" aria-hidden />
              <button
                type="button"
                aria-pressed={selected === lift}
                onClick={() => setPicked(lift)}
                className={cx(
                  'min-h-11 w-full rounded-xl border px-1 py-1.5 text-xs font-semibold leading-snug',
                  selected === lift
                    ? 'border-accent-ink bg-accent-soft text-accent-ink'
                    : 'border-line bg-surface text-text-2',
                )}
              >
                {LIFT_NAME[lift]}
              </button>
            </div>
          ))}
        </div>
      </div>
      <div
        className="mt-2 space-y-1.5 rounded-xl border border-line bg-surface px-3 py-2.5"
        aria-live="polite"
      >
        <p className="text-xs font-semibold text-text-2">
          Evidence for {LIFT_NAME[selected].toLowerCase()}
        </p>
        <ul className="space-y-1.5 text-sm text-text">
          {signals.map((signal) => {
            const support = signal.supportExerciseId
              ? getExercise(signal.supportExerciseId)
              : undefined
            return (
              <li key={signal.summary}>
                <p className="text-xs font-medium text-text-2">
                  {signal.kind === 'brace-report' ? 'Reported technique' : 'Strength benchmark'}
                </p>
                <p>{signal.summary}</p>
                {support ? (
                  <Link
                    to={{ name: 'exercise', id: support.id }}
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-ink"
                  >
                    View {support.name.toLowerCase()}
                  </Link>
                ) : null}
              </li>
            )
          })}
        </ul>
      </div>
      <div className="mt-3 border-t border-line pt-2">
        <p className="text-xs font-semibold text-text-2">Linked goals</p>
        <ul className="mt-1 space-y-1">
          {priority.goalLinks.map((goal) => (
            <li
              key={goal.id}
              className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs"
            >
              <span className="font-semibold text-text">{goal.title}</span>
              <span className="text-text-2">
                {goal.lifts.map((lift) => LIFT_NAME[lift]).join(' · ')}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}
