import type { SetLog, Slot } from '../../data/records'
import type { CatalogExercise } from '../../domain/catalog/types'
import { LOAD_CONVENTION_LABEL } from '../../domain/lifts/comparable'
import { formatLocalDate } from '../../domain/time/time'
import type { MassUnit } from '../../domain/units/mass'
import { IconButton } from '../../ui/Button'
import { formatLoggedSet } from '../../ui/formatLoggedSet'
import { Icon } from '../../ui/Icon'
import { Badge } from '../../ui/primitives'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'
import type { LoadingContext } from './loading'

const ROLE: Record<Slot['role'], string> = { main: 'Main lift', secondary: 'Supporting', accessory: 'Accessory', resilience: 'Tendon & stability' }

const effort = (s: SetLog) => `${s.rir != null ? ` @ RIR ${s.rir}` : s.rpe != null ? ` @ RPE ${s.rpe}` : ''}${s.reps === 0 ? ' (missed)' : s.failedReps ? ` · ${s.failedReps} missed` : ''}`

/**
 * The exercise and what was done last time. Why it is here and how it is judged only show before its
 * first set; after that the room goes to the sets.
 */
export function ExerciseHeader({
  ex,
  slot,
  started,
  lastComparable,
  loading,
  unit,
  draftSource,
  standardLabel,
  onGuide,
  onSwap,
  onMachine,
}: {
  ex: CatalogExercise
  slot: Slot
  started: boolean
  lastComparable: SetLog | null
  loading: LoadingContext | null
  unit: MassUnit
  draftSource: string
  standardLabel: string | null
  onGuide: () => void
  onSwap: () => void
  onMachine: () => void
}) {
  return (
    <section aria-labelledby="ex-name">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onGuide}
          aria-label={`How to do ${ex.name}`}
          aria-haspopup="dialog"
          className="flex min-h-11 min-w-14 shrink-0 flex-col items-center justify-center overflow-hidden rounded-xl border border-line bg-surface-2 text-accent-ink"
        >
          <ExerciseThumbnail id={ex.id} className="rounded-none border-0" />
          <span className="text-[11px] font-semibold leading-[1.125rem]">How to</span>
        </button>
        <div className="min-w-0 flex-1">
          <h1 id="ex-name" className="text-[22px] font-bold leading-tight">{ex.name}</h1>
          <p className="num mt-0.5 text-[14px] leading-snug text-text-2">
            {lastComparable ? (
              <>
                Last: {formatLoggedSet(lastComparable, unit)}
                {effort(lastComparable)}&nbsp;· <span className="whitespace-nowrap">{formatLocalDate(lastComparable.localDate)}</span>
              </>
            ) : (
              'No comparable sets yet'
            )}
          </p>
        </div>
        <IconButton icon="arrowLeftRight" label="Swap exercise" onClick={onSwap} variant="secondary" />
      </header>
      {started ? null : (
        <>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <Badge tone={slot.role === 'main' ? 'accent' : slot.role === 'resilience' ? 'info' : 'neutral'}>{ROLE[slot.role]}</Badge>
            {standardLabel ? <Badge>{standardLabel}</Badge> : null}
            {slot.focusId ? <Badge tone="accent">Training focus</Badge> : null}
            {slot.test ? <Badge tone="accent">Test set</Badge> : null}
            {ex.loadConvention !== 'total' && ex.loadConvention !== 'stack' && ex.loadConvention !== 'plate-loaded' ? <Badge>{LOAD_CONVENTION_LABEL[ex.loadConvention]}</Badge> : null}
          </div>
          {slot.rationale ? <p className="mt-1.5 text-[14px] leading-snug text-text-2">{slot.rationale}</p> : null}
          {draftSource === 'baseline' ? <p className="mt-1.5 text-[13px] text-text-2">Starting weight estimated from your self-reported set (rounded down). Adjust freely.</p> : null}
          {draftSource === 'none' && !slot.rationale && ex.loadConvention !== 'none' && ex.tracking === 'reps' ? (
            <p className="mt-1.5 text-[13px] text-text-2">No history yet — pick a weight you could lift for the target reps with 2–3 to spare.</p>
          ) : null}
        </>
      )}
      {ex.comparability === 'equipment-instance' ? (
        <button type="button" onClick={onMachine} className="mt-2 flex min-h-11 items-center gap-1.5 rounded-xl bg-surface-2 px-3 text-[13px] font-semibold">
          <Icon name="slidersHorizontal" size={15} /> {loading?.equipment ? loading.describe : 'Choose machine'} <Icon name="chevronDown" size={14} />
        </button>
      ) : null}
    </section>
  )
}
