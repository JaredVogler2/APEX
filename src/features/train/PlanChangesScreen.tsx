import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { putBack } from '../../app/planActions'
import { back, navigate, type Route } from '../../app/router'
import { usePlanChanges } from '../../app/usePlanChanges'
import { useTodayPlan } from '../../app/useToday'
import { RepoError } from '../../data/errors'
import { listPrefs, setHidden } from '../../data/repositories/exercises'
import { reviewPlanEdit, undoPlanEdit } from '../../data/repositories/planEdits'
import { exerciseName } from '../../domain/catalog/catalog'
import type { PlanEditRecord } from '../../data/records'
import { SOURCE_LABEL, type ChangeKind, type ChangeReview, type PlanChange } from '../../domain/planner/changes'
import type { EditReview } from '../../domain/planner/editReview'
import { formatLocalDate } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Badge, Card, EmptyState, List, PageHeader, SectionTitle, Skeleton } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'
import { BackButton } from '../settings/SettingsPage'

/** Changes that aren't plan edits are managed where they were made. */
const HOME_OF: Record<Exclude<ChangeKind, 'plan'>, Route> = {
  plateau: { name: 'plateau' },
  'lighter-week': { name: 'plateau' },
  focus: { name: 'weak-links' },
  experiment: { name: 'lab' },
}
const VERDICT_TONE: Record<EditReview['verdict'], 'good' | 'info' | 'warn' | 'neutral'> = { met: 'good', partly: 'info', 'not-yet': 'warn', 'not-done': 'neutral', unclear: 'neutral' }
const VERDICT_LABEL: Record<EditReview['verdict'], string> = { met: 'Worked', partly: 'On the way', 'not-yet': 'No change yet', 'not-done': 'Not done enough', unclear: 'Too early' }
const ACTIONS = [
  { action: 'keep', label: 'Keep it', done: 'Kept as part of your plan.' },
  { action: 'extend', label: '4 more weeks', done: 'Another look in 4 weeks.' },
  { action: 'stop', label: 'Stop it', done: 'Stopped. Your plan is as it was.' },
] as const

export function PlanChangesScreen() {
  const { db, ctx } = useDb()
  const toast = useToast()
  const { state } = useTodayPlan()
  const changes = usePlanChanges(state?.editEffects)
  const reviews = state?.dueReviews
  const hidden = useLiveQuery(async () => (await listPrefs(db)).filter((p) => p.hidden), [db])

  if (!state || !changes || !reviews || !hidden)
    return <div className="mx-auto max-w-xl space-y-3 px-4 pt-10"><Skeleton className="h-10 w-48" /><Skeleton className="h-40" /></div>

  const reviewed = new Set(reviews.map((r) => r.edit.id))
  const running = changes.filter((c) => !reviewed.has(c.id))
  const earlier = state.planEdits.filter((e) => e.status === 'ended' && e.endReason === 'stopped').toReversed().slice(0, 8)

  async function attempt(run: () => Promise<unknown>, message: string, undo?: () => Promise<void>) {
    try {
      await run()
      toast({ message, ...(undo ? { action: { label: 'Undo', run: undo } } : {}) })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'That didn’t work. Try again.', tone: 'bad' })
    }
  }
  const restore = (id: string) => undoPlanEdit(ctx(), { createdId: null, endedIds: [id] })

  return (
    <div className="mx-auto max-w-xl px-4 pb-10">
      <PageHeader
        title="Plan changes"
        subtitle="What’s different from your base plan, why, and when it gets another look."
        back={<BackButton label="Plan" onClick={() => back({ name: 'plan' })} />}
      />

      {reviews.length ? (
        <>
          <SectionTitle>Ready to review</SectionTitle>
          <div className="space-y-3">
            {reviews.map((r) => (
              <ReviewCard
                key={r.edit.id}
                due={r}
                onDecide={(a) =>
                  void attempt(
                    () => reviewPlanEdit(ctx(), r.edit.id, { verdict: r.review.verdict, measured: r.measured, sessionsDone: r.sessionsDone, action: a.action }),
                    a.done,
                    a.action === 'stop' ? () => restore(r.edit.id) : undefined,
                  )
                }
              />
            ))}
          </div>
        </>
      ) : null}

      {running.length ? (
        <>
          <SectionTitle>In your plan now</SectionTitle>
          <List>
            {running.map((c) => (
              <ChangeRow
                key={c.id}
                change={c}
                onStop={() => void attempt(() => putBack(ctx(), { exerciseId: c.exerciseId ?? '', editId: c.id }), 'Stopped. Your plan is as it was.', () => restore(c.id))}
              />
            ))}
          </List>
        </>
      ) : null}

      {!reviews.length && !running.length ? (
        <Card className="mt-3">
          <EmptyState icon="arrowLeftRight" title="No changes" action={<Button variant="primary" onClick={() => navigate({ name: 'plan' })}>Open your plan</Button>}>
            Swap, add or take out any exercise from the plan. Changes you accept from APEX show up here too.
          </EmptyState>
        </Card>
      ) : null}

      {hidden.length ? (
        <>
          <SectionTitle>Never planned</SectionTitle>
          <List>
            {hidden.map((p) => (
              <div key={p.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                <ExerciseThumbnail id={p.id} />
                <span className="min-w-0 flex-1 text-[15px] font-semibold">{exerciseName(p.id)}</span>
                <Button size="sm" className="min-h-11" onClick={() => void attempt(() => setHidden(ctx(), p.id, false), `${exerciseName(p.id)} can be planned again.`)}>Allow</Button>
              </div>
            ))}
          </List>
        </>
      ) : null}

      {earlier.length ? (
        <details className="mt-6">
          <summary className="flex min-h-11 cursor-pointer items-center px-1 text-[14px] font-semibold text-text-2">Stopped changes ({earlier.length})</summary>
          <List>
            {earlier.map((e) => (
              <div key={e.id} className="flex min-h-14 items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="text-[15px] font-semibold">{e.title}</p>
                  <p className="text-[13px] text-text-2">{SOURCE_LABEL[e.origin]} · {formatLocalDate(e.startedOn)} to {formatLocalDate(e.endedOn!)}</p>
                </div>
                <Button size="sm" className="min-h-11" onClick={() => void attempt(() => restore(e.id), 'Back in your plan.')}>Use again</Button>
              </div>
            ))}
          </List>
        </details>
      ) : null}
    </div>
  )
}

