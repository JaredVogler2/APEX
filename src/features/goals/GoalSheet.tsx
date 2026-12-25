import { useDeferredValue, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useDb, useProfile } from '../../app/db-context'
import { saveGoalDraft, type GoalDraft, type GoalRules } from '../../app/goalActions'
import { useDashboard } from '../../app/useDashboard'
import { levelNow } from '../../app/useGoals'
import type { PlannerState } from '../../app/usePlanner'
import { RepoError } from '../../data/errors'
import { exerciseName } from '../../domain/catalog/catalog'
import { BODY_REGIONS, REGION_INFO, type BodyRegionId } from '../../domain/body/muscleBalance'
import { forecastGoal } from '../../domain/goals/board'
import { milestones } from '../../domain/goals/ideas'
import { chanceAfter, ODDS, weeksToChance } from '../../domain/goals/outlook'
import { goalEffect, usualGoalSets } from '../../domain/goals/plan'
import { isHabit, type GoalContent, type Habit } from '../../domain/goals/types'
import { dateAdvice, LIFT_WORD, shareNote, goalTitle } from '../../domain/goals/words'
import type { LiftGroup } from '../../domain/strength/goals'
import { addDays, dayNumber, formatLocalDate, formatMonth, isLocalDate } from '../../domain/time/time'
import { formatEstimate, toKg, type MassUnit } from '../../domain/units/mass'
import { parseNumber } from '../../domain/units/number'
import { inWords } from '../../domain/words'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon, type IconName } from '../../ui/Icon'
import { Banner, Chip, Field, radioKeys, radioTab, Segmented, Select, TextInput, Toggle } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { Stepper } from '../../ui/Stepper'
import { useToast } from '../../ui/Toast'
import { GOAL_ICON } from './GoalRow'

type Kind = GoalContent['kind']
const KINDS: { kind: Kind; label: string }[] = [
  { kind: 'lift', label: 'One lift' },
  { kind: 'total', label: 'Total' },
  { kind: 'muscle', label: 'Muscle' },
  { kind: 'tendon', label: 'Tendons' },
  { kind: 'consistency', label: 'Training days' },
]
const LIFTS = [
  { value: 'squat', label: 'Squat' },
  { value: 'bench', label: 'Bench' },
  { value: 'deadlift', label: 'Deadlift' },
] as const satisfies { value: LiftGroup; label: string }[]

/** Adds or changes one goal, and shows what it means before it is saved: odds for a weight, the week for a habit. */
export function GoalSheet({ draft, onClose, planner }: { draft: GoalDraft | null; onClose: () => void; planner: PlannerState | null }) {
  const id = useId()
  const [busy, setBusy] = useState(false)
  return (
    <Sheet open={draft !== null} onClose={onClose} title={draft?.id ? 'Edit goal' : 'New goal'} size="steady" footer={<Button type="submit" form={id} variant="primary" block size="lg" loading={busy}>Save goal</Button>}>
      {draft ? <GoalForm key={draft.id ?? goalTitle(draft.content)} id={id} draft={draft} onBusy={setBusy} onClose={onClose} planner={planner} /> : null}
    </Sheet>
  )
}

