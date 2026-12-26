import { useState, type ReactNode } from 'react'
import { navigate } from '../../app/router'
import { useNow } from '../../app/useNow'
import { useDb } from '../../app/db-context'
import { requestPersistence } from '../../data/storage'
import {
  COMPETITION_STANDARDS,
  completeOnboarding,
  type OnboardingInput,
} from '../../data/repositories/profile'
import type { LiftGroup, LiftStandards } from '../../data/records'
import { goalTitle } from '../../domain/goals/words'
import { PRESET_LABEL, type PresetId } from '../../domain/equipment/presets'
import { levelOf, recommendedTemplate, templateById, TEMPLATES } from '../../domain/planner/templates'
import { currentTimeZone, isLocalDate, localDateOf } from '../../domain/time/time'
import { formatMass, toKg, type EnteredMass, type MassUnit } from '../../domain/units/mass'
import { parseNumber } from '../../domain/units/number'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon, type IconName } from '../../ui/Icon'
import { Banner, Chip, Field, Segmented, TextInput } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { RepoError } from '../../data/errors'
import { HeightField } from '../body/HeightField'
import { BrandLockup } from '../../ui/Brand'
import { Welcome } from './Welcome'

type Step = 'welcome' | 'goal' | 'about' | 'lifts' | 'equipment' | 'ready'
const STEPS: Step[] = ['goal', 'about', 'lifts', 'equipment', 'ready']

interface LiftEntry {
  weight: string
  reps: string
  performedOn: string
}

const LIFT_EXERCISE: Record<LiftGroup, string> = {
  squat: 'back-squat',
  bench: 'bench-press',
  deadlift: 'deadlift',
}
const LIFT_LABEL: Record<LiftGroup, string> = {
  squat: 'Squat',
  bench: 'Bench press',
  deadlift: 'Deadlift',
}

function parsePositive(s: string): number | null {
  const n = parseNumber(s)
  return n !== null && n > 0 ? n : null
}

