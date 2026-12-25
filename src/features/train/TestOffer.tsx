import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { changeForToday } from '../../app/planActions'
import type { PlannerState } from '../../app/usePlanner'
import { RepoError } from '../../data/errors'
import { declinePlanEdit, undoPlanEdit } from '../../data/repositories/planEdits'
import { exerciseName, inSentence } from '../../domain/catalog/catalog'
import { inWords } from '../../domain/planner/fixes'
import { checkKey } from '../../domain/planner/suggest'
import { comparedWith, SUPPORT_LIFTS } from '../../domain/strength/ratios'
import { Button } from '../../ui/Button'
import { useToast } from '../../ui/Toast'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'

/** One short test in today's workout, to compare a lift with the others. Never added on its own. */
export function TestOffer({ state, headingLevel = 3 }: { state: PlannerState; headingLevel?: 3 | 4 }) {
  const { ctx } = useDb()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const { test } = state
  if (!test) return null
  const Heading = `h${headingLevel}` as 'h3' | 'h4'
  const name = exerciseName(test.exerciseId)
  const points = SUPPORT_LIFTS.find((s) => s.exerciseId === test.exerciseId)?.points ?? 'a weak link'
  const main = comparedWith({ kind: 'support', lift: test.lift })

  async function run(action: () => Promise<() => Promise<void>>, message: string) {
    setBusy(true)
    try {
      const undo = await action()
      toast({ message, action: { label: 'Undo', run: undo } })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save that. Try again.', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }
  const decline = () =>
    run(async () => {
      const said = await declinePlanEdit(ctx(), { ...test.edit, purpose: 'weakness', origin: 'limiter', title: `No test for ${name}`, reason: '', suggestionKey: checkKey(test.exerciseId) })
      return () => undoPlanEdit(ctx(), { createdId: said.id, endedIds: [] })
    }, 'Okay. APEX won’t suggest this test again for 8 weeks.')

  return (
    <div className="space-y-3 rounded-2xl border border-line p-3" data-testid="test-offer">
      <div className="flex items-start gap-3">
        <ExerciseThumbnail id={test.exerciseId} />
        <div className="min-w-0 flex-1">
          <Heading className="text-[16px] font-bold leading-snug">{`Test your ${inSentence(name)} ${test.again ? 'once more' : 'today'}`}</Heading>
          <p className="mt-0.5 text-[14px] text-text-2">
            {test.again ? 'The first test came out low. A second one shows whether that was a one-off.' : `One set of 5 to compare with your ${main}. A low result points to ${points}.`}
          </p>
          <p className="num mt-1 text-[14px] text-text-2">
            About {test.minutes} minutes{test.instead.length ? `, in place of ${inWords(test.instead)} today.` : ', and everything else still fits.'}
          </p>
        </div>
      </div>
      <div className="flex gap-2">
        <Button variant="primary" className="min-h-11 flex-1" loading={busy} onClick={() => void run(() => changeForToday(ctx(), state, [test.edit]), `${name} test added to today’s workout.`)}>Add to today</Button>
        <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => void decline()}>Not now</Button>
      </div>
    </div>
  )
}
