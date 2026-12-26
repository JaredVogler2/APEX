import { useDb } from '../../app/db-context'
import { acceptChange, declineChange, type PlanView } from '../../app/planActions'
import type { SuggestedEdit } from '../../domain/planner/suggest'
import { DecisionCard, EvidenceRows } from './DecisionCard'

interface SuggestedChangeProps {
  edit: SuggestedEdit
  view: Pick<PlanView, 'baseTemplate'>
  headingLevel?: 3 | 4
  /** For places that already show why, with the numbers. */
  brief?: boolean
}

/** One suggested plan change: what, why, the numbers behind it, and a yes or no. */
export function SuggestedChange({ edit, view, headingLevel, brief = false }: SuggestedChangeProps) {
  const { ctx } = useDb()
  return (
    <DecisionCard
      testId="suggested-change"
      headingLevel={headingLevel}
      exerciseId={edit.withExerciseId ?? edit.exerciseId}
      title={edit.title}
      detail={brief ? edit.cost : `${edit.reason} ${edit.cost}`.trim()}
      yes={{ label: 'Add to my plan', done: `In your plan. APEX checks it again in ${Math.round(edit.reviewDays / 7)} weeks.`, run: () => acceptChange(ctx(), view, edit) }}
      no={{ label: 'Not now', done: 'Okay. APEX won’t suggest this again for 8 weeks.', run: () => declineChange(ctx(), edit) }}
    >
      {brief ? null : <EvidenceRows rows={edit.evidence} />}
    </DecisionCard>
  )
}
