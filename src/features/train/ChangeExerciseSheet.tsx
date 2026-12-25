import { useMemo, useRef, useState } from 'react'
import { useDb } from '../../app/db-context'
import { changeEveryWeek, changeForToday, keepEveryWeek, putBack, settleExtra, type Undo } from '../../app/planActions'
import { navigate } from '../../app/router'
import { useCatalog, useEquipment } from '../../app/useCatalog'
import type { PlannerState } from '../../app/usePlanner'
import { RepoError } from '../../data/errors'
import { setHidden } from '../../data/repositories/exercises'
import type { TodayChoice } from '../../data/settings'
import { REGION_INFO } from '../../domain/body/muscleBalance'
import { TISSUE_LABEL } from '../../domain/body/regions'
import { exerciseName, getExercise } from '../../domain/catalog/catalog'
import { TYPICAL_GYM } from '../../domain/catalog/graph'
import { SOURCE_LABEL } from '../../domain/planner/changes'
import type { PlanEdit } from '../../domain/planner/edits'
import { workSets } from '../../domain/planner/fit'
import type { PlannedSlot } from '../../domain/planner/generate'
import { inWords } from '../../domain/words'
import { swapOptions, type SwapOption } from '../../domain/planner/swapOptions'
import { tendonExercises, tissuesFor } from '../../domain/planner/tendon'
import { formatLocalDate } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Banner, Segmented } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { Stepper } from '../../ui/Stepper'
import { useToast } from '../../ui/Toast'
import { ExerciseBrowser } from '../exercises/ExerciseBrowser'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'

type Scope = 'today' | 'week'

/**
 * Change one planned exercise: swap it, re-size it or take it out, for today or for every week.
 * One tap does it and Undo takes it back, so there is nothing to confirm.
 */
