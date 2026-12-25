import type { ReactNode } from 'react'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'

export interface MainAction {
  label: string
  /** What the tap will do, in numbers: "225 lb × 5". */
  detail?: string | undefined
  onClick: () => void
  disabled?: boolean
  /** Just done: says so for a moment, and a second tap does nothing. */
  done?: boolean
  testId?: string
}

/**
 * The bar under the thumb, on every phone and at every moment of a workout: the rest that is
 * running, one step back, and the one thing to do next.
 */
export function LogBar({ rest, main, onUndo, onEntry }: { rest?: ReactNode; main: MainAction; onUndo: (() => void) | null; onEntry?: (() => void) | undefined }) {
  return (
    <div className="safe-bottom sticky bottom-0 z-10 border-t border-line bg-surface px-4 pt-2 shadow-[0_-8px_24px_rgb(0_0_0/0.06)] [--pad-bottom:0.625rem] has-[section]:border-t-0 has-[section]:pt-0">
      {rest}
      <div className="flex gap-2">
        {/* Always there, so a second tap on Log can never land on it. */}
        <Button variant="secondary" size="xl" className="shrink-0 px-4" aria-label="Undo last set" disabled={!onUndo} onClick={() => onUndo?.()}>
          <Icon name="rotateCcw" size={22} />
        </Button>
        {onEntry ? (
          <Button variant="secondary" size="xl" className="shrink-0 px-4" aria-label="Type or say a set" onClick={onEntry}>
            <Icon name="keyboard" size={22} />
          </Button>
        ) : null}
        <Button
          variant={main.done ? 'secondary' : 'primary'}
          size="xl"
          className={cx('min-w-0 flex-1 px-3', main.done && 'border-good/40 bg-good-soft hover:bg-good-soft')}
          disabled={main.disabled ?? false}
          aria-disabled={main.done || undefined}
          onClick={main.done ? undefined : main.onClick}
          data-testid={main.testId}
        >
          <span className="min-w-0">
            <span className="flex items-center justify-center gap-1.5 leading-tight">
              {main.done ? <Icon name="check" size={22} strokeWidth={3} className="text-good" /> : null}
              {main.label}
            </span>
            {main.detail ? <span className="num block truncate text-[14px] font-medium leading-tight">{main.detail}</span> : null}
          </span>
        </Button>
      </div>
    </div>
  )
}
