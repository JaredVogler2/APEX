/**
 * N-of-1 experiments (v7). Starting one may make exactly one plan change (an intervention) in the
 * same transaction; "revert", "modify" and stopping undo it. Nothing changes without an explicit
 * action by the athlete. One experiment per lift at a time. Every write is audited.
 */
import { addDays, dayNumber, localDateOf, type LocalDate } from '../../domain/time/time'
import type { ApexDB } from '../db'
import { RepoError } from '../errors'
import type { Experiment, Intervention } from '../records'
import { baseMeta, tx, updateRecord, validate, writeAudit, type RepoCtx } from '../repo'
import { ExperimentSchema, InterventionSchema } from '../schema'
import { acceptIntervention, isTrial, reviewIntervention, stopIntervention, type InterventionDraft } from './interventions'

const today = (ctx: RepoCtx): LocalDate => localDateOf(ctx.clock.now(), ctx.clock.timeZone())

export async function listExperiments(db: ApexDB): Promise<Experiment[]> {
  const all = await db.experiments.orderBy('startedOn').reverse().toArray()
  return all.filter((e) => e.deletedAt === null)
}

export interface ExperimentDraft {
  templateId: string
  variable: Experiment['variable']
  liftKey: Experiment['liftKey']
  title: string
  hypothesis: string
  change: string
  safety: string
  evidenceIds: readonly string[]
  weeks: number
  /** The single plan change this experiment makes, applied only because the athlete accepted. */
  planChange: InterventionDraft | null
}

export async function startExperiment(ctx: RepoCtx, d: ExperimentDraft): Promise<Experiment> {
  if (d.weeks < 2 || d.weeks > 12) throw new RepoError('validation', 'Experiments run 2–12 weeks.')
  const start = today(ctx)
  return tx(ctx, [ctx.db.experiments, ctx.db.interventions], async () => {
    const running = (await ctx.db.experiments.where('liftKey').equals(d.liftKey).toArray()).find(
      (e) => e.deletedAt === null && (e.status === 'active' || e.status === 'paused'),
    )
    if (running)
      throw new RepoError(
        'state',
        `"${running.title}" is still running for this lift. Finish or stop it first — one change at a time.`,
      )
    const iv = d.planChange ? await acceptIntervention(ctx, d.planChange) : null
    const rec = validate(
      ExperimentSchema,
      {
        ...baseMeta(ctx),
        deletedAt: null,
        templateId: d.templateId,
        variable: d.variable,
        liftKey: d.liftKey,
        title: d.title.slice(0, 200),
        hypothesis: d.hypothesis.slice(0, 500),
        change: d.change.slice(0, 300),
        safety: d.safety.slice(0, 300),
        interventionId: iv?.id ?? null,
        evidenceIds: d.evidenceIds.slice(0, 50),
        baselineStart: addDays(start, -42),
        baselineEnd: addDays(start, -1),
        startedOn: start,
        reviewOn: addDays(start, d.weeks * 7),
        endedOn: null,
        status: 'active',
        pauses: [],
        reported: { sleep: false, technique: false, otherProgramming: false, note: '' },
        result: null,
        decision: null,
        decidedAt: null,
      },
      'experiment',
    )
    await ctx.db.experiments.add(rec)
    await writeAudit(ctx, {
      entity: 'experiment',
      entityId: rec.id,
      action: 'create',
      summary: `Experiment started: ${rec.title}${iv ? ' (plan changed)' : ''}`,
    })
    return rec
  })
}

/** Pausing stops the follow-up clock: paused days are excluded and the review moves back. */
export function pauseExperiment(ctx: RepoCtx, id: string): Promise<Experiment> {
  const day = today(ctx)
  return updateRecord(
    ctx,
    ctx.db.experiments,
    ExperimentSchema,
    id,
    (cur) => {
      if (cur.status !== 'active')
        throw new RepoError('state', 'Only a running experiment can be paused.')
      return { status: 'paused' as const, pauses: [...cur.pauses, { start: day, end: null }] }
    },
    { entity: 'experiment', summary: 'Experiment paused' },
  )
}

export function resumeExperiment(ctx: RepoCtx, id: string): Promise<Experiment> {
  const day = today(ctx)
  return updateRecord(
    ctx,
    ctx.db.experiments,
    ExperimentSchema,
    id,
    (cur) => {
      if (cur.status !== 'paused')
        throw new RepoError('state', 'Only a paused experiment can be resumed.')
      const last = cur.pauses.at(-1)
      const pausedDays = last ? Math.max(0, dayNumber(day) - dayNumber(last.start)) : 0
      return {
        status: 'active' as const,
        pauses: last
          ? [...cur.pauses.slice(0, -1), { start: last.start, end: addDays(day, -1) }]
          : cur.pauses,
        reviewOn: addDays(cur.reviewOn, pausedDays),
      }
    },
    { entity: 'experiment', summary: 'Experiment resumed' },
  )
}

/** What the athlete reports about the follow-up period (used as confounders). */
export function updateReported(
  ctx: RepoCtx,
  id: string,
  reported: Experiment['reported'],
): Promise<Experiment> {
  return updateRecord(ctx, ctx.db.experiments, ExperimentSchema, id, () => ({ reported }), {
    entity: 'experiment',
    summary: 'Experiment notes updated',
  })
}

