import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { Link } from '../../app/router'
import type { TrainingFocusPath } from '../../data/records'
import { getExercise, inSentence } from '../../domain/catalog/catalog'
import type { GoalPriority } from '../../domain/strength/goalPriorities'
import type { LiftGroup } from '../../domain/strength/goals'
import { formatLocalDate } from '../../domain/time/time'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Badge } from '../../ui/primitives'

const LIFT_NAME = { bench: 'Bench press', squat: 'Squat', deadlift: 'Deadlift' } as const

export function EvidenceSessionLinks({ ids }: { ids: readonly string[] }) {
  const { db } = useDb()
  const sessions = useLiveQuery(() => db.sessions.bulkGet([...new Set(ids)].slice(0, 6)), [db, ids])
  if (!sessions?.some((session) => session && session.deletedAt === null)) return null
  return (
    <ul className="flex flex-wrap gap-2">
      {sessions.map((session) =>
        session && session.deletedAt === null ? (
          <li key={session.id}>
            <Link
              to={{ name: 'session-review', id: session.id }}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-line px-2.5 text-xs font-semibold text-accent-ink"
              aria-label={`Review ${session.title} from ${formatLocalDate(session.localDate)}`}
            >
              {formatLocalDate(session.localDate)} <Icon name="chevronRight" size={13} />
            </Link>
          </li>
        ) : null,
      )}
    </ul>
  )
}

const LINK_LABEL = {
  measured: 'Measured',
  observed: 'Observed',
  curated: 'Training relationship',
  missing: 'Needs evidence',
} as const

function EvidencePath({
  path,
  initiallyExpanded,
}: {
  path: TrainingFocusPath
  initiallyExpanded: boolean
}) {
  const [expanded, setExpanded] = useState(initiallyExpanded)
  return (
    <details
      className="mt-3 rounded-xl border border-line bg-surface px-3 text-sm"
      open={expanded}
      onToggle={(event) => setExpanded(event.currentTarget.open)}
    >
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">
        How this may affect the lift
      </summary>
      <div className="space-y-3 pb-3">
        <ol className="space-y-1.5">
          {path.links.map((link, index) => (
            <li key={`${link.from}:${link.to}`} className="border-l-2 border-line pl-3">
              <p className="break-words text-sm font-semibold">
                {path.links[index - 1]?.to !== link.from ? `${link.from} → ` : ''}
                {link.to}
              </p>
              <p className="text-xs font-medium text-text-2">{LINK_LABEL[link.rank]}</p>
              <p className="break-words text-sm text-text-2">{link.explanation}</p>
              {expanded && link.evidenceIds.length ? (
                <EvidenceSessionLinks ids={link.evidenceIds} />
              ) : null}
            </li>
          ))}
        </ol>
        <div>
          <p className="font-semibold">Next useful test</p>
          <p className="text-text-2">{path.nextTest}</p>
        </div>
        {path.alternatives.length ? (
          <p className="text-xs text-text-2">Also consider {path.alternatives.join(', ')}.</p>
        ) : null}
      </div>
    </details>
  )
}

type EvidenceMapPriority = Pick<GoalPriority, 'lifts' | 'confidence' | 'paths' | 'goalLinks'> & {
  signals: readonly {
    kind: 'brace-report' | 'benchmark' | 'mechanism'
    lift?: LiftGroup
    summary: string
    supportExerciseId?: string
    sessionIds?: readonly string[]
  }[]
}

export function GoalEvidenceMap({
  priority,
  expandPaths = false,
  showConfidence = true,
}: {
  priority: EvidenceMapPriority
  expandPaths?: boolean
  showConfidence?: boolean
}) {
  const [picked, setPicked] = useState<LiftGroup | null>(null)
  const selected = picked && priority.lifts.includes(picked) ? picked : priority.lifts[0]
  if (!selected) return null

  const signals = priority.signals.filter((signal) => signal.lift === selected)
  const paths = priority.paths.filter((item) => item.lift === selected)
  return (
    <div className="rounded-2xl border border-line bg-surface-2/50 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-semibold">Evidence map</p>
        {showConfidence ? (
          <Badge tone={priority.confidence === 'supported' ? 'accent' : 'neutral'}>
            {priority.confidence === 'supported' ? 'Multiple signs' : 'Possible contributor'}
          </Badge>
        ) : null}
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
                  {signal.kind === 'brace-report'
                    ? 'Reported technique'
                    : signal.kind === 'benchmark'
                      ? 'Strength benchmark'
                      : 'Movement relationship'}
                </p>
                <p>{signal.summary}</p>
                {support ? (
                  <Link
                    to={{ name: 'exercise', id: support.id }}
                    className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-ink"
                  >
                    View {inSentence(support.name)}
                  </Link>
                ) : null}
                {signal.sessionIds?.length ? (
                  <EvidenceSessionLinks ids={signal.sessionIds} />
                ) : null}
              </li>
            )
          })}
        </ul>
      </div>
      {paths.map((path, index) => (
        <EvidencePath
          key={`${path.lift}:${path.capacity}:${path.phase}:${index}`}
          path={path}
          initiallyExpanded={expandPaths && index === 0}
        />
      ))}
      {priority.goalLinks.length ? (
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
      ) : null}
    </div>
  )
}