function GoalForm({ id, draft, onBusy, onClose, planner }: { id: string; draft: GoalDraft; onBusy: (busy: boolean) => void; onClose: () => void; planner: PlannerState | null }) {
  const { ctx } = useDb()
  const toast = useToast()
  const profile = useProfile()
  const unit = profile?.unitSystem ?? 'lb'
  const [content, setContent] = useState<GoalContent>(draft.content)
  const [text, setText] = useState(!isHabit(draft.content) && draft.content.entered.value > 0 ? String(draft.content.entered.value) : '')
  const [targetDate, setTargetDate] = useState(draft.targetDate)
  const [rules, setRules] = useState(draft.rules)
  const [error, setError] = useState<string | null>(null)
  const value = parseNumber(text) ?? 0
  const asked: GoalContent = isHabit(content) ? content : { ...content, entered: { value, unit: content.entered.unit } }

  function pickKind(kind: Kind) {
    if (kind === content.kind) return
    setError(null)
    setText('')
    setTargetDate(null)
    const entered = { value: 0, unit }
    const region: BodyRegionId = 'biceps'
    const now = planner?.planContext().week.sets(region) ?? 0
    setContent(
      kind === 'total' ? { kind, entered } : kind === 'lift' ? { kind, lift: 'bench', entered } : kind === 'muscle' ? { kind, region, setsPerWeek: usualGoalSets(region, now) } : kind === 'tendon' ? { kind, lift: 'bench', daysPerWeek: 2 } : { kind, daysPerWeek: planner?.template.days.length ?? 3 },
    )
  }

  async function save() {
    if (!isHabit(asked) && !(value > 0)) {
      document.getElementById('goal-v')?.focus()
      return setError('Enter a target weight.')
    }
    onBusy(true)
    try {
      const { undo } = await saveGoalDraft(ctx(), { ...(draft.id ? { id: draft.id } : {}), content: asked, targetDate: isHabit(asked) ? null : targetDate, rules })
      onClose()
      toast({ message: 'Goal saved.', tone: 'good', action: { label: 'Undo', run: undo } })
    } catch (e) {
      setError(e instanceof RepoError ? e.userMessage : 'Could not save the goal.')
    } finally {
      onBusy(false)
    }
  }

  return (
    <form
      id={id}
      noValidate
      className="space-y-5 pt-1"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      {draft.id ? null : (
        <div role="radiogroup" aria-label="Goal type" className="flex flex-wrap gap-2">
          {KINDS.map((k, i) => {
            const on = content.kind === k.kind
            return (
              <button
                key={k.kind}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={radioTab(on, true, i === 0)}
                onKeyDown={radioKeys}
                onClick={() => pickKind(k.kind)}
                className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-full border px-3.5 text-[15px] font-semibold', on ? 'border-accent-bright bg-accent-soft text-accent-ink' : 'border-line bg-surface hover:bg-surface-2')}
              >
                <Icon name={GOAL_ICON[k.kind]} size={17} className="shrink-0" />
                {k.label}
              </button>
            )
          })}
        </div>
      )}
      {isHabit(content) ? (
        <HabitFields habit={content} onChange={setContent} planner={planner} replaces={draft.id && isHabit(draft.content) ? draft.content : null} />
      ) : (
        <WeightFields
          content={content}
          onContent={(c) => {
            setError(null)
            setContent(c)
          }}
          text={text}
          onText={(t) => {
            setError(null)
            setText(t)
          }}
          value={value}
          targetDate={targetDate}
          onDate={setTargetDate}
          rules={rules}
          onRules={setRules}
          goals={planner?.goals ?? []}
          error={error}
        />
      )}
      {error && isHabit(content) ? <Banner tone="bad" role="alert">{error}</Banner> : null}
    </form>
  )
}

type Weight = Extract<GoalContent, { entered: unknown }>
/** How many round numbers above today's estimate are offered. */
const OFFERED = 4
/** Dates this near name the day, later ones only the month. */
const DAY_SHOWN = 120
const DATES = [
  { odds: ODDS.bold, label: 'Ambitious' },
  { odds: ODDS.likely, label: 'Likely' },
  { odds: ODDS.safe, label: 'Safe' },
] as const

