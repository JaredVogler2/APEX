/**
 * Yes and no to what the ranked answer suggests. Every yes goes through the same place as when the
 * athlete makes the change on its own screen, and both can be undone.
 */
import type { RepoCtx } from '../data/repo'
import { takeBackRejected, type InterventionDraft } from '../data/repositories/interventions'
import { takeBackDecline } from '../data/repositories/planEdits'
import { getSetting, setSetting } from '../data/repositories/settings'
import { SETTINGS } from '../data/settings'
import type { Limiter, LimiterAction, LimiterAnswer } from '../domain/insights/limiters'
import { acceptChange, declineChange, declineTrial, startLighterWeek, startPlan, startTrial, type PlanView, type Undo } from './planActions'
import { limiterHideKey } from './useLimiters'

/** How long an answer stays away after "not now", by what it asked for. */
const AWAY_DAYS: Record<Exclude<LimiterAction['type'], 'edit'>, number> = { 'lighter-week': 14, trial: 28, plan: 28, open: 28 }
const TOGETHER_DAYS = 14
const DAY = 86_400_000

type Trial = Extract<LimiterAction, { type: 'trial' }>

const trialDraft = (item: Limiter, a: Trial): InterventionDraft => ({
  liftKey: a.lift,
  kind: a.kind,
  title: a.title,
  hypothesis: a.hypothesis,
  evidenceIds: item.sessionIds,
  exerciseId: a.exerciseId,
  dayKey: a.dayKey,
  reviewDays: a.reviewDays,
  test: a.test,
  analysisStatus: a.status,
})

/** Null when there is nothing to accept here, only a place to go. */
export async function acceptLimiter(ctx: RepoCtx, item: Limiter, view: Pick<PlanView, 'baseTemplate'>): Promise<Undo | null> {
  const a = item.action
  if (a?.type === 'edit') return acceptChange(ctx, view, a.edit)
  if (a?.type === 'plan') return startPlan(ctx, { templateId: a.templateId, minutesPerSession: a.minutes, changeNote: a.title })
  if (a?.type === 'trial') return startTrial(ctx, trialDraft(item, a))
  if (a?.type === 'lighter-week') return startLighterWeek(ctx)
  return null
}

/**
 * A change to a lift that is turned down makes room for the next option. The rest is put aside for a
 * while.
 */
export async function declineLimiter(ctx: RepoCtx, item: Limiter): Promise<Undo> {
  const a = item.action
  if (a?.type === 'edit') return declineChange(ctx, a.edit)
  if (a?.type === 'trial' && a.lift !== 'all') return declineTrial(ctx, trialDraft(item, a))
  return putAside(ctx, limiterHideKey(item.key), item.kind === 'all-lifts' ? TOGETHER_DAYS : AWAY_DAYS[a?.type ?? 'open'])
}

/** Takes back every "not now" and "no" to what was put aside, so it shows up again with all it suggested. */
export async function bringBack(ctx: RepoCtx, { aside, stuck }: Pick<LimiterAnswer, 'aside' | 'stuck'>): Promise<void> {
  const away = new Set(aside.map(limiterHideKey))
  const hidden = await getSetting(ctx.db, SETTINGS.suggestionsHidden)
  await setSetting(ctx, SETTINGS.suggestionsHidden, Object.fromEntries(Object.entries(hidden).filter(([id]) => !away.has(id))))
  for (const key of aside) await takeBackDecline(ctx, key)
  for (const { lift } of stuck) await takeBackRejected(ctx, lift)
}

/** Hides a suggestion for some days. */
export async function putAside(ctx: RepoCtx, id: string, days: number): Promise<Undo> {
  const now = ctx.clock.now()
  const hidden = await getSetting(ctx.db, SETTINGS.suggestionsHidden)
  const running = Object.fromEntries(Object.entries(hidden).filter(([, until]) => until > now))
  await setSetting(ctx, SETTINGS.suggestionsHidden, { ...running, [id]: now + days * DAY })
  return async () => {
    const { [id]: _, ...rest } = await getSetting(ctx.db, SETTINGS.suggestionsHidden)
    await setSetting(ctx, SETTINGS.suggestionsHidden, rest)
  }
}
