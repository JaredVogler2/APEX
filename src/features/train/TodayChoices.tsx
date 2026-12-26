import { useState, type ReactNode } from 'react'
import type { Today } from '../../data/settings'
import { SESSION_MINUTES } from '../../domain/planner/templates'
import { cx } from '../../ui/cx'
import { Icon } from '../../ui/Icon'
import { radioKeys, radioTab } from '../../ui/primitives'
import { Stepper } from '../../ui/Stepper'

/** `text`: a smaller size where words must fit next to each other. */
export const choiceClass = (on: boolean, text = 'text-[15px]') =>
  cx(
    'num flex min-h-11 items-center justify-center rounded-xl border px-0.5 font-semibold leading-tight',
    text,
    on ? 'border-[var(--accent-bright)] bg-accent-soft text-accent-ink' : 'border-line text-text-2 hover:bg-surface-2',
  )

const Label = ({ id, children }: { id?: string; children: ReactNode }) => <p id={id} className="mb-1.5 text-[13px] font-semibold text-text-2">{children}</p>

/** Minutes for today, one tap each. `exact` adds a way to any length in between. */
export function TimeChoice({ minutes, onPick, exact }: { minutes: number; onPick: (minutes: number) => void; exact?: boolean }) {
  const known = SESSION_MINUTES.some((m) => m === minutes)
  const [open, setOpen] = useState(false)
  const other = open || !known
  return (
    <div>
      <Label>Time: {minutes} minutes, warm-up and rests included</Label>
      <div className="flex gap-1.5">
        <div role="radiogroup" aria-label="Time budget" className="grid min-w-0 flex-1 grid-cols-6 gap-1.5">
          {SESSION_MINUTES.map((m, i) => (
            <button key={m} type="button" role="radio" aria-checked={minutes === m} aria-label={`${m} min`} tabIndex={radioTab(minutes === m, known, i === 0)} onKeyDown={radioKeys} className={choiceClass(minutes === m)} onClick={() => onPick(m)}>
              {m}
            </button>
          ))}
        </div>
        {exact ? (
          <button type="button" aria-expanded={other} className={cx(choiceClass(!known, 'text-[13px]'), 'shrink-0 px-2')} onClick={() => setOpen(!other)}>
            Other
          </button>
        ) : null}
      </div>
      {exact && other ? (
        <div className="mt-2 max-w-xs">
          <Stepper value={minutes} onChange={(v) => onPick(Math.round(v ?? 50))} step={5} min={15} max={180} label="Minutes" unit="min" decimals={0} size="md" testId="budget-stepper" />
        </div>
      ) : null}
    </div>
  )
}

const FEELINGS = [
  ['good', 'Good'],
  ['normal', 'Normal'],
  ['low', 'Run down'],
] as const

/** How the athlete feels, never asked for: a second tap takes the answer back. Pain opens a check-in. */
export function FeelingChoice({ value, onPick, onPain }: { value: Today['readiness']; onPick: (next: Today['readiness']) => void; onPain: () => void }) {
  return (
    <div>
      <Label id="feeling-h">How do you feel?</Label>
      <div className="grid grid-cols-4 gap-1.5" role="group" aria-labelledby="feeling-h">
        {FEELINGS.map(([key, label]) => (
          <button key={key} type="button" aria-pressed={value === key} className={choiceClass(value === key, 'text-[14px]')} onClick={() => onPick(value === key ? null : key)}>
            {label}
          </button>
        ))}
        <button type="button" aria-haspopup="dialog" aria-label="Pain: something hurts" className={cx(choiceClass(false, 'text-[14px]'), 'gap-1')} onClick={onPain}>
          <Icon name="heartPulse" size={16} className="shrink-0 text-bad" /> Pain
        </button>
      </div>
    </div>
  )
}
