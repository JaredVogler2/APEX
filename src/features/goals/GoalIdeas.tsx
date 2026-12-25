import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { USUAL_RULES, type GoalDraft } from '../../app/goalActions'
import { putAside } from '../../app/limiterActions'
import { ideaHideKey } from '../../app/useGoals'
import type { GoalIdea } from '../../domain/goals/ideas'
import { goalTitle } from '../../domain/goals/words'
import { formatMonth } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { useToast } from '../../ui/Toast'
import { GOAL_ICON } from './GoalRow'

const NOT_NOW_DAYS = 60

/** A goal worth setting, with the reason. "Set this goal" opens the sheet, so nothing is saved unseen. */
export function GoalIdeaCard({ idea, onPick }: { idea: GoalIdea; onPick: (d: GoalDraft) => void }) {
  const { ctx } = useDb()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  return (
    <div className="space-y-3 rounded-2xl border border-line p-3" data-testid="goal-idea">
      <div>
        <p className="flex items-center gap-2 font-bold">
          <Icon name={GOAL_ICON[idea.goal.kind]} size={18} className="shrink-0 text-accent-ink" />
          {goalTitle(idea.goal)}{idea.targetDate ? ` by ${formatMonth(idea.targetDate)}` : ''}
        </p>
        <p className="mt-1 text-[14px] text-text-2">{idea.why}</p>
      </div>
      <div className="flex gap-2">
        <Button variant="secondary" className="min-h-11 flex-1" onClick={() => onPick({ content: idea.goal, targetDate: idea.targetDate, rules: USUAL_RULES })}>Set this goal</Button>
        <Button
          variant="ghost"
          className="min-h-11"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            const undo = await putAside(ctx(), ideaHideKey(idea.key), NOT_NOW_DAYS)
            toast({ message: 'Okay. APEX won’t suggest this for a while.', action: { label: 'Undo', run: undo } })
          }}
        >
          Not now
        </Button>
      </div>
    </div>
  )
}
