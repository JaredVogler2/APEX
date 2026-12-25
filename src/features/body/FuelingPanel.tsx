import { useEffect, useId, useState, type FormEvent } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import {
  applyFuelingAdjustment,
  readFueling,
  readIntakeDay,
  saveFuelingGoal,
  saveIntakeTotals,
  stopFuelingGoal,
  type FuelingState,
} from '../../data/repositories/fueling'
import {
  balanceLimits,
  DEFAULT_PACE,
  proteinSuggestion,
  REVIEW_DAYS,
  sameMaintenanceInputs,
  startingBalance,
  startingMaintenance,
  type FuelingDraft,
  type FuelingReview,
  type IntakeTotals,
} from '../../domain/fueling/fueling'
import {
  addDays,
  currentTimeZone,
  formatLocalDate,
  isLocalDate,
  localDateOf,
} from '../../domain/time/time'
import { formatMass, fromKg, toKg, type MassUnit } from '../../domain/units/mass'
import { parseNumber } from '../../domain/units/number'
import { Button } from '../../ui/Button'
import { ConfirmSheet, Sheet } from '../../ui/Sheet'
import { Badge, Card, Field, Segmented, Select, Skeleton, TextInput } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { AskApex } from '../coach/AskApex'
import { HeightField } from './HeightField'

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 0 })
const GOALS = [
  { value: 'gain', label: 'Gain' },
  { value: 'maintain', label: 'Maintain' },
  { value: 'lose', label: 'Lose' },
] as const
const GOAL_LABEL = { gain: 'Gain weight', maintain: 'Maintain weight', lose: 'Lose weight' }
const REVIEW_TEXT: Record<FuelingReview['status'], string> = {
  collecting:
    'Review takes four weeks at this target with regular morning weigh-ins and at least 21 full days of calories logged.',
  'goal-reached':
    'Your weight trend reached your goal. Review your plan to choose a maintenance target.',
  'follow-target':
    'Recorded intake differs from your target. Review those days and follow a consistent target before adjusting.',
  'outside-weight-band':
    'Your weight has stabilized outside the maintenance range. Review your goal weight and direction.',
  'on-pace': 'Your observed weight trend is on pace. Keep your current target.',
  uncertain:
    'Recent weigh-ins vary too much to support a calorie change. Keep logging consistent morning weights.',
  adjust:
    'Your weight has been moving outside the goal pace while recorded intake was close to target.',
  'target-limit':
    'Your weight is moving outside the goal pace. Review the starting maintenance and goal pace before adjusting.',
}

/** NaN when the field is empty or doesn't hold one number. */
const asNumber = (value: string): number => parseNumber(value) ?? Number.NaN

function asOptionalNumber(value: string): number | null {
  return value.trim() ? asNumber(value) : null
}

const openError = (error: unknown, fallback: string) =>
  error instanceof RepoError ? error.userMessage : fallback
const localToday = () => localDateOf(Date.now(), currentTimeZone())

type Confirmation =
  | { kind: 'stop'; revision: number | null }
  | { kind: 'adjust'; revision: number | null; delta: number; kcal: number }

