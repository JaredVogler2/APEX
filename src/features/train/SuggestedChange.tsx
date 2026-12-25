import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { acceptChange, type PlanView } from '../../app/planActions'
import { RepoError } from '../../data/errors'
import { declinePlanEdit, undoPlanEdit } from '../../data/repositories/planEdits'
import type { SuggestedEdit } from '../../domain/planner/suggest'
import { Button } from '../../ui/Button'
import { useToast } from '../../ui/Toast'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'

interface SuggestedChangeProps {
  edit: SuggestedEdit
  view: Pick<PlanView, 'baseTemplate'>
  headingLevel?: 3 | 4
  /** For places that already show why, with the numbers. */
  brief?: boolean
}

/** One suggested plan change: what, why, the numbers behind it, and a yes or no. */
export function SuggestedChange({ edit, view, headingLevel = 3, brief = false }: SuggestedChangeProps) {
  const { ctx } = useDb()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const Heading = `h${headingLevel}` as 'h3' | 'h4'
  const { title } = edit
  const why = brief ? edit.cost : `${edit.reason} ${edit.cost}`.trim()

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
  const accept = () => run(() => acceptChange(ctx(), view, edit), `In your plan. APEX checks it again in ${Math.round(edit.reviewDays / 7)} weeks.`)
  const decline = () =>
    run(async () => {
      const said = await declinePlanEdit(ctx(), edit)
      return () => undoPlanEdit(ctx(), { createdId: said.id, endedIds: [] })
    }, 'Okay. APEX won’t suggest this again for 8 weeks.')

  return (
    <div className="space-y-3 rounded-2xl border border-line p-3" data-testid="suggested-change">
      <div className="flex items-start gap-3">
        <ExerciseThumbnail id={edit.withExerciseId ?? edit.exerciseId} />
        <div className="min-w-0 flex-1">
          <Heading className="text-[16px] font-bold leading-snug">{title}</Heading>
          {why ? <p className="mt-0.5 text-[14px] text-text-2">{why}</p> : null}
        </div>
      </div>
      {!brief && edit.evidence.length ? (
        <dl className="num grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-[14px]">
          {edit.evidence.map((e) => (
            <div key={e.label} className="contents">
              <dt className="text-text-2">{e.label}</dt>
              <dd className="text-right font-semibold">{e.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <div className="flex gap-2">
        <Button variant="primary" className="min-h-11 flex-1" loading={busy} onClick={() => void accept()}>Add to my plan</Button>
        <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => void decline()}>Not now</Button>
      </div>
    </div>
  )
}
