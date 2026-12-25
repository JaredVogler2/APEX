import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { USUAL_RULES, type GoalDraft } from '../../app/goalActions'
import { resumeTendonWork } from '../../app/planActions'
import { Link, navigate } from '../../app/router'
import type { PlannerState } from '../../app/usePlanner'
import { RepoError } from '../../data/errors'
import { addSlot, getActiveSession, startSession } from '../../data/repositories/sessions'
import { exerciseName, getExercise } from '../../domain/catalog/catalog'
import { supportWork } from '../../domain/planner/prescribe'
import { tendonStatus, type TendonStatus } from '../../domain/planner/tendon'
import { checkExercise } from '../../domain/resilience/safety'
import { LIFT_NAMES } from '../../domain/strength/goalPaths'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Badge, Card, SectionTitle, type Tone } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { GoalSheet } from '../goals/GoalSheet'

const STATE: Record<TendonStatus['state'], { label: string; tone: Tone }> = {
  done: { label: 'Done', tone: 'good' },
  next: { label: 'Up next', tone: 'accent' },
  planned: { label: 'Planned', tone: 'info' },
  'no-room': { label: 'No room', tone: 'warn' },
  paused: { label: 'Paused', tone: 'warn' },
  declined: { label: 'Off', tone: 'neutral' },
  'no-exercise': { label: 'No exercise', tone: 'neutral' },
}

/** The week's targeted tendon work, one line per lift: what is done, what comes next, and why something doesn't. */
export function TendonWeek({ planner }: { planner: PlannerState }) {
  const { db, ctx } = useDb()
  const toast = useToast()
  const active = useLiveQuery(async () => {
    const session = await getActiveSession(db)
    return session && { id: session.id, has: new Set((await db.slots.where('sessionId').equals(session.id).toArray()).flatMap((s) => (s.status === 'skipped' ? [] : [s.exerciseId]))) }
  }, [db])
  const [busy, setBusy] = useState(false)
  const [draft, setDraft] = useState<GoalDraft | null>(null)
  const { plan, input, template } = planner
  if (!input.tendon || plan.blocked) return null
  const c = planner.planContext()
  const rows = tendonStatus(input.tendon, plan, c.week.days)
  if (!rows.length) return null
  const open = rows.filter((r) => r.item && (r.state === 'next' || r.state === 'planned' || r.state === 'no-room') && !active?.has.has(r.item.exerciseId))
  const goals = planner.goals.filter((g) => g.kind === 'tendon')
  const without = rows.find((r) => !goals.some((g) => g.lift === r.lift))
  const dayOf = (key: string) => template.days.find((d) => d.key === key)?.label ?? 'your plan'
  const ago = (n: number) => (n === 0 ? 'today' : n === 1 ? 'yesterday' : `${n} days ago`)
  const detail = (r: TendonStatus) => {
    switch (r.state) {
      case 'done':
        return `Last ${ago(r.since!)}.${r.item ? ` Next with ${dayOf(r.item.dayKey)}.` : ''}`
      case 'next':
        return `In your next workout, ${plan.title}.`
      case 'planned':
        return `With ${dayOf(r.item!.dayKey)}.`
      case 'no-room':
        return `Your ${Math.round(c.usualMin)}-minute workouts have no room for it.`
      case 'paused':
        return 'Waits until your symptoms or limits allow it.'
      case 'declined':
        return 'You turned it off.'
      case 'no-exercise':
        return 'None fits your equipment.'
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    try {
      await action()
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'That didn’t work. Try again.', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }
  const doNow = () =>
    run(async () => {
      const drafts = open.flatMap((r) => {
        const ex = getExercise(r.item!.exerciseId)
        const check = ex && checkExercise(ex, input.constraints)
        if (!ex || check?.mode === 'blocked') return []
        const work = supportWork(ex, input, plan.phase, { sets: 2, role: 'resilience', hold: check?.mode === 'hold', maxLoadKg: check?.maxLoadKg ?? null })
        return [{ exerciseId: ex.id, equipmentId: null, role: 'resilience' as const, prescription: work.prescription, supersetGroup: null, rationale: `Weekly tendon work for your ${r.lift}.` }]
      })
      if (active) {
        for (const d of drafts) await addSlot(ctx(), active.id, d)
        toast({ message: 'Added to your workout.', tone: 'good' })
        navigate({ name: 'session', id: active.id })
      } else {
        const s = await startSession(ctx(), { kind: 'freeform', title: 'Tendon work', timeBudgetMin: 15, slots: drafts })
        navigate({ name: 'session', id: s.id })
      }
    })
  const resume = (r: TendonStatus) =>
    run(async () => {
      const undo = await resumeTendonWork(ctx(), r.lift)
      toast({ message: `Tendon work for your ${r.lift} is back in your plan.`, tone: 'good', action: { label: 'Undo', run: undo } })
    })

  return (
    <>
      <SectionTitle id="tendon-week-h">Weekly tendon work</SectionTitle>
      <Card aria-labelledby="tendon-week-h" className="space-y-3" data-testid="tendon-week">
        <p className="text-[14px] text-text-2">One targeted exercise a week for each lift, always on the same day so it can progress. If you skip it, your next workout has it.</p>
        <ul className="divide-y divide-[var(--line)] border-y border-line">
          {rows.map((r) => (
            <li key={r.lift} className="flex items-center gap-3 py-2.5" data-testid={`tendon-${r.lift}`}>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-text-2">{LIFT_NAMES[r.lift]}</p>
                {r.item ? (
                  <button type="button" className="reach text-left font-semibold underline-offset-2 hover:underline" onClick={() => navigate({ name: 'exercise', id: r.item!.exerciseId })}>{exerciseName(r.item.exerciseId)}</button>
                ) : null}
                <p className="text-[13px] text-text-2">{detail(r)}</p>
              </div>
              {r.state === 'declined' ? (
                <Button size="sm" className="min-h-11 shrink-0" disabled={busy} aria-label={`Turn on tendon work for your ${r.lift}`} onClick={() => void resume(r)}>Turn on</Button>
              ) : (
                <Badge tone={STATE[r.state].tone} className="shrink-0 whitespace-nowrap">{STATE[r.state].label}</Badge>
              )}
            </li>
          ))}
        </ul>
        {open.length ? (
          <Button block icon="play" loading={busy} onClick={() => void doNow()}>{active ? 'Add to current workout' : 'Do it now instead'}</Button>
        ) : null}
        {goals.map((g) => (
          <Link key={g.id} to={{ name: 'goal', id: g.id }} className="flex min-h-11 items-center justify-between gap-2 text-[14px] font-semibold text-accent-ink">
            Your goal: {g.title}
            <Icon name="chevronRight" size={16} />
          </Link>
        ))}
        {without ? (
          <Button block variant="ghost" icon="target" onClick={() => setDraft({ content: { kind: 'tendon', lift: without.lift, daysPerWeek: 2 }, targetDate: null, rules: USUAL_RULES })}>Set a tendon goal</Button>
        ) : null}
        <GoalSheet draft={draft} onClose={() => setDraft(null)} planner={planner} />
        <p className="text-[12px] text-text-3">Once a week is APEX’s starting point, on top of what your lifts already ask of your tendons. Change an exercise with “Change” in your plan.</p>
      </Card>
    </>
  )
}
