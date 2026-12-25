import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import type { PlannedSet, Slot } from '../../data/records'
import { updateSlotPrescription } from '../../data/repositories/sessions'
import type { MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { SET_TYPE_LABEL, targetLabel } from './draft'

/** Changes the sets still to do, with a way back. */
export function useChangeSets() {
  const { ctx } = useDb()
  const toast = useToast()
  return async (slot: Slot, next: PlannedSet[], message: string) => {
    try {
      await updateSlotPrescription(ctx(), slot.id, next)
      toast({ message, action: { label: 'Undo', run: async () => void (await updateSlotPrescription(ctx(), slot.id, slot.prescription, slot.fullPrescription)) } })
      return true
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not change the sets.', tone: 'bad' })
      return false
    }
  }
}

/** One set that is still to come: go straight to it, or leave it out. */
export function PlannedSetSheet({ slot, index, logged, unit, onClose, onSkip }: { slot: Slot; index: number | null; logged: number; unit: MassUnit; onClose: () => void; onSkip: () => void }) {
  const change = useChangeSets()
  const set = index === null ? undefined : slot.prescription[index]
  if (index === null || !set || index < logged) return null
  const before = index - logged
  const only = slot.prescription.length === 1
  const apply = async (next: PlannedSet[], message: string) => {
    if (await change(slot, next, message)) onClose()
  }
  return (
    <Sheet open onClose={onClose} title={`Set ${index + 1} of ${slot.prescription.length}`}>
      <div className="space-y-2 pb-2">
        <p className="num pb-1 text-[15px] text-text-2">
          {SET_TYPE_LABEL[set.setType]}
          {targetLabel(set, unit) ? ` · ${targetLabel(set, unit)}` : ''}
        </p>
        {before > 0 ? (
          <Button variant="secondary" size="lg" block icon="skipForward" onClick={() => void apply([...slot.prescription.slice(0, logged), ...slot.prescription.slice(index)], before === 1 ? 'Went on without the set before it.' : `Went on without the ${before} sets before it.`)}>
            Do this set next
          </Button>
        ) : null}
        {only ? (
          <Button variant="secondary" size="lg" block icon="skipForward" onClick={onSkip}>
            Skip this exercise
          </Button>
        ) : (
          <Button variant="secondary" size="lg" block icon="x" onClick={() => void apply(slot.prescription.filter((_, i) => i !== index), 'Set left out.')}>
            Leave this set out
          </Button>
        )}
        {before > 0 ? <p className="text-[13px] text-text-2">“Do this set next” leaves out {before === 1 ? 'the set' : `the ${before} sets`} before it.</p> : null}
      </div>
    </Sheet>
  )
}
