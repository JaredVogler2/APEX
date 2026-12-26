import { useId, useState } from 'react'
import { Link } from '../../app/router'
import type { IntentCall } from '../../coach/intents'
import { getExercise } from '../../domain/catalog/catalog'
import { LIFT_NAMES } from '../../domain/strength/goalPaths'
import type {
  WeaknessCheck,
  WeaknessInvestigation as Investigation,
  WeaknessInvestigationCandidate,
} from '../../domain/strength/weaknessInvestigation'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { Badge } from '../../ui/primitives'
import { AskApex } from '../coach/AskApex'
import { EvidenceSessionLinks, GoalEvidenceMap } from './GoalEvidenceMap'

const STATUS = {
  corroborated: 'Multiple signs',
  possible: 'Possible contributor',
  'needs-data': 'Needs more evidence',
} as const
const INITIAL_CANDIDATES = 3

export function AskWeaknessCoach({
  candidateId,
  goalId,
  primary = false,
}: {
  candidateId?: string
  goalId?: string
  primary?: boolean
}) {
  const call: IntentCall = {
    id: 'investigate-weakness',
    params: { ...(candidateId && { candidateId }), ...(goalId && { goalId }) },
  }
  return (
    <AskApex
      intents={[call]}
      autoStart={call}
      variant={primary ? 'primary' : 'chip'}
      label={goalId ? 'Investigate with APEX' : 'Ask APEX to investigate'}
      className={primary ? 'w-full' : undefined}
    />
  )
}

function InvestigationCheckDetails({ check }: { check: WeaknessCheck }) {
  const exercise = getExercise(check.exerciseId)
  const comparison = check.comparisonExerciseId
    ? getExercise(check.comparisonExerciseId)
    : undefined
  return (
    <div className="space-y-2 rounded-xl border border-line bg-surface p-3 text-sm">
      <div className="flex items-start gap-2">
        <Icon name="flaskConical" size={18} className="mt-0.5 shrink-0 text-accent-ink" />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-text-2">
            {check.stage === 'transfer' ? 'Targeted focus' : 'Next check'}
          </p>
          <p className="font-semibold text-text">{check.title}</p>
        </div>
      </div>
      <p className="text-text-2">{check.instructions}</p>
      {check.stage === 'transfer' ? (
        <p className="text-text-2">The trial uses three comparable baseline workouts on separate days for each measurement.</p>
      ) : null}
      {check.measurements.length ? (
        <dl className="space-y-1">
          <dt className="font-medium text-text">What to record</dt>
          <dd className="text-text-2">
            {[...new Set(check.measurements.map((measurement) => measurement.label))].join(' · ')}
          </dd>
        </dl>
      ) : null}
      {exercise || comparison ? (
        <div className="flex flex-wrap gap-x-3">
          {[exercise, comparison].map((item) =>
            item ? (
              <Link
                key={item.id}
                to={{ name: 'exercise', id: item.id }}
                className="inline-flex min-h-11 items-center gap-1 font-semibold text-accent-ink"
              >
                {item.name}
                <Icon name="chevronRight" size={14} />
              </Link>
            ) : null,
          )}
        </div>
      ) : null}
    </div>
  )
}

