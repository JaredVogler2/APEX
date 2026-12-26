import {
  useId,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react'
import { cx } from './cx'
import { Icon, type IconName } from './Icon'
import { selectAll } from './selectAll'

export function Card({
  children,
  className,
  as: As = 'section',
  ...rest
}: { children: ReactNode; className?: string; as?: 'section' | 'div' | 'article' } & Record<
  string,
  unknown
>) {
  return (
    <As className={cx('card p-4', className)} {...rest}>
      {children}
    </As>
  )
}

export function SectionTitle({
  children,
  action,
  id,
}: {
  children: ReactNode
  action?: ReactNode
  id?: string
}) {
  return (
    <div className="mb-2 mt-6 flex items-end justify-between px-1">
      <h2 id={id} className="text-[13px] font-semibold uppercase tracking-wide text-text-2">
        {children}
      </h2>
      {action}
    </div>
  )
}

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
  back?: ReactNode
}) {
  return (
    <header className="safe-top pb-2">
      {back}
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[28px] font-bold leading-tight">{title}</h1>
          {subtitle ? <p className="mt-0.5 text-[15px] text-text-2">{subtitle}</p> : null}
        </div>
        {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
    </header>
  )
}

export type Tone = 'info' | 'good' | 'warn' | 'bad' | 'neutral' | 'accent'
const TONE_BG: Record<Tone, string> = {
  info: 'bg-info-soft text-info',
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
  neutral: 'bg-surface-2 text-text-2',
  accent: 'bg-accent-soft text-accent-ink',
}
const TONE_ICON: Record<Tone, IconName> = {
  info: 'info',
  good: 'circleCheck',
  warn: 'triangleExclamationPoint',
  bad: 'octagonExclamationPoint',
  neutral: 'info',
  accent: 'sparkles',
}

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: Tone
  children: ReactNode
  className?: string
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold',
        TONE_BG[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}

export function Banner({
  tone = 'info',
  title,
  children,
  action,
  icon,
  role,
}: {
  tone?: Tone
  title?: ReactNode
  children?: ReactNode
  action?: ReactNode
  icon?: IconName
  role?: 'alert' | 'status'
}) {
  return (
    <div role={role} className={cx('flex gap-3 rounded-2xl p-3.5', TONE_BG[tone])}>
      <span className="mt-0.5 shrink-0">
        <Icon name={icon ?? TONE_ICON[tone]} size={20} />
      </span>
      <div className="min-w-0 flex-1 text-[15px] leading-snug text-text">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className="text-text-2">{children}</div> : null}
        {action ? <div className="mt-2">{action}</div> : null}
      </div>
    </div>
  )
}

export function EmptyState({
  icon,
  title,
  children,
  action,
}: {
  icon: IconName
  title: ReactNode
  children?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center px-6 py-8 text-center">
      <span className="mb-3 flex size-14 items-center justify-center rounded-full bg-surface-2 text-text-2">
        <Icon name={icon} size={26} />
      </span>
      <p className="text-[17px] font-semibold">{title}</p>
      {children ? <div className="mt-1 max-w-sm text-[15px] text-text-2">{children}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton', className)} aria-hidden />
}

export function ProgressBar({
  value,
  max = 1,
  tone = 'accent',
  label,
  className,
}: {
  value: number
  max?: number
  tone?: 'accent' | 'good' | 'info' | 'warn'
  label: string
  className?: string
}) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  const color = { accent: 'bg-accent', good: 'bg-good', info: 'bg-info', warn: 'bg-warn' }[tone]
  return (
    <div
      className={cx('h-2.5 w-full overflow-hidden rounded-full bg-surface-2', className)}
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(pct * 100)}
    >
      <div
        className={cx('h-full rounded-full transition-[width] duration-500', color)}
        style={{ width: `${pct * 100}%` }}
      />
    </div>
  )
}

