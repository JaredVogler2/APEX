/**
 * What an AI gets for a second opinion on the week: the facts APEX's own answer rests on, without that
 * answer. The findings, their explanations and the changes for them come in alphabetical order, without
 * rank, confidence, odds or a word on which one APEX would take, so the AI has to make up its own mind.
 * References are short names for records on this device; no record ID goes along.
 */
import type { DataCategory } from '../ai/consent'
import { EDIT_VERDICT, TRIAL_VERDICT } from '../app/changeReviews'
import { muscleBalance, REGION_INFO } from '../domain/body/muscleBalance'
import { REGION_LABEL } from '../domain/body/regions'
import { exerciseName } from '../domain/catalog/catalog'
import { goalNumbers, goalOutlook } from '../domain/goals/words'
import { CAUSE, withoutWeight, type Limiter, type LimiterAction } from '../domain/insights/limiters'
import type { LiftKey } from '../domain/planner/templates'
import { shareableReport } from '../domain/plateau/report'
import { isLighterWeek } from '../domain/review/week'
import { bestText, CHECK_RESULT, checkText } from '../domain/review/words'
import { LIFT_NAMES } from '../domain/strength/goalPaths'
import { addDays, dayNumber, formatLocalDate, isoWeekKey, weekStart, type LocalDate } from '../domain/time/time'
import { formatEstimate, formatMass, formatTrend } from '../domain/units/mass'
import type { CoachEnv } from './env'
import { citing } from './evidence'
import { describeAction } from './proposals'
import type { ToolResult } from './tools'

const LIFTS: readonly LiftKey[] = ['bench', 'squat', 'deadlift']
/** Full weeks, and workouts of each lift, that show how things developed. */
const WEEKS = 8
const WORKOUTS = 8
/** Findings to choose from. The screens show four. */
const FINDINGS = 8
/** How far back finished changes and check-ins still say something. */
const TRIED_DAYS = 180
const CHECK_IN_DAYS = 56

