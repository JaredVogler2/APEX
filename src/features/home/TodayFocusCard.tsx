import { Link } from '../../app/router'
import { useFocusSamples } from '../../app/useTrainingFocus'
import type { TrainingFocus } from '../../data/records'
import { trainingFocusDose } from '../../domain/strength/focusReview'
import { formatLocalDate, type LocalDate } from '../../domain/time/time'
import { Icon } from '../../ui/Icon'

export function TodayFocusCard({ focus, asOf }: { focus: TrainingFocus; asOf: LocalDate }) {
  const maintenance = focus.status === 'closed'
  const samples = useFocusSamples(maintenance ? null : focus, asOf, false)
  const dose = samples ? trainingFocusDose({ ...samples, focus, asOf }) : null
  const paused = focus.status === 'paused'
  const reviewDue = !paused && asOf >= focus.reviewOn
  const checking = focus.investigation?.stage === 'check'
  const status = maintenance
    ? 'Maintenance check due'
    : paused
      ? checking ? 'Check paused' : 'Focus paused'
      : reviewDue
        ? checking ? 'Review your weakness check' : 'Review your focus'
        : checking ? 'Weakness check' : 'Training focus'

  return (
    <Link to={{ name: 'progress', ...(checking ? { investigation: true } : {}) }} className="card mt-4 flex min-h-16 items-center gap-3 p-3.5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-ink">
        <Icon name={paused ? 'pause' : reviewDue ? 'clipboardList' : 'target'} size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold text-accent-ink">{status}</span>
        <span className="block font-semibold">{focus.title}</span>
        <span className="block text-[13px] text-text-2">
          {dose && dose.plannedSets > 0
            ? `${dose.completedSets} of ${dose.plannedSets} scheduled sets logged · `
            : ''}
          {maintenance
            ? 'Open your focus history'
            : paused
              ? checking ? 'Open your check to resume' : 'Open your focus to resume'
              : reviewDue
                ? checking ? 'See what the logged checks show' : 'Compare your baseline and follow-up'
                : `Review ${formatLocalDate(focus.reviewOn)}`}
        </span>
      </span>
      <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
    </Link>
  )
}
