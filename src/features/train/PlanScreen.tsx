import { useState } from 'react'
import { useDb, useProfile, useSetting } from '../../app/db-context'
import { back, Link, navigate } from '../../app/router'
import { useEnergyBodyMass } from '../../app/useEnergyBodyMass'
import { startPlan } from '../../app/planActions'
import { startPlannedSession } from '../../app/startPlan'
import { usePlanChanges } from '../../app/usePlanChanges'
import { useTodayPlan } from '../../app/useToday'
import { RepoError } from '../../data/errors'
import { getActiveSession } from '../../data/repositories/sessions'
import { SETTINGS } from '../../data/settings'
import { REGION_INFO } from '../../domain/body/muscleBalance'
import { getExercise } from '../../domain/catalog/catalog'
import { estimatePlanEnergy, formatEnergyRange } from '../../domain/energy/workout'
import type { PlannedSlot } from '../../domain/planner/generate'
import { levelOf, recommendedTemplate, SESSION_MINUTES, TEMPLATES } from '../../domain/planner/templates'
import type { PlannedSetLike } from '../../domain/session/state'
import { formatLocalDate } from '../../domain/time/time'
import { formatMass, fromKg, type MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Badge, Banner, Card, SectionTitle, Skeleton } from '../../ui/primitives'
import { SavedCheckbox } from '../../ui/SavedCheckbox'
import { Sheet } from '../../ui/Sheet'
import { Stepper } from '../../ui/Stepper'
import { useToast } from '../../ui/Toast'
import { BackButton } from '../settings/SettingsPage'
import { ExerciseGuideSheet, ExerciseThumbnail } from '../exercises/ExerciseTechnique'
import { screenIntents } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'
import { AddExerciseSheet } from './AddExerciseSheet'
import { ChangeExerciseSheet } from './ChangeExerciseSheet'
import { TestOffer } from './TestOffer'

const ROLE: Record<PlannedSlot['role'], string> = { main: 'Main lift', secondary: 'Supporting', accessory: 'Accessory', resilience: 'Tendon & stability' }

function load(kg: number | null, unit: MassUnit) {
  return kg === null ? null : `${Math.round(fromKg(kg, unit) * 10) / 10}`
}

/** Groups a prescription into readable lines: "Warm-up ×5", "Top 1 × 3 @ 225 lb · RIR 2", … */
export function summarize(p: readonly PlannedSetLike[], unit: MassUnit): string[] {
  const lines: string[] = []
  const warm = p.filter((s) => s.setType === 'warmup')
  if (warm.length) lines.push(`Warm-up × ${warm.length}`)
  const groups: { key: string; n: number; s: PlannedSetLike }[] = []
  for (const s of p.filter((x) => x.setType !== 'warmup')) {
    const key = `${s.setType}|${s.targetReps}|${s.targetRepsMax}|${s.targetLoadKg}|${s.targetRir}|${s.targetDurationSec}|${s.side}`
    const g = groups[groups.length - 1]
    if (g && g.key === key) g.n++
    else groups.push({ key, n: 1, s })
  }
  for (const g of groups) {
    const s = g.s
    const label = s.setType === 'top' ? 'Top' : s.setType === 'backoff' ? 'Back-off' : s.setType === 'timed' ? 'Hold' : 'Sets'
    const reps = s.targetDurationSec ? `${s.targetDurationSec} s` : s.targetRepsMax ? `${s.targetReps}–${s.targetRepsMax}` : `${s.targetReps ?? '—'}`
    const l = load(s.targetLoadKg, unit)
    lines.push(`${label} ${g.n} × ${reps}${l ? ` @ ${l} ${unit}` : ''}${s.targetRir !== null ? ` · RIR ${s.targetRir}` : ''}${s.side !== 'both' ? ` · ${s.side}` : ''}`)
  }
  return lines
}