const r1 = (x: number) => Math.round(x * 10) / 10
const mean = (xs: readonly number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

/** One finding the AI can choose, with the explanations and the changes it can choose from. */
export interface Choice {
  ref: string
  item: Limiter
  causes: { ref: string; what: string; for: string[]; against: string[] }[]
  changes: { ref: string; action: LimiterAction }[]
}

const numbered = <T extends object>(prefix: string, xs: readonly T[], name: (x: T) => string): (T & { ref: string })[] =>
  [...xs].sort((a, b) => name(a).localeCompare(name(b))).map((x, n) => ({ ref: `${prefix}.${n + 1}`, ...x }))

/** Everything an AI can choose from, in an order that gives nothing away. */
export function choicesOf(env: CoachEnv): Choice[] {
  return (env.limiters?.(env.consent, FINDINGS).items ?? [])
    .map((item): Choice => {
      const { key, action, alternatives } = item
      // A stalled lift has several explanations, each with signs for and against it.
      const lift = action?.type === 'trial' && action.lift !== 'all' ? action.lift : null
      const report = lift && env.plateau?.reports.find((r) => r.lift === lift)
      const causes = report
        ? shareableReport(report, env.consent).hypotheses.flatMap((h) => (h.for.length || h.against.length ? [{ what: CAUSE[h.id], for: h.for.map((e) => e.text), against: h.against.map((e) => e.text) }] : []))
        : [...(item.cause ? [{ what: item.cause.title, for: item.cause.facts, against: [] }] : []), ...item.others.map((o) => ({ what: o.title, for: [o.detail], against: [] }))]
      const changes = [action, ...alternatives].flatMap((a) => (a ? [{ action: a }] : []))
      return {
        ref: `limiter:${key}`,
        item,
        causes: numbered(`cause:${key}`, causes, (c) => c.what),
        changes: numbered(`option:${key}`, changes, (c) => describeAction(c.action, env.unit).title),
      }
    })
    .sort((a, b) => a.ref.localeCompare(b.ref))
}

/** The facts by category, so that each part passes the check for its own. */
export type CaseFile = Partial<Record<DataCategory, Record<string, unknown>>>

export async function caseFile(env: CoachEnv): Promise<ToolResult & { data: CaseFile }> {
  const { asOf, unit, consent, dashboard: d, planner, plateau } = env
  const { evidence, cite } = citing()
  const review = env.review?.(consent) ?? null
  const est = (kg: number) => formatEstimate(kg, unit)
  const kg = (x: number) => formatMass(x, unit, { decimals: 1 })
  const day = (x: LocalDate) => formatLocalDate(x)
  const monday = weekStart(asOf)
  const metrics = (start: LocalDate) => d.weeks.find((w) => w.start === start)
  const starts = Array.from({ length: WEEKS }, (_, n) => addDays(monday, -7 * (WEEKS - n))).filter((w) => w >= (d.weeks[0]?.start ?? monday))
  const lastFour = starts.slice(-4)
  const setsPerWeek = (lift: LiftKey, weeks: readonly LocalDate[]) => (weeks.length ? r1(mean(weeks.map((w) => metrics(w)?.liftWork[lift].sets ?? 0))) : null)

  const lifts = LIFTS.flatMap((lift) => {
    const l = d.lifts.find((x) => x.lift === lift)
    if (!l?.now) return []
    const name = LIFT_NAMES[lift]
    const m = plateau?.reports.find((r) => r.lift === lift)?.analysis.metrics
    const check = review?.checks.find((c) => c.lift === lift)
    return [{
      ref: cite(`lift:${lift}`, 'estimate', `${name}: ${est(l.now.kg)} estimated max`, { route: 'lift', id: lift }),
      lift: name,
      estimatedMax: est(l.now.kg),
      heaviestSingleDone: l.bestSingleAllTime !== null ? kg(l.bestSingleAllTime) : null,
      neededForGoal: l.targetKg !== null ? est(l.targetKg) : null,
      trend: l.trend.slopePerWeek !== null ? formatTrend(l.trend.slopePerWeek, unit) : 'not enough workouts to say',
      lastNewBest: m?.newBestOn ? { on: day(m.newBestOn), trainingWeeksSince: m.weeksSinceNewBest, workoutsSince: m.exposuresSinceNewBest } : null,
      againstWhatWasExpected: check ? `${CHECK_RESULT[check.result]}. ${checkText(check, est)}` : null,
      setsPerWeek: { lastFourFullWeeks: setsPerWeek(lift, lastFour), theFourBefore: setsPerWeek(lift, starts.slice(-8, -4)) },
      daysWithTendonWork: `${lastFour.reduce((t, w) => t + (metrics(w)?.tendonDays[lift] ?? 0), 0)} in the last ${lastFour.length} full weeks`,
      changedStandard: l.keyChange?.note ?? null,
      workouts: l.points.slice(-WORKOUTS).map((p, n) => ({
        ref: cite(`workout:${lift}-${n + 1}`, 'session', `${name}, ${day(p.localDate)}${p.estimate !== null ? `: ${est(p.estimate)} estimated max` : ''}`, { route: 'session-review', id: p.sessionId }, p.localDate),
        on: day(p.localDate),
        estimatedMax: p.estimate === null ? null : est(p.estimate),
        heaviestSet: p.topLoad ? kg(p.topLoad) : null,
        sets: p.workSets,
        averageRepsLeft: p.avgRir === null ? null : r1(p.avgRir),
        ...(p.missed ? { missedReps: true } : {}),
      })),
    }]
  })

  const weeks = starts.map((start) => {
    const w = metrics(start)
    const sessions = w?.sessions ?? 0
    const sets = Math.round(w?.workSets ?? 0)
    return {
      ref: cite(`week:${isoWeekKey(start)}`, 'week', `Week of ${day(start)}: ${sessions} ${sessions === 1 ? 'workout' : 'workouts'}, ${sets} sets`, start === review?.week.start ? { route: 'weekly-review' } : undefined, start),
      weekOf: day(start),
      workouts: sessions,
      sets,
      setsPerLift: w ? Object.fromEntries(LIFTS.map((l) => [LIFT_NAMES[l], r1(w.liftWork[l].sets)])) : null,
      averageRepsLeft: w && w.avgRir !== null ? r1(w.avgRir) : null,
      setsWithoutRepsLeft: w ? Math.round(w.effortUnknown) : null,
      ...(isLighterWeek(start, plateau?.lighterWeeks ?? []) ? { lighterWeek: true } : {}),
    }
  })

  const balance = muscleBalance({ weeks: d.weeks, asOf })
  const muscles = balance.status !== 'ok' ? [] : Object.values(balance.regions).map((r) => ({
    ref: cite(`muscle:${r.region}`, 'muscle', `${REGION_INFO[r.region].label}: ${r.weeklySets ?? 0} sets a week, usual is ${r.range[0]} to ${r.range[1]}`, { route: 'progress' }),
    muscle: REGION_INFO[r.region].label,
    setsPerWeek: r.weeklySets,
    usual: `${r.range[0]} to ${r.range[1]}`,
  }))

  const findings = choicesOf(env).map(({ ref, item, causes, changes }) => ({
    ref: cite(ref, 'limiter', item.title, { route: 'progress' }),
    finding: item.judged?.asked ?? item.title,
    facts: [item.why, ...item.evidence.map((e) => `${e.label}: ${e.value}`)],
    explanations: causes,
    triedBefore: item.tried.map((t) => `${t.title}. ${t.detail}`),
    changes: changes.map((c) => {
      const { title, detail, test, reviewDays } = describeAction(c.action, unit)
      return { ref: c.ref, what: title, how: detail, test, checkedAfterDays: reviewDays }
    }),
  }))

  const since = dayNumber(asOf) - TRIED_DAYS
  const trials = plateau?.interventions ?? []
  const tried = [
    ...(consent.profile ? trials : withoutWeight(trials)).flatMap((x) => (x.outcome && x.status !== 'abandoned' ? [{ id: x.id, change: x.title, from: x.startedOn, result: TRIAL_VERDICT[x.outcome].label }] : [])),
    ...(planner?.planEdits ?? []).flatMap((x) => (x.reviews.length ? [{ id: x.id, change: x.title, from: x.startedOn, result: EDIT_VERDICT[x.reviews.at(-1)!.verdict].label }] : [])),
  ]
    .filter((x) => dayNumber(x.from) >= since)
    .sort((a, b) => b.from.localeCompare(a.from) || a.id.localeCompare(b.id))
    .slice(0, 8)

  const training = {
    today: day(asOf),
    goals: env.goals.filter((v) => v.goal.kind !== 'tendon' || consent.recovery).slice(0, 6).map((v, n) => ({
      ref: cite(`goal:${n + 1}`, 'goal', `${v.goal.title}: ${goalNumbers(v, unit)}`, { route: 'goal', id: v.goal.id }),
      goal: v.goal.title,
      where: goalNumbers(v, unit),
      outlook: goalOutlook(v, asOf),
    })),
    lifts,
    weeks,
    thisWeekSoFar: { workouts: metrics(monday)?.sessions ?? 0, sets: Math.round(metrics(monday)?.workSets ?? 0) },
    plan: {
      name: planner?.baseTemplate.name ?? null,
      minutesPlanned: planner?.program?.minutesPerSession ?? env.profile?.sessionMinutes ?? null,
      minutesTaken: review?.week.minutes?.average ?? null,
      workoutsDone: review?.attendance ? `${review.attendance.done} of ${review.attendance.planned} planned in the last four full weeks` : null,
      nextLighterWeek: review?.ahead.lighterFrom ? day(review.ahead.lighterFrom) : null,
    },
    newBestsInLastWeek: (review?.week.bests ?? []).slice(0, 6).map((b) => `${exerciseName(b.exerciseId)}: ${bestText(b, (x) => formatMass(x, unit))}`),
    muscles,
    findings,
    changesBeingTried: (review?.running ?? []).map((c, n) => ({
      ref: cite(`change:${n + 1}`, 'program', `${c.title}, since ${day(c.since)}`, { route: 'plan' }, c.since),
      change: c.title,
      since: day(c.since),
      reviewOn: c.reviewOn && day(c.reviewOn),
      readyToCheck: c.due,
    })),
    triedBefore: tried.map((x, n) => ({ ref: cite(`tried:${n + 1}`, 'program', `${x.change}, from ${day(x.from)}: ${x.result.toLowerCase()}`, { route: 'plan' }, x.from), change: x.change, from: day(x.from), result: x.result })),
  }

  const data: CaseFile = { training }
  if (consent.recovery) {
    const checkIns = env.resilience.symptoms.filter((s) => s.deletedAt === null && dayNumber(asOf) - dayNumber(s.localDate) <= CHECK_IN_DAYS).sort((a, b) => b.at - a.at).slice(0, 10)
    data.recovery = {
      painCheckIns: checkIns.map((s, n) => ({
        ref: cite(`symptom:${n + 1}`, 'symptom', `${REGION_LABEL[s.region]} pain ${s.pain} of 10, ${day(s.localDate)}`, { route: 'resilience' }, s.localDate),
        area: REGION_LABEL[s.region],
        side: s.side,
        pain: `${s.pain} of 10`,
        kind: s.quality,
        on: day(s.localDate),
      })),
      lookedBack: `${CHECK_IN_DAYS / 7} weeks`,
    }
  }
  if (consent.profile) {
    const { currentKg, change28Kg } = d.body
    data.profile = {
      experience: env.profile?.experience ?? null,
      bodyWeight: currentKg !== null ? kg(currentKg) : null,
      changeInFourWeeks: change28Kg !== null ? `${change28Kg >= 0 ? '+' : '−'}${kg(Math.abs(change28Kg))}` : null,
    }
  }
  if (consent.nutrition && env.fueling?.summary) {
    const f = env.fueling.summary
    data.nutrition = { weightGoal: f.mode, caloriesPerDay: f.dailyKcal, proteinPerDay: `${f.proteinG} g` }
  }
  if (consent.notes) {
    const workouts = await env.data.recentSessions(12)
    const notes = {
      askedToRemember: env.memories.slice(0, 12).map((m) => m.text),
      afterWorkouts: workouts.flatMap((s) => (s.notes ? [{ on: day(s.localDate), note: s.notes.slice(0, 240) }] : [])).slice(0, 6),
    }
    if (notes.askedToRemember.length || notes.afterWorkouts.length) data.notes = notes
  }
  return { title: 'Your training', data, evidence }
}
