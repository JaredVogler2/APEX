/**
 * The coach's tool allowlist. Read tools return bounded, unit-labelled data from the same
 * deterministic modules the app uses, with an evidence ID on every fact; proposal tools only
 * build validated proposals (nothing is written). No filesystem, network, shell or credential
 * access exists here — the model cannot reach anything not listed.
 */
import { TOOL_NAMES, type ToolName } from './toolNames'
import { z } from 'zod'
import { CATEGORY_INFO, type DataCategory } from '../ai/consent'
import type { ToolSpec } from '../ai/types'
import { REGION_LABEL, TISSUE_LABEL } from '../domain/body/regions'
import { isHard } from '../domain/load/metrics'
import { tendonStatus } from '../domain/planner/tendon'
import { tendonDetail } from '../domain/planner/tendonWords'
import { analysisFor } from '../app/labAnalysis'
import { clipReason } from '../app/startPlan'
import type { SetLog } from '../data/records'
import { isKept, triesLift } from '../data/repositories/interventions'
import { activeProgram } from '../data/repositories/programs'
import { muscleBalance, REGION_INFO } from '../domain/body/muscleBalance'
import { exerciseName, howTo } from '../domain/catalog/catalog'
import { supportersOf, TYPICAL_GYM } from '../domain/catalog/graph'
import { forecastBasis, goalFacts, goalNumbers, goalOutlook, needsWork, stateBadge } from '../domain/goals/words'
import { energyBodyMassOn, estimatePlanEnergy, formatEnergyRange } from '../domain/energy/workout'
import { planSession, type SessionPlan } from '../domain/planner/generate'
import { refitWorkout } from '../domain/session/refit'
import { restLeft } from '../domain/session/state'
import { SOURCE_LABEL } from '../domain/planner/changes'
import { swapOptions } from '../domain/planner/swapOptions'
import { TEMPLATES, templateById } from '../domain/planner/templates'
import { inputFor } from '../domain/planner/week'
import { withoutWeight } from '../domain/insights/limiters'
import { oddsText, STATUS_LABEL } from '../domain/plateau/engine'
import { areaStatusLabel, summarizeAreas } from '../domain/resilience/groups'
import { estimate1rm } from '../domain/strength/e1rm'
import { addDays, dayNumber, formatLocalDate, weekStart, type LocalDate } from '../domain/time/time'
import { formatMass } from '../domain/units/mass'
import { optionDetail } from '../domain/plateau/onPlan'
import { shareableReport } from '../domain/plateau/report'
import type { CoachEnv } from './env'
import type { EvidenceRecord } from './evidence'
import { caseFile } from './caseFile'
import { refusal, withoutHealth } from './sharing'
import { weeklyReviewFacts } from './weekFacts'
import { weaknessScope } from './intents'
import { weaknessEvidence } from './weakness'
import {
  buildIntervention,
  buildPlanEdit,
  buildProgramChange,
  buildSetLog,
  buildFitWorkout,
  buildWorkout,
  describeAction,
  describePrescription,
  ProposalError,
  type Proposal,
  type ProposalStore,
} from './proposals'

const LIFTS = ['squat', 'bench', 'deadlift'] as const
type Lift = (typeof LIFTS)[number]
const LIFT_NAME: Record<Lift, string> = {
  squat: 'Squat',
  bench: 'Bench press',
  deadlift: 'Deadlift',
}
const LIFT_EXERCISE: Record<Lift, string> = {
  squat: 'back-squat',
  bench: 'bench-press',
  deadlift: 'deadlift',
}
const DAY_MS = 86_400_000

export interface ToolResult {
  title: string
  data: unknown
  evidence: EvidenceRecord[]
}

export interface ToolCtx {
  proposals: ProposalStore
}

interface ToolDef<I> {
  name: string
  description: string
  /** Consent category of the data this tool returns (checked again at egress). */
  category: DataCategory
  /** Other categories the result draws on as well while they are shared. */
  uses?: readonly DataCategory[]
  input: z.ZodType<I>
  /** When the result is catalog facts, the same for everyone: general advice about pain may stay then. */
  general?(input: I, env: CoachEnv): boolean
  run(input: I, env: CoachEnv, ctx: ToolCtx): Promise<ToolResult> | ToolResult
}

function def<I>(d: ToolDef<I>): ToolDef<I> {
  return d
}

const kg = (env: CoachEnv, v: number | null | undefined, decimals = 0) =>
  v === null || v === undefined ? null : formatMass(v, env.unit, { decimals })
const day = (d: LocalDate) => formatLocalDate(d)
const exName = (env: CoachEnv, id: string) => env.exercises.find((e) => e.id === id)?.name ?? id

type LoggedWork = Pick<SetLog, 'exerciseId' | 'loadKg' | 'entered' | 'reps' | 'durationSec' | 'rir' | 'localDate'>

/** What was done in a set: "205 lb × 5 reps". */
function workText(env: CoachEnv, s: LoggedWork): string {
  const load = s.loadKg !== null ? formatMass(s.loadKg, env.unit, { entered: s.entered }) : null
  const work = s.durationSec !== null && s.reps === null ? `${Math.round(s.durationSec)} s` : `${s.reps ?? '?'} ${s.reps === 1 ? 'rep' : 'reps'}`
  return `${load ? `${load} × ` : ''}${work}`
}

const setLabel = (env: CoachEnv, s: LoggedWork) => `${exName(env, s.exerciseId)} ${workText(env, s)}${s.rir !== null ? ` @ RIR ${s.rir}` : ''} · ${day(s.localDate)}`

const liftInput = z.enum(LIFTS)

function proposalData(p: Proposal) {
  return {
    proposalId: p.id,
    status: 'pending — the athlete must accept it in the app; nothing has changed yet',
    kind: p.kind,
  }
}

function guard<T>(fn: () => T): T {
  try {
    return fn()
  } catch (e) {
    if (e instanceof ProposalError) throw e
    throw new ProposalError('Could not build that proposal.')
  }
}

function plannerPlan(
  env: CoachEnv,
  minutes: number,
  opts: { readiness?: 'normal' | 'low'; dayKey?: string; templateId?: string; weekIndex?: number },
): SessionPlan {
  const p = env.planner
  if (!p) throw new ProposalError('Planner data is not available yet.')
  const template = opts.templateId ? templateById(opts.templateId) : p.input.template
  if (!template) throw new ProposalError('Unknown template.')
  const dayKey =
    opts.dayKey && template.days.some((d) => d.key === opts.dayKey)
      ? opts.dayKey
      : opts.templateId
        ? template.days[0]!.key
        : p.input.dayKey
  return planSession({
    ...(opts.templateId ? inputFor(p.input, template, minutes) : p.input),
    dayKey,
    budgetMin: minutes,
    readiness: opts.readiness ?? p.input.readiness,
    weekIndex: opts.weekIndex ?? p.input.weekIndex,
  })
}

function summarizePlan(env: CoachEnv, plan: SessionPlan) {
  return {
    title: plan.title,
    budgetMinutes: Math.round(plan.budgetSec / 60),
    estimatedMinutes: Math.round(plan.estimate.total / 60),
    feasible: plan.feasible,
    blockedBySafety: plan.blocked,
    goalWork: plan.goalWork ?? null,
    exercises: plan.slots.map((s) => ({
      exercise: exName(env, s.exerciseId),
      exerciseId: s.exerciseId,
      role: s.role,
      optional: s.optional,
      sets: describePrescription(s.prescription as never, env.unit),
      why: clipReason(s.rationale),
    })),
    leftOut: plan.trimmed.map((t) => ({
      exercise: exName(env, t.exerciseId),
      what: t.what,
      reason: t.reason,
    })),
    warnings: plan.warnings,
    timeIncludes: 'warm-ups, setup, rests and transitions',
  }
}

