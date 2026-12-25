import { useEffect, useRef } from 'react'
import type { SetLog, Slot } from '../../data/records'
import type { CatalogExercise } from '../../domain/catalog/types'
import type { MassUnit } from '../../domain/units/mass'
import { cx } from '../../ui/cx'
import { formatLoggedSet } from '../../ui/formatLoggedSet'
import { Icon } from '../../ui/Icon'
import { chipCaption, loggedChip, plannedChip, targetLabel } from './draft'

const CHIP = 'flex min-h-11 min-w-14 flex-col items-center justify-center rounded-xl border px-2.5 py-1'

function LoggedChip({ set, index, unit, onEdit }: { set: SetLog; index: number; unit: MassUnit; onEdit: (set: SetLog) => void }) {
  const caption = chipCaption(set.setType, index)
  const missed = set.reps === 0
  return (
    <button
      type="button"
      onClick={() => onEdit(set)}
      aria-haspopup="dialog"
      aria-label={`${caption}${caption.startsWith('Set') ? '' : `, set ${index + 1}`}: ${formatLoggedSet(set, unit)}, logged. Edit`}
      className={cx(CHIP, 'border-transparent bg-surface-2')}
    >
      <span className={cx('flex items-center gap-0.5 text-[11px] font-semibold leading-tight', missed ? 'text-warn' : 'text-good')}>
        <Icon name={missed ? 'x' : 'check'} size={11} strokeWidth={3.5} /> {missed ? 'Missed' : caption}
      </span>
      <span className="num whitespace-nowrap text-[14px] font-bold leading-tight">{loggedChip(set, unit)}</span>
    </button>
  )
}

/** Every set of the exercise in one row: what was done, the one being done, and what is planned. */
export function SetStrip({
  slot,
  ex,
  sets,
  unit,
  onEdit,
  onPlanned,
  onAdd,
}: {
  slot: Slot
  ex: CatalogExercise
  /** Sets logged for this exercise, oldest first. */
  sets: SetLog[]
  unit: MassUnit
  onEdit: (set: SetLog) => void
  onPlanned: (index: number) => void
  onAdd: () => void
}) {
  const list = useRef<HTMLOListElement>(null)
  useEffect(() => {
    const current = list.current?.querySelector<HTMLElement>('[aria-current]')
    // The set before stays in view: it says what the next one follows.
    const from = (current?.previousElementSibling as HTMLElement | null) ?? current
    if (list.current) list.current.scrollTo({ left: from ? from.offsetLeft - 16 : list.current.scrollWidth })
  }, [slot.id, sets.length])
  return (
    <ol ref={list} aria-label={`Sets of ${ex.name}`} className="no-scrollbar relative -mx-4 mt-2.5 flex gap-1.5 overflow-x-auto scroll-smooth px-4 py-0.5">
      {sets.map((s, i) => (
        <li key={s.id} className="shrink-0"><LoggedChip set={s} index={i} unit={unit} onEdit={onEdit} /></li>
      ))}
      {slot.prescription.slice(sets.length).map((p, n) => {
        const i = sets.length + n
        const caption = chipCaption(p.setType, i)
        return (
          <li key={i} className="shrink-0" aria-current={n === 0 ? 'step' : undefined}>
            <button
              type="button"
              onClick={() => onPlanned(i)}
              aria-haspopup="dialog"
              aria-label={`${caption}${caption.startsWith('Set') ? '' : `, set ${i + 1}`}: ${targetLabel(p, unit) ?? 'no target'}, ${n === 0 ? 'now' : 'planned'}. Change`}
              className={cx(CHIP, n === 0 ? 'border-2 border-accent-bright bg-accent-soft' : 'border-line bg-surface text-text-2')}
            >
              <span className={cx('text-[11px] font-semibold leading-tight', n === 0 && 'text-accent-ink')}>{caption}</span>
              <span className="num whitespace-nowrap text-[14px] font-semibold leading-tight">{plannedChip(p, ex.loadConvention, unit)}</span>
            </button>
          </li>
        )
      })}
      <li className="shrink-0">
        <button type="button" onClick={onAdd} aria-label="Add a set" className={cx(CHIP, 'min-w-11 border-dashed border-line text-text-2')}>
          <Icon name="plus" size={18} />
        </button>
      </li>
    </ol>
  )
}

/** The sets of one finished exercise, each one tap away from a correction. */
export function LoggedSets({ name, sets, unit, onEdit }: { name: string; sets: SetLog[]; unit: MassUnit; onEdit: (set: SetLog) => void }) {
  return (
    <ul aria-label={`Sets of ${name}`} className="mt-1.5 flex flex-wrap gap-1.5">
      {sets.map((s, i) => <li key={s.id}><LoggedChip set={s} index={i} unit={unit} onEdit={onEdit} /></li>)}
    </ul>
  )
}