export function FuelingPanel({ onOpenWeight }: { onOpenWeight: () => void }) {
  const { db, ctx } = useDb()
  const profile = useProfile()
  const unit = profile?.unitSystem ?? 'lb'
  const toast = useToast()
  const [today, setToday] = useState(localToday)
  useEffect(() => {
    const sync = () => setToday(localToday())
    const timer = window.setInterval(sync, 60_000)
    document.addEventListener('visibilitychange', sync)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])
  const state = useLiveQuery(() => readFueling(db, today), [db, today])
  const [editor, setEditor] = useState<FuelingState | null>(null)
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null)
  const [busy, setBusy] = useState(false)
  const summary = state?.summary
  const review = state?.review
  const proposed = summary && review?.deltaKcal ? summary.dailyKcal + review.deltaKcal : null
  const proteinReviewDue =
    state?.goal?.proteinDaysPerWeek !== undefined &&
    state.goal.proteinDaysPerWeek !== state.sessionsPerWeek &&
    summary?.suggestedProteinG != null &&
    Math.abs(summary.suggestedProteinG - summary.proteinG) >= 10

  async function confirm() {
    if (!confirmation || busy) return
    setBusy(true)
    try {
      if (confirmation.kind === 'adjust') {
        await applyFuelingAdjustment(ctx(), confirmation.revision, confirmation.delta)
        toast({ message: 'Calorie target updated.', tone: 'good' })
      } else {
        await stopFuelingGoal(ctx(), confirmation.revision)
        toast({ message: 'Fueling plan stopped. Your intake history is still available.' })
      }
      setConfirmation(null)
    } catch (error) {
      toast({ message: openError(error, 'Could not update your fueling plan.'), tone: 'bad' })
      setConfirmation(null)
    } finally {
      setBusy(false)
    }
  }

  if (!state) return <Skeleton className="h-32 rounded-2xl" />
  return (
    <div className="space-y-3">
      <Card className="space-y-3" aria-labelledby="fueling-heading">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 id="fueling-heading" className="text-lg font-bold">
              {summary ? GOAL_LABEL[summary.mode] : 'Fueling plan'}
            </h2>
            {summary ? (
              <p className="text-sm text-text-2">
                {summary.currentKg === null
                  ? `Target ${formatMass(summary.targetKg, unit)}`
                  : `${formatMass(summary.currentKg, unit)} trend · ${formatMass(summary.targetKg, unit)} target`}
              </p>
            ) : null}
          </div>
          {summary?.reached && summary.mode !== 'maintain' ? (
            <Badge tone="good">Goal reached</Badge>
          ) : null}
        </div>
        {summary ? (
          <>
            <dl className="grid grid-cols-2 gap-2">
              <div className="min-w-0 rounded-xl bg-surface-2 px-3 py-2.5">
                <dt className="text-xs text-text-2">Daily calories</dt>
                <dd className="num text-lg font-bold" data-testid="fueling-daily-kcal">
                  {number.format(summary.dailyKcal)} kcal
                </dd>
              </div>
              <div className="min-w-0 rounded-xl bg-surface-2 px-3 py-2.5">
                <dt className="text-xs text-text-2">Daily protein</dt>
                <dd className="num text-lg font-bold" data-testid="fueling-daily-protein">
                  {number.format(summary.proteinG)} g
                </dd>
              </div>
            </dl>
            <div className="space-y-1 text-sm text-text-2">
              <p>
                {number.format(summary.maintenanceKcal)} kcal estimated maintenance ·{' '}
                {summary.balanceKcal > 0 ? '+' : ''}
                {number.format(summary.balanceKcal)} kcal goal balance.
              </p>
              <p>
                Your calorie target already includes usual workouts. Aim for the same protein on
                training and rest days.
              </p>
              {proteinReviewDue ? (
                <p>Your training pattern changed. Review your protein target.</p>
              ) : null}
              {summary.mode !== 'maintain' ? (
                <p>
                  Planned pace{' '}
                  {formatMass(Math.abs(summary.targetPaceKgPerWeek), unit, { decimals: 2 })} per
                  week.
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" onClick={() => setEditor(state)}>
                Edit fueling plan
              </Button>
              <Button
                variant="ghost"
                onClick={() => setConfirmation({ kind: 'stop', revision: state.revision })}
              >
                Stop plan
              </Button>
            </div>
            {summary.currentKg === null ? (
              <Button variant="ghost" onClick={onOpenWeight}>
                Update weigh-in
              </Button>
            ) : null}
          </>
        ) : (
          <>
            <p className="text-sm text-text-2">
              Set a weight goal, a daily calorie target, and an editable protein target for your
              training.
            </p>
            {state.currentKg === null ? (
              <Button variant="primary" onClick={onOpenWeight}>
                Log a weigh-in
              </Button>
            ) : (
              <Button variant="primary" onClick={() => setEditor(state)}>
                Set up fueling
              </Button>
            )}
          </>
        )}
      </Card>

      {review ? (
        <Card className="space-y-2" aria-labelledby="fueling-review-heading">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="fueling-review-heading" className="text-base font-bold">
              Fueling review
            </h2>
            <AskApex intents={[{ id: 'review-fueling', params: {} }]} />
          </div>
          <p className="text-sm text-text-2">{REVIEW_TEXT[review.status]}</p>
          <p className="num text-xs text-text-3">
            {review.morningWeighIns} morning weigh-ins · {review.daysWithIntake} calorie days
            {review.kcalAverage === null
              ? ''
              : ` · ${number.format(review.kcalAverage)} kcal/day logged`}
          </p>
          {review.paceKgPerWeek !== null ? (
            <p className="text-sm text-text-2">
              Observed pace {review.paceKgPerWeek > 0 ? '+' : ''}
              {formatMass(review.paceKgPerWeek, unit, { decimals: 2 })} per week.
            </p>
          ) : null}
          {proposed === null ? (
            summary && review.status === 'collecting' && state.goal ? (
              <p className="text-xs text-text-3">
                First check {formatLocalDate(addDays(state.goal.reviewedFrom, REVIEW_DAYS))}.
              </p>
            ) : null
          ) : (
            <Button
              variant="secondary"
              onClick={() => {
                if (review.deltaKcal !== null)
                  setConfirmation({
                    kind: 'adjust',
                    kcal: proposed,
                    delta: review.deltaKcal,
                    revision: state.revision,
                  })
              }}
            >
              Review {number.format(proposed)} kcal/day target
            </Button>
          )}
        </Card>
      ) : null}

      <IntakePanel today={today} intake={state.intake} />

      {editor ? (
        <FuelingEditor
          state={editor}
          unit={unit}
          heightCm={profile?.heightCm ?? null}
          onClose={() => setEditor(null)}
        />
      ) : null}
      <ConfirmSheet
        open={confirmation !== null}
        title={confirmation?.kind === 'stop' ? 'Stop fueling plan?' : 'Update daily calories?'}
        body={
          confirmation?.kind === 'stop'
            ? 'This clears the current targets and keeps your logged daily totals.'
            : confirmation?.kind === 'adjust'
              ? `Apply ${number.format(confirmation.kcal)} kcal/day. A fresh four-week review window starts after the change.`
              : ''
        }
        confirmLabel={confirmation?.kind === 'stop' ? 'Stop fueling plan' : 'Apply calorie target'}
        onConfirm={() => void confirm()}
        onCancel={() => setConfirmation(null)}
        busy={busy}
      />
    </div>
  )
}

function FuelingEditor({
  state,
  unit,
  heightCm,
  onClose,
}: {
  state: FuelingState
  unit: MassUnit
  heightCm: number | null
  onClose: () => void
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const id = useId()
  const { goal } = state
  const current = state.currentKg ?? goal?.referenceKg ?? null
  const present = current === null ? '' : String(Math.round(fromKg(current, unit) * 10) / 10)
  const estimate = goal?.maintenance.source === 'estimated' ? goal.maintenance : null
  const [mode, setMode] = useState<FuelingDraft['mode']>(goal?.mode ?? 'maintain')
  const [target, setTarget] = useState(
    goal ? String(Number(fromKg(goal.targetKg, unit).toPrecision(12))) : present,
  )
  const [pace, setPace] = useState(goal ? String(goal.pacePctPerWeek) : '0')
  const [source, setSource] = useState<FuelingDraft['maintenance']['source']>(
    goal?.maintenance.source ?? 'entered',
  )
  const [known, setKnown] = useState(
    goal?.maintenance.source === 'entered' ? String(goal.maintenance.dailyKcal) : '',
  )
  const [age, setAge] = useState(estimate ? String(estimate.age) : '')
  const [height, setHeight] = useState(estimate?.heightCm ?? heightCm)
  const [sex, setSex] = useState<
    Extract<FuelingDraft['maintenance'], { source: 'estimated' }>['sex'] | ''
  >(estimate?.sex ?? '')
  const [activity, setActivity] = useState(estimate?.activity ?? 'light')
  const [balance, setBalance] = useState(
    goal && goal.mode !== 'maintain' ? String(Math.abs(goal.balanceKcal)) : '',
  )
  const [protein, setProtein] = useState(goal ? String(goal.proteinG) : '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const ageValue = asNumber(age)
  let maintenance: FuelingDraft['maintenance'] | null = null
  if (source === 'entered' && Number.isFinite(asNumber(known))) {
    maintenance = { source: 'entered', dailyKcal: asNumber(known) }
  } else if (
    source === 'estimated' &&
    sex &&
    height !== null &&
    ageValue >= 18 &&
    ageValue <= 100
  ) {
    maintenance = { source: 'estimated', age: ageValue, sex, heightCm: height, activity }
  }
  const sameMaintenance =
    maintenance && goal && sameMaintenanceInputs(maintenance, goal.maintenance)
  const maintenanceKcal =
    sameMaintenance && state.summary
      ? state.summary.maintenanceKcal
      : current === null || maintenance === null
        ? null
        : startingMaintenance(current, maintenance)
  const suggestedBalance =
    maintenanceKcal && current !== null
      ? startingBalance(
          mode,
          current,
          mode === 'maintain' ? 0 : asNumber(pace) || DEFAULT_PACE[mode],
          maintenanceKcal,
        )
      : null
  const limits = maintenanceKcal === null ? null : balanceLimits(mode, maintenanceKcal)
  const suggestedProtein =
    current === null ? null : proteinSuggestion(current, mode, state.sessionsPerWeek)
  const enteredBalance = asOptionalNumber(balance)
  const signedBalance =
    mode === 'maintain'
      ? 0
      : enteredBalance === null
        ? null
        : enteredBalance * (mode === 'lose' ? -1 : 1)
  const caloriePreview =
    maintenanceKcal === null ? null : maintenanceKcal + (signedBalance ?? suggestedBalance ?? 0)
  const preciseTarget =
    goal && String(Number(fromKg(goal.targetKg, unit).toPrecision(12))) === target
      ? goal.targetKg
      : toKg(asNumber(target), unit)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!maintenance) {
      setError(
        source === 'entered'
          ? 'Enter your known maintenance intake.'
          : 'Enter age, height, and formula to estimate maintenance.',
      )
      return
    }
    setBusy(true)
    setError(null)
    try {
      await saveFuelingGoal(
        ctx(),
        {
          mode,
          targetKg: preciseTarget,
          pacePctPerWeek: mode === 'maintain' ? 0 : asNumber(pace),
          maintenance,
          balanceKcal: signedBalance,
          proteinG: asOptionalNumber(protein),
        },
        state.revision,
      )
      toast({ message: 'Fueling plan saved.', tone: 'good' })
      onClose()
    } catch (cause) {
      setError(openError(cause, 'Could not save your fueling plan.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open
      dismissible={!busy}
      onClose={onClose}
      title={goal ? 'Edit fueling plan' : 'Set up fueling'}
    >
      <form className="space-y-4 pt-3" onSubmit={(event) => void save(event)}>
        <Segmented
          label="Weight goal"
          value={mode}
          options={[...GOALS]}
          onChange={(next) => {
            setMode(next)
            setPace(String(DEFAULT_PACE[next]))
            setBalance('')
          }}
        />
        <Field label={`Goal weight (${unit})`} htmlFor={`${id}-weight`}>
          <TextInput
            id={`${id}-weight`}
            inputMode="decimal"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          />
        </Field>
        {mode !== 'maintain' ? (
          <Field
            label="Pace (% of body weight per week)"
            htmlFor={`${id}-pace`}
            hint={mode === 'gain' ? 'Choose 0.1% to 0.5%.' : 'Choose 0.1% to 0.75%.'}
          >
            <TextInput
              id={`${id}-pace`}
              inputMode="decimal"
              value={pace}
              onChange={(e) => setPace(e.target.value)}
            />
          </Field>
        ) : null}

        <div className="space-y-3 rounded-xl border border-line p-3">
          <p className="text-sm font-semibold">Starting maintenance</p>
          <Segmented
            label="Maintenance source"
            value={source}
            onChange={setSource}
            options={[
              { value: 'entered', label: 'I know it' },
              { value: 'estimated', label: 'Estimate it' },
            ]}
          />
          {source === 'entered' ? (
            <Field
              label="Maintenance calories (kcal/day)"
              htmlFor={`${id}-known`}
              hint="Enter the intake that keeps your weight steady with your usual workouts."
            >
              <TextInput
                id={`${id}-known`}
                inputMode="numeric"
                value={known}
                onChange={(e) => setKnown(e.target.value)}
              />
            </Field>
          ) : (
            <>
              <Field label="Age" htmlFor={`${id}-age`} hint="This estimate uses an adult equation.">
                <TextInput
                  id={`${id}-age`}
                  inputMode="numeric"
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                />
              </Field>
              <HeightField
                system={unit === 'lb' ? 'imperial' : 'metric'}
                valueCm={height}
                onChange={setHeight}
              />
              <Field
                label="Resting energy equation"
                htmlFor={`${id}-equation`}
                hint="Choose the equation inputs that apply to you."
              >
                <Select
                  id={`${id}-equation`}
                  value={sex}
                  onChange={(e) =>
                    setSex(
                      e.target.value === 'male'
                        ? 'male'
                        : e.target.value === 'female'
                          ? 'female'
                          : '',
                    )
                  }
                >
                  <option value="">Choose equation</option>
                  <option value="female">Female equation</option>
                  <option value="male">Male equation</option>
                </Select>
              </Field>
              <Field
                label="Usual activity"
                htmlFor={`${id}-activity`}
                hint="Include movement outside the gym and your usual workouts."
              >
                <Select
                  id={`${id}-activity`}
                  value={activity}
                  onChange={(e) => setActivity(e.target.value as typeof activity)}
                >
                  <option value="mostly-seated">Mostly seated</option>
                  <option value="light">Lightly active</option>
                  <option value="moderate">Moderately active</option>
                  <option value="high">Very active</option>
                </Select>
              </Field>
              {maintenanceKcal !== null ? (
                <p className="num text-sm text-text-2">
                  Estimated {number.format(maintenanceKcal)} kcal/day
                </p>
              ) : null}
            </>
          )}
        </div>

        {mode !== 'maintain' ? (
          <Field
            label={
              mode === 'gain' ? 'Daily surplus (kcal)' : 'Daily deficit (kcal below maintenance)'
            }
            htmlFor={`${id}-balance`}
            hint={
              limits
                ? `Leave blank to use ${Math.abs(suggestedBalance ?? 0)} kcal/day. Adjustable up to ${Math.abs(mode === 'gain' ? limits.max : limits.min)}.`
                : 'Leave blank for a starting suggestion.'
            }
          >
            <TextInput
              id={`${id}-balance`}
              inputMode="numeric"
              value={balance}
              onChange={(e) => setBalance(e.target.value)}
            />
          </Field>
        ) : null}

        <Field
          label="Daily protein (g)"
          htmlFor={`${id}-protein`}
          hint={
            suggestedProtein === null
              ? 'Log a recent weigh-in to calculate a suggestion.'
              : `Suggested ${suggestedProtein} g/day based on your weight, goal${state.sessionsPerWeek ? ` and ${state.sessionsPerWeek} ${state.trainingBasis === 'completed' ? 'logged strength' : 'scheduled training'} days per week` : ''}. Clear the field to use it.`
          }
        >
          <TextInput
            id={`${id}-protein`}
            inputMode="numeric"
            value={protein}
            onChange={(e) => setProtein(e.target.value)}
            placeholder={suggestedProtein === null ? undefined : String(suggestedProtein)}
          />
        </Field>
        {caloriePreview !== null && Number.isFinite(caloriePreview) ? (
          <p className="num text-sm font-semibold">
            Daily target {number.format(caloriePreview)} kcal
          </p>
        ) : null}
        {error ? (
          <p className="text-sm text-bad" role="alert">
            {error}
          </p>
        ) : null}
        <Button type="submit" block variant="primary" loading={busy}>
          Save fueling plan
        </Button>
      </form>
    </Sheet>
  )
}

function IntakePanel({ today, intake }: { today: string; intake: FuelingState['intake'] }) {
  const { db } = useDb()
  const id = useId()
  const [date, setDate] = useState(today)
  // With its date: a moment after the date changes, the query still holds the day before it.
  const read = useLiveQuery(async () => ({ date, totals: await readIntakeDay(db, date) }), [db, date])
  return (
    <Card className="space-y-3" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`} className="text-base font-bold">
        Daily intake
      </h2>
      <p className="text-sm text-text-2">
        Log whole-day totals when you have them. You can enter calories, protein, or both.
      </p>
      <Field label="Intake date" htmlFor={`${id}-date`}>
        <TextInput
          id={`${id}-date`}
          type="date"
          max={today}
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="min-w-0"
        />
      </Field>
      {read?.date === date && isLocalDate(date) && date <= today ? (
        <IntakeForm key={date} date={date} value={read.totals} />
      ) : null}
      {intake.length ? (
        <details className="space-y-2 border-t border-line pt-2">
          <summary className="min-h-11 py-2 text-sm font-semibold">Recent totals</summary>
          <ul className="divide-y divide-line">
            {[...intake].reverse().map((day) => (
              <li key={day.localDate}>
                <button
                  type="button"
                  className="flex min-h-11 w-full flex-wrap items-center justify-between gap-x-2 py-2 text-left text-sm"
                  onClick={() => setDate(day.localDate)}
                >
                  <span className="font-semibold">{formatLocalDate(day.localDate)}</span>
                  <span className="num text-text-2">
                    {[
                      day.kcal === null ? null : `${number.format(day.kcal)} kcal`,
                      day.proteinG === null ? null : `${day.proteinG} g protein`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  )
}

function IntakeForm({ date, value }: { date: string; value: IntakeTotals | null }) {
  const { ctx } = useDb()
  const toast = useToast()
  const id = useId()
  const [calories, setCalories] = useState(value?.kcal?.toString() ?? '')
  const [protein, setProtein] = useState(value?.proteinG?.toString() ?? '')
  const [busy, setBusy] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    try {
      const totals = { kcal: asOptionalNumber(calories), proteinG: asOptionalNumber(protein) }
      if (
        (totals.kcal !== null &&
          (!Number.isInteger(totals.kcal) || totals.kcal < 0 || totals.kcal > 12000)) ||
        (totals.proteinG !== null &&
          (!Number.isInteger(totals.proteinG) || totals.proteinG < 0 || totals.proteinG > 800))
      )
        throw new RepoError(
          'validation',
          'Enter whole numbers from 0 to 12,000 kcal or 0 to 800 g.',
        )
      await saveIntakeTotals(ctx(), date, totals)
      toast({
        message:
          calories.trim() || protein.trim() ? 'Daily totals saved.' : 'Daily totals cleared.',
        tone: 'good',
      })
    } catch (error) {
      toast({ message: openError(error, 'Could not save your daily totals.'), tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="space-y-2" onSubmit={(e) => void save(e)}>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Calories (kcal)" htmlFor={`${id}-energy`}>
          <TextInput
            id={`${id}-energy`}
            className="min-w-0"
            inputMode="numeric"
            value={calories}
            onChange={(e) => setCalories(e.target.value)}
          />
        </Field>
        <Field label="Protein (g)" htmlFor={`${id}-protein`}>
          <TextInput
            id={`${id}-protein`}
            className="min-w-0"
            inputMode="numeric"
            value={protein}
            onChange={(e) => setProtein(e.target.value)}
          />
        </Field>
      </div>
      <Button
        type="submit"
        variant="secondary"
        loading={busy}
        disabled={!calories.trim() && !protein.trim() && !value}
      >
        Save daily totals
      </Button>
    </form>
  )
}
