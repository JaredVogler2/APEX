import { useId, useState } from 'react'
import { cleanFloat } from '../domain/units/mass'
import { parseNumber } from '../domain/units/number'
import { cx } from './cx'
import { Icon } from './Icon'
import { selectAll } from './selectAll'

const written = (value: number | null) => (value === null ? '' : String(cleanFloat(value)))

/**
 * Large +/- numeric control for gym use. The center value is a native input (numeric keypad on
 * phones) so screen readers and keyboards get standard semantics. Empty input maps to null.
 */
export function Stepper({
  value,
  onChange,
  step,
  min = 0,
  max = 2000,
  label,
  unit,
  decimals = 1,
  size = 'lg',
  allowNull = false,
  testId,
  onStep,
}: {
  value: number | null
  onChange: (v: number | null) => void
  step: number
  min?: number
  max?: number
  label: string
  unit?: string
  decimals?: number
  size?: 'md' | 'lg'
  allowNull?: boolean
  testId?: string
  /** Custom stepping (e.g. next loadable plate total or next dumbbell). */
  onStep?: (dir: 1 | -1) => number
}) {
  const id = useId()
  const [text, setText] = useState(written(value))
  // A new number from outside (a button, the next set) shows in the same frame, so nothing typed after it is lost.
  const [shown, setShown] = useState(value)
  if (!Object.is(value, shown)) {
    setShown(value)
    setText(written(value))
  }

  const clamp = (n: number) => Math.min(max, Math.max(min, n))
  const bump = (dir: 1 | -1) => {
    if (onStep) {
      onChange(clamp(onStep(dir)))
      return
    }
    const base = value ?? (dir > 0 ? min - step : min)
    const next = clamp(cleanFloat(Math.round((base + dir * step) / step) * step))
    onChange(next)
  }
  const take = (next: number | null) => {
    // Also when the number stays the same: "5000" that was cut to the limit must not stay on the screen.
    setText(written(next))
    onChange(next)
  }
  const commit = (t: string) => {
    if (t.trim() === '') return take(allowNull ? null : min)
    const n = parseNumber(t)
    if (n === null) return setText(written(value))
    const f = 10 ** decimals
    take(clamp(Math.round(n * f) / f))
  }
  // A little smaller on short screens, so a whole set fits above the log button.
  const btn = size === 'lg' ? 'size-16 [@media(max-height:700px)]:size-14' : 'size-12'
  return (
    <div className="flex items-center gap-2" data-testid={testId}>
      <button
        type="button"
        aria-label={`Decrease ${label}`}
        onClick={() => bump(-1)}
        disabled={value !== null && value <= min}
        className={cx(
          btn,
          'flex shrink-0 items-center justify-center rounded-full bg-surface-2 text-text transition-colors hover:bg-surface-3 active:scale-95 disabled:opacity-35',
        )}
      >
        <Icon name="minus" size={size === 'lg' ? 30 : 22} strokeWidth={2.5} />
      </button>
      <div className="flex min-w-0 flex-1 flex-col items-center">
        <label htmlFor={id} className="sr-only">
          {label}
        </label>
        <div className="flex items-baseline justify-center gap-1">
          <input
            id={id}
            inputMode="decimal"
            enterKeyHint="done"
            autoComplete="off"
            value={text}
            onFocus={selectAll}
            onChange={(e) => setText(e.target.value)}
            onBlur={(e) => commit(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              if (e.key === 'ArrowUp') {
                e.preventDefault()
                bump(1)
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault()
                bump(-1)
              }
            }}
            placeholder="—"
            className={cx(
              'num w-full min-w-0 bg-transparent text-center font-bold tracking-tight text-text outline-none placeholder:text-text-3 focus:rounded-xl focus:bg-surface-2',
              size === 'lg' ? 'h-16 text-[52px] leading-none [@media(max-height:700px)]:h-14 [@media(max-height:700px)]:text-[46px]' : 'h-12 text-[34px] leading-none',
            )}
          />
        </div>
        {unit ? (
          <span className={cx('text-[13px] font-semibold uppercase tracking-wide text-text-2', size === 'lg' && '-mt-1.5')}>
            {unit}
          </span>
        ) : null}
      </div>
      <button
        type="button"
        aria-label={`Increase ${label}`}
        onClick={() => bump(1)}
        disabled={value !== null && value >= max}
        className={cx(
          btn,
          'flex shrink-0 items-center justify-center rounded-full bg-surface-2 text-text transition-colors hover:bg-surface-3 active:scale-95 disabled:opacity-35',
        )}
      >
        <Icon name="plus" size={size === 'lg' ? 30 : 22} strokeWidth={2.5} />
      </button>
    </div>
  )
}
