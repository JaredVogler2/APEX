import { useDb } from '../../app/db-context'
import { changeForToday, declineChange } from '../../app/planActions'
import type { PlannerState } from '../../app/usePlanner'
import { exerciseName, inSentence } from '../../domain/catalog/catalog'
import { inWords } from '../../domain/planner/fixes'
import { checkKey } from '../../domain/planner/suggest'
import { comparedWith, SUPPORT_LIFTS } from '../../domain/strength/ratios'
import { DecisionCard } from './DecisionCard'

/** One short test in today's workout, to compare a lift with the others. Never added on its own. */
export function TestOffer({ state, headingLevel }: { state: PlannerState; headingLevel?: 3 | 4 }) {
  const { ctx } = useDb()
  const { test } = state
  if (!test) return null
  const name = exerciseName(test.exerciseId)
  const points = SUPPORT_LIFTS.find((s) => s.exerciseId === test.exerciseId)?.points ?? 'a weak link'
  const main = comparedWith({ kind: 'support', lift: test.lift })
  return (
    <DecisionCard
      testId="test-offer"
      headingLevel={headingLevel}
      exerciseId={test.exerciseId}
      title={`Test your ${inSentence(name)} ${test.again ? 'once more' : 'today'}`}
      detail={test.again ? 'The first test came out low. A second one shows whether that was a one-off.' : `One set of 5 to compare with your ${main}. A low result points to ${points}.`}
      yes={{ label: 'Add to today', done: `${name} test added to today’s workout.`, run: () => changeForToday(ctx(), state, [test.edit]) }}
      no={{
        label: 'Not now',
        done: 'Okay. APEX won’t suggest this test again for 8 weeks.',
        run: () => declineChange(ctx(), { ...test.edit, purpose: 'weakness', origin: 'limiter', title: `No test for ${name}`, reason: '', suggestionKey: checkKey(test.exerciseId) }),
      }}
    >
      <p className="num text-[14px] text-text-2">
        About {test.minutes} minutes{test.instead.length ? `, in place of ${inWords(test.instead)} today.` : ', and everything else still fits.'}
      </p>
    </DecisionCard>
  )
}
