import type { PlannedSet } from '../../data/records'
import type { CatalogExercise } from '../../domain/catalog/types'
import type { SlotProgress } from '../../domain/session/state'
import { fromKg, toKg } from '../../domain/units/mass'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { radioKeys, radioTab } from '../../ui/primitives'
import { Stepper } from '../../ui/Stepper'
import { SET_TYPE_LABEL, targetLabel, type Draft } from './draft'
import { HoldDial, HoldSeconds } from './HoldTimer'
import type { LoadingContext } from './loading'

/** What is about to be logged, prefilled from the plan: most sets need no change at all. */
export function SetInputs({
  ex,
  loading,
  draft,
  setDraft,
  planned,
  progress,
  holdStart,
  onHoldAgain,
  onSetType,
}: {
  ex: CatalogExercise
  loading: LoadingContext
  draft: Draft
  setDraft: (d: Draft) => void
  planned: PlannedSet | null
  progress: SlotProgress
  /** When the running hold starts or started; null while the clock is stopped. */
  holdStart: number | null
  onHoldAgain?: (() => void) | undefined
  onSetType: () => void
}) {
  const target = planned ? targetLabel(planned, loading.unit) : null
  return (
    <>
      <div className="flex min-h-11 items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="num text-[15px] font-bold leading-tight">
            {progress.nextIndex !== null ? `Set ${progress.logged + 1} of ${progress.planned}` : `Extra set ${progress.logged + 1}`}
          </p>
          <p className="num text-[13px] leading-tight text-text-2">
            {target ? <>Target <span className="font-semibold text-text">{target}</span></> : progress.planned ? 'Log what you do' : 'No plan — log what you do'}
          </p>
        </div>
        <button type="button" onClick={onSetType} className="flex min-h-11 shrink-0 items-center gap-1 rounded-full bg-surface-2 px-3 text-[13px] font-semibold">
          <span className="sr-only">Set type: </span>{SET_TYPE_LABEL[draft.setType]} <Icon name="chevronDown" size={14} />
        </button>
      </div>
      {ex.laterality === 'unilateral' ? (
        <div role="radiogroup" aria-label="Side" className="grid grid-cols-2 rounded-2xl bg-surface-2 p-1">
          {(['left', 'right'] as const).map((side, i) => (
            <button
              key={side}
              type="button"
              role="radio"
              aria-checked={draft.side === side}
              tabIndex={radioTab(draft.side === side, draft.side !== 'both', i === 0)}
              onKeyDown={radioKeys}
              onClick={() => setDraft({ ...draft, side })}
              className={cx('min-h-11 rounded-xl text-[15px] font-semibold', draft.side === side ? 'bg-surface shadow-sm' : 'text-text-2')}
            >
              {side === 'left' ? 'Left' : 'Right'}
            </button>
          ))}
        </div>
      ) : null}
      {holdStart === null ? <LoadControl ex={ex} loading={loading} draft={draft} setDraft={setDraft} /> : null}
      {draft.setType === 'timed' ? (
        <>
          <HoldDial startAt={holdStart} target={planned?.targetDurationSec ?? ex.resilience?.holdSec ?? null} value={draft.hold} />
          {holdStart === null ? <HoldSeconds value={draft.hold} onChange={(hold) => setDraft({ ...draft, hold })} onAgain={onHoldAgain} /> : null}
        </>
      ) : (
        <>
          <Stepper value={draft.reps} onChange={(v) => setDraft({ ...draft, reps: v })} step={1} min={0} max={100} label="Reps" unit="reps" decimals={0} testId="reps-stepper" allowNull />
          {draft.setType === 'warmup' ? (
            <p className="flex min-h-11 items-center justify-center text-[13px] text-text-2">Keep warm-ups easy. No need to rate them.</p>
          ) : (
            <div className="flex items-center gap-1.5" role="group" aria-label="Reps in reserve (optional)">
              <span className="w-12 shrink-0 text-[12px] font-semibold leading-tight text-text-2">Reps left</span>
              {[0, 1, 2, 3, 4, 5].map((r) => (
                <button
                  key={r}
                  type="button"
                  aria-pressed={draft.rir === r}
                  aria-label={`${r}${r === 5 ? ' or more' : ''} reps in reserve`}
                  onClick={() => setDraft({ ...draft, rir: draft.rir === r ? null : r })}
                  className={cx('num min-h-11 flex-1 rounded-xl text-[15px] font-semibold', draft.rir === r ? 'bg-text text-bg' : 'bg-surface-2 text-text-2')}
                >
                  {r === 5 ? '5+' : r}
                </button>
              ))}
            </div>
          )}
        </>
      )}
    </>
  )
}

function LoadControl({ ex, loading, draft, setDraft }: { ex: CatalogExercise; loading: LoadingContext; draft: Draft; setDraft: (d: Draft) => void }) {
  if (ex.loadConvention === 'none') return null
  if (ex.loadConvention === 'band') {
    return (
      <div className="flex gap-1.5" role="group" aria-label="Band">
        {['Light', 'Medium', 'Heavy', 'X-heavy'].map((b) => (
          <button
            key={b}
            type="button"
            aria-pressed={draft.band === b}
            onClick={() => setDraft({ ...draft, band: b })}
            className={cx('min-h-11 flex-1 rounded-xl text-[14px] font-semibold', draft.band === b ? 'bg-text text-bg' : 'bg-surface-2 text-text-2')}
          >
            {b}
          </button>
        ))}
      </div>
    )
  }
  if (ex.loadConvention === 'assistance') {
    return (
      <Stepper
        value={draft.assistance}
        onChange={(v) => setDraft({ ...draft, assistance: v })}
        step={loading.step}
        min={0}
        max={500}
        label="Assistance"
        unit={`${loading.unit} assistance · lower is harder`}
        allowNull
      />
    )
  }
  const sol = draft.load !== null ? loading.plates(draft.load) : null
  const other = loading.unit === 'lb' ? 'kg' : 'lb'
  return (
    <div>
      <Stepper
        value={draft.load}
        onChange={(v) => setDraft({ ...draft, load: v })}
        onStep={(dir) => loading.next(draft.load, dir)}
        step={loading.step}
        min={0}
        max={2000}
        label={ex.loadConvention === 'bodyweight-plus' ? 'Added weight' : 'Weight'}
        allowNull={ex.loadConvention !== 'bodyweight-plus'}
        testId="load-stepper"
      />
      <p className="num -mt-1 text-center text-[13px] text-text-2" aria-live="polite">
        <span className="font-semibold">
          {loading.unit}
          {ex.loadConvention === 'per-hand' ? ' per hand' : ex.loadConvention === 'bodyweight-plus' ? ' added' : ''}
        </span>
        {sol
          ? ` · ${sol.perSide.length ? `${sol.perSide.join(' + ')} per side` : 'empty bar'}${sol.exact ? '' : ` (loads ${sol.total} ${loading.unit})`}`
          : null}
        {draft.load !== null && draft.load > 0 ? ` · ≈ ${Math.round(fromKg(toKg(draft.load, loading.unit), other) * 10) / 10} ${other}` : null}
      </p>
    </div>
  )
}