export function ChangeExerciseSheet({ slot, state, today, onClose }: {
  slot: PlannedSlot
  state: PlannerState
  today: TodayChoice['edits']
  onClose: () => void
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const { exercises } = useCatalog()
  const { inventory, equipment } = useEquipment()
  const [scope, setScope] = useState<Scope>('today')
  const [browse, setBrowse] = useState(false)
  // One tap is one change, however quickly a second one follows.
  const busy = useRef(false)
  const ex = getExercise(slot.exerciseId)
  // When symptoms or equipment replaced the planned exercise, the change is to the planned one.
  const plannedId = slot.substitutedFor ?? slot.exerciseId
  const daysWith = state.template.days.filter((d) => d.slots.some((s) => s.exerciseId === plannedId))
  const inPlan = !slot.from && daysWith.some((d) => d.key === state.plan.dayKey)
  // The plan's own extra work can be fixed in place, changed for good or turned down for good.
  const extra = (slot.from === 'balance' || slot.from === 'tendon') && !slot.today
  const week = scope === 'week' && (inPlan || extra) && !slot.today
  const [everyDay, setEveryDay] = useState(slot.role === 'accessory' || slot.role === 'resilience')
  const current = workSets(slot.prescription)
  const [sets, setSets] = useState(current)
  const planned = useMemo(() => new Set(state.plan.slots.map((s) => s.exerciseId)), [state.plan.slots])
  const lift = slot.tendonFor
  const options = useMemo((): SwapOption[] => {
    if (!ex) return []
    // For tendon work, other exercises for the same tendons.
    if (lift)
      return tendonExercises(lift, state.input, planned)
        .slice(0, 5)
        .map((e) => ({ exercise: e, reasons: [`Loads your ${inWords(tissuesFor(e, lift).map((t) => TISSUE_LABEL[t].toLowerCase()))}`], hold: false }))
    return swapOptions(ex, exercises.filter((e) => !state.input.avoid?.has(e.id)), {
      inventory: equipment?.length ? inventory : TYPICAL_GYM,
      constraints: state.input.constraints,
      exclude: planned,
      prefer: state.input.prefer,
    }, 5)
  }, [ex, lift, exercises, equipment, inventory, planned, state.input])
  if (!ex) return null
  const saved = slot.editId ? state.planEdits.find((e) => e.id === slot.editId) : undefined
  const day = state.plan.title
  const choice = { ...slot, exerciseId: plannedId }

  async function run(action: () => Promise<Undo>, message: string) {
    if (busy.current) return
    busy.current = true
    try {
      const undo = await action()
      onClose()
      toast({ message, action: { label: 'Undo', run: undo } })
    } catch (e) {
      busy.current = false
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not change the plan. Try again.', tone: 'bad' })
    }
  }
  const apply = (edit: PlanEdit, message: string) =>
    run(
      () => (week ? changeEveryWeek(ctx(), state, { ...edit, dayKey: everyDay ? null : state.plan.dayKey }) : changeForToday(ctx(), state, [edit])),
      `${message} ${week ? (everyDay || daysWith.length < 2 ? 'every week' : `every ${day} day`) : 'today'}.`,
    )
  const settle = (to: Parameters<typeof settleExtra>[3], message: string) => run(() => settleExtra(ctx(), state, slot, to), message)
  const swap = (id: string) =>
    extra && week ? settle({ exerciseId: id, sets: Math.max(1, current) }, `${exerciseName(id)} every ${day} day.`) :
    apply(
      inPlan || slot.today
        ? { kind: 'swap', exerciseId: plannedId, withExerciseId: id }
        : { kind: 'add', exerciseId: id, sets: Math.max(1, current), insteadOf: slot.exerciseId },
      `${exerciseName(id)} instead of ${ex.name}`,
    )
  const count = `${ex.name}: ${sets} ${sets === 1 ? 'set' : 'sets'}`
  const saveSets = () =>
    extra
      ? week
        ? settle({ exerciseId: ex.id, sets }, `${count} every ${day} day.`)
        : apply({ kind: 'add', exerciseId: ex.id, sets }, count)
      : apply({ kind: 'sets', exerciseId: plannedId, sets }, count)
  const leaveOut = () =>
    extra && week
      ? settle('leave-out', lift ? `No weekly tendon work for your ${lift}. Turn it back on in Resilience.` : `${slot.region ? REGION_INFO[slot.region].label : ex.name} stays as it is in your plan.`)
      : apply({ kind: 'remove', exerciseId: plannedId }, `${ex.name} left out`)
  const hide = () =>
    run(async () => {
      await setHidden(ctx(), ex.id, true)
      return () => setHidden(ctx(), ex.id, false)
    }, `${ex.name} won’t be planned again.`)

  return (
    <Sheet
      open
      onClose={onClose}
      title={browse ? `Swap ${ex.name}` : `Change ${ex.name}`}
      size="tall"
      footer={browse ? <Button block variant="ghost" icon="chevronLeft" onClick={() => setBrowse(false)}>Back</Button> : undefined}
    >
      {browse ? (
        <ExerciseBrowser actionLabel="Use" autoFocus excludeIds={planned} onSelect={(e) => void swap(e.id)} />
      ) : (
        <div className="space-y-5 pb-2">
          {slot.today || saved ? (
            <Banner
              tone="info"
              icon="arrowLeftRight"
              title={slot.today ? 'Changed for today' : saved!.title}
              action={
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" className="min-h-11" onClick={() => void run(() => putBack(ctx(), choice, state.plan.dayKey), 'Back to your plan.')}>Put it back</Button>
                  {slot.today && today.length ? (
                    <Button size="sm" className="min-h-11" onClick={() => void run(() => keepEveryWeek(ctx(), state, today, choice), `Every ${day} day from now on.`)}>Keep it every week</Button>
                  ) : null}
                </div>
              }
            >
              {slot.today ? 'Next week goes back to your plan.' : `${saved!.reason ? `${saved!.reason} ` : ''}${SOURCE_LABEL[saved!.origin]} · since ${formatLocalDate(saved!.startedOn)}`}
            </Banner>
          ) : null}
          {lift && extra ? (
            <Banner tone="info" title={`Weekly tendon work for your ${lift}`}>
              Once a week, so it can get stronger along with the lift. If you leave it out today, your next workout has it.
            </Banner>
          ) : extra ? (
            <Banner tone="info" title="Added to even out your week">
              {slot.region ? `${REGION_INFO[slot.region].label} would get too little without it. ` : ''}It makes way first when time is short.
            </Banner>
          ) : slot.from ? (
            <Banner tone="info" title={slot.from === 'plateau' ? 'From a plateau change you accepted' : 'A suggestion, not part of your weekly plan'} action={slot.from === 'plateau' ? <Button size="sm" className="min-h-11" onClick={() => navigate({ name: 'plan-changes' })}>See the change</Button> : undefined}>
              {slot.from === 'plateau' ? 'Changing it here affects today only.' : 'Changes here affect today only.'}
            </Banner>
          ) : null}

          {(inPlan || extra) && !slot.today ? (
            <div className="space-y-1">
              <Segmented<Scope> label="How long" value={scope} onChange={setScope} options={[{ value: 'today', label: 'Just today' }, { value: 'week', label: 'Every week' }]} />
              {week && !extra && daysWith.length > 1 ? (
                <label className="flex min-h-11 items-center gap-3 px-1 text-[14px]">
                  <input type="checkbox" className="size-5" checked={everyDay} onChange={(e) => setEveryDay(e.target.checked)} />
                  On all {daysWith.length} days that have it, not only {day}
                </label>
              ) : null}
            </div>
          ) : null}

          <section aria-labelledby="swap-h">
            <h3 id="swap-h" className="mb-2 text-[15px] font-semibold">Swap it for</h3>
            <ul className="divide-y divide-[var(--line)] overflow-hidden rounded-2xl border border-line">
              {options.map((o) => (
                <li key={o.exercise.id}>
                  <button type="button" onClick={() => void swap(o.exercise.id)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left hover:bg-surface-2">
                    <ExerciseThumbnail id={o.exercise.id} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[15px] font-semibold leading-snug">{o.exercise.name}</span>
                      <span className="block text-[13px] text-text-2">{o.reasons.slice(0, 2).join(' · ')}{o.hold ? ' · hold the weight' : ''}</span>
                    </span>
                    <Icon name="chevronRight" size={18} className="shrink-0 text-text-3" />
                  </button>
                </li>
              ))}
              <li>
                <button type="button" onClick={() => setBrowse(true)} className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left font-semibold hover:bg-surface-2">
                  <span className="flex h-11 w-14 shrink-0 items-center justify-center text-text-2"><Icon name="search" size={20} /></span>
                  Search all exercises
                </button>
              </li>
            </ul>
          </section>

          {inPlan || extra ? (
            <section aria-labelledby="sets-h">
              <h3 id="sets-h" className="mb-2 text-[15px] font-semibold">Work sets{slot.prescription.some((s) => s.side !== 'both') ? ' per side' : ''}</h3>
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <Stepper value={sets} onChange={(v) => setSets(v ?? 1)} step={1} min={1} max={8} decimals={0} label="Work sets" size="md" testId="sets-stepper" />
                </div>
                {/* Never greyed out: a typed number counts from the moment the field is left, which can be this very tap. */}
                <Button variant="primary" onClick={() => (sets === current ? onClose() : void saveSets())}>Save</Button>
              </div>
              {week ? <p className="mt-1 text-[13px] text-text-2">Lighter weeks still use fewer sets.</p> : null}
            </section>
          ) : null}

          <div className="flex flex-col gap-1 border-t border-line pt-3">
            <Button variant="ghost" icon="x" className="justify-start" onClick={() => void leaveOut()}>
              {week ? 'Take it out of the plan' : 'Leave it out today'}
            </Button>
            {ex.category !== 'competition' ? (
              <Button variant="ghost" icon="trash" className="justify-start" onClick={() => void hide()}>Never plan this exercise</Button>
            ) : null}
          </div>
        </div>
      )}
    </Sheet>
  )
}