export function PlanScreen() {
  const profile = useProfile()
  const { db, ctx } = useDb()
  const toast = useToast()
  const [setup, setSetup] = useState(false)
  const [changing, setChanging] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [guide, setGuide] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [, setAutoGoalWork] = useSetting(SETTINGS.autoGoalWork)
  const [, setAutoBalance] = useSetting(SETTINGS.autoBalance)
  const [, setUsePace] = useSetting(SETTINGS.realPace)
  const bodyMass = useEnergyBodyMass()
  const { today, state, change } = useTodayPlan()
  const changes = usePlanChanges(state?.editEffects)
  const unit: MassUnit = profile?.unitSystem ?? 'lb'
  if (!state) return <div className="mx-auto max-w-3xl space-y-3 px-4 pt-10"><Skeleton className="h-32" /><Skeleton className="h-64" /></div>
  const { plan, program, template, review, pace } = state
  const energy = estimatePlanEnergy(plan, bodyMass?.kg ?? null)
  const budgetMin = state.input.budgetMin
  const est = plan.estimate
  const pct = Math.min(1.25, est.total / plan.budgetSec)
  const changingSlot = plan.slots.find((s) => s.exerciseId === changing)
  const activeFocus = state.goalFocus
  const investigationCheck = activeFocus?.investigation?.stage === 'check' ? activeFocus.investigation : null
  const maintenance = state.maintenanceFocus
  const suggestion = state.suggestedGoalWork
  const goalWork = activeFocus ?? maintenance ?? suggestion
  const exercise = goalWork && getExercise(goalWork.exerciseId)
  const goalSlot = plan.slots.find((slot) => slot.exerciseId === goalWork?.exerciseId)
  const isScheduled = plan.goalWork?.status === 'scheduled'
  const deferral = plan.goalWork?.status === 'deferred' ? plan.goalWork : null
  const deferredReason = deferral?.reason.replace(/^./, (first) => first.toUpperCase())
  const planNotes = plan.notes.filter((note) => note !== deferral?.note)
  let goalWorkStatus = activeFocus ? 'Focus deferred' : 'Deferred today'
  if (!activeFocus && !maintenance && !state.autoGoalWork) goalWorkStatus = 'Suggestions off'
  else if (plan.blocked) goalWorkStatus = 'Training paused'
  else if (activeFocus?.status === 'paused') goalWorkStatus = investigationCheck ? 'Check paused' : 'Focus paused'
  else if (activeFocus && !state.input.goalFocus) goalWorkStatus = investigationCheck ? 'Review your check' : 'Review your focus'
  else if (isScheduled) goalWorkStatus = activeFocus ? 'Scheduled as goal focus' : 'Scheduled for today'
  else if (investigationCheck && !deferral) goalWorkStatus = 'Log during regular training'
  else if (goalSlot) goalWorkStatus = 'Scheduled as regular work'

  async function savePlan(templateId: string, minutes: number) {
    setBusy(true)
    try {
      const undo = await startPlan(ctx(), { templateId, minutesPerSession: minutes, changeNote: program ? 'Changed by the athlete' : null })
      setSetup(false)
      const message = !program ? 'Plan started.' : program.templateId === templateId ? `Workouts are ${Math.round(minutes)} minutes from now on.` : 'Plan updated. The previous version is kept in history.'
      toast({ message, tone: 'good', action: { label: 'Undo', run: undo } })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save.', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }

  async function undoToday() {
    const { edits } = today
    await change({ edits: [] })
    toast({ message: 'Back to your plan.', action: { label: 'Undo', run: () => change({ edits }) } })
  }

  async function start() {
    setBusy(true)
    try {
      if (await getActiveSession(db)) {
        toast({ message: 'Finish or end the current workout first.', tone: 'warn' })
        return
      }
      const s = await startPlannedSession(ctx(), plan, { programId: program?.id ?? null, budgetMin })
      navigate({ name: 'session', id: s.id })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not start.', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto max-w-3xl px-4 pb-32">
      <header className="safe-top">
        <BackButton label="Train" onClick={() => back({ name: 'train' })} />
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 text-[28px] font-bold leading-tight">Plan a session</h1>
          <AskApex intents={screenIntents('plan', { minutes: Math.round(budgetMin) })} className="shrink-0" />
        </div>
        <p className="text-[14px] text-text-2">Built from your logs, equipment, time and any symptoms. You can change anything in the workout.</p>
      </header>

      {goalWork ? (
        <Card aria-label={activeFocus ? 'Current goal focus' : 'Suggested goal work'} className="mt-3 space-y-2 p-3">
          <div className="flex items-center gap-3">
            <ExerciseThumbnail id={goalWork.exerciseId} className="h-14 w-[4.5rem] rounded-xl" />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-text-2">{investigationCheck ? 'Weakness check' : activeFocus ? 'Training focus' : maintenance ? 'Focus maintenance' : 'Suggested goal work'}</p>
              <h2 className="text-[17px] font-bold">{goalWork.title || exercise?.name || REGION_INFO[goalWork.region].label}</h2>
              <p className="text-xs text-text-2">
                {activeFocus ? `Review on ${formatLocalDate(activeFocus.reviewOn)}` : exercise?.name}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-x-3 border-t border-line pt-1">
            <div role="status" className="min-w-0 py-1.5">
              <Badge tone={plan.blocked ? 'warn' : isScheduled ? 'good' : 'neutral'}>{goalWorkStatus}</Badge>
              {deferredReason ? <p className="mt-1 text-xs text-text-2">{deferredReason}</p> : null}
            </div>
            <Link to={{ name: 'weak-links' }} className="flex min-h-11 items-center text-sm font-semibold text-accent-ink">
              {investigationCheck ? 'View weakness check' : activeFocus ? 'View goal focus' : 'View goal evidence'}
            </Link>
          </div>
          {!activeFocus && suggestion ? (
            <SavedCheckbox className="border-t border-line" checked={state.autoGoalWork} onSave={setAutoGoalWork}>Include suggested goal work</SavedCheckbox>
          ) : null}
        </Card>
      ) : null}
      <Card className="mt-4 space-y-2">
        {program ? (
          <>
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <p className="font-semibold">{program.name} <span className="text-[12px] font-normal text-text-3">v{program.version}</span></p>
                {review ? <p className="text-[13px] text-text-2">Week {review.weekIndex + 1} · block week {review.blockWeek} of 4 ({plan.phase === 'review' ? 'lighter week' : 'build'})</p> : null}
              </div>
              <Button size="sm" variant="secondary" onClick={() => setSetup(true)}>Change plan</Button>
            </div>
            {review ? <p className="text-[13px] text-text-2" data-testid="week-message">{review.message}</p> : null}
            <Link to={{ name: 'plan-changes' }} className="flex min-h-11 items-center justify-between gap-2 border-t border-line pt-1 text-[14px] font-semibold text-accent-ink">
              <span>{changes?.length ? `${changes.length} ${changes.length === 1 ? 'change' : 'changes'} to this plan` : 'Plan changes'}</span>
              {changes?.some((c) => c.due) ? <Badge tone="accent">Review due</Badge> : null}
            </Link>
          </>
        ) : (
          <div className="space-y-2">
            <p className="text-[14px] text-text-2">No weekly plan yet. This session uses <span className="font-semibold text-text">{template.name}</span>. With a weekly plan, APEX also schedules lighter weeks and tracks your training days.</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="primary" loading={busy} onClick={() => void savePlan(template.id, profile?.sessionMinutes ?? 50)}>Use this as my weekly plan</Button>
              <Button size="sm" variant="secondary" onClick={() => setSetup(true)}>Compare plans</Button>
            </div>
          </div>
        )}
      </Card>

      <SectionTitle>Day</SectionTitle>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Day">
        {template.days.map((d) => {
          const st = review?.days.find((x) => x.key === d.key)?.status
          const on = plan.dayKey === d.key
          return (
            <button key={d.key} type="button" role="radio" aria-checked={on} onClick={() => void change({ dayKey: d.key })} className={cx('min-h-11 rounded-2xl border px-3 text-left text-[14px] font-semibold', on ? 'border-[var(--accent-bright)] bg-accent-soft text-accent-ink' : 'border-line text-text-2')}>
              {d.label}{st === 'done' ? ' ✓' : st === 'next' ? ' · next' : ''}
            </button>
          )
        })}
      </div>

      <SectionTitle>Time</SectionTitle>
      <div className="flex flex-wrap items-center gap-2" role="radiogroup" aria-label="Time budget">
        {SESSION_MINUTES.map((b) => (
          <button key={b} type="button" role="radio" aria-checked={Math.round(budgetMin) === b} onClick={() => void change({ budgetMin: b })} className={cx('num min-h-11 min-w-16 rounded-2xl border px-3 text-[15px] font-semibold', Math.round(budgetMin) === b ? 'border-[var(--accent-bright)] bg-accent-soft text-accent-ink' : 'border-line text-text-2')}>
            {b} min
          </button>
        ))}
      </div>
      <div className="mt-2 max-w-xs">
        <Stepper value={Math.round(budgetMin)} onChange={(v) => void change({ budgetMin: Math.round(v ?? 50) })} step={5} min={15} max={180} label="Minutes" unit="min" decimals={0} size="md" testId="budget-stepper" />
      </div>
      {pace && pace.factor !== 1 ? (
        <SavedCheckbox className="mt-3" checked={state.usePace} onSave={setUsePace} hint={`Your last ${pace.workouts} workouts took about ${Math.round(Math.abs(pace.factor - 1) * 100)}% ${pace.factor > 1 ? 'longer' : 'less time'} than APEX’s estimate.`}>
          Plan with my real pace
        </SavedCheckbox>
      ) : null}
      <label className="mt-3 flex min-h-11 items-center gap-3 text-[15px]">
        <input type="checkbox" className="size-5" checked={today.readiness === 'low'} onChange={(e) => void change({ readiness: e.target.checked ? 'low' : null })} />
        Feeling run down today (lighter, more in reserve)
      </label>

      <SectionTitle>Plan</SectionTitle>
      {plan.warnings.map((w) => <div key={w} className="mb-2"><Banner tone={plan.blocked ? 'bad' : 'warn'} role={plan.blocked ? 'alert' : undefined}>{w}</Banner></div>)}
      {!plan.blocked ? (
        <Card className="space-y-3" aria-label="Planned session">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <p className="text-[18px] font-bold">{plan.title}</p>
              <p className="num text-[14px] font-semibold" data-testid="plan-estimate">≈ {Math.round(est.total / 60)} of {Math.round(budgetMin)} min</p>
            </div>
            <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-3" aria-hidden>
              <div className={cx('h-full rounded-full', pct > 1 ? 'bg-warn' : 'bg-accent-bright')} style={{ width: `${Math.min(100, pct * 100)}%` }} />
            </div>
            <p className="num mt-1 text-[12px] text-text-3">
              General warm-up {Math.round(est.generalWarmup / 60)} · setup {Math.round(est.setup / 60)} · work {Math.round(est.work / 60)} · rest {Math.round(est.rest / 60)} · buffer {Math.round(est.buffer / 60)}{est.pace ? ` · your pace ${est.pace > 0 ? '+' : '−'}${Math.round(Math.abs(est.pace) / 60)}` : ''} min — a planning estimate, not a timer you must beat.
            </p>
            {energy && bodyMass ? (
              <div className="mt-2 border-t border-line pt-2 text-[13px] text-text-2">
                <p className="num font-semibold text-text" data-testid="plan-energy-estimate">
                  Estimated {formatEnergyRange(energy.range, 10)} active kcal
                  {energy.unestimatedBlocks ? ' for known activities' : ' for this session'}
                </p>
                <p>
                  Uses {formatMass(bodyMass.kg, unit)}
                  {bodyMass.stale ? ' from your last weigh-in' : ''}.
                  {energy.generalWarmup?.high
                    ? ` Includes ${formatEnergyRange(energy.generalWarmup)} kcal for warm-up.`
                    : ''}
                  {' '}Exercise rows show approximate shares of energy above rest.
                </p>
              </div>
            ) : bodyMass === null && plan.slots.length ? (
              <Link
                to={{ name: 'body' }}
                className="inline-flex min-h-11 items-center text-sm font-semibold text-accent-ink"
              >
                Log body weight to estimate session calories
              </Link>
            ) : null}
            <p className="mt-1 text-[13px] text-text-2">
              Reps in reserve (RIR) are the reps you could still do at the end of a set.
            </p>
          </div>
          <ol className="space-y-2">
            {plan.slots.map((s, i) => {
              const ex = getExercise(s.exerciseId)
              const exerciseEnergy = energy?.exercises[i]
              return (
                <li key={s.exerciseId} className="rounded-2xl border border-[var(--card-border)] bg-surface-2/50 p-3" data-testid={`plan-slot-${i}`}>
                  <div className="flex items-start gap-3">
                    <ExerciseThumbnail id={s.exerciseId} />
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold">{ex?.name ?? s.exerciseId}</p>
                      <div className="flex flex-wrap items-center gap-1">
                        {s.scheme === 'check' ? <Badge tone="accent">Test set</Badge> : s.today ? <Badge tone="accent">Changed for today</Badge> : s.editId ? <Badge tone="accent">Your change</Badge> : null}
                        {s.optional ? <Badge>Optional</Badge> : null}
                        {s.focusId ? <Badge tone="accent">Training focus</Badge> : null}
                        {s.from === 'balance' ? <Badge tone="info">Evens out your week</Badge> : null}
                        <Badge tone={s.role === 'main' ? 'accent' : s.role === 'resilience' ? 'info' : 'neutral'}>{s.due ? 'Weekly tendon work' : ROLE[s.role]}</Badge>
                      </div>
                    </div>
                  </div>
                  <ul className="num mt-2 space-y-0.5 text-[13px] text-text-2">
                    {summarize(s.prescription, unit).map((l) => <li key={l}>{l}</li>)}
                  </ul>
                  {exerciseEnergy ? (
                    <p className="num mt-1 text-[13px] text-text-2">
                      Estimated {formatEnergyRange(exerciseEnergy.range)} active kcal
                    </p>
                  ) : null}
                  {s.rationale ? <p className="mt-1 text-[12px] text-text-3">{s.rationale}</p> : null}
                  {ex ? (
                    <div className="-mb-1.5 -ml-2 mt-1 flex gap-1">
                      <Button variant="quiet" size="sm" className="min-h-11" icon="arrowLeftRight" aria-label={`Change ${ex.name}`} aria-haspopup="dialog" onClick={() => setChanging(s.exerciseId)}>
                        Change
                      </Button>
                      <Button variant="quiet" size="sm" className="min-h-11" aria-label={`How to do ${ex.name}`} aria-haspopup="dialog" onClick={() => setGuide(ex.id)}>
                        How to
                      </Button>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ol>
          <TestOffer state={state} />
          <Button block icon="plus" onClick={() => setAdding(true)}>Add an exercise</Button>
          {today.edits.length ? (
            <Button block variant="ghost" onClick={() => void undoToday()}>Undo today’s changes</Button>
          ) : null}
          <SavedCheckbox checked={state.autoBalance} onSave={setAutoBalance} hint="Spare minutes go to muscles your week leaves short.">Even out my week</SavedCheckbox>
          {plan.trimmed.length ? (
            <div className="rounded-xl bg-surface-2/60 p-3">
              <p className="text-[13px] font-semibold">Left out to fit {Math.round(budgetMin)} min</p>
              <ul className="mt-1 list-disc pl-5 text-[13px] text-text-2">
                {plan.trimmed.map((t) => <li key={t.exerciseId + t.reason}>{t.what} — {t.reason.replace(/^Time: /, '')}</li>)}
              </ul>
            </div>
          ) : null}
          {planNotes.length ? <ul className="list-disc space-y-0.5 pl-5 text-[13px] text-text-2">{planNotes.map((n) => <li key={n}>{n}</li>)}</ul> : null}
        </Card>
      ) : null}

      {review ? (
        <>
          <SectionTitle>This week</SectionTitle>
          <Card className="space-y-2">
            <div className="flex flex-wrap gap-2">
              {review.days.map((d) => (
                <Badge key={d.key} tone={d.status === 'done' ? 'good' : d.status === 'next' ? 'accent' : 'neutral'}>{d.label}{d.status === 'done' ? ' ✓' : ''}</Badge>
              ))}
            </div>
            {review.adherence.length ? (
              <p className="num text-[13px] text-text-2">Recent weeks: {review.adherence.map((w) => `${w.done}/${w.target}`).join(' · ')}</p>
            ) : null}
            {review.sessions.length ? (
              <ul className="divide-y divide-[var(--line)] text-[13px]">
                {review.sessions.slice(0, 5).map((s) => (
                  <li key={s.id} className="flex justify-between gap-2 py-1.5">
                    <span className="text-text-2">{formatLocalDate(s.localDate)} · {s.title}</span>
                    <span className="num">{s.plannedMin !== null ? `${s.plannedMin} planned` : ''}{s.actualMin !== null ? ` · ${s.actualMin} actual` : ''}</span>
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>
        </>
      ) : null}

      {!plan.blocked ? (
        <div className="fixed inset-x-0 bottom-[calc(var(--nav-h)+12px)] z-20 px-4 lg:bottom-6 lg:pl-64">
          <div className="mx-auto max-w-3xl">
            <Button variant="primary" size="xl" block loading={busy} onClick={() => void start()} data-testid="start-plan">
              Start {plan.title.toLowerCase()} · ≈ {Math.round(est.total / 60)} min
            </Button>
          </div>
        </div>
      ) : null}

      <ExerciseGuideSheet exercise={guide ? getExercise(guide) : undefined} onClose={() => setGuide(null)} />
      {changingSlot ? <ChangeExerciseSheet slot={changingSlot} state={state} today={today.edits} onClose={() => setChanging(null)} /> : null}
      {adding ? <AddExerciseSheet state={state} onClose={() => setAdding(false)} /> : null}
      {setup ? (
        <ProgramSheet
          open
          onClose={() => setSetup(false)}
          currentId={program?.templateId ?? null}
          recommended={recommendedTemplate(levelOf(profile?.experience ?? 'unknown'), profile?.trainingDaysPerWeek ?? null)}
          minutes={program?.minutesPerSession ?? profile?.sessionMinutes ?? 50}
          onStart={savePlan}
          history={state.programs}
        />
      ) : null}
    </div>
  )
}

function ProgramSheet({ open, onClose, currentId, recommended, minutes, onStart, history }: {
  open: boolean
  onClose: () => void
  currentId: string | null
  recommended: ReturnType<typeof recommendedTemplate>
  minutes: number
  onStart: (templateId: string, minutes: number) => Promise<void>
  history: { id: string; name: string; version: number; status: string; startedOn: string }[]
}) {
  const best = recommended.template.id
  const [pick, setPick] = useState<string>(currentId ?? best)
  const [mins, setMins] = useState<number | null>(minutes)
  return (
    <Sheet open={open} onClose={onClose} title="Weekly plan" size="tall" footer={<Button variant="primary" block size="lg" disabled={pick === currentId && mins === minutes} onClick={() => void onStart(pick, mins ?? 50)}>{!currentId ? 'Start plan' : pick === currentId ? 'Save minutes' : 'Save as new version'}</Button>}>
      <div className="space-y-3 pb-2">
        {recommended.note ? <Banner tone="info">{recommended.note}</Banner> : null}
        <div role="radiogroup" aria-label="Program" className="space-y-2">
          {[...TEMPLATES].sort((a, b) => Number(b.id === best) - Number(a.id === best)).map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={pick === t.id} onClick={() => setPick(t.id)} className={cx('w-full rounded-2xl border p-3 text-left', pick === t.id ? 'border-[var(--accent-bright)] bg-accent-soft' : 'border-line')}>
              <span className="block font-semibold">{t.name}</span>
              <span className="mt-1 flex flex-wrap gap-1">
                {t.id === currentId ? <Badge tone="info">Your plan</Badge> : null}
                {t.id === best ? <Badge tone="good">Suggested for you</Badge> : null}
                <Badge>{t.level}</Badge>
              </span>
              <span className="mt-0.5 block text-[13px] text-text-2">{t.description}</span>
              <span className="mt-1 block text-[12px] text-text-3">{t.days.map((d) => d.label).join(' · ')}</span>
            </button>
          ))}
        </div>
        <div>
          <p className="mb-1 text-[14px] font-semibold">Minutes per session (includes warm-up and rests)</p>
          <Stepper value={mins} onChange={setMins} step={5} min={15} max={180} label="Minutes per session" unit="min" decimals={0} size="md" />
        </div>
        {history.length ? (
          <div>
            <p className="text-[13px] font-semibold text-text-2">Version history</p>
            <ul className="mt-1 text-[13px] text-text-2">
              {[...history].reverse().map((h) => <li key={h.id}>v{h.version} · {h.name} · {h.status} · since {formatLocalDate(h.startedOn)}</li>)}
            </ul>
          </div>
        ) : null}
      </div>
    </Sheet>
  )
}