export const TOOLS = {
  get_weekly_review: def({
    name: 'get_weekly_review',
    description:
      'The last training week as the Weekly review screen shows it: what was done against the plan, new bests, how each lift did against what was expected four weeks ago, the review’s one decision with its suggested change, the changes being tried and what comes next.',
    category: 'training',
    uses: ['recovery', 'profile', 'nutrition'],
    input: z.object({}),
    run: (_input, env) => weeklyReviewFacts(env),
  }),

  get_lift_history: def({
    name: 'get_lift_history',
    description:
      'Workout-by-workout history of one competition lift (estimated max, top load, work sets, average RIR) for the athlete’s current lift standard. Use for trend questions.',
    category: 'training',
    input: z.object({
      lift: liftInput,
      days: z.number().int().min(7).max(365).optional(),
      limit: z.number().int().min(1).max(30).optional(),
    }),
    run({ lift, days = 84, limit = 12 }, env) {
      const l = env.dashboard.lifts.find((x) => x.lift === lift)
      const cutoff = dayNumber(env.asOf) - days
      const pts = (l?.points ?? []).filter((p) => dayNumber(p.localDate) >= cutoff).slice(-limit)
      const evidence: EvidenceRecord[] = []
      const rows = pts.map((p) => {
        const id = `estimate:${lift}:${p.sessionId}`
        evidence.push(
          {
            id,
            kind: 'estimate',
            label: `${LIFT_NAME[lift]} est. max ${kg(env, p.estimate)} · ${day(p.localDate)}`,
            date: p.localDate,
            link: { route: 'lift', id: lift },
          },
          {
            id: `session:${p.sessionId}`,
            kind: 'session',
            label: `${LIFT_NAME[lift]} workout · ${day(p.localDate)}`,
            date: p.localDate,
            link: { route: 'session-review', id: p.sessionId },
          },
        )
        if (p.topSetId)
          evidence.push({
            id: `set:${p.topSetId}`,
            kind: 'set',
            label: `${LIFT_NAME[lift]} top set ${kg(env, p.topLoad)} · ${day(p.localDate)}`,
            date: p.localDate,
            link: { route: 'session-review', id: p.sessionId },
          })
        return {
          ref: id,
          session: `session:${p.sessionId}`,
          topSet: p.topSetId ? `set:${p.topSetId}` : null,
          date: p.localDate,
          estimatedMax: kg(env, p.estimate),
          bestSingle: kg(env, p.bestSingle),
          topLoad: kg(env, p.topLoad),
          workSets: p.workSets,
          averageRir: p.avgRir,
        }
      })
      return {
        title: `${LIFT_NAME[lift]} history`,
        data: {
          lift,
          unit: env.unit,
          windowDays: days,
          sessions: rows,
          totalComparableSessions: l?.points.length ?? 0,
          note: rows.length
            ? 'Estimated maxes are estimates from logged sets, not lifts performed.'
            : 'No comparable workouts in this window.',
        },
        evidence,
      }
    },
  }),

  get_session_summary: def({
    name: 'get_session_summary',
    description:
      'Summary of one logged workout (default: the most recent): exercises, sets with loads/reps/RIR, duration vs budget, hard sets.',
    category: 'training',
    uses: ['notes', 'recovery'],
    input: z.object({ sessionId: z.string().max(100).optional() }),
    async run({ sessionId }, env) {
      const id = sessionId?.replace(/^session:/, '')
      const s = id ? await env.data.session(id) : (await env.data.recentSessions(1))[0]
      if (!s || s.deletedAt !== null)
        return { title: 'Session', data: { found: false }, evidence: [] }
      const sets = (await env.data.setsForSession(s.id))
        .filter((x) => x.deletedAt === null)
        .sort((a, b) => a.completedAt - b.completedAt)
      const evidence: EvidenceRecord[] = [
        {
          id: `session:${s.id}`,
          kind: 'session',
          label: `${s.title} · ${day(s.localDate)}`,
          date: s.localDate,
          link: { route: 'session-review', id: s.id },
        },
      ]
      const byEx = new Map<string, typeof sets>()
      for (const x of sets) byEx.set(x.exerciseId, [...(byEx.get(x.exerciseId) ?? []), x])
      const work = (xs: typeof sets) => xs.filter((x) => x.setType !== 'warmup' && x.completed)
      // One side is half a set, as everywhere else.
      const count = (xs: typeof sets) => xs.reduce((t, x) => t + (x.side === 'both' ? 1 : 0.5), 0)
      const hard = (xs: typeof sets) => count(work(xs).filter((x) => isHard(x)))
      const rated = (xs: typeof sets) => count(work(xs).filter((x) => isHard(x) !== null))
      const top = (xs: typeof sets) => work(xs).reduce<(typeof sets)[number] | null>((m, x) => (!m || (x.loadKg ?? 0) > (m.loadKg ?? 0) || ((x.loadKg ?? 0) === (m.loadKg ?? 0) && (x.reps ?? 0) > (m.reps ?? 0)) ? x : m), null)
      const exercises = [...byEx.entries()].map(([exerciseId, xs]) => ({
        exercise: exName(env, exerciseId),
        workSets: count(work(xs)),
        topSet: top(xs) && workText(env, top(xs)!),
        sets: xs.slice(0, 12).map((x) => {
          if (evidence.length < 40)
            evidence.push({
              id: `set:${x.id}`,
              kind: 'set',
              label: setLabel(env, x),
              date: x.localDate,
              link: { route: 'session-review', id: s.id },
            })
          return {
            ref: `set:${x.id}`,
            type: x.setType,
            load: kg(env, x.loadKg, 1),
            reps: x.reps,
            seconds: x.durationSec,
            rir: x.rir,
            completed: x.completed,
          }
        }),
        hardSets: hard(xs),
        setsWithEffort: rated(xs),
      }))
      const end = s.endedAt ?? env.now
      const paused = s.pauses.reduce((t, p) => t + ((p.end ?? end) - p.start), 0)
      return {
        title: 'Workout summary',
        data: {
          ref: `session:${s.id}`,
          date: s.localDate,
          title: s.title,
          status: s.status,
          durationMinutes: Math.round((end - s.startedAt - paused) / 60000),
          timeBudgetMinutes: s.timeBudgetMin,
          lighterWeek: (env.plateau?.lighterWeeks ?? []).some((w) => w.from <= s.localDate && s.localDate <= w.to),
          // Why a workout ended can be how the athlete felt.
          ...(env.consent.recovery ? { endReason: s.endReason } : {}),
          workSets: count(work(sets)),
          hardSets: hard(sets),
          setsWithEffort: rated(sets),
          exercises,
          ...(env.consent.notes && s.notes ? { notes: s.notes } : {}),
        },
        evidence,
      }
    },
  }),

  get_strength_trends: def({
    name: 'get_strength_trends',
    description:
      'Per competition lift: the one estimated max the app shows and plans with, best actual single, weekly trend with uncertainty, sample count and target. When a goal is likely to be reached is in get_goal_status.',
    category: 'training',
    input: z.object({ lifts: z.array(liftInput).min(1).max(3).optional() }),
    run({ lifts }, env) {
      const wanted = new Set(lifts ?? LIFTS)
      const evidence: EvidenceRecord[] = []
      const rows = env.dashboard.lifts
        .filter((l) => wanted.has(l.lift))
        .map((l) => {
          const id = `estimate:${l.lift}:trend`
          const t = l.trend
          evidence.push({
            id,
            kind: 'estimate',
            label: `${LIFT_NAME[l.lift]} trend: ${t.status === 'ok' && t.slopePerWeek !== null ? `${t.slopePerWeek >= 0 ? '+' : ''}${kg(env, t.slopePerWeek, 1)}/week` : 'not enough data'} (${l.points.length} workouts)`,
            link: { route: 'lift', id: l.lift },
          })
          return {
            ref: id,
            lift: l.lift,
            estimatedMax: kg(env, l.now?.kg ?? null),
            estimatedMaxFrom: l.now ? { source: l.now.from === 'log' ? 'logged workout' : 'set entered at setup', date: l.now.on, withinEightWeeks: l.now.recent } : null,
            bestActualSingle: kg(env, l.bestSingleAllTime),
            trendPerWeek:
              t.status === 'ok'
                ? {
                    slope: kg(env, t.slopePerWeek, 1),
                    low: kg(env, t.lowPerWeek, 1),
                    high: kg(env, t.highPerWeek, 1),
                  }
                : { status: t.status, reason: t.reason ?? null },
            comparableSessions: l.points.length,
            target: kg(env, l.targetKg),
            targetBasis: l.targetBasis,
            standardChangedRecently: l.keyChange ? l.keyChange.note : null,
          }
        })
      return {
        title: 'Strength trends',
        data: {
          unit: env.unit,
          lifts: rows,
          note: 'The estimated max is the best of the last three workouts in eight weeks, counting the reps left. Slopes are Theil–Sen estimates with intervals.',
        },
        evidence,
      }
    },
  }),

  get_goal_status: def({
    name: 'get_goal_status',
    description:
      'Every active goal as the Goals screen shows it: strength goals (a total or one lift) with target, date, estimated max, confirmed singles, odds and likely date; weekly goals (sets for a muscle, days of tendon work, workouts) with their weeks so far and what the plan holds.',
    category: 'training',
    uses: ['recovery'],
    input: z.object({}),
    async run(_input, env) {
      const { unit, asOf } = env
      // Work for the tendons is about recovery and shared with it.
      const goals = env.goals.filter((v) => v.goal.kind !== 'tendon' || env.consent.recovery)
      const evidence: EvidenceRecord[] = []
      const sets = await env.data.sets(goals.flatMap((v) => (v.habit ? [] : v.status.evidence)).slice(0, 30))
      for (const s of sets)
        evidence.push({
          id: `set:${s.id}`,
          kind: 'set',
          label: setLabel(env, s),
          date: s.localDate,
          link: { route: 'session-review', id: s.sessionId },
        })
      const rows = goals.map((v) => {
        const ref = `goal:${v.goal.id}`
        evidence.push({ id: ref, kind: 'goal', label: `${v.goal.title}: ${goalNumbers(v, unit)}`, link: { route: 'goal', id: v.goal.id } })
        const common = {
          ref,
          title: v.goal.title,
          kind: v.goal.kind,
          standing: stateBadge(v).text,
          needsWork: needsWork(v),
          outlook: goalOutlook(v, asOf),
          inBrief: goalNumbers(v, unit),
          facts: goalFacts(v, unit, asOf).map((f) => `${f.label}: ${f.value}${f.note ? ` (${f.note})` : ''}`),
          inPlan: v.inPlan.slice(0, 6).map((w) => `${exerciseName(w.exerciseId)}, ${w.sets} ${w.sets === 1 ? 'set' : 'sets'} on ${w.day}`),
        }
        if (v.habit) return { ...common, wantedPerWeek: v.wanted, fullWeeksSinceSet: v.weeks.map((w) => ({ weekOf: w.start, value: w.value, reached: w.hit })) }
        const { status } = v
        return {
          ...common,
          target: kg(env, status.targetKg),
          targetDate: v.goal.targetDate,
          estimatedNow: kg(env, v.nowKg),
          achieved: status.achieved,
          achievedValue: kg(env, status.achievedKg),
          remaining: kg(env, status.remainingKg),
          forecastBasis: forecastBasis(v),
          stalledLifts: v.stalled,
          qualifyingSets: status.evidence.filter((id) => sets.some((s) => s.id === id)).map((id) => `set:${id}`),
        }
      })
      return {
        title: 'Goal status',
        data: {
          unit,
          goals: rows,
          rules:
            'A strength goal is reached only by actual singles that meet the athlete’s lift standards; estimates never count. Odds and dates blend the athlete’s own trend with what lifters at their level usually gain: a forecast, not a promise. Weekly goals are judged on full weeks, Monday to Sunday.',
        },
        evidence,
      }
    },
  }),

  get_limiters: def({
    name: 'get_limiters',
    description:
      'APEX’s ranked answer to “what is holding me back?”: the findings in order of importance, why each comes where it does, its evidence, the likely cause, other explanations, and one suggested change with its test. The order follows fixed rules. To propose a suggested change, pass its arguments to the tool it names.',
    category: 'training',
    uses: ['recovery', 'profile', 'nutrition'],
    input: z.object({}),
    run(_input, env) {
      const answer = env.limiters?.(env.consent) ?? null
      const items = answer?.items ?? []
      const evidence: EvidenceRecord[] = items.map((x) => ({ id: `limiter:${x.key}`, kind: 'limiter', label: x.title, link: { route: 'progress' } }))
      return {
        title: 'What is holding you back',
        data: {
          state: answer?.state ?? 'learning',
          ...(env.consent.recovery ? {} : { incomplete: 'Recovery data is not shared, so something may be missing from this list.' }),
          findings: items.map((x, n) => ({
            ref: `limiter:${x.key}`,
            rank: n + 1,
            title: x.title,
            why: x.why,
            confidence: x.confidence,
            howLikely: x.judged?.odds ?? null,
            whyThisComesHere: x.first,
            evidence: x.evidence.map((e) => `${e.label}: ${e.value}`),
            likelyCause: x.cause,
            otherExplanations: x.others,
            alreadyTried: x.tried,
            lifts: x.lifts,
            suggestedChange: x.action && describeAction(x.action, env.unit),
          })),
          alreadyTrying: answer?.trying ?? [],
          waitingFor: answer?.waitingFor ?? null,
          stalledAndPutAside: answer?.stuck ?? [],
          athletePutSuggestionsAside: !!answer?.aside.length || answer?.state === 'aside',
          goingWell: answer?.good ?? [],
          notClearYet: answer?.unclear ?? [],
          stillNeeded: answer?.needs ?? [],
        },
        evidence,
      }
    },
  }),

  detect_plateaus: def({
    name: 'detect_plateaus',
    description:
      'Deterministic plateau analysis per lift: status, confidence, metrics, ranked hypotheses with evidence for/against, safe ranked options and any running change.',
    category: 'training',
    uses: ['recovery', 'profile'],
    input: z.object({ lift: liftInput.optional() }),
    run({ lift }, env) {
      const reports = (env.plateau?.reports ?? []).filter((r) => !lift || r.lift === lift).map((r) => shareableReport(r, env.consent))
      const all = env.plateau?.interventions ?? []
      const trials = env.consent.profile ? all : withoutWeight(all)
      const evidence: EvidenceRecord[] = []
      const rows = reports.map((r) => {
        const a = r.analysis
        const id = `plateau:${r.lift}`
        evidence.push({
          id,
          kind: 'plateau',
          label: `${LIFT_NAME[r.lift]}: ${STATUS_LABEL[a.status]}`,
          link: { route: 'plateau' },
        })
        for (const p of a.evidence.points.slice(-8))
          evidence.push({
            id: `estimate:${r.lift}:${p.sessionId}`,
            kind: 'estimate',
            label: `${LIFT_NAME[r.lift]} est. max ${kg(env, p.estimate)} · ${day(p.localDate)}`,
            date: p.localDate,
            link: { route: 'lift', id: r.lift },
          })
        return {
          ref: id,
          lift: r.lift,
          status: a.status,
          headline: a.headline,
          confidence: a.confidence,
          howLikely: oddsText(a),
          reasons: a.reasons,
          metrics: {
            sessions: a.metrics.exposures,
            spanDays: a.metrics.spanDays,
            // The trend that every screen shows, so an answer never names another one.
            slopePerWeek: kg(env, env.dashboard.lifts.find((l) => l.lift === r.lift)?.trend.slopePerWeek ?? null, 1),
            changePct: a.metrics.changePct,
            oddsItGainedInTheLastFourWeeks: a.metrics.odds && Math.round(a.metrics.odds.gaining * 100) / 100,
            weeksWithoutClearGain: a.status === 'plateau' ? a.metrics.flatWeeks : null,
            trainingWeeksSinceNewBest: a.metrics.weeksSinceNewBest,
            best: kg(env, a.metrics.best),
            bestOn: a.metrics.bestOn,
            rirCoverage: a.metrics.rirCoverage,
          },
          recentPoints: a.evidence.points.slice(-8).map((p) => `estimate:${r.lift}:${p.sessionId}`),
          hypotheses: r.hypotheses.slice(0, 3).map((h) => ({
            id: h.id,
            title: h.title,
            level: h.level,
            for: h.for.map((e) => e.text),
            against: h.against.map((e) => e.text),
            missing: h.missing,
            safeCheck: h.check,
          })),
          safeOptions: r.options.slice(0, 3).map((o) => ({
            kind: o.kind,
            title: o.title,
            detail: optionDetail(o),
            test: o.test,
            reviewDays: o.reviewDays,
            addsLoad: o.progressesLoad,
          })),
          recommended: r.recommended?.kind ?? null,
          betterWithMoreTime: r.needsTime ? { title: r.needsTime.title, fitsFromMinutes: r.needsTime.minutes } : null,
          safety: r.safety,
          runningChange: trials
            .filter((i) => triesLift(i, r.lift))
            .map((i) => ({ title: i.title, reviewOn: i.reviewOn })),
          triedBefore: trials
            .filter((i) => i.liftKey === r.lift && i.outcome !== null)
            .slice(-4)
            .map((i) => ({ title: i.title, startedOn: i.startedOn, outcome: i.outcome, stillInPlan: isKept(i) })),
          symptomContext: a.symptomContext,
          missingData: a.missing,
        }
      })
      return { title: 'Plateau analysis', data: { unit: env.unit, lifts: rows }, evidence }
    },
  }),

  get_muscle_workload: def({
    name: 'get_muscle_workload',
    description:
      'Weekly hard sets per muscle region over the last full weeks vs typical ranges (balance status, reasons, weak-spot hypotheses) and weekly hard sets per lift.',
    category: 'training',
    input: z.object({}),
    run(_input, env) {
      const d = env.dashboard
      const mb = muscleBalance({
        weeks: d.weeks,
        asOf: d.asOf,
        sticking: d.sticking,
        lifts: d.lifts.map((l) => ({
          lift: l.lift,
          currentKg: l.now?.kg ?? null,
          targetKg: l.targetKg,
          targetBasis: l.targetBasis,
        })),
      })
      const evidence: EvidenceRecord[] = []
      const regions = Object.values(mb.regions).map((r) => {
        const id = `muscle:${r.region}`
        evidence.push({
          id,
          kind: 'muscle',
          label: `${REGION_INFO[r.region].label}: ${r.weeklySets ?? '—'} sets/week (typical ${r.range[0]}–${r.range[1]})`,
          link: { route: 'progress' },
        })
        return {
          ref: id,
          region: r.region,
          name: REGION_INFO[r.region].label,
          weeklySets: r.weeklySets,
          typicalRange: r.range,
          status: r.tone,
          reasons: r.reasons,
          weakSpotHypothesis: r.weakSpot,
        }
      })
      const weeks = d.weeks.slice(-4).map((w) => {
        const id = `week:${w.week}`
        evidence.push({
          id,
          kind: 'week',
          label: `Week of ${day(w.start)}: ${w.sessions} workouts, ${w.hardSets} hard sets`,
          date: w.start,
        })
        return {
          ref: id,
          weekStart: w.start,
          sessions: w.sessions,
          hardSets: w.hardSets,
          hardSetsByLift: w.hardSetsByLift,
        }
      })
      return {
        title: 'Muscle workload',
        data: {
          status: mb.status,
          weeksUsed: mb.weeksUsed,
          regions,
          weeks,
          note: 'Set counts are an exposure proxy, not measured muscle activity.',
        },
        evidence,
      }
    },
  }),

  get_tendon_exposure: def({
    name: 'get_tendon_exposure',
    description:
      'Connective-tissue exposure per body area: last 7 days vs the prior 28-day baseline, targeted conditioning, last exercise and days since.',
    category: 'training',
    uses: ['recovery'],
    input: z.object({}),
    run(_input, env) {
      // Symptom-derived area states are recovery data: hidden unless the athlete shares it.
      const constraints = env.consent.recovery
        ? env.resilience.constraints
        : { ...env.resilience.constraints, regions: [] }
      const evidence: EvidenceRecord[] = []
      const areas = summarizeAreas(env.resilience.exposure, constraints).map((a) => {
        const id = `area:${a.group.id}`
        const status = areaStatusLabel(a.status).text
        evidence.push({
          id,
          kind: 'area',
          label: `${a.group.label}: ${status}`,
          link: { route: 'resilience' },
        })
        return {
          ref: id,
          area: a.group.label,
          status,
          last7DaysUnits: Math.round(a.unitsLast7 * 10) / 10,
          baselineWeeklyUnits:
            a.baselineUnits === null ? null : Math.round(a.baselineUnits * 10) / 10,
          percentOfUsualWeek: a.baselineUnits ? Math.round((a.unitsLast7 / a.baselineUnits) * 20) * 5 : null,
          targetedLast7: Math.round(a.targetedLast7 * 10) / 10,
          lastExercise: a.lastExerciseId ? exName(env, a.lastExerciseId) : null,
          daysSince: a.daysSince,
          // "Building" is targeted work doing its job, so it is no reason to look closer.
          differsFromUsual: a.status.kind === 'symptom' || ['spike', 'below', 'gap'].includes(a.status.status),
          noWorkForTwoWeeks: a.idle.map((t) => TISSUE_LABEL[t]),
        }
      })
      const { planner } = env
      const week = env.consent.recovery && planner?.input.tendon && !planner.plan.blocked ? planner.planContext() : null
      return {
        title: 'Tendon exposure',
        data: {
          areas,
          ...(week && planner
            ? {
                weeklyTendonWork: tendonStatus(planner.input.tendon!, planner.plan, week.week.days).map((r) => ({
                  lift: r.lift,
                  state: r.state,
                  exercise: r.item ? exName(env, r.item.exerciseId) : null,
                  detail: tendonDetail(r, { next: planner.plan.title, usualMin: week.usualMin, dayLabel: (key) => planner.template.days.find((d) => d.key === key)?.label ?? 'your plan' }),
                })),
              }
            : {}),
          note: 'Exposure is a qualitative proxy from exercise tags, not tendon force or strain.',
        },
        evidence,
      }
    },
  }),

  get_recovery_profile: def({
    name: 'get_recovery_profile',
    description:
      'Recent symptom check-ins (last 14 days: area, pain 0–10, quality, warning signs) and the safety rules currently applied. Requires the athlete to share recovery data.',
    category: 'recovery',
    uses: ['notes'],
    input: z.object({}),
    run(_input, env) {
      const evidence: EvidenceRecord[] = []
      const recent = env.resilience.symptoms
        .filter((s) => s.deletedAt === null && env.now - s.at <= 14 * DAY_MS)
        .sort((a, b) => b.at - a.at)
        .slice(0, 20)
      const symptoms = recent.map((s) => {
        const id = `symptom:${s.id}`
        const ago = Math.floor((env.now - s.at) / DAY_MS)
        evidence.push({
          id,
          kind: 'symptom',
          label: `${REGION_LABEL[s.region]} pain ${s.pain}/10 · ${ago === 0 ? 'today' : `${ago} days ago`}`,
          link: { route: 'resilience' },
        })
        return {
          ref: id,
          area: REGION_LABEL[s.region],
          side: s.side,
          pain: s.pain,
          quality: s.quality,
          when: s.phase,
          daysAgo: ago,
          warningSigns: Object.values(s.redFlags).filter(Boolean).length,
          ...(env.consent.notes && s.note ? { note: s.note } : {}),
        }
      })
      const rules = env.resilience.constraints.regions.map((r) => ({
        area: REGION_LABEL[r.region],
        level: r.level,
        since: r.since,
        clinicianReview: r.clinicianReview,
      }))
      return {
        title: 'Recovery',
        data: {
          overallLevel: env.resilience.constraints.level,
          symptoms,
          safetyRules: rules,
          note: 'Safety rules come from APEX’s conservative gates and always take precedence over goals. APEX does not diagnose.',
        },
        evidence,
      }
    },
  }),

  get_equipment: def({
    name: 'get_equipment',
    description:
      'Equipment available to the athlete (bars, plates, dumbbells, machines) with units.',
    category: 'training',
    input: z.object({}),
    run(_input, env) {
      const items = env.equipment.filter((e) => e.deletedAt === null && e.available).slice(0, 40)
      const evidence = items.map((e): EvidenceRecord => ({
        id: `equipment:${e.id}`,
        kind: 'equipment',
        label: e.name,
      }))
      return {
        title: 'Equipment',
        data: {
          items: items.map((e) => ({
            ref: `equipment:${e.id}`,
            name: e.name,
            kind: e.kind,
            unit: e.unit,
            barWeight: e.barWeight ?? null,
            plates: e.plates?.map((p) => p.weight) ?? null,
            dumbbells: e.dumbbells
              ? { min: Math.min(...e.dumbbells), max: Math.max(...e.dumbbells) }
              : null,
          })),
          note: items.length ? '' : 'No equipment list saved; assume a standard barbell gym.',
        },
        evidence,
      }
    },
  }),

  get_program: def({
    name: 'get_program',
    description:
      'The active weekly plan (days with their exercises, minutes, version, this week’s adherence and next day), every change made to it with why and when it is reviewed, and the templates APEX can use.',
    category: 'training',
    input: z.object({}),
    run(_input, env) {
      const p = activeProgram(env.programs)
      const review = env.planner?.review ?? null
      const evidence: EvidenceRecord[] = []
      if (p)
        evidence.push({
          id: `program:${p.id}:v${p.version}`,
          kind: 'program',
          label: `${p.name} v${p.version} · since ${day(p.startedOn)}`,
          link: { route: 'plan' },
        })
      return {
        title: 'Program',
        data: {
          active: p
            ? {
                ref: `program:${p.id}:v${p.version}`,
                templateId: p.templateId,
                name: p.name,
                daysPerWeek: p.daysPerWeek,
                minutesPerSession: p.minutesPerSession,
                version: p.version,
                startedOn: p.startedOn,
              }
            : null,
          thisWeek: review
            ? {
                week: review.weekIndex + 1,
                blockWeek: review.blockWeek,
                phase: review.phase,
                done: review.done,
                target: review.target,
                nextDay: review.nextDay.label,
                message: review.message,
                adherence: review.adherence.slice(-4),
              }
            : null,
          athleteDaysPerWeek: env.profile?.trainingDaysPerWeek ?? null,
          days: (env.planner?.template.days ?? []).map((d) => ({
            dayKey: d.key,
            day: d.label,
            exercises: d.slots.map((s) => ({
              exerciseId: s.exerciseId,
              exercise: exName(env, s.exerciseId),
              role: s.role,
              ...(s.sets ? { sets: s.sets } : {}),
              ...(s.editId ? { changed: true } : {}),
            })),
          })),
          changes: (env.planner?.planEdits ?? [])
            .filter((e) => e.status === 'active')
            .slice(-12)
            .map((e) => {
              const due = env.planner?.dueReviews.find((r) => r.edit.id === e.id)
              const ref = `plan-change:${e.id}`
              evidence.push({ id: ref, kind: 'program', label: `${e.title} · since ${day(e.startedOn)}`, date: e.startedOn, link: { route: 'plan' } })
              return {
                ref,
                change: e.title,
                // What an AI wrote may rest on data that isn't shared any more, or with this provider.
                why: e.origin === 'coach' ? null : e.reason || null,
                suggestedBy: SOURCE_LABEL[e.origin],
                since: e.startedOn,
                reviewOn: e.reviewOn,
                target: e.prediction && { what: e.prediction.label, from: e.prediction.baseline, to: e.prediction.expected },
                ...(due ? { result: { verdict: due.review.verdict, headline: due.review.headline, detail: due.review.detail } } : {}),
              }
            }),
          templates: TEMPLATES.map((t) => ({
            templateId: t.id,
            name: t.name,
            level: t.level,
            daysPerWeek: t.daysPerWeek,
            description: t.description,
          })),
        },
        evidence,
      }
    },
  }),

  optimize_session: def({
    name: 'optimize_session',
    description:
      'Runs APEX’s deterministic planner for today with a time budget (warm-ups, setup, rests and transitions included). Returns exercises, sets, loads, what was left out and why.',
    category: 'training',
    input: z.object({
      minutes: z.number().int().min(15).max(180),
      readiness: z.enum(['normal', 'low']).optional(),
      dayKey: z.string().max(40).optional(),
    }),
    run({ minutes, readiness, dayKey }, env) {
      const plan = plannerPlan(env, minutes, { readiness, dayKey })
      const id = `plan:${plan.dayKey}:${minutes}`
      return {
        title: `Plan for ${minutes} minutes`,
        data: { ref: id, ...summarizePlan(env, plan) },
        evidence: [
          {
            id,
            kind: 'plan',
            label: `${plan.title}: ${Math.round(plan.estimate.total / 60)} of ${minutes} min`,
            link: { route: 'plan' },
          },
        ],
      }
    },
  }),

  get_weakness_investigation: def({
    name: 'get_weakness_investigation',
    description: 'Reads the locally ranked strength bottlenecks, downstream lift and goal paths, comparable evidence, alternatives and next assessment. These are hypotheses, with evidence and missing measurements marked on each link.',
    category: 'training',
    input: weaknessScope,
    run: weaknessEvidence,
  }),

  get_training_focus: def({
    name: 'get_training_focus',
    description: 'Reads the accepted training focus, scheduled work completed, review date, and evidence for capacity, movement, and lift transfer.',
    category: 'training',
    input: z.object({}),
    async run(_input, env) {
      const state = env.trainingFocus
      if (!state) {
        const candidates = (env.planner?.goalCandidates ?? []).slice(0, 2).map((priority) => ({
          ref: `focus:candidate:${priority.region}`,
          title: priority.title,
          confidence: priority.confidence,
          goals: priority.goals,
          lifts: priority.lifts,
          exercise: exName(env, priority.exerciseId),
          evidenceSummary: priority.evidence,
          nextTest: priority.paths[0]?.nextTest ?? null,
        }))
        return {
          title: 'Training focus',
          data: { active: false, candidates },
          evidence: candidates.map((candidate) => ({
            id: candidate.ref,
            kind: 'focus' as const,
            label: candidate.title,
            link: { route: 'progress' as const },
          })),
        }
      }
      const { focus, dose, review } = state
      const ref = `focus:${focus.id}`
      const reviewShared = review && review.verdict !== 'restricted' && !review.cautions.length
        ? review
        : null
      const sessionIds = [...new Set([
        ...(reviewShared?.metrics.flatMap((metric) => metric.evidenceIds) ?? []),
        ...focus.paths.flatMap((path) => path.links.flatMap((link) => link.evidenceIds)),
      ])].slice(0, 8)
      const sessions = await Promise.all(sessionIds.map((id) => env.data.session(id)))
      const evidence: EvidenceRecord[] = [{
        id: ref,
        kind: 'focus',
        label: focus.title,
        link: { route: 'progress' },
      }]
      for (const session of sessions)
        if (session?.deletedAt === null) evidence.push({
          id: `session:${session.id}`,
          kind: 'session',
          label: session.title,
          link: { route: 'session-review', id: session.id },
        })
      const metrics = reviewShared?.metrics.map((metric) => ({
        label: metric.label,
        kind: metric.kind,
        unit: metric.tracking === 'duration' ? 'seconds'
          : metric.tracking === 'brace' || metric.tracking === 'phase' ? 'fraction controlled'
          : env.unit,
        baseline: metric.tracking === 'e1rm' || metric.tracking === 'load'
          ? kg(env, metric.baseline, 1)
          : metric.baseline,
        followup: metric.tracking === 'e1rm' || metric.tracking === 'load'
          ? kg(env, metric.followup, 1)
          : metric.followup,
        baselineSessions: metric.baselineCount,
        followupSessions: metric.followupCount,
        verdict: metric.verdict,
        refs: metric.evidenceIds.map((id) => `session:${id}`)
          .filter((id) => evidence.some((entry) => entry.id === id)),
      }))
      const paths = focus.paths.slice(0, 3).map((path) => ({
        lift: path.lift,
        capacity: path.capacity,
        function: path.function,
        phase: path.phase,
        nextTest: path.nextTest,
        links: path.links.slice(0, 4).map((link) => ({
          from: link.from,
          to: link.to,
          evidenceLevel: link.rank,
          explanation: link.explanation,
          refs: link.evidenceIds.map((id) => `session:${id}`)
            .filter((id) => evidence.some((entry) => entry.id === id)),
        })),
      }))
      return {
        title: 'Training focus',
        data: {
          ref,
          active: true,
          status: focus.status,
          title: focus.title,
          exercise: exName(env, focus.exerciseId),
          goals: focus.goalTitles,
          lifts: focus.lifts,
          paths,
          plannedDose: focus.dose,
          loggedDose: dose,
          reviewOn: focus.reviewOn,
          decisionDue: env.asOf >= focus.reviewOn,
          review: reviewShared ? { verdict: reviewShared.verdict, summary: reviewShared.summary, metrics } : null,
        },
        evidence,
      }
    },
  }),

  get_workout_energy: def({
    name: 'get_workout_energy',
    description: 'Reads the rounded active calorie estimate for the on-device workout plan. Uses a recent body weight and the exact planned workout.',
    category: 'profile',
    input: z.object({ minutes: z.number().int().min(15).max(180).optional() }),
    run({ minutes }, env) {
      const plan = env.consent.training && env.planner
        ? minutes ? plannerPlan(env, minutes, {}) : env.planner.plan
        : null
      const weight = energyBodyMassOn(env.dashboard.body.points, env.asOf)
      const energy = plan && weight && !weight.stale ? estimatePlanEnergy(plan, weight.kg) : null
      if (!plan || !energy || energy.unestimatedBlocks)
        return { title: 'Workout energy', data: { available: false }, evidence: [] }
      const ref = `energy:${plan.dayKey}:${Math.round(plan.budgetSec / 60)}`
      return {
        title: 'Workout energy',
        data: {
          ref,
          available: true,
          activeKcal: formatEnergyRange(energy.range),
          plannedMinutes: Math.round(plan.estimate.total / 60),
          method: 'Approximate range above resting energy from the planned workout.',
        },
        evidence: [{ id: ref, kind: 'estimate', label: `${formatEnergyRange(energy.range)} active kcal`, link: { route: 'plan' } }],
      }
    },
  }),

  get_fueling_plan: def({
    name: 'get_fueling_plan',
    description: 'Reads athlete-approved daily calorie and protein targets, weight goal, and the local review recommendation. It cannot adjust anything.',
    category: 'nutrition',
    input: z.object({}),
    run(_input, env) {
      const summary = env.fueling?.summary
      if (!summary) return { title: 'Fueling plan', data: { active: false }, evidence: [] }
      const review = env.fueling?.review
      const ref = 'fueling:current'
      return {
        title: 'Fueling plan',
        data: {
          ref,
          active: true,
          mode: summary.mode,
          currentWeight: kg(env, summary.currentKg, 1),
          targetWeight: kg(env, summary.targetKg, 1),
          dailyCaloriesKcal: summary.dailyKcal,
          dailyProteinGrams: summary.proteinG,
          dailyBalanceKcal: summary.balanceKcal,
          reviewStatus: review?.status ?? null,
          suggestedAdjustmentKcal: review?.deltaKcal ?? null,
          suggestedProteinGrams: summary.suggestedProteinG,
          method: 'Daily targets include usual training. The athlete approves changes in Body → Fueling.',
        },
        evidence: [{
          id: ref,
          kind: 'fueling',
          label: `${summary.dailyKcal.toLocaleString('en-US')} kcal · ${summary.proteinG} g protein per day`,
          link: { route: 'body' },
        }],
      }
    },
  }),

  get_second_opinion_facts: def({
    name: 'get_second_opinion_facts',
    description: 'The facts behind the weekly review without APEX’s own answer, for an independent second opinion.',
    category: 'training',
    uses: ['recovery', 'profile', 'nutrition', 'notes'],
    input: z.object({}),
    run: (_input, env) => caseFile(env),
  }),

  compare_blocks: def({
    name: 'compare_blocks',
    description:
      'Compares the last N full weeks (Monday to Sunday, without the running week) with the N weeks before: workouts, hard sets, average reps in reserve and best estimated max per lift.',
    category: 'training',
    input: z.object({ weeks: z.number().int().min(2).max(12).optional() }),
    run({ weeks = 4 }, env) {
      // The running week would look like less training.
      const end = weekStart(env.asOf)
      const period = (n: number) => {
        const from = addDays(end, -7 * weeks * n)
        const to = addDays(from, 7 * weeks - 1)
        const within = (d: LocalDate) => d >= from && d <= to
        const ws = env.dashboard.weeks.filter((w) => within(w.start))
        const rated = ws.filter((w) => w.avgRir !== null)
        const ratedSets = rated.reduce((t, w) => t + w.workSets - w.effortUnknown, 0)
        return {
          from,
          to,
          workouts: ws.reduce((t, w) => t + w.sessions, 0),
          workSets: Math.round(ws.reduce((t, w) => t + w.workSets, 0)),
          setsWithEffort: Math.round(ws.reduce((t, w) => t + w.workSets - w.effortUnknown, 0)),
          hardSets: Math.round(ws.reduce((t, w) => t + w.hardSets, 0)),
          averageRepsLeft: ratedSets ? Math.round((rated.reduce((t, w) => t + w.avgRir! * (w.workSets - w.effortUnknown), 0) / ratedSets) * 10) / 10 : null,
          lifts: Object.fromEntries(
            env.dashboard.lifts.map((l) => {
              const pts = l.points.filter((p) => within(p.localDate) && p.estimate !== null)
              return [l.lift, { bestEstimatedMax: kg(env, pts.length ? Math.max(...pts.map((p) => p.estimate!)) : null), workouts: pts.length }]
            }),
          ),
        }
      }
      const recent = period(1)
      const previous = period(2)
      const begins = env.dashboard.weeks.find((w) => w.sessions > 0)?.start ?? null
      const id = `comparison:${weeks}w:${env.asOf}`
      return {
        title: `Last ${weeks} weeks vs the ${weeks} before`,
        data: {
          ref: id,
          recent,
          previous,
          // A log that begins halfway through makes the earlier weeks look like less training.
          logBegins: begins && begins > previous.from ? begins : null,
          note: 'Only full weeks count. A difference of a percent or two in a best estimate can be a good or a bad day.',
        },
        evidence: [
          {
            id,
            kind: 'comparison',
            label: `${day(recent.from)} to ${day(recent.to)} against ${day(previous.from)} to ${day(previous.to)}`,
            link: { route: 'progress' },
          },
        ],
      }
    },
  }),

  simulate_program_change: def({
    name: 'simulate_program_change',
    description:
      'Previews what a different plan template (and workout length) would look like for this athlete — one planned workout per day — without changing anything.',
    category: 'training',
    input: z.object({
      templateId: z.enum(TEMPLATES.map((t) => t.id) as [string, ...string[]]),
      minutesPerSession: z.number().int().min(15).max(180).optional(),
    }),
    run({ templateId, minutesPerSession }, env) {
      const t = templateById(templateId)!
      const minutes = minutesPerSession ?? env.planner?.input.budgetMin ?? 50
      const days = t.days.map((d) => {
        const plan = plannerPlan(env, minutes, { templateId, dayKey: d.key, weekIndex: 0 })
        return {
          day: d.label,
          estimatedMinutes: Math.round(plan.estimate.total / 60),
          feasible: plan.feasible,
          exercises: plan.slots.map(
            (s) =>
              `${exName(env, s.exerciseId)}: ${describePrescription(s.prescription as never, env.unit)}`,
          ),
        }
      })
      const id = `plan:sim:${templateId}:${minutes}`
      return {
        title: `Preview: ${t.name}`,
        data: {
          ref: id,
          template: {
            templateId: t.id,
            name: t.name,
            daysPerWeek: t.daysPerWeek,
            level: t.level,
            description: t.description,
          },
          minutesPerSession: minutes,
          days,
          note: 'Preview only; nothing changes unless the athlete accepts a proposal.',
        },
        evidence: [
          {
            id,
            kind: 'plan',
            label: `Preview of ${t.name} (${minutes} min)`,
            link: { route: 'plan' },
          },
        ],
      }
    },
  }),

  get_exercise_supports: def({
    name: 'get_exercise_supports',
    description:
      'Exercises commonly used to support a competition lift (curated relationships with phase and evidence level).',
    category: 'training',
    input: z.object({ lift: liftInput }),
    run({ lift }, env) {
      const edges = supportersOf(LIFT_EXERCISE[lift], env.exercises).slice(0, 15)
      const evidence = edges.map((e): EvidenceRecord => ({
        id: `exercise:${e.from}`,
        kind: 'exercise',
        label: exName(env, e.from),
        link: { route: 'exercise', id: e.from },
      }))
      return {
        title: `What supports the ${LIFT_NAME[lift].toLowerCase()}`,
        data: {
          lift,
          supports: edges.map((e) => ({
            inPlan: !!env.planner?.template.days.some((d) => d.slots.some((x) => x.exerciseId === e.from)),
            ref: `exercise:${e.from}`,
            exercise: exName(env, e.from),
            exerciseId: e.from,
            relationship: e.type,
            phase: e.phase ?? null,
            evidence: e.evidence,
            note: e.note,
          })),
        },
        evidence,
      }
    },
  }),

  get_active_session: def({
    name: 'get_active_session',
    description:
      'The workout in progress, if any: elapsed vs budgeted minutes, each exercise with its plan, status and sets logged so far, and the current exercise.',
    category: 'training',
    input: z.object({}),
    async run(_input, env) {
      const s = await env.data.activeSession()
      if (!s) return { title: 'Workout in progress', data: { active: false }, evidence: [] }
      const sets = (await env.data.setsForSession(s.id)).filter((x) => x.deletedAt === null)
      const slots = await env.data.slotsForSession(s.id)
      const paused = s.pauses.reduce((t, p) => t + ((p.end ?? env.now) - p.start), 0)
      const id = `session:${s.id}`
      return {
        title: 'Workout in progress',
        data: {
          ref: id,
          active: true,
          title: s.title,
          elapsedMinutes: Math.round((env.now - s.startedAt - paused) / 60000),
          budgetMinutes: s.timeBudgetMin,
          currentExerciseId: slots.find((x) => x.id === s.activeSlotId)?.exerciseId ?? null,
          exercises: slots.map((x) => ({
            exercise: exName(env, x.exerciseId),
            exerciseId: x.exerciseId,
            role: x.role,
            status: x.status,
            plan: describePrescription(x.prescription, env.unit),
            why: x.rationale ?? null,
            setsLogged: sets
              .filter((y) => y.slotId === x.id)
              .map(
                (y) =>
                  `${kg(env, y.loadKg, 1) ?? ''}${y.loadKg !== null ? ' × ' : ''}${y.reps ?? (y.durationSec !== null ? `${Math.round(y.durationSec)}s` : '?')}${y.rir !== null ? ` @ RIR ${y.rir}` : ''}`,
              ),
          })),
        },
        evidence: [{ id, kind: 'session', label: `${s.title} (in progress)`, date: s.localDate }],
      }
    },
  }),

  get_exercise_info: def({
    name: 'get_exercise_info',
    description:
      'Catalog facts for one exercise: how to perform it, coaching cues, cautions, muscles, typical reps and evidence notes.',
    category: 'training',
    uses: ['notes'],
    general: ({ exerciseId }, env) => env.exercises.find((x) => x.id === exerciseId)?.source !== 'custom',
    input: z.object({ exerciseId: z.string().max(80) }),
    run({ exerciseId }, env) {
      const e = env.exercises.find((x) => x.id === exerciseId)
      if (!e) throw new ProposalError(`Unknown exerciseId "${exerciseId}".`)
      const id = `exercise:${e.id}`
      // On an exercise of their own, this is the athlete's note.
      const typed = e.source === 'custom'
      return {
        title: e.name,
        data: {
          ref: id,
          name: e.name,
          how: typed && !env.consent.notes ? null : howTo(e),
          cues: e.cues,
          cautions: e.cautions,
          primary: e.primary,
          secondary: e.secondary,
          typicalReps: e.typical.repRange,
          conditioningNote: e.resilience?.evidenceNote ?? null,
        },
        evidence: [{ id, kind: 'exercise', label: e.name, link: { route: 'exercise', id: e.id } }],
      }
    },
  }),

  get_substitutes: def({
    name: 'get_substitutes',
    description:
      'Safe alternatives to an exercise with the athlete’s equipment, honouring current safety rules (blocked or held exercises are flagged).',
    category: 'training',
    input: z.object({ exerciseId: z.string().max(80) }),
    run({ exerciseId }, env) {
      const target = env.exercises.find((x) => x.id === exerciseId)
      if (!target) throw new ProposalError(`Unknown exerciseId "${exerciseId}".`)
      const own = env.equipment.filter((e) => e.deletedAt === null && e.available)
      const options = swapOptions(
        target,
        env.exercises.filter((e) => !env.planner?.input.avoid?.has(e.id)),
        {
          inventory: own.length ? { kinds: new Set(own.map((e) => e.kind)) } : TYPICAL_GYM,
          constraints: env.resilience.constraints,
          prefer: env.planner?.input.prefer,
        },
        5,
      )
      return {
        title: `Alternatives to ${target.name}`,
        data: {
          for: target.name,
          options: options.map((o) => ({
            ref: `exercise:${o.exercise.id}`,
            exercise: o.exercise.name,
            exerciseId: o.exercise.id,
            why: o.reasons,
            holdLoads: o.hold,
          })),
          note: 'The athlete swaps today’s exercise with Change on the plan or Swap in the workout. For every week, use propose_plan_edit.',
        },
        evidence: options.map((o): EvidenceRecord => ({
          id: `exercise:${o.exercise.id}`,
          kind: 'exercise',
          label: o.exercise.name,
          link: { route: 'exercise', id: o.exercise.id },
        })),
      }
    },
  }),

  get_experiments: def({
    name: 'get_experiments',
    description:
      'The athlete’s N-of-1 experiments (Strength lab): the change tested, windows, status and the deterministic baseline-versus-follow-up comparison (trend-adjusted effect, likely range, smallest worthwhile change, cautions). Read-only; only the athlete can keep, adjust or revert.',
    category: 'training',
    uses: ['recovery', 'profile'],
    input: z.object({ limit: z.number().int().min(1).max(10).optional() }),
    run({ limit }, env) {
      const list = env.experiments.slice(0, limit ?? 6)
      const evidence: EvidenceRecord[] = []
      const rows = list.map((e) => {
        const ref = `experiment:${e.id}`
        const running = e.status === 'active' || e.status === 'paused'
        const compare = (share: Record<'recovery' | 'profile', boolean>) =>
          analysisFor(e, { dashboard: env.dashboard, symptoms: env.resilience.symptoms, programs: env.programs, formatKg: (v) => kg(env, v, 1)! }, share)
        const a = running ? compare({ recovery: true, profile: true }) : null
        evidence.push({
          id: ref,
          kind: 'experiment',
          label: `${e.title} · ${e.status}${a ? ` · ${a.verdict}` : e.result ? ` · ${e.result.verdict}` : ''}`,
          date: e.startedOn,
          link: { route: 'lab' },
        })
        return {
          ref,
          title: e.title,
          lift: e.liftKey,
          change: e.change,
          planChanged: e.interventionId !== null,
          status: e.status,
          startedOn: e.startedOn,
          reviewOn: e.reviewOn,
          dueForReview: e.status === 'active' && dayNumber(env.asOf) >= dayNumber(e.reviewOn),
          comparison: a
            ? {
                verdict: a.verdict,
                headline: a.headline,
                effect: a.effectKg === null ? null : kg(env, a.effectKg, 1),
                likelyRange: a.interval
                  ? `${kg(env, a.interval.low, 1)} to ${kg(env, a.interval.high, 1)}`
                  : null,
                smallestWorthwhileChange: a.swcKg === null ? null : kg(env, a.swcKg, 1),
                sessionsBefore: a.baseline.n,
                sessionsAfter: a.follow.n,
                // The verdict is the one on screen. What speaks against it can be body weight, sleep or pain.
                cautions: compare(env.consent)!.cautions,
              }
            : null,
          decided: e.result
            ? { verdict: e.result.verdict, headline: e.result.headline, decision: e.decision }
            : null,
        }
      })
      return {
        title: 'Experiments',
        data: {
          experiments: rows,
          note: 'Comparisons are computed on this device from comparable sets. One athlete without a control: a change after an experiment is not proof it caused it.',
        },
        evidence,
      }
    },
  }),

  propose_program_change: def({
    name: 'propose_program_change',
    description:
      'Creates a proposal to switch the weekly plan template and/or workout length. Validated against the current plan version; the athlete must accept it in the app.',
    category: 'training',
    input: z.object({
      templateId: z.string().max(60),
      minutesPerSession: z.number().int().min(15).max(180),
      reason: z.string().min(1).max(300),
    }),
    run(input, env, ctx) {
      const p = ctx.proposals.add(guard(() => buildProgramChange(env, input)))
      return {
        title: 'Proposal: plan change',
        data: {
          ...proposalData(p),
          before: p.kind === 'program-change' ? p.before : null,
          after: p.kind === 'program-change' ? p.after : null,
        },
        evidence: [],
      }
    },
  }),

  propose_plan_edit: def({
    name: 'propose_plan_edit',
    description:
      'Proposes one change to the weekly plan: add, swap, remove or re-size an exercise, on one day or every day that has it. APEX works out the days, the measurable target and the review date, and checks equipment and safety. The athlete must accept it. Use get_program first for the days and exercises in the plan.',
    category: 'training',
    input: z.object({
      change: z.enum(['add', 'swap', 'remove', 'sets']),
      exerciseId: z.string().max(80).describe('The exercise to add, replace, take out or re-size.'),
      withExerciseId: z.string().max(80).optional().describe('swap: the replacement.'),
      dayKey: z.string().max(40).optional().describe('One plan day; omit for every day it fits.'),
      sets: z.number().int().min(1).max(6).optional().describe('Work sets per workout (add, sets).'),
      timesPerWeek: z.number().int().min(1).max(6).optional().describe('add: how many days a week.'),
      side: z.enum(['left', 'right']).optional().describe('sets: one extra set for this side.'),
      purpose: z.enum(['muscle', 'tendon', 'weakness', 'side', 'plateau', 'goal', 'comfort']),
      reason: z.string().min(1).max(300),
    }),
    run(input, env, ctx) {
      const p = ctx.proposals.add(guard(() => buildPlanEdit(env, input)))
      return {
        title: 'Proposal: plan change',
        data: {
          ...proposalData(p),
          change: p.kind === 'plan-edit' ? { title: p.title, days: p.days, target: p.prediction, reviewDays: p.reviewDays } : null,
        },
        evidence: [],
      }
    },
  }),

  propose_workout: def({
    name: 'propose_workout',
    description:
      'Creates a proposal for today’s workout from APEX’s planner for the given minutes (safety and time rules applied). The athlete must accept it to start it.',
    category: 'training',
    input: z.object({
      minutes: z.number().int().min(15).max(180),
      readiness: z.enum(['normal', 'low']).optional(),
      dayKey: z.string().max(40).optional(),
      reason: z.string().min(1).max(300),
    }),
    async run(input, env, ctx) {
      if (await env.data.activeSession())
        throw new ProposalError('A workout is already in progress.')
      const plan = plannerPlan(env, input.minutes, input)
      const p = ctx.proposals.add(guard(() => buildWorkout(env, plan, input)))
      return {
        title: 'Proposal: workout',
        data: { ...proposalData(p), plan: summarizePlan(env, plan) },
        evidence: [],
      }
    },
  }),

  propose_set_log: def({
    name: 'propose_set_log',
    description:
      'Drafts a set to log in the workout in progress (load in the athlete’s unit). Validated for plausibility and safety; the athlete confirms before it is logged.',
    category: 'training',
    input: z.object({
      exerciseId: z.string().max(80),
      load: z.number().min(0).max(1500).nullable(),
      reps: z.number().int().min(1).max(50),
      rir: z.number().min(0).max(10).nullable(),
      setType: z.enum(['working', 'top', 'backoff', 'warmup', 'amrap']).optional(),
      reason: z.string().min(1).max(300),
    }),
    async run(input, env, ctx) {
      const active = await env.data.activeSession()
      const since = new Date(env.now - 56 * DAY_MS).toISOString().slice(0, 10)
      const history = (await env.data.setsSince(since)).filter(
        (s) =>
          s.exerciseId === input.exerciseId &&
          s.deletedAt === null &&
          s.loadKg !== null &&
          s.reps !== null,
      )
      const best = history.reduce<number | null>((m, s) => {
        const e = estimate1rm(s.loadKg!, s.reps!, 'epley', 15)
        return e !== null && (m === null || e > m) ? e : m
      }, null)
      const p = ctx.proposals.add(
        guard(() =>
          buildSetLog(env, active, { ...input, setType: input.setType ?? 'working' }, best),
        ),
      )
      return { title: 'Proposal: log a set', data: proposalData(p), evidence: [] }
    },
  }),

  propose_shorter_workout: def({
    name: 'propose_shorter_workout',
    description:
      'Fits the rest of the workout in progress to the minutes the athlete has left. APEX decides what goes, in the same order as for a new plan: optional work first, tendon work that is due and the lifts last; rests and warm-ups stay. Says what stays and what goes, and prepares it for the athlete to accept. No proposal when nothing more can go.',
    category: 'training',
    input: z.object({
      minutesLeft: z.number().int().min(1).max(180),
      reason: z.string().min(1).max(300),
    }),
    async run(input, env, ctx) {
      const s = await env.data.activeSession()
      if (!s) throw new ProposalError('No workout is in progress.')
      const sets = (await env.data.setsForSession(s.id)).filter((x) => x.deletedAt === null)
      const slots = (await env.data.slotsForSession(s.id)).filter((x) => x.deletedAt === null)
      const refit = refitWorkout({
        slots,
        sets,
        leftSec: input.minutesLeft * 60 - restLeft(s, slots, sets, env.now),
        pace: s.pace,
        exerciseOf: (id) => env.exercises.find((e) => e.id === id),
      })
      const changed = new Map(refit.changes.map((c) => [c.slotId, c]))
      const p = refit.changes.length ? ctx.proposals.add(guard(() => buildFitWorkout(env, s, refit, input))) : null
      const id = `session:${s.id}`
      return {
        title: 'Proposal: fit the workout to the time left',
        data: {
          ref: id,
          minutesLeft: input.minutesLeft,
          everythingFits: refit.fits && !p,
          leavesOut: refit.changes.filter((c) => c.kind === 'out').map((c) => exName(env, c.exerciseId)),
          fewerSets: refit.changes.filter((c) => c.kind === 'shorter').map((c) => ({ exercise: exName(env, c.exerciseId), sets: c.sets, of: c.of })),
          bringsBack: refit.changes.filter((c) => c.kind === 'back' || c.kind === 'longer').map((c) => ({ exercise: exName(env, c.exerciseId), sets: c.sets })),
          // Only what still has sets to do.
          stays: slots.flatMap((x) => {
            const c = changed.get(x.id)
            if (c?.kind === 'out' || (x.status === 'skipped' && !c)) return []
            const open = (c?.prescription ?? x.prescription).slice(sets.filter((y) => y.slotId === x.id).length)
            return open.length ? [{ exercise: exName(env, x.exerciseId), left: describePrescription(open, env.unit) }] : []
          }),
          workMinutesAfter: Math.round(refit.remainingSec / 60),
          note: refit.fits ? null : 'Even the main work takes longer than that. Rests are never shortened; the athlete can stop whenever they like.',
          ...(p ? proposalData(p) : {}),
        },
        evidence: [{ id, kind: 'session', label: `${s.title} (in progress)`, date: s.localDate }],
      }
    },
  }),

  propose_intervention: def({
    name: 'propose_intervention',
    description:
      'Proposes one of the safe, ranked plateau changes from detect_plateaus for a lift (by option kind). One running change per lift; the athlete must accept.',
    category: 'training',
    input: z.object({
      lift: liftInput,
      kind: z.string().max(40),
      reason: z.string().min(1).max(300),
    }),
    run(input, env, ctx) {
      const p = ctx.proposals.add(guard(() => buildIntervention(env, input)))
      return {
        title: 'Proposal: plateau change',
        data: {
          ...proposalData(p),
          change:
            p.kind === 'intervention'
              ? { title: p.title, detail: p.detail, test: p.test, reviewDays: p.reviewDays }
              : null,
        },
        evidence: [],
      }
    },
  }),
} as const satisfies Record<ToolName, unknown>