function WeightFields({
  content,
  onContent,
  text,
  onText,
  value,
  targetDate,
  onDate,
  rules,
  onRules,
  goals,
  error,
}: {
  content: Weight
  onContent: (c: Weight) => void
  text: string
  onText: (t: string) => void
  value: number
  targetDate: string | null
  onDate: (d: string | null) => void
  rules: GoalRules
  onRules: (r: GoalRules) => void
  goals: PlannerState['goals']
  error: string | null
}) {
  const profile = useProfile()
  const dash = useDashboard()
  const { unit } = content.entered
  const lifts: LiftGroup[] = content.kind === 'total' ? ['squat', 'bench', 'deadlift'] : [content.lift]
  const targetKg = value > 0 ? toKg(value, unit) : 0
  const f = profile && dash ? forecastGoal({ kind: content.kind, lifts, targetKg }, { dash, level: levelNow({ profile, dash }) }) : null
  const [own, setOwn] = useState(targetDate !== null)
  const nowKg = f?.nowKg ?? null
  const ahead = dash && f?.outlook && targetKg > (nowKg ?? 0) ? f.outlook : null
  const dates = ahead && dash ? DATES.flatMap((d) => {
    const weeks = weeksToChance(ahead, d.odds)
    return weeks === null ? [] : [{ ...d, on: addDays(dash.asOf, Math.max(1, weeks) * 7) }]
  }) : []
  const chance = ahead && dash && targetDate && isLocalDate(targetDate) && targetDate > dash.asOf ? chanceAfter(ahead, (dayNumber(targetDate) - dayNumber(dash.asOf)) / 7) : null
  // What a date is worth belongs next to it, also on a small phone.
  const advice = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (own && targetDate) advice.current?.scrollIntoView({ block: 'nearest' })
  }, [own, targetDate])
  const next = nowKg === null ? [] : milestones(unit, content.kind === 'total').filter((v) => toKg(v, unit) > nowKg * 1.01).slice(0, OFFERED)
  // How this lift compares with a total goal, or a lift goal with this total.
  const strength = goals.flatMap((g) => (g.kind === 'total' || g.kind === 'lift' ? [g] : []))
  const me = { targetKg, lifts, title: goalTitle({ ...content, entered: { value, unit } }) }
  const other = content.kind === 'lift' ? strength.find((g) => g.kind === 'total') : strength.find((g) => g.kind === 'lift')
  const share = value > 0 && other ? shareNote(content.kind === 'lift' ? me : other, content.kind === 'lift' ? other : me, profile?.dotsCategory ?? null) : null

  return (
    <div className="space-y-5">
      {content.kind === 'lift' ? <Segmented label="Lift" value={content.lift} onChange={(lift) => onContent({ ...content, lift })} options={[...LIFTS]} /> : null}
      <div>
        <label htmlFor="goal-v" className="text-[14px] font-semibold">Target</label>
        <div className="mt-1.5 grid grid-cols-[1fr_6.5rem] items-center gap-2">
          <TextInput id="goal-v" inputMode="decimal" enterKeyHint="done" autoComplete="off" value={text} placeholder="0" aria-invalid={error !== null} aria-describedby={error ? 'goal-v-error' : undefined} onChange={(e) => onText(e.target.value)} />
          <Segmented
            size="sm"
            label="Unit"
            value={unit}
            onChange={(u: MassUnit) => onContent({ ...content, entered: { ...content.entered, unit: u } })}
            options={[
              { value: 'lb', label: 'lb' },
              { value: 'kg', label: 'kg' },
            ]}
          />
        </div>
        {error ? <p id="goal-v-error" role="alert" className="mt-1.5 text-[13px] font-medium text-bad">{error}</p> : null}
        <p className="mt-2 text-[13px] text-text-2">
          {nowKg !== null ? `Estimated ${content.kind === 'total' ? 'total' : 'max'} now: ${formatEstimate(nowKg, unit)}${f?.rough ? ' (rough)' : ''}.` : `No estimated max yet for ${inWords((f?.missing ?? lifts).map((l) => LIFT_WORD[l]))}. You can still set a goal.`}
        </p>
        {next.length ? (
          <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="Round numbers">
            {next.map((v) => (
              <Chip key={v} selected={value === v} onClick={() => onText(String(v))} className="num">{v.toLocaleString('en-US')}</Chip>
            ))}
          </div>
        ) : null}
        {targetKg > 0 && nowKg !== null && targetKg <= nowKg ? <p className="mt-2 text-[14px] text-text-2">Your estimate is already there. A confirmed single will finish it.</p> : null}
        {share ? <p className="mt-2 rounded-xl bg-surface-2 p-3 text-[14px]">{share}</p> : null}
      </div>
      <div>
        <h3 className="text-[15px] font-semibold">By when</h3>
        <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="By when">
          <Chip
            selected={targetDate === null && !own}
            onClick={() => {
              setOwn(false)
              onDate(null)
            }}
          >
            No date
          </Chip>
          {dates.map((d) => (
            <Chip
              key={d.label}
              selected={targetDate === d.on}
              ariaLabel={`${d.label}, ${formatLocalDate(d.on, { withYear: true })}`}
              onClick={() => {
                setOwn(false)
                onDate(d.on)
              }}
            >
              {d.label}<span className="num font-normal opacity-80">{dash && dayNumber(d.on) - dayNumber(dash.asOf) < DAY_SHOWN ? formatLocalDate(d.on) : formatMonth(d.on)}</span>
            </Chip>
          ))}
          <Chip selected={own && !dates.some((d) => d.on === targetDate)} onClick={() => setOwn(true)}>My own date</Chip>
        </div>
        {own ? (
          <div className="mt-3">
            <Field label="Target date" htmlFor="goal-date">
              <TextInput id="goal-date" type="date" value={targetDate ?? ''} min={dash ? addDays(dash.asOf, 1) : undefined} onChange={(e) => onDate(isLocalDate(e.target.value) ? e.target.value : null)} />
            </Field>
          </div>
        ) : null}
        <div ref={advice} aria-live="polite">{chance !== null ? <Advice {...dateAdvice(chance)} /> : null}</div>
        {ahead && !dates.length ? <p className="mt-2 text-[14px] text-text-2">Even odds are more than three years away. A nearer goal gives your plan something to aim for.</p> : null}
        {chance === null && dates.length ? <p className="mt-2 text-[13px] text-text-2">From your own trend and what lifters at your level usually gain. Four in five reach it by the safe date.</p> : null}
      </div>
      <details className="group">
        <summary className="flex min-h-11 cursor-pointer items-center gap-1 text-[14px] font-semibold text-text-2">
          What counts as reached
          <Icon name="chevronDown" size={16} className="transition-transform group-open:rotate-180" />
        </summary>
        <Rules content={content} rules={rules} onRules={onRules} />
      </details>
    </div>
  )
}