export function Onboarding() {
  const { ctx, switchMode, mode } = useDb()
  const toast = useToast()
  const [step, setStep] = useState<Step>('welcome')
  const [unit, setUnit] = useState<MassUnit>('lb')
  const [goalPreset, setGoalPreset] = useState<OnboardingInput['goalPreset']>('apex')
  const [customTotal, setCustomTotal] = useState('')
  const [customBench, setCustomBench] = useState('')
  const [bodyMass, setBodyMass] = useState('')
  const [heightCm, setHeightCm] = useState<number | null>(null)
  const [experience, setExperience] = useState<OnboardingInput['experience']>('unknown')
  const [days, setDays] = useState<number | null>(null)
  const [minutes, setMinutes] = useState(50)
  const [standards, setStandards] = useState<LiftStandards>(COMPETITION_STANDARDS)
  const [lifts, setLifts] = useState<Record<LiftGroup, LiftEntry>>({
    squat: { weight: '', reps: '', performedOn: '' },
    bench: { weight: '', reps: '', performedOn: '' },
    deadlift: { weight: '', reps: '', performedOn: '' },
  })
  const [preset, setPreset] = useState<PresetId | null>('commercial-lb')
  /** The athlete's own pick; null follows the suggestion as answers change. */
  const [planPick, setPlanPick] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const idx = STEPS.indexOf(step as Step)
  const go = (s: Step) => {
    setError(null)
    setStep(s)
    window.scrollTo({ top: 0 })
  }
  const next = () => go(STEPS[Math.min(STEPS.length - 1, idx + 1)]!)
  const prev = () => (idx <= 0 ? go('welcome') : go(STEPS[idx - 1]!))

  function changeUnit(nextUnit: MassUnit) {
    if (nextUnit === unit) return
    const convert = (text: string) => {
      const value = parsePositive(text)
      return value === null
        ? text
        : formatMass(toKg(value, unit), nextUnit, { withUnit: false, decimals: 3 })
    }
    setCustomBench(convert(customBench))
    setCustomTotal(convert(customTotal))
    setBodyMass(convert(bodyMass))
    setLifts({
      squat: { ...lifts.squat, weight: convert(lifts.squat.weight) },
      bench: { ...lifts.bench, weight: convert(lifts.bench.weight) },
      deadlift: { ...lifts.deadlift, weight: convert(lifts.deadlift.weight) },
    })
    setPreset((p) => (p ? (p.replace(/-(lb|kg)$/, `-${nextUnit}`) as PresetId) : p))
    setUnit(nextUnit)
  }

  const today = localDateOf(useNow(60_000), currentTimeZone())
  const bodyKg = toKg(parsePositive(bodyMass) ?? 0, unit)
  const invalidBodyMass = bodyMass.trim() !== '' && (bodyKg < 20 || bodyKg > 400)
  const invalidTargets =
    goalPreset === 'custom' &&
    [customTotal, customBench].some(
      (t) => t.trim() !== '' && (parsePositive(t) === null || toKg(parsePositive(t)!, unit) > 2000),
    )
  const liftErrors = (Object.keys(lifts) as LiftGroup[]).filter((k) => {
    const e = lifts[k]
    const w = e.weight.trim()
    const r = e.reps.trim()
    if (!w && !r && !e.performedOn) return false
    const reps = Number(r)
    return (
      (e.performedOn !== '' && (!isLocalDate(e.performedOn) || e.performedOn > today)) ||
      parsePositive(w) === null ||
      toKg(parsePositive(w) ?? 0, unit) > 1500 ||
      !Number.isInteger(reps) ||
      reps < 1 ||
      reps > 20
    )
  })

  const suggested = recommendedTemplate(levelOf(experience), days)
  const weeklyPlan = (planPick && templateById(planPick)) || suggested.template

  function buildInput(): OnboardingInput {
    const entered = (v: number): EnteredMass => ({ value: v, unit })
    const apex = goalPreset === 'apex'
    const total = apex
      ? { value: 1000, unit: 'lb' as const }
      : goalPreset === 'custom' && parsePositive(customTotal)
        ? entered(parsePositive(customTotal)!)
        : null
    const bench = apex
      ? { value: 315, unit: 'lb' as const }
      : goalPreset === 'custom' && parsePositive(customBench)
        ? entered(parsePositive(customBench)!)
        : null
    const bm = parsePositive(bodyMass)
    return {
      unitSystem: unit,
      goalPreset,
      totalTarget: total,
      benchTarget: bench,
      bodyMass: bm ? entered(bm) : null,
      experience,
      trainingDaysPerWeek: days,
      sessionMinutes: minutes,
      dotsCategory: null,
      heightCm: heightCm !== null ? Math.round(heightCm * 10) / 10 : null,
      standards,
      baselines: (Object.keys(lifts) as LiftGroup[]).flatMap((k) => {
        const w = parsePositive(lifts[k].weight)
        const r = Number(lifts[k].reps)
        if (!w || !Number.isInteger(r) || r < 1) return []
        return [
          {
            liftGroup: k,
            exerciseId: LIFT_EXERCISE[k],
            entered: entered(w),
            reps: r,
            rir: null,
            performedOn: lifts[k].performedOn || null,
          },
        ]
      }),
      equipmentPreset: preset,
      weeklyPlan: { templateId: weeklyPlan.id },
    }
  }

  async function finish() {
    setBusy(true)
    setError(null)
    try {
      await completeOnboarding(ctx(), buildInput())
      await requestPersistence()
      navigate({ name: 'home' }, { replace: true })
    } catch (e) {
      setError(
        e instanceof RepoError
          ? `${e.userMessage}${e.issues?.length ? ` (${e.issues[0]})` : ''}`
          : 'Could not save. Please try again.',
      )
    } finally {
      setBusy(false)
    }
  }

  async function startDemo() {
    setBusy(true)
    try {
      switchMode('demo')
      toast({ message: 'Demo mode: example data only. Your real data is untouched.' })
    } finally {
      setBusy(false)
    }
  }

  if (mode === 'demo') return <DemoSeeder />

  if (step === 'welcome') {
    return (
      <Welcome
        onStart={() => go('goal')}
        onDemo={() => void startDemo()}
        onRestore={() => navigate({ name: 'settings-section', section: 'data' })}
        exploring={busy}
      />
    )
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col px-5 pb-6 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="flex items-center gap-3 py-2">
        <button
          type="button"
          onClick={prev}
          className="flex size-11 items-center justify-center rounded-full hover:bg-surface-2"
          aria-label="Back"
        >
          <Icon name="chevronLeft" />
        </button>
        <div
          className="flex flex-1 gap-1.5"
          aria-label={`Step ${idx + 1} of ${STEPS.length}`}
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={STEPS.length}
          aria-valuenow={idx + 1}
        >
          {STEPS.map((s, i) => (
            <span
              key={s}
              className={cx('h-1.5 flex-1 rounded-full', i <= idx ? 'bg-accent' : 'bg-surface-3')}
            />
          ))}
        </div>
      </div>

      <main className="flex-1 pt-4">
        {step === 'goal' && (
          <StepBody title="What are you training for?" subtitle="You can change goals anytime.">
            <Segmented
              label="Units"
              value={unit}
              onChange={changeUnit}
              options={[
                { value: 'lb', label: 'Pounds (lb)' },
                { value: 'kg', label: 'Kilograms (kg)' },
              ]}
            />
            <div className="mt-5 space-y-3">
              <ChoiceCard
                selected={goalPreset === 'apex'}
                onClick={() => setGoalPreset('apex')}
                icon="trophy"
                title="1,000 lb total + 315 lb bench"
                subtitle={`Verified squat + bench + deadlift singles${unit === 'kg' ? ` (${formatMass(toKg(1000, 'lb'), 'kg', { decimals: 1 })} / ${formatMass(toKg(315, 'lb'), 'kg', { decimals: 1 })})` : ''}, with the bench goal tracked on its own.`}
              />
              <ChoiceCard
                selected={goalPreset === 'general'}
                onClick={() => setGoalPreset('general')}
                icon="activity"
                title="General strength"
                subtitle="Get stronger without a target weight. Your goal is to train every week."
              />
              <ChoiceCard
                selected={goalPreset === 'custom'}
                onClick={() => setGoalPreset('custom')}
                icon="target"
                title="Custom targets"
                subtitle="Set your own total and bench targets."
              />
            </div>
            {invalidTargets && (
              <p role="alert" className="mt-2 text-sm text-bad">
                Enter a positive target up to {formatMass(2000, unit)}, or leave it empty.
              </p>
            )}
            {goalPreset === 'custom' && (
              <div className="mt-4 grid grid-cols-2 gap-3">
                <Field label={`Total (${unit})`} htmlFor="goal-total">
                  <TextInput
                    id="goal-total"
                    inputMode="decimal"
                    value={customTotal}
                    onChange={(e) => setCustomTotal(e.target.value)}
                    placeholder="optional"
                  />
                </Field>
                <Field label={`Bench (${unit})`} htmlFor="goal-bench">
                  <TextInput
                    id="goal-bench"
                    inputMode="decimal"
                    value={customBench}
                    onChange={(e) => setCustomBench(e.target.value)}
                    placeholder="optional"
                  />
                </Field>
              </div>
            )}
          </StepBody>
        )}

        {step === 'about' && (
          <StepBody
            title="About your training"
            subtitle="Everything here is optional. Skip what you don't know."
          >
            <Field
              label={`Body weight (${unit})`}
              hint="Used for strength-to-bodyweight ratios. Optional."
              htmlFor="bm"
            >
              <TextInput
                id="bm"
                inputMode="decimal"
                value={bodyMass}
                onChange={(e) => setBodyMass(e.target.value)}
                placeholder="e.g. 200"
              />
            </Field>
            {invalidBodyMass && (
              <p role="alert" className="text-sm text-bad">
                Enter a weight between {formatMass(20, unit)} and {formatMass(400, unit)}, or leave
                it empty.
              </p>
            )}
            <HeightField
              valueCm={heightCm}
              system={unit === 'lb' ? 'imperial' : 'metric'}
              onChange={setHeightCm}
              label="Height (optional, for FFMI)"
            />
            <Group label="Lifting experience">
              {(
                [
                  ['new', 'New'],
                  ['novice', '< 1 year'],
                  ['intermediate', '1–3 years'],
                  ['advanced', '3+ years'],
                ] as const
              ).map(([v, l]) => (
                <Chip
                  key={v}
                  selected={experience === v}
                  onClick={() => setExperience(experience === v ? 'unknown' : v)}
                >
                  {l}
                </Chip>
              ))}
            </Group>
            <Group label="Days per week">
              {[2, 3, 4, 5, 6].map((d) => (
                <Chip
                  key={d}
                  selected={days === d}
                  onClick={() => setDays(days === d ? null : d)}
                  className="min-w-12"
                >
                  {d}
                </Chip>
              ))}
            </Group>
            <Group label="Workout length" hint="Includes warm-up, rest and setup.">
              {[30, 40, 50, 60, 75].map((m) => (
                <Chip key={m} selected={minutes === m} onClick={() => setMinutes(m)}>
                  {m} min
                </Chip>
              ))}
            </Group>
            <Group label="Bench standard">
              <Segmented
                label="Bench standard"
                value={standards.benchPause}
                onChange={(v) => setStandards({ ...standards, benchPause: v })}
                options={[
                  { value: 'paused', label: 'Paused' },
                  { value: 'touch-and-go', label: 'Touch-and-go' },
                ]}
              />
            </Group>
            <Group label="Squat depth">
              <Segmented
                label="Squat depth"
                value={standards.squatDepth}
                onChange={(v) => setStandards({ ...standards, squatDepth: v })}
                options={[
                  { value: 'competition', label: 'Below parallel' },
                  { value: 'parallel', label: 'Parallel' },
                  { value: 'unspecified', label: 'Not tracked' },
                ]}
              />
            </Group>
            <Group label="Deadlift style">
              <Segmented
                label="Deadlift style"
                value={standards.deadliftStyle}
                onChange={(v) => setStandards({ ...standards, deadliftStyle: v })}
                options={[
                  { value: 'conventional', label: 'Conventional' },
                  { value: 'sumo', label: 'Sumo' },
                  { value: 'either', label: 'Either' },
                ]}
              />
            </Group>
          </StepBody>
        )}

        {step === 'lifts' && (
          <StepBody
            title="Know any recent sets?"
            subtitle="A recent set helps plan your first workouts. APEX never guesses — skip any lift and it will help you find a working weight as you train."
          >
            <div className="space-y-4">
              {(Object.keys(lifts) as LiftGroup[]).map((k) => (
                <div key={k} className="card p-4">
                  <p className="mb-2 font-semibold">{LIFT_LABEL[k]}</p>
                  <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-2">
                    <Field label={`Weight (${unit})`} htmlFor={`w-${k}`}>
                      <TextInput
                        id={`w-${k}`}
                        inputMode="decimal"
                        value={lifts[k].weight}
                        onChange={(e) =>
                          setLifts({ ...lifts, [k]: { ...lifts[k], weight: e.target.value } })
                        }
                        placeholder="—"
                      />
                    </Field>
                    <span className="pb-3 text-text-2">×</span>
                    <Field label="Reps" htmlFor={`r-${k}`}>
                      <TextInput
                        id={`r-${k}`}
                        inputMode="numeric"
                        value={lifts[k].reps}
                        onChange={(e) =>
                          setLifts({ ...lifts, [k]: { ...lifts[k], reps: e.target.value } })
                        }
                        placeholder="—"
                      />
                    </Field>
                  </div>
                  {(lifts[k].weight || lifts[k].reps || lifts[k].performedOn) && (
                    <div className="mt-3">
                      <Field
                        label={`Date of ${LIFT_LABEL[k].toLowerCase()} set (optional)`}
                        htmlFor={`date-${k}`}
                      >
                        <TextInput
                          id={`date-${k}`}
                          type="date"
                          max={today}
                          value={lifts[k].performedOn}
                          onChange={(e) =>
                            setLifts({
                              ...lifts,
                              [k]: { ...lifts[k], performedOn: e.target.value },
                            })
                          }
                        />
                      </Field>
                    </div>
                  )}
                  {liftErrors.includes(k) ? (
                    <p className="mt-2 text-[13px] font-medium text-bad">
                      Enter a weight up to {formatMass(1500, unit)} and 1–20 reps. Any date must be
                      today or earlier.
                    </p>
                  ) : null}
                </div>
              ))}
            </div>
            <p className="mt-3 text-[13px] text-text-2">
              Saved as self-reported starting points — they are not counted as verified lifts.
            </p>
          </StepBody>
        )}

        {step === 'equipment' && (
          <StepBody
            title="Where do you train?"
            subtitle="Pick the closest match. You can edit bars, plates and machines later."
          >
            <div className="space-y-3">
              {(['commercial', 'home', 'minimal'] as const).map((p) => {
                const id = `${p}-${unit}` as PresetId
                return (
                  <ChoiceCard
                    key={p}
                    selected={preset === id}
                    onClick={() => setPreset(id)}
                    icon={
                      p === 'commercial' ? 'dumbbell' : p === 'home' ? 'house' : 'personStanding'
                    }
                    title={PRESET_LABEL[id]}
                    subtitle={
                      p === 'commercial'
                        ? 'Barbells, full plates, dumbbells, cables and machines.'
                        : p === 'home'
                          ? 'Rack, barbell, plates, bench, adjustable dumbbells.'
                          : 'For travel or limited setups.'
                    }
                  />
                )
              })}
              <ChoiceCard
                selected={preset === null}
                onClick={() => setPreset(null)}
                icon="sliders-horizontal"
                title="I'll set it up later"
                subtitle="Plans will ask before assuming equipment."
              />
            </div>
          </StepBody>
        )}

        {step === 'ready' && (
          <StepBody
            title="You're set"
            subtitle="Here's what APEX will use. Nothing leaves this device."
          >
            <ul className="card divide-y divide-[var(--line)] p-0">
              <Summary
                label="Goal"
                value={
                  goalPreset === 'apex'
                    ? '1,000 lb total · 315 lb bench'
                    : goalPreset === 'general'
                      ? goalTitle({ kind: 'consistency', daysPerWeek: weeklyPlan.days.length })
                      : [[customTotal, 'total'], [customBench, 'bench']].flatMap(([v, name]) => (parsePositive(v!) ? [`${parsePositive(v!)!.toLocaleString('en-US')} ${unit} ${name}`] : [])).join(' · ') || 'Add one anytime'
                }
              />
              <Summary label="Weekly plan" value={weeklyPlan.name} />
              <Summary label="Workout length" value={`${minutes} minutes, all-inclusive`} />
              <Summary
                label="Body weight"
                value={parsePositive(bodyMass) ? `${parsePositive(bodyMass)} ${unit}` : 'Not set'}
              />
              <Summary
                label="Known lifts"
                value={
                  buildInput().baselines.length
                    ? buildInput()
                        .baselines.map(
                          (b) => `${LIFT_LABEL[b.liftGroup]} ${b.entered.value}×${b.reps}`,
                        )
                        .join(', ')
                    : 'None — found in your first workout'
                }
              />
              <Summary label="Equipment" value={preset ? PRESET_LABEL[preset] : 'Set up later'} />
            </ul>
            <WeeklyPlanChoice
              plan={weeklyPlan}
              suggestedId={suggested.template.id}
              note={weeklyPlan.id === suggested.template.id ? suggested.note : null}
              why={
                experience === 'unknown'
                  ? 'Suggested because you skipped experience: it starts simple and moves up as you do.'
                  : `Suggested for ${days ?? 3} days a week at your experience.`
              }
              onPick={setPlanPick}
            />
            <div className="mt-4">
              <Banner tone="info" title="Keep your data safe">
                Data lives in this browser. Browsers can clear site data (for example after weeks
                without use on iPhone, or when storage is low). APEX will ask the browser to keep it
                and remind you to export backups.
              </Banner>
            </div>
            {error ? (
              <div className="mt-3">
                <Banner tone="bad" role="alert" title="Couldn't finish setup">
                  {error}
                </Banner>
              </div>
            ) : null}
          </StepBody>
        )}
      </main>

      <div className="sticky bottom-0 -mx-5 mt-6 flex flex-col gap-2 bg-bg/95 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        {step === 'ready' ? (
          <Button
            variant="primary"
            size="xl"
            block
            onClick={() => void finish()}
            loading={busy}
            iconRight="arrowRight"
          >
            Start training
          </Button>
        ) : (
          <Button
            variant="primary"
            size="xl"
            block
            onClick={next}
            disabled={
              (step === 'lifts' && liftErrors.length > 0) ||
              (step === 'about' && invalidBodyMass) ||
              (step === 'goal' && invalidTargets)
            }
            iconRight="arrowRight"
          >
            Continue
          </Button>
        )}
        {(step === 'about' && !bodyMass && heightCm === null) ||
        (step === 'lifts' &&
          Object.values(lifts).every((lift) => !lift.weight && !lift.reps && !lift.performedOn)) ? (
          <Button variant="ghost" block onClick={next}>
            Skip for now
          </Button>
        ) : null}
      </div>
    </div>
  )
}