export { TOOL_NAMES, type ToolName }
export const PROPOSAL_TOOLS: readonly ToolName[] = [
  'propose_program_change',
  'propose_plan_edit',
  'propose_workout',
  'propose_set_log',
  'propose_shorter_workout',
  'propose_intervention',
]

export function toolCategory(name: ToolName): DataCategory {
  return TOOLS[name].category
}

/** JSON-Schema specs for the given tools (native tool use / structured fallback instructions). */
export function toolSpecs(names: readonly ToolName[]): ToolSpec[] {
  return names.map((n) => {
    const t = TOOLS[n] as ToolDef<unknown>
    const schema = z.toJSONSchema(t.input) as Record<string, unknown>
    delete schema.$schema
    return {
      name: t.name,
      description: `${t.description} (Data category: ${CATEGORY_INFO[t.category].title}.)`,
      inputSchema: schema,
    }
  })
}

export type ToolRun =
  | { ok: true; result: ToolResult; /** Every category the result really draws on. */ used: DataCategory[]; error?: undefined }
  | { ok: false; error: string; result?: undefined; used?: undefined }

/** Every category a tool's result can draw on; a plan can always mention why an exercise is out. */
export function toolCategories(name: ToolName): DataCategory[] {
  const t = TOOLS[name] as ToolDef<unknown>
  return [...new Set<DataCategory>([t.category, ...(t.uses ?? []), 'recovery'])]
}