const ADVICE_ICON: Record<ReturnType<typeof dateAdvice>['tone'], IconName> = { good: 'circleCheck', info: 'info', warn: 'triangleExclamationPoint', neutral: 'info', accent: 'info' }
const Advice = ({ text, tone }: ReturnType<typeof dateAdvice>) => (
  <p className="mt-3 flex gap-2 text-[14px]">
    <Icon name={ADVICE_ICON[tone]} size={18} className={cx('mt-0.5 shrink-0', tone === 'good' ? 'text-good' : tone === 'warn' ? 'text-warn' : 'text-info')} />
    {text}
  </p>
)

function Rules({ content, rules, onRules }: { content: Weight; rules: GoalRules; onRules: (r: GoalRules) => void }) {
  const [days, setDays] = useState(rules.window.kind === 'rolling-days' ? String(rules.window.days) : '365')
  const setWindow = (text: string) => {
    setDays(text)
    const n = parseNumber(text)
    if (n !== null && Number.isInteger(n) && n > 0 && n <= 3650) onRules({ ...rules, window: { kind: 'rolling-days', days: n } })
  }
  return (
    <div className="space-y-4 pb-2">
      <p className="text-[14px] text-text-2">Only a single you completed and confirmed to your standard. An estimate never counts.</p>
      <Field label="Counting window" hint={content.kind === 'total' ? 'Best single of each lift within the window, or all three on the same day.' : 'Best single within the window.'}>
        <Segmented
          label="Window"
          value={rules.window.kind}
          onChange={(v) => (v === 'same-day' ? onRules({ ...rules, window: { kind: 'same-day' } }) : setWindow(days))}
          options={[
            { value: 'rolling-days', label: 'Rolling window' },
            { value: 'same-day', label: 'Same day' },
          ]}
        />
      </Field>
      {rules.window.kind === 'rolling-days' ? (
        <Field label="Window length (days)" htmlFor="goal-days">
          <TextInput id="goal-days" inputMode="numeric" value={days} onChange={(e) => setWindow(e.target.value)} />
        </Field>
      ) : null}
      <Field label="Which singles count">
        <Segmented
          label="Verification"
          value={rules.minVerification}
          onChange={(v) => onRules({ ...rules, minVerification: v })}
          options={[
            { value: 'self-confirmed', label: 'Self-confirmed' },
            { value: 'witnessed', label: 'Witnessed' },
            { value: 'video', label: 'On video' },
          ]}
        />
      </Field>
      {rules.window.kind === 'rolling-days' && ['none', 'self-confirmed'].includes(rules.minVerification) ? (
        <Toggle
          label="Include self-reported starting lifts"
          description="Count dated singles entered during setup if they fall within this window."
          checked={rules.includeBaselines}
          onChange={(v) => onRules({ ...rules, includeBaselines: v })}
        />
      ) : null}
    </div>
  )
}

