import type { SetLog, Slot } from '../../data/records'
import { getExercise } from '../../domain/catalog/catalog'
import type { MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { EmptyState } from '../../ui/primitives'
import { LoggedSets } from './SetStrip'

/** Nothing left on the plan: what was done, open to corrections, and what could still be added. */
export function AllDone({ slots, sets, unit, onEdit, onAdd, onMore }: { slots: Slot[]; sets: SetLog[]; unit: MassUnit; onEdit: (set: SetLog) => void; onAdd: () => void; onMore: (slot: Slot) => void }) {
  if (!slots.length)
    return (
      <EmptyState icon="dumbbell" title="Add your first exercise" action={<Button variant="primary" size="lg" icon="plus" onClick={onAdd}>Add exercise</Button>}>
        Search the library and log sets as you go.
      </EmptyState>
    )
  const done = slots.flatMap((slot) => {
    const own = sets.filter((s) => s.slotId === slot.id)
    return own.length ? [{ slot, own, name: getExercise(slot.exerciseId)?.name ?? 'Exercise' }] : []
  })
  const last = done.filter((d) => d.slot.status !== 'skipped').at(-1)
  return (
    <>
      <EmptyState icon="circleCheck" title="Every planned exercise is done">
        Add something else, or finish to see your summary.
      </EmptyState>
      {done.length ? (
        <section aria-label="What you did" className="space-y-3 pb-3">
          {done.map(({ slot, own, name }) => (
            <div key={slot.id}>
              <h2 className="text-[15px] font-semibold">{name}</h2>
              <LoggedSets name={name} sets={own} unit={unit} onEdit={onEdit} />
            </div>
          ))}
          <p className="text-[13px] text-text-2">Tap a set to correct it or add how it felt.</p>
        </section>
      ) : null}
      <div className="flex flex-wrap gap-2 pb-4">
        <Button variant="secondary" icon="plus" onClick={onAdd}>Add exercise</Button>
        {last ? <Button variant="ghost" onClick={() => onMore(last.slot)}>One more set of {last.name}</Button> : null}
      </div>
    </>
  )
}