/** What is said either way, without the hint that something may be missing. */
const facts = (r: ToolResult) => JSON.stringify({ ...(r.data as object), incomplete: undefined })

/** The categories a result draws on, found by leaving them out: an answer remembers them for later. */
async function categoriesOf(t: ToolDef<unknown>, input: unknown, env: CoachEnv, ctx: ToolCtx, result: ToolResult): Promise<DataCategory[]> {
  const used = new Set<DataCategory>([t.category])
  const extra = (t.uses ?? []).filter((c) => env.consent[c])
  if (extra.length) {
    const consent = { ...env.consent, ...Object.fromEntries(extra.map((c) => [c, false])) }
    if (facts(await t.run(input, { ...env, consent }, ctx)) !== facts(result)) for (const c of extra) used.add(c)
  }
  if (env.consent.recovery && !t.general?.(input, env) && facts({ ...result, data: withoutHealth(result.data) }) !== facts(result)) used.add('recovery')
  return [...used]
}

/** Validates the model's input and runs one tool. Never throws. */
export async function runTool(
  name: string,
  rawInput: unknown,
  allowed: readonly ToolName[],
  env: CoachEnv,
  ctx: ToolCtx,
): Promise<ToolRun> {
  if (!(allowed as readonly string[]).includes(name))
    return { ok: false, error: `Tool "${name}" is not available for this question.` }
  const t = TOOLS[name as ToolName] as ToolDef<unknown>
  if (!env.consent[t.category] || !CATEGORY_INFO[t.category].available)
    return {
      ok: false,
      error: `The athlete has not shared ${CATEGORY_INFO[t.category].title}; this tool is unavailable.`,
    }
  const parsed = t.input.safeParse(rawInput ?? {})
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return {
      ok: false,
      error: `Invalid input${issue ? ` at ${issue.path.join('.') || 'root'}: ${issue.message}` : ''}.`,
    }
  }
  const all = env.consent.recovery || !!t.general?.(parsed.data, env)
  try {
    const result = await t.run(parsed.data, env, ctx)
    return { ok: true, result: all ? result : { ...result, data: withoutHealth(result.data) }, used: await categoriesOf(t, parsed.data, env, ctx, result) }
  } catch (e) {
    return {
      ok: false,
      error: e instanceof ProposalError ? refusal(e.message, all) : 'The tool failed on local data.',
    }
  }
}