export function ProgressRing({
  value,
  size = 96,
  stroke = 10,
  label,
  children,
  tone = 'accent',
  secondary,
}: {
  value: number
  size?: number
  stroke?: number
  label: string
  children?: ReactNode
  tone?: 'accent' | 'good' | 'info'
  secondary?: number
}) {
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const pct = Math.max(0, Math.min(1, value))
  const sec = secondary === undefined ? null : Math.max(0, Math.min(1, secondary))
  const color = { accent: 'var(--accent)', good: 'var(--good)', info: 'var(--info)' }[tone]
  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label={label}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--surface-2)"
          strokeWidth={stroke}
        />
        {sec !== null && sec > pct ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--info)"
            strokeOpacity={0.55}
            strokeWidth={stroke}
            strokeDasharray={`${c * sec} ${c}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            strokeLinecap="round"
          />
        ) : null}
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeDasharray={`${c * pct} ${c}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          strokeLinecap="round"
          className="transition-[stroke-dasharray] duration-700"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {children}
      </div>
    </div>
  )
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
  name,
}: {
  label: ReactNode
  hint?: ReactNode
  error?: ReactNode
  children: ReactNode
  htmlFor?: string
  /** What `useAsk` finds the field by. */
  name?: string
}) {
  return (
    <div className="flex flex-col gap-1.5" data-field={name}>
      <label htmlFor={htmlFor} className="text-[14px] font-semibold text-text">
        {label}
      </label>
      {children}
      {error ? (
        <p className="text-[13px] font-medium text-bad" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[13px] text-text-2">{hint}</p>
      ) : null}
    </div>
  )
}

const inputBase =
  'min-h-12 w-full rounded-2xl border border-line bg-surface px-3.5 text-[16px] text-text placeholder:text-text-3 focus:border-info focus:outline-none focus:ring-2 focus:ring-info/30'

export function TextInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  const isNumber = rest.inputMode === 'decimal' || rest.inputMode === 'numeric'
  return <input className={cx(inputBase, className)} onFocus={isNumber ? selectAll : undefined} {...rest} />
}

export function TextArea({ className, ...rest }: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <textarea className={cx(inputBase, 'min-h-24 py-3', className)} {...rest} />
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div className="relative">
      <select className={cx(inputBase, 'appearance-none pr-10', className)} {...rest}>
        {children}
      </select>
      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-text-2">
        <Icon name="chevronDown" size={18} />
      </span>
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean
  onChange: (v: boolean) => void
  label: ReactNode
  description?: ReactNode
  disabled?: boolean
}) {
  const id = useId()
  return (
    <div className="flex min-h-12 items-center justify-between gap-4 py-1">
      <div className="min-w-0">
        <label htmlFor={id} className="text-[15px] font-medium">
          {label}
        </label>
        {description ? <p className="text-[13px] text-text-2">{description}</p> : null}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cx(
          'reach h-8 w-[52px] shrink-0 rounded-full transition-colors disabled:opacity-40',
          checked ? 'bg-good' : 'bg-surface-3',
        )}
      >
        <span
          className={cx(
            'absolute top-1 size-6 rounded-full bg-white shadow transition-[left] duration-150',
            checked ? 'left-[24px]' : 'left-1',
          )}
        />
      </button>
    </div>
  )
}

export interface SegmentOption<T extends string> {
  value: T
  label: ReactNode
  description?: string
}

/** On a radio button: arrow keys move the choice within its group, as native radios do. */
export function radioKeys(e: KeyboardEvent<HTMLButtonElement>) {
  const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
  const all = [...(e.currentTarget.closest('[role="radiogroup"]')?.querySelectorAll<HTMLButtonElement>('[role="radio"]') ?? [])]
  const next = all[(all.indexOf(e.currentTarget) + step + all.length) % all.length]
  if (!step || !next) return
  e.preventDefault()
  next.focus()
  next.click()
}

/** One tab stop per group: the chosen radio, or the first while nothing is chosen. */
export const radioTab = (checked: boolean, anyChecked: boolean, first: boolean) => (checked || (!anyChecked && first) ? 0 : -1)