function DemoSeeder() {
  const { db, switchMode } = useDb()
  const [state, setState] = useState<'idle' | 'busy' | 'error'>('idle')
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 px-6 text-center">
      <Wordmark />
      <h1 className="text-2xl font-bold">Demo mode</h1>
      <p className="text-text-2">
        Demo mode uses a separate, clearly labeled database filled with made-up example training.
        Nothing you do here touches your real records.
      </p>
      <Button
        variant="primary"
        size="xl"
        loading={state === 'busy'}
        onClick={() => {
          setState('busy')
          void import('../../data/demo')
            .then(({ seedDemo }) => seedDemo(db))
            .then(() => navigate({ name: 'home' }, { replace: true }))
            .catch(() => setState('error'))
        }}
      >
        Load example data
      </Button>
      {state === 'error' ? <p className="text-bad">Could not create demo data.</p> : null}
      <Button variant="ghost" onClick={() => switchMode('real')}>
        Back to my data
      </Button>
    </div>
  )
}

export function Wordmark({ small }: { small?: boolean }) {
  return <BrandLockup size={small ? 'sm' : 'lg'} signature />
}

function StepBody({
  title,
  subtitle,
  children,
}: {
  title: string
  subtitle?: string
  children: ReactNode
}) {
  return (
    <section>
      <h1 className="text-[28px] font-bold leading-tight">{title}</h1>
      {subtitle ? (
        <p className="mb-5 mt-1.5 text-[15px] text-text-2">{subtitle}</p>
      ) : (
        <div className="mb-5" />
      )}
      <div className="space-y-5">{children}</div>
    </section>
  )
}

