import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { changeEveryWeek, changeForToday } from '../../app/planActions'
import type { PlannerState } from '../../app/usePlanner'
import { RepoError } from '../../data/errors'
import type { CatalogExercise } from '../../domain/catalog/types'
import { spreadDays } from '../../domain/planner/edits'
import { checkExercise } from '../../domain/resilience/safety'
import { Button } from '../../ui/Button'
import { Banner, Segmented } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { Stepper } from '../../ui/Stepper'
import { useToast } from '../../ui/Toast'
import { ExerciseBrowser } from '../exercises/ExerciseBrowser'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'

/** Add an exercise for today or for every week. APEX picks the days, spaced out over the week. */
export function AddExerciseSheet({ state, onClose }: { state: PlannerState; onClose: () => void }) {
  const { ctx } = useDb()
  const toast = useToast()
  const [ex, setEx] = useState<CatalogExercise | null>(null)
  const [picked, setScope] = useState<'today' | 'week'>('today')
  const [sets, setSets] = useState(3)
  const [times, setTimes] = useState(2)
  const [busy, setBusy] = useState(false)
  const days = state.template.days
  const has = (id: string) => days.filter((d) => d.slots.some((s) => s.exerciseId === id))
  // An exercise that is in today's workout can still go on more days.
  const inToday = !!ex && state.plan.slots.some((s) => s.exerciseId === ex.id)
  const scope = inToday ? 'week' : picked
  const check = ex ? checkExercise(ex, state.input.constraints) : null
  const landsOn = ex ? [...has(ex.id).map((d) => d.key), ...spreadDays(days, ex, times)] : []

  async function add() {
    if (!ex || busy) return
    setBusy(true)
    try {
      const edit = { kind: 'add' as const, exerciseId: ex.id, sets }
      const undo = await (scope === 'today' ? changeForToday(ctx(), state, [edit]) : changeEveryWeek(ctx(), state, { ...edit, timesPerWeek: Math.min(times, days.length) }))
      onClose()
      toast({ message: `${ex.name} added ${scope === 'today' ? 'for today' : 'to your plan'}.`, action: { label: 'Undo', run: undo } })
    } catch (e) {
      setBusy(false)
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not add it. Try again.', tone: 'bad' })
    }
  }

  return (
    <Sheet
      open
      onClose={onClose}
      title={ex ? `Add ${ex.name}` : 'Add an exercise'}
      size="tall"
      footer={
        ex ? (
          <div className="flex gap-2">
            <Button variant="ghost" icon="chevronLeft" onClick={() => setEx(null)}>Back</Button>
            <Button variant="primary" className="flex-1" loading={busy} disabled={check?.mode === 'blocked'} onClick={() => void add()}>
              {scope === 'today' ? 'Add for today' : 'Add every week'}
            </Button>
          </div>
        ) : undefined
      }
    >
      {ex ? (
        <div className="space-y-5 pb-2">
          <ExerciseThumbnail id={ex.id} className="h-24 w-32 rounded-2xl" />
          {check?.mode === 'blocked' ? <Banner tone="warn" title="Not today">{check.reasons.join(' ')}</Banner> : null}
          {inToday ? (
            <p className="text-[14px] text-text-2">Already in today’s workout. Here you can make it a fixed part of your week or add more days.</p>
          ) : (
            <Segmented label="How long" value={scope} onChange={setScope} options={[{ value: 'today', label: 'Just today' }, { value: 'week', label: 'Every week' }]} />
          )}
          <div>
            <p className="mb-1 text-[14px] font-semibold">Sets each time</p>
            <Stepper value={sets} onChange={(v) => setSets(v ?? 3)} step={1} min={1} max={8} decimals={0} label="Sets each time" size="md" />
          </div>
          {scope === 'week' ? (
            <div>
              <p className="mb-1 text-[14px] font-semibold">Days a week</p>
              <Stepper value={Math.min(times, days.length)} onChange={(v) => setTimes(v ?? 2)} step={1} min={1} max={days.length} decimals={0} label="Days a week" size="md" />
              <p className="mt-1 text-[13px] text-text-2">Goes on {days.filter((d) => landsOn.includes(d.key)).map((d) => d.label).join(' and ')}.</p>
            </div>
          ) : null}
        </div>
      ) : (
        <ExerciseBrowser
          actionLabel="Pick"
          onSelect={(e) => {
            setEx(e)
            setTimes(Math.max(2, has(e.id).length + 1))
          }}
        />
      )}
    </Sheet>
  )
}
