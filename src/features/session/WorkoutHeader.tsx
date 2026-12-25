import { useEffect, useRef } from 'react'
import type { SetLog, Slot } from '../../data/records'
import { getExercise } from '../../domain/catalog/catalog'
import { slotProgress } from '../../domain/session/state'
import { formatDuration } from '../../domain/time/time'
import { IconButton } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon, type IconName } from '../../ui/Icon'
import type { IntentCall } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'

/** Time, exercises, pause and cancel. Two rows, so the set being done keeps the screen. */
export function WorkoutHeader({
  title,
  elapsed,
  remaining,
  budgetMin,
  overMin,
  paused,
  readOnly,
  slots,
  sets,
  activeId,
  intents,
  onMinimize,
  onTime,
  onMenu,
  onPause,
  onCancel,
  onOpen,
  onAdd,
}: {
  title: string
  elapsed: number
  remaining: number
  budgetMin: number
  /** Minutes over the planned time; 0 while the workout fits. */
  overMin: number
  paused: boolean
  readOnly: boolean
  slots: Slot[]
  sets: SetLog[]
  activeId: string | null
  intents: IntentCall[]
  onMinimize: () => void
  onTime: () => void
  onMenu: () => void
  onPause: () => void
  onCancel: () => void
  onOpen: (slot: Slot) => void
  onAdd: () => void
}) {
  const nav = useRef<HTMLElement>(null)
  useEffect(() => {
    const active = nav.current?.querySelector<HTMLElement>('[aria-current]')
    if (nav.current && active) nav.current.scrollTo({ left: active.offsetLeft - 12 })
  }, [activeId])
  return (
    <header className="safe-top sticky top-0 z-20 border-b border-line bg-bg/95 px-3 pb-2 backdrop-blur [--pad-top:0.375rem]">
      <div className="flex items-center gap-1">
        <IconButton icon="chevronDown" label="Minimize workout" onClick={onMinimize} />
        <button type="button" aria-haspopup="dialog" disabled={readOnly} onClick={onTime} className="min-h-11 min-w-0 flex-1 text-center">
          <span className="block truncate text-[15px] font-semibold leading-tight">{title}</span>
          <span className={cx('num flex items-center justify-center gap-1 text-[13px] leading-tight', overMin ? 'font-semibold text-warn' : 'text-text-2')}>
            {paused ? (
              `Paused · ${formatDuration(elapsed)} active`
            ) : (
              <>
                <span className="min-w-0 truncate">
                  {formatDuration(elapsed)} · {remaining > 0 ? `~${Math.max(1, Math.round(remaining / 60))} min left` : 'plan complete'}
                  {overMin ? ` · ${overMin} over` : remaining > 0 ? <span className="max-[359px]:hidden"> of {budgetMin} min</span> : null}
                </span>
                <Icon name="chevronDown" size={12} className="shrink-0" />
              </>
            )}
          </span>
          <span className="sr-only">Change the time</span>
        </button>
        <AskApex variant="icon" intents={intents} />
        <IconButton icon="ellipsis" label="Workout menu" disabled={readOnly} onClick={onMenu} />
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <nav ref={nav} aria-label="Exercises in this workout" className="no-scrollbar relative -ml-1 flex min-w-0 flex-1 gap-1.5 overflow-x-auto scroll-smooth py-0.5 pl-1">
          {slots.map((s) => {
            const p = slotProgress(s, sets)
            const active = s.id === activeId
            return (
              <button
                key={s.id}
                type="button"
                disabled={readOnly}
                aria-current={active ? 'step' : undefined}
                onClick={() => onOpen(s)}
                className={cx(
                  'flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold',
                  active ? 'border-text bg-text text-bg' : 'border-line bg-surface text-text-2',
                  s.status === 'skipped' && 'line-through',
                  s.status === 'skipped' && !active && 'font-normal',
                )}
              >
                {p.complete ? <Icon name="check" size={14} strokeWidth={3} /> : null}
                <span className="max-w-[min(9rem,33vw)] truncate">{getExercise(s.exerciseId)?.name ?? 'Exercise'}</span>
                {p.planned ? (
                  <span className="num font-normal">
                    {p.logged}/{p.planned}
                  </span>
                ) : null}
              </button>
            )
          })}
          <button type="button" disabled={readOnly} onClick={onAdd} className="flex min-h-11 shrink-0 items-center gap-1 rounded-full border border-dashed border-line px-3 text-[13px] font-semibold text-text-2">
            <Icon name="plus" size={14} /> Add
          </button>
        </nav>
        <div role="group" aria-label="Workout controls" className="flex shrink-0 border-l border-line pl-1">
          <Control icon={paused ? 'play' : 'pause'} label={paused ? 'Resume workout' : 'Pause workout'} short={paused ? 'Resume' : 'Pause'} disabled={readOnly} onClick={onPause} />
          <Control icon="x" label="Cancel workout" short="Cancel" disabled={readOnly} onClick={onCancel} />
        </div>
      </div>
    </header>
  )
}

function Control({ icon, label, short, disabled, onClick }: { icon: IconName; label: string; short: string; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" aria-label={label} disabled={disabled} onClick={onClick} className="flex min-h-11 min-w-12 flex-col items-center justify-center rounded-xl text-text-2 hover:bg-surface-2 disabled:opacity-40">
      <Icon name={icon} size={18} strokeWidth={2.5} />
      <span className="text-[11px] font-semibold leading-tight">{short}</span>
    </button>
  )
}