function Group({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-2 text-[14px] font-semibold">{label}</legend>
      <div className="flex flex-wrap gap-2">{children}</div>
      {hint ? <p className="mt-1.5 text-[13px] text-text-2">{hint}</p> : null}
    </fieldset>
  )
}

/** The plan training starts with: every day listed, and one tap to pick another. */
function WeeklyPlanChoice({
  plan,
  suggestedId,
  note,
  why,
  onPick,
}: {
  plan: (typeof TEMPLATES)[number]
  suggestedId: string
  note: string | null
  why: string
  onPick: (id: string | null) => void
}) {
  return (
    <section className="card mt-4 p-4" aria-label="Your weekly plan">
      <h2 className="text-[17px] font-bold">{plan.name}</h2>
      <p className="mt-0.5 text-[14px] text-text-2">
        {plan.id === suggestedId ? (note ?? why) : plan.description}
      </p>
      <ol className="mt-3 space-y-1.5">
        {plan.days.map((day, i) => (
          <li key={day.key} className="flex gap-3 text-[15px]">
            <span className="num w-12 shrink-0 text-text-2">Day {i + 1}</span>
            <span className="font-semibold">{day.label}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-[13px] text-text-2">
        Three building weeks, then a lighter one. Miss a day and the plan picks up where you left
        off.
      </p>
      <details className="mt-2 border-t border-line pt-1">
        <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-accent-ink">
          Choose a different plan
        </summary>
        <div role="radiogroup" aria-label="Weekly plan" className="space-y-2 pt-1">
          {TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="radio"
              aria-checked={t.id === plan.id}
              onClick={() => onPick(t.id === suggestedId ? null : t.id)}
              className={cx(
                'min-h-11 w-full rounded-2xl border p-3 text-left',
                t.id === plan.id ? 'border-[var(--accent-bright)] bg-accent-soft' : 'border-line',
              )}
            >
              <span className="block font-semibold">
                {t.name}
                {t.id === suggestedId ? (
                  <span className="font-normal text-text-2"> · suggested</span>
                ) : null}
              </span>
              <span className="block text-[13px] text-text-2">{t.description}</span>
            </button>
          ))}
        </div>
      </details>
    </section>
  )
}

function ChoiceCard({
  selected,
  onClick,
  icon,
  title,
  subtitle,
}: {
  selected: boolean
  onClick: () => void
  icon: IconName | 'sliders-horizontal'
  title: string
  subtitle: string
}) {
  const name: IconName = icon === 'sliders-horizontal' ? 'slidersHorizontal' : icon
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onClick}
      className={cx(
        'flex w-full items-start gap-3 rounded-[20px] border-2 bg-surface p-4 text-left transition-colors',
        selected ? 'border-accent' : 'border-line hover:border-text-3',
      )}
    >
      <span
        className={cx(
          'flex size-10 shrink-0 items-center justify-center rounded-2xl',
          selected ? 'bg-accent text-on-accent' : 'bg-surface-2 text-text-2',
        )}
      >
        <Icon name={name} size={20} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{title}</span>
        <span className="block text-[14px] text-text-2">{subtitle}</span>
      </span>
      <span
        className={cx(
          'mt-1 flex size-6 shrink-0 items-center justify-center rounded-full border-2',
          selected ? 'border-accent bg-accent text-on-accent' : 'border-line',
        )}
      >
        {selected ? <Icon name="check" size={14} strokeWidth={3} /> : null}
      </span>
    </button>
  )
}

function Summary({ label, value }: { label: string; value: string }) {
  return (
    <li className="flex items-start justify-between gap-4 px-4 py-3">
      <span className="text-[14px] text-text-2">{label}</span>
      <span className="text-right text-[15px] font-semibold">{value}</span>
    </li>
  )
}