function HabitFields({ habit, onChange, planner, replaces }: { habit: Habit; onChange: (h: Habit) => void; planner: PlannerState | null; replaces: Habit | null }) {
  const c = planner?.planContext() ?? null
  if (habit.kind === 'muscle')
    return (
      <div className="space-y-4">
        <Field label="Muscle" htmlFor="goal-region">
          <Select id="goal-region" value={habit.region} disabled={!!replaces} onChange={(e) => {
            const region = e.target.value as BodyRegionId
            onChange({ ...habit, region, setsPerWeek: usualGoalSets(region, c?.week.sets(region)) })
          }}>
            {(['major', 'minor'] as const).map((tier) => (
              <optgroup key={tier} label={tier === 'major' ? 'Big muscles' : 'Smaller muscles'}>
                {BODY_REGIONS.filter((r) => (REGION_INFO[r].tier === 'major') === (tier === 'major')).map((r) => <option key={r} value={r}>{REGION_INFO[r].label}</option>)}
              </optgroup>
            ))}
          </Select>
        </Field>
        <Stepper label="Sets a week" unit="sets a week" size="md" step={1} min={2} max={30} decimals={0} value={habit.setsPerWeek} onChange={(v) => v !== null && onChange({ ...habit, setsPerWeek: Math.round(v) })} testId="goal-sets" />
        <Effect habit={habit} planner={planner} replaces={replaces} />
      </div>
    )
  if (habit.kind === 'tendon')
    return (
      <div className="space-y-4">
        <Segmented label="Lift" value={habit.lift} onChange={(lift) => onChange({ ...habit, lift })} options={[...LIFTS]} />
        <Segmented
          label="Days a week"
          value={String(habit.daysPerWeek)}
          onChange={(v) => onChange({ ...habit, daysPerWeek: Number(v) })}
          options={[
            { value: '1', label: 'Once a week' },
            { value: '2', label: 'Twice a week' },
          ]}
        />
        <p className="text-[14px] text-text-2">Slow and held work for the tendons your {LIFT_WORD[habit.lift]} loads most. Your plan already has it once a week. Tendons adapt over months, so steady beats hard.</p>
        <Effect habit={habit} planner={planner} replaces={replaces} />
      </div>
    )
  const days = planner?.template.days.length
  return (
    <div className="space-y-4">
      <Stepper label="Workouts a week" unit="workouts a week" size="md" step={1} min={1} max={6} decimals={0} value={habit.daysPerWeek} onChange={(v) => v !== null && onChange({ ...habit, daysPerWeek: Math.round(v) })} testId="goal-days-week" />
      <p className="text-[14px] text-text-2">
        {days === undefined || days >= habit.daysPerWeek ? 'Every finished workout counts, also a short one.' : `Your plan has ${days} days. You can pick one with ${habit.daysPerWeek} under Train, or fill the rest with your own workouts.`}
      </p>
    </div>
  )
}

const half = (n: number) => Math.round(n * 2) / 2
const setsWord = (n: number) => `${half(n)} ${half(n) === 1 ? 'set' : 'sets'}`

/** What the goal changes in a normal week, and what gives way. Follows the fields a moment later. */
function Effect({ habit: live, planner, replaces }: { habit: Habit; planner: PlannerState | null; replaces: Habit | null }) {
  const habit = useDeferredValue(live)
  const effect = useMemo(() => (planner ? goalEffect(habit, planner.planContext(), replaces) : null), [planner, habit, replaces])
  if (!planner || !effect) return null
  const minutes = planner.planContext().usualMin
  const muscle = habit.kind === 'muscle'
  const amount = (n: number) => (muscle ? setsWord(n) : n === 1 ? 'one day' : `${n} days`)
  const same = Math.abs(effect.after - effect.before) < 0.5 && !effect.adds.length
  return (
    <div className="space-y-2 rounded-2xl bg-surface-2 p-4 text-[14px]" data-testid="goal-effect" aria-live="polite">
      <h3 className="text-[15px] font-semibold">What changes in a normal week</h3>
      {same ? (
        <p>{effect.short ? 'Your plan has no room for more of it.' : `Nothing. Your plan already holds ${amount(effect.after)}.`}</p>
      ) : (
        <>
          <p className="num text-[17px] font-bold">{half(effect.before)} <span aria-hidden>→</span><span className="sr-only">to</span> {half(effect.after)} {muscle ? 'sets' : 'days'} a week</p>
          <ul className="space-y-1">
            {effect.adds.map((a) => (
              <li key={a.dayKey + a.exerciseId} className="flex gap-2">
                <Icon name="plus" size={16} className="mt-0.5 shrink-0 text-good" />
                <span><span className="font-semibold">{exerciseName(a.exerciseId)}</span>, {a.from ? `${a.from} → ${a.sets} sets` : setsWord(a.sets)} on {a.day}</span>
              </li>
            ))}
          </ul>
          {effect.less.length ? (
            <p className="text-text-2">Gives way: {effect.less.slice(0, 4).map((l) => `${REGION_INFO[l.region].label.toLowerCase()} ${half(l.from)} → ${half(l.to)}`).join(', ')} sets.</p>
          ) : (
            <p className="text-text-2">No other muscle loses noticeable work.</p>
          )}
          {effect.minutes >= 2 ? <p className="text-text-2">About {effect.minutes} more minutes a week. Every workout still fits {minutes} minutes.</p> : null}
        </>
      )}
      {effect.short ? (
        <p className="flex gap-2">
          <Icon name="info" size={16} className="mt-0.5 shrink-0 text-info" />
          <span>{effect.enoughAt ? `${effect.enoughAt}-minute workouts would hold all of it.` : 'Even longer workouts don’t hold all of it in this plan.'} Main lifts, rests and warm-ups are never cut for a goal.</span>
        </p>
      ) : null}
    </div>
  )
}