/** One of a few choices. A word is never cut in two: labels wrap between words, and a bar that is still too long gets a second row. */
export function Segmented<T extends string>({
  value,
  onChange,
  options,
  label,
  size = 'md',
}: {
  value: T
  onChange: (v: T) => void
  options: SegmentOption<T>[]
  label: string
  size?: 'sm' | 'md'
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="flex w-full flex-wrap gap-1 rounded-2xl bg-surface-2 p-1"
    >
      {options.map((o, i) => {
        const active = o.value === value
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={radioTab(active, options.some((x) => x.value === value), i === 0)}
            onKeyDown={radioKeys}
            onClick={() => onChange(o.value)}
            className={cx(
              'min-w-min max-w-full flex-1 rounded-xl py-1 font-semibold leading-tight break-words transition-colors',
              options.length > 3 ? 'px-1' : 'px-1.5',
              size === 'sm' ? 'reach min-h-9 text-[13px]' : options.length > 3 ? 'min-h-11 text-[14px]' : 'min-h-11 text-[15px]',
              active ? 'bg-surface text-text shadow-sm' : 'text-text-2 hover:text-text',
            )}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export function Chip({
  selected,
  onClick,
  children,
  className,
  ariaLabel,
}: {
  selected?: boolean
  onClick?: () => void
  children: ReactNode
  className?: string
  ariaLabel?: string
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={ariaLabel}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-full border px-4 text-[15px] font-semibold transition-colors',
        selected
          ? 'border-text bg-text text-bg'
          : 'border-line bg-surface text-text hover:bg-surface-2',
        className,
      )}
    >
      {children}
    </button>
  )
}

export function ListRow({
  icon,
  title,
  subtitle,
  trailing,
  onClick,
  href,
  tone,
  as,
}: {
  icon?: IconName
  title: ReactNode
  subtitle?: ReactNode
  trailing?: ReactNode
  onClick?: () => void
  href?: string
  tone?: 'bad'
  as?: 'div'
}) {
  const content = (
    <>
      {icon ? (
        <span
          className={cx(
            'flex size-9 shrink-0 items-center justify-center rounded-xl',
            tone === 'bad' ? 'bg-bad-soft text-bad' : 'bg-surface-2 text-text-2',
          )}
        >
          <Icon name={icon} size={19} />
        </span>
      ) : null}
      <span className="min-w-0 flex-1 text-left">
        <span className={cx('block text-[15px] font-semibold', tone === 'bad' && 'text-bad')}>
          {title}
        </span>
        {subtitle ? <span className="block text-[13px] text-text-2">{subtitle}</span> : null}
      </span>
      {trailing ??
        (onClick || href ? (
          <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
        ) : null)}
    </>
  )
  const cls = 'flex min-h-14 w-full items-center gap-3 px-3 py-2 text-text transition-colors'
  if (href) {
    return (
      <a href={href} className={cx(cls, 'hover:bg-surface-2')} data-link>
        {content}
      </a>
    )
  }
  if (onClick && as !== 'div') {
    return (
      <button type="button" onClick={onClick} className={cx(cls, 'hover:bg-surface-2')}>
        {content}
      </button>
    )
  }
  return <div className={cls}>{content}</div>
}

export function List({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cx('card divide-y divide-[var(--line)] overflow-hidden p-0', className)}>
      {children}
    </div>
  )
}

export function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: ReactNode
  value: ReactNode
  sub?: ReactNode
  tone?: 'good' | 'warn' | 'bad' | 'info'
}) {
  const color = tone
    ? { good: 'text-good', warn: 'text-warn', bad: 'text-bad', info: 'text-info' }[tone]
    : 'text-text'
  return (
    <div className="min-w-0">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-text-2">{label}</p>
      <p className={cx('num text-[22px] font-bold leading-tight', color)}>{value}</p>
      {sub ? <p className="text-[13px] text-text-2">{sub}</p> : null}
    </div>
  )
}