function ReviewCard({ due, onDecide }: { due: ChangeReview<PlanEditRecord>; onDecide: (a: (typeof ACTIONS)[number]) => void }) {
  const { edit, review } = due
  return (
    <Card as="article" className="space-y-3" data-testid="change-review">
      <div className="flex items-start gap-3">
        <ExerciseThumbnail id={edit.withExerciseId ?? edit.exerciseId} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[16px] font-bold leading-snug">{edit.title}</h3>
          <p className="text-[13px] text-text-2">Since {formatLocalDate(edit.startedOn)} · {SOURCE_LABEL[edit.origin]}</p>
        </div>
        <Badge tone={VERDICT_TONE[review.verdict]}>{VERDICT_LABEL[review.verdict]}</Badge>
      </div>
      <div>
        <p className="text-[15px] font-semibold">{review.headline}</p>
        <p className="num mt-0.5 text-[14px] text-text-2">{review.detail}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {ACTIONS.map((a) => (
          <Button key={a.action} size="sm" variant={review.suggested === a.action ? 'primary' : 'secondary'} className="min-h-11 flex-1 whitespace-nowrap" onClick={() => onDecide(a)}>
            {a.label}
          </Button>
        ))}
      </div>
    </Card>
  )
}

function ChangeRow({ change, onStop }: { change: PlanChange; onStop: () => void }) {
  return (
    <div className="flex items-start gap-3 px-3 py-3" data-testid="plan-change">
      {change.exerciseId ? <ExerciseThumbnail id={change.exerciseId} /> : null}
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold leading-snug">{change.title}</p>
        {change.why ? <p className="mt-0.5 text-[13px] text-text-2">{change.why}</p> : null}
        <p className="mt-0.5 text-[13px] text-text-3">
          {change.by} · since {formatLocalDate(change.since)}
          {change.reviewOn ? ` · ${change.due ? 'review is due' : `review ${formatLocalDate(change.reviewOn)}`}` : ''}
          {change.paused ? ' · paused' : ''}
        </p>
        {change.note ? <p className="mt-1 text-[13px] text-warn">{change.note}</p> : null}
      </div>
      {change.kind === 'plan' ? (
        <Button size="sm" className="min-h-11 shrink-0" aria-label={`Stop: ${change.title}`} onClick={onStop}>Stop</Button>
      ) : (
        <Button size="sm" className="min-h-11 shrink-0" aria-label={`Open: ${change.title}`} onClick={() => navigate(HOME_OF[change.kind as Exclude<ChangeKind, 'plan'>])}>Open</Button>
      )}
    </div>
  )
}