async function runningPlanChange(ctx: RepoCtx, interventionId: string | null) {
  const iv = interventionId ? await ctx.db.interventions.get(interventionId) : undefined
  return iv?.status === 'active' ? InterventionSchema.parse(iv) : null
}

async function undoPlanChange(ctx: RepoCtx, interventionId: string | null): Promise<boolean> {
  const iv = await runningPlanChange(ctx, interventionId)
  if (iv) await stopIntervention(ctx, iv.id)
  return !!iv
}

const OUTCOME: Partial<Record<NonNullable<Experiment['result']>['verdict'], NonNullable<Intervention['outcome']>>> = { improved: 'improved', worse: 'worse', 'no-clear-change': 'no-change' }

/** The experiment was this change's review, so nothing asks about it a second time. Ended before there was anything to see, it counts as stopped, not as tried. */
async function settlePlanChange(ctx: RepoCtx, interventionId: string | null, keep: boolean, verdict: NonNullable<Experiment['result']>['verdict']): Promise<boolean> {
  const iv = await runningPlanChange(ctx, interventionId)
  if (iv && isTrial(iv) && (keep || verdict !== 'insufficient')) await reviewIntervention(ctx, iv.id, { outcome: OUTCOME[verdict] ?? 'inconclusive', action: keep ? 'keep' : 'stop' })
  else if (iv && !keep) await stopIntervention(ctx, iv.id)
  return !!iv && !keep
}

/**
 * Records the athlete's decision with a snapshot of the analysis. Keep leaves the plan change in
 * place; modify and revert roll it back (modify then starts a new, adjusted experiment).
 */
export async function decideExperiment(
  ctx: RepoCtx,
  id: string,
  decision: NonNullable<Experiment['decision']>,
  result: NonNullable<Experiment['result']>,
): Promise<Experiment> {
  return tx(ctx, [ctx.db.experiments, ctx.db.interventions], async () => {
    const cur = await ctx.db.experiments.get(id)
    if (!cur || cur.deletedAt !== null) throw new RepoError('not-found', 'Experiment not found.')
    if (cur.status !== 'active' && cur.status !== 'paused')
      throw new RepoError('state', 'This experiment already has a decision.')
    const rolledBack = await settlePlanChange(ctx, cur.interventionId, decision === 'keep', result.verdict)
    const decisive =
      result.verdict === 'improved' ||
      result.verdict === 'no-clear-change' ||
      result.verdict === 'worse'
    const day = today(ctx)
    const next = validate(
      ExperimentSchema,
      {
        ...cur,
        status: decisive ? 'completed' : 'inconclusive',
        endedOn: day,
        pauses: cur.pauses.map((p) => (p.end === null ? { ...p, end: day } : p)),
        result,
        decision,
        decidedAt: ctx.clock.now(),
        rev: cur.rev + 1,
        updatedAt: ctx.clock.now(),
      },
      'experiment',
    )
    await ctx.db.experiments.put(next)
    await writeAudit(ctx, {
      entity: 'experiment',
      entityId: id,
      action: 'update',
      summary: `Experiment decided: ${decision}${rolledBack ? ' (plan change undone)' : ''}`,
    })
    return next
  })
}

/** Stops an experiment early; by default the plan change it made is undone. */
export async function stopExperiment(
  ctx: RepoCtx,
  id: string,
  opts: { undoPlanChange: boolean },
): Promise<Experiment> {
  return tx(ctx, [ctx.db.experiments, ctx.db.interventions], async () => {
    const cur = await ctx.db.experiments.get(id)
    if (!cur || cur.deletedAt !== null) throw new RepoError('not-found', 'Experiment not found.')
    if (cur.status !== 'active' && cur.status !== 'paused')
      throw new RepoError('state', 'Only a running experiment can be stopped.')
    const rolledBack = opts.undoPlanChange && (await undoPlanChange(ctx, cur.interventionId))
    const day = today(ctx)
    const next = validate(
      ExperimentSchema,
      {
        ...cur,
        status: 'stopped',
        endedOn: day,
        pauses: cur.pauses.map((p) => (p.end === null ? { ...p, end: day } : p)),
        rev: cur.rev + 1,
        updatedAt: ctx.clock.now(),
      },
      'experiment',
    )
    await ctx.db.experiments.put(next)
    await writeAudit(ctx, {
      entity: 'experiment',
      entityId: id,
      action: 'update',
      summary: `Experiment stopped${rolledBack ? ' (plan change undone)' : ''}`,
    })
    return next
  })
}

/** Permanently deletes a finished experiment (its plan change, if kept, stays in the plan). */
export async function deleteExperiment(ctx: RepoCtx, id: string): Promise<void> {
  await tx(ctx, [ctx.db.experiments], async () => {
    const cur = await ctx.db.experiments.get(id)
    if (!cur) return
    if (cur.status === 'active' || cur.status === 'paused')
      throw new RepoError('state', 'Stop the experiment before deleting it.')
    await ctx.db.experiments.delete(id)
    await writeAudit(ctx, {
      entity: 'experiment',
      entityId: id,
      action: 'delete',
      summary: 'Experiment deleted',
    })
  })
}