function CandidateDetails({ candidate }: { candidate: WeaknessInvestigationCandidate }) {
  const { priority, competing, evidenceSessionIds, observedLifts, corroboratedLifts } = candidate
  const untestedLifts = priority.lifts.filter((lift) => !observedLifts.includes(lift))
  const links = priority.paths.flatMap((path) => path.links)
  const mainLink = links.find((link) => link.rank === 'measured' && link.evidenceIds.length)
  const summary = mainLink?.explanation ?? priority.signals[0]?.summary
  const weakLink =
    links.find((link) => link.rank === 'missing') ?? links.find((link) => link.rank === 'curated')
  return (
    <div className="space-y-3">
      <div className="space-y-1 rounded-xl bg-surface p-3 text-sm text-text-2">
        {corroboratedLifts.length ? (
          <p>
            <strong className="text-text">Multiple signs</strong> ·{' '}
            {corroboratedLifts.map((lift) => LIFT_NAMES[lift]).join(' · ')}
          </p>
        ) : null}
        {observedLifts.some((lift) => !corroboratedLifts.includes(lift)) ? (
          <p>
            <strong className="text-text">Some evidence</strong> ·{' '}
            {observedLifts
              .filter((lift) => !corroboratedLifts.includes(lift))
              .map((lift) => LIFT_NAMES[lift])
              .join(' · ')}
          </p>
        ) : null}
        {untestedLifts.length ? (
          <p>
            <strong className="text-text">Possible transfer to check</strong> ·{' '}
            {untestedLifts.map((lift) => LIFT_NAMES[lift]).join(' · ')}
          </p>
        ) : null}
      </div>
      <div className="rounded-xl border border-line bg-surface p-3 text-sm">
        {summary ? (
          <div>
            <p className="font-semibold">Strongest available evidence</p>
            <p className="mt-1 text-text-2">{summary}</p>
            {evidenceSessionIds.length ? (
              <div className="mt-2">
                <EvidenceSessionLinks ids={evidenceSessionIds} />
              </div>
            ) : null}
          </div>
        ) : null}
        {weakLink ? (
          <div className={cx(summary && 'mt-3 border-t border-line pt-3')}>
            <p className="font-semibold">Link to verify</p>
            <p className="mt-1 text-text-2">
              {weakLink.from} <span aria-hidden>→</span>
              <span className="sr-only"> to </span> {weakLink.to}
            </p>
            <p className="mt-1 text-text-2">{weakLink.explanation}</p>
          </div>
        ) : null}
      </div>
      <GoalEvidenceMap priority={priority} expandPaths showConfidence={false} />
      {competing.length ? (
        <details className="rounded-xl border border-line bg-surface px-3 text-sm">
          <summary className="min-h-11 cursor-pointer py-3 font-semibold">
            What else could explain this?
          </summary>
          <ul className="list-disc space-y-1.5 pb-3 pl-4 text-text-2">
            {competing.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

export function WeaknessInvestigation({
  result,
  initiallyOpen = false,
  activeFocus,
  saving,
  onStart,
}: {
  result: Investigation
  initiallyOpen?: boolean
  activeFocus: boolean
  saving: boolean
  onStart?: (candidate: WeaknessInvestigationCandidate) => void
}) {
  const heading = useId()
  const [open, setOpen] = useState(initiallyOpen)
  const [selectedId, setSelectedId] = useState<string>()
  const [showAll, setShowAll] = useState(false)
  const selected =
    result.candidates.find((candidate) => candidate.id === selectedId) ?? result.candidates[0]
  const check = selected?.check ?? result.nextCheck
  const shownCandidates = showAll
    ? result.candidates
    : result.candidates.slice(0, INITIAL_CANDIDATES)
  if (!result.pendingGoals.length) return null
  return (
    <section
      id="weakness-investigation"
      aria-labelledby={heading}
      className="space-y-3 rounded-2xl border border-line bg-surface-2/65 p-3.5"
    >
      <div className="flex items-start gap-2.5">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
          <Icon name="route" size={20} />
        </div>
        <div className="min-w-0">
          <h3 id={heading} className="font-bold">
            Investigate weak links
          </h3>
          <p className="mt-0.5 text-sm text-text-2">
            {result.candidates.length
              ? 'Trace what may be limiting your lifts and see what to test next.'
              : check
                ? result.hasBaseline
                  ? 'No weak link shows in your log right now.'
                  : 'Start with a comparable baseline for a lift in your goals.'
                : 'Log new comparable sets to reassess the results saved in Focus history.'}
          </p>
        </div>
      </div>
      <AskWeaknessCoach candidateId={open && selectedId ? selected?.id : undefined} primary />
      <details
        open={open}
        onToggle={(event) => {
          if (event.target === event.currentTarget) setOpen(event.currentTarget.open)
        }}
      >
        <summary className="min-h-11 cursor-pointer rounded-lg px-1 py-2.5 text-sm font-semibold text-accent-ink">
          {result.candidates.length
            ? 'Explore evidence and next check'
            : check
              ? 'See the next check'
              : 'How to reassess'}
        </summary>
        {open ? (
          <div className="space-y-3">
            {selected ? (
              <>
                <ol className="space-y-1.5" aria-label="Ranked possible causes">
                  {shownCandidates.map((candidate) => (
                    <li key={candidate.id}>
                      <button
                        type="button"
                        aria-pressed={candidate.id === selected.id}
                        onClick={() => setSelectedId(candidate.id)}
                        className={cx(
                          'flex min-h-14 w-full items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left',
                          candidate.id === selected.id
                            ? 'border-accent-ink bg-accent-soft text-accent-ink'
                            : 'border-line bg-surface text-text',
                        )}
                      >
                        <span className="min-w-0">
                          <span className="block break-words text-sm font-semibold">
                            {candidate.priority.title}
                          </span>
                          <span className="block text-xs text-text-2">
                            {candidate.priority.lifts.map((lift) => LIFT_NAMES[lift]).join(' · ')}
                          </span>
                        </span>
                        <Badge
                          tone={candidate.evidenceLevel === 'corroborated' ? 'accent' : 'neutral'}
                        >
                          {STATUS[candidate.evidenceLevel]}
                        </Badge>
                      </button>
                    </li>
                  ))}
                </ol>
                {result.candidates.length > INITIAL_CANDIDATES ? (
                  <Button
                    variant="quiet"
                    aria-expanded={showAll}
                    onClick={() => {
                      if (
                        showAll &&
                        !result.candidates.slice(0, INITIAL_CANDIDATES).includes(selected)
                      )
                        setSelectedId(undefined)
                      setShowAll(!showAll)
                    }}
                  >
                    {showAll
                      ? 'Show fewer possible causes'
                      : `Show all ${result.candidates.length} possible causes`}
                  </Button>
                ) : null}
              </>
            ) : (
              <p className="text-sm text-text-2">
                {result.hasBaseline
                  ? `One shows when a supporting exercise falls behind its own level, or when hard sets slow in the same place twice. APEX keeps checking for ${result.pendingGoals.join(' and ')}.`
                  : `Once you log comparable working sets, APEX can check how progress on supporting movements relates to ${result.pendingGoals.join(' and ')}.`}
              </p>
            )}
            {check ? <InvestigationCheckDetails check={check} /> : null}
            {selected && check?.measurements.length && onStart ? (
              <Button
                block
                variant="secondary"
                icon={check.stage === 'transfer' ? 'target' : 'flaskConical'}
                loading={saving}
                onClick={() => onStart(selected)}
              >
                {check.stage === 'transfer' ? 'Start targeted 4-week focus' : 'Start this check'}
              </Button>
            ) : activeFocus ? (
              <p className="text-sm text-text-2">
                Finish your current focus before starting a new check.
              </p>
            ) : null}
            {selected ? <CandidateDetails key={selected.id} candidate={selected} /> : null}
          </div>
        ) : null}
      </details>
    </section>
  )
}
