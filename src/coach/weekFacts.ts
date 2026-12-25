/** The weekly review for the coach, as APEX worked it out: for questions about how the week went. */
import { exerciseName } from '../domain/catalog/catalog'
import { bestText, CHECK_RESULT, checkText, rangeText, tendonText, weekRange, workoutsText } from '../domain/review/words'
import { LIFT_NAMES } from '../domain/strength/goalPaths'
import { formatLocalDate, isoWeekKey } from '../domain/time/time'
import { formatEstimate, formatMass } from '../domain/units/mass'
import type { CoachEnv } from './env'
import { citing } from './evidence'
import { describeAction } from './proposals'
import type { ToolResult } from './tools'

const r1 = (x: number) => Math.round(x * 10) / 10

/** The review as on its own screen. */
export function weeklyReviewFacts(env: CoachEnv): ToolResult {
  const review = env.review?.(env.consent) ?? null
  if (!review?.started) return { title: 'Weekly review', data: { ready: false, why: 'No workouts are logged yet.' }, evidence: [] }
  const { evidence, cite } = citing()
  const { week, decision: d, checks, record, attendance, ahead, due } = review
  const est = (kg: number) => formatEstimate(kg, env.unit)
  const kg = (x: number) => formatMass(x, env.unit)
  const item = d.kind === 'change' || d.kind === 'safety' ? d.item : d.kind === 'wait' ? d.held : null
  const tendon = tendonText(week.tendonDays)
  return {
    title: 'Weekly review',
    data: {
      ref: cite(`week:${isoWeekKey(week.start)}`, 'week', `${weekRange(week)}: ${workoutsText(week)}`, { route: 'weekly-review' }, week.start),
      week: weekRange(week),
      workouts: workoutsText(week),
      sets: week.sets,
      setsInUsualWeek: week.usualSets,
      averageRepsLeft: week.repsLeft && r1(week.repsLeft.average),
      tendonWork: `${tendon.value}. ${tendon.sub}.`,
      lighterWeek: week.lighter,
      newBests: week.bests.map((b) => ({
        ref: cite(`set:${b.setId}`, 'set', `${exerciseName(b.exerciseId)}: ${bestText(b, kg)}`, { route: 'session-review', id: b.sessionId }),
        exercise: exerciseName(b.exerciseId),
        what: bestText(b, kg),
      })),
      lastFourWeeksAgainstExpectation: checks.map((c) => ({
        ref: cite(`check:${c.lift}`, 'estimate', `${LIFT_NAMES[c.lift]}: ${CHECK_RESULT[c.result].toLowerCase()}, ${est(c.nowKg)}`, { route: 'weekly-review' }),
        lift: LIFT_NAMES[c.lift],
        result: CHECK_RESULT[c.result],
        detail: checkText(c, est),
      })),
      expectationsHeldSoFar: record && `${record.held} of ${record.checks}`,
      workoutsInFourWeeks: attendance && `${attendance.done} of ${attendance.planned} planned`,
      decision: {
        kind: d.kind,
        title: review.title,
        text: review.text,
        ...(item ? { finding: cite(`limiter:${item.key}`, 'limiter', item.title, { route: 'progress' }), suggestedChange: item.action && describeAction(item.action, env.unit), comesLater: d.kind === 'wait' } : {}),
        ...(due ? { toCheck: { change: due.title, result: due.verdict.label, headline: due.headline, detail: due.detail } } : {}),
      },
      changesBeingTried: review.running.map((c) => ({ change: c.title, since: formatLocalDate(c.since), reviewOn: c.reviewOn && formatLocalDate(c.reviewOn) })),
      next: {
        workout: ahead.nextDay,
        lighterWeekFrom: ahead.lighterFrom && formatLocalDate(ahead.lighterFrom),
        inFourWeeks: ahead.expected.map((e) => ({ lift: LIFT_NAMES[e.lift], expected: est(e.kg), mostLikely: rangeText(e, est) })),
      },
      note: 'The review ends in one decision on purpose. An expectation is a range that about 8 in 10 results land in, not a target.',
    },
    evidence,
  }
}
