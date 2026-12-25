/**
 * Goals in words, the same on every screen and from the coach. Odds are rounded, dates far ahead are
 * months, and an estimate is never called reached. Pure.
 */
import { REGION_INFO } from '../body/muscleBalance'
import type { LiftGroup } from '../strength/goals'
import { typicalShare, type SexCategory } from '../strength/norms'
import { dayNumber, formatLocalDate, formatMonth, type LocalDate } from '../time/time'
import { formatEstimate, formatMass, fromKg, type MassUnit } from '../units/mass'
import { inWords } from '../words'
import type { GoalView, HabitView, StrengthView } from './board'
import type { GoalContent, StrengthGoal } from './types'

export type GoalTone = 'good' | 'info' | 'warn' | 'neutral' | 'accent'

export const LIFT_WORD: Record<LiftGroup, string> = { squat: 'squat', bench: 'bench', deadlift: 'deadlift' }
const LIFT_TITLE: Record<LiftGroup, string> = { squat: 'Squat', bench: 'Bench', deadlift: 'Deadlift' }

const days = (n: number) => (n === 1 ? 'once a week' : `${n} days a week`)

/** The name a goal is stored under. */
export function goalTitle(g: GoalContent): string {
  switch (g.kind) {
    case 'total':
      return `${g.entered.value.toLocaleString('en-US')} ${g.entered.unit} total`
    case 'lift':
      return `${g.entered.value} ${g.entered.unit} ${LIFT_WORD[g.lift]}`
    case 'muscle':
      return `${REGION_INFO[g.region].label}: ${g.setsPerWeek} sets a week`
    case 'tendon':
      return `${LIFT_TITLE[g.lift]} tendons: ${days(g.daysPerWeek)}`
    case 'consistency':
      return `Train ${days(g.daysPerWeek)}`
  }
}

/** Odds in steps of five; nothing is certain, and nothing is ruled out. */
export function oddsText(chance: number): string {
  if (chance < 0.05) return 'under 5%'
  if (chance > 0.95) return 'over 95%'
  return `about ${Math.round(chance * 20) * 5}%`
}

const WEEKS_AHEAD = 10
/** "in about 3 weeks", or the month when it is further away. */
export function whenText(date: LocalDate, asOf: LocalDate): string {
  const weeks = Math.round((dayNumber(date) - dayNumber(asOf)) / 7)
  return weeks <= 0 ? 'now' : weeks === 1 ? 'in about a week' : weeks <= WEEKS_AHEAD ? `in about ${weeks} weeks` : `by ${formatMonth(date)}`
}

const WEEKS_A_MONTH = 365.25 / 12 / 7
/** Less than this is noise. */
const NO_CHANGE_KG = 0.5
/** A weekly rate as what it adds up to in a month: small numbers a week are hard to picture. */
export function rateText(perWeekKg: number, unit: MassUnit): string {
  const month = Math.abs(perWeekKg) * WEEKS_A_MONTH
  if (month < NO_CHANGE_KG) return 'About no change'
  return `${perWeekKg < 0 ? '−' : ''}${formatMass(month, unit, { decimals: fromKg(month, unit) >= 10 ? 0 : 1 })} a month`
}

const lift = (v: StrengthView) => (v.goal.kind === 'lift' ? 'lift' : 'total')

export function stateBadge(v: GoalView): { text: string; tone: GoalTone } {
  switch (v.state) {
    case 'reached':
      return { text: 'Reached', tone: 'good' }
    case 'ready':
      return { text: 'In reach', tone: 'good' }
    case 'on-pace':
      return { text: 'On pace', tone: 'good' }
    case 'close':
      return { text: 'A stretch', tone: 'info' }
    case 'behind':
      return { text: 'Behind pace', tone: 'warn' }
    case 'date-passed':
      return { text: 'Date passed', tone: 'warn' }
    case 'open':
      return { text: 'No date', tone: 'neutral' }
    case 'far':
      return { text: 'Long-term', tone: 'neutral' }
    case 'no-estimate':
      return { text: 'Needs a first set', tone: 'neutral' }
    case 'on-target':
      return { text: 'On target', tone: 'good' }
    case 'new':
      return { text: 'Just started', tone: 'neutral' }
    case 'short':
      return { text: 'Falling short', tone: 'warn' }
    case 'no-room':
      return { text: v.planned ? 'Plan falls short' : 'Not in your plan', tone: 'warn' }
  }
}

const sets = (n: number) => Math.round(n * 2) / 2
const habitUnit = (v: HabitView, n: number) =>
  v.goal.kind === 'muscle' ? (n === 1 ? 'set' : 'sets') : v.goal.kind === 'tendon' ? (n === 1 ? 'day' : 'days') : n === 1 ? 'workout' : 'workouts'

/** As exact as the estimate it is taken from. */
const toGo = (kg: number, unit: MassUnit) => formatMass(kg, unit, { decimals: fromKg(kg, unit) >= 1 ? 0 : 1 })

/** Where it stands, in numbers. */
export function goalNumbers(v: GoalView, unit: MassUnit): string {
  if (v.habit) return `This week ${sets(v.thisWeek)} of ${v.wanted} ${habitUnit(v, v.wanted)}`
  if (v.nowKg === null) return `No estimated max yet for ${inWords(v.missing.map((l) => LIFT_WORD[l]))}`
  if (v.state === 'reached') return `${formatMass(v.status.achievedKg, unit)} confirmed`
  return v.nowKg < v.goal.targetKg ? `Estimated ${formatEstimate(v.nowKg, unit)} · ${toGo(v.goal.targetKg - v.nowKg, unit)} to go` : `Estimated ${formatEstimate(v.nowKg, unit)}`
}

const hitsText = (v: HabitView) => {
  const last = v.weeks.slice(-4)
  const hits = last.filter((w) => w.hit).length
  return last.length === 1 ? (hits ? 'Reached in its first week' : 'Missed in its first week') : `Reached in ${hits} of the last ${last.length} weeks`
}

/** What to expect, in one sentence. */
export function goalOutlook(v: GoalView, asOf: LocalDate): string {
  if (v.habit) {
    if (v.state === 'on-target') return hitsText(v)
    if (v.state === 'new') return dayNumber(v.firstWeek) > dayNumber(asOf) ? `The first full week starts on ${formatLocalDate(v.firstWeek)}` : 'This is its first full week'
    if (v.state === 'short') return `${hitsText(v)}, average ${sets(v.average ?? 0)}`
    return `A normal week of your plan holds ${sets(v.planned ?? 0)} of ${v.wanted}`
  }
  const single = lift(v) === 'lift' ? 'One confirmed single finishes it' : 'Confirmed singles finish it'
  switch (v.state) {
    case 'reached':
      return 'Done. Time for the next one'
    case 'ready':
      return `Your estimate is there. ${single}`
    case 'no-estimate':
      return `Log working sets of ${inWords(v.missing.map((l) => LIFT_WORD[l]))} to see how far it is`
    case 'date-passed':
      return `Its date was ${formatLocalDate(v.goal.targetDate!, { withYear: true })}. Likely ${v.pace?.expectedOn ? whenText(v.pace.expectedOn, asOf) : 'more than three years away'}`
    case 'far':
      return v.stalled.length ? `More than three years away while ${v.goal.lifts.length > 1 ? inWords(v.stalled.map((l) => LIFT_WORD[l])) : 'the lift'} ${v.stalled.length > 1 ? 'are' : 'is'} stalled` : 'More than three years away at this pace. A nearer step helps'
    case 'open':
      return `Likely ${whenText(v.pace!.expectedOn!, asOf)}`
    default:
      return `${cap(oddsText(v.pace!.date!.chance))} likely by ${formatLocalDate(v.pace!.date!.on, { withYear: true })}`
  }
}
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1)

/** Behind its date, or a week that falls short: something to do about it. */
export const needsWork = (v: GoalView): boolean => stateBadge(v).tone === 'warn'

/** A date that has passed or is out of reach, and the one with even odds instead. Null when no date within three years helps. */
export const betterDate = (v: GoalView): LocalDate | null => (!v.habit && (v.state === 'date-passed' || v.state === 'behind') ? (v.pace?.expectedOn ?? null) : null)

/** A goal in one line, for the coach. */
export const goalLine = (v: GoalView, unit: MassUnit, asOf: LocalDate): string => `${v.goal.title}: ${goalOutlook(v, asOf)}. ${goalNumbers(v, unit)}.`

/** What the forecast rests on. */
export function forecastBasis(v: StrengthView): string | null {
  if (!v.outlook || !v.pace) return null
  const usual = 'what lifters at your level usually gain'
  if (!v.trend) return `Based on ${usual}. Your own trend joins in once ${v.goal.lifts.length > 1 ? 'every lift has' : 'the lift has'} four workouts over three weeks.`
  const log = `your own log (${v.trend.sessions} workouts${v.goal.lifts.length > 1 ? ' or more per lift' : ''} over ${Math.round(v.trend.days / 7)} weeks)`
  const blind = v.trend.unrated >= 0.5 ? ' Logging reps left would make it more exact.' : ''
  return `${v.outlook.own >= 0.65 ? `Based mostly on ${log}` : v.outlook.own >= 0.35 ? `Based on ${log} and ${usual}` : `Based mostly on ${usual}, because the trend in your log isn't clear yet`}.${blind}`
}

export interface Fact {
  label: string
  value: string
  /** What the number means or where it comes from. */
  note?: string
}

/** The numbers behind a goal, for its own page and the coach. */
export function goalFacts(v: GoalView, unit: MassUnit, asOf: LocalDate): Fact[] {
  if (v.habit) {
    const n = (x: number) => `${sets(x)} ${habitUnit(v, sets(x))}`
    return [
      { label: 'This week', value: `${sets(v.thisWeek)} of ${v.wanted}` },
      ...(v.average !== null ? [{ label: 'Average since you set it', value: n(v.average), ...(v.weeks.length > 4 ? { note: 'last four full weeks' } : {}) }] : []),
      ...(v.before !== null ? [{ label: 'Average before', value: n(v.before), note: 'four weeks before you set it' }] : []),
      ...(v.planned !== null ? [{ label: 'A normal week of your plan', value: n(v.planned) }] : []),
    ]
  }
  const { pace, status } = v
  const confirmed = status.achievedKg
  const facts: Fact[] = []
  if (v.nowKg !== null)
    facts.push({
      label: v.goal.lifts.length > 1 ? 'Estimated total now' : 'Estimated max now',
      value: formatEstimate(v.nowKg, unit),
      ...(v.rough ? { note: 'rough: from sets you typed in, or from more than eight weeks ago' } : {}),
    })
  facts.push({ label: v.goal.lifts.length > 1 ? 'Confirmed singles, added up' : 'Best confirmed single', value: confirmed === null ? 'None yet' : formatMass(confirmed, unit) })
  if (pace?.date) {
    facts.push({ label: 'Needed until your date', value: rateText(pace.date.neededPerWeekKg, unit) })
    facts.push({ label: 'Expected until then', value: rateText(pace.date.expectedPerWeekKg, unit) })
  } else if (pace) facts.push({ label: 'Expected over the next three months', value: rateText(pace.expectedPerWeekKg, unit) })
  if (pace) facts.push({ label: 'Even odds', value: pace.expectedOn ? whenText(pace.expectedOn, asOf) : 'more than three years away', ...(pace.earlyOn && pace.lateOn ? { note: `likely between ${formatMonth(pace.earlyOn)} and ${formatMonth(pace.lateOn)}` } : {}) })
  if (pace?.next) facts.push({ label: 'Next stop', value: formatEstimate(pace.next.kg, unit), note: `estimated, ${formatLocalDate(pace.next.on)}` })
  if (v.since) facts.push({ label: 'Since you set it', value: Math.abs(v.since.kg) < NO_CHANGE_KG ? 'No change' : `${v.since.kg > 0 ? '+' : '−'}${formatMass(Math.abs(v.since.kg), unit, { decimals: 0 })}`, note: `since ${formatLocalDate(v.since.on)}` })
  return facts
}

/** How a date looks before it is chosen. */
export function dateAdvice(chance: number): { text: string; tone: GoalTone } {
  if (chance >= 0.8) return { text: `Safe: ${oddsText(chance)} likely.`, tone: 'good' }
  if (chance >= 0.5) return { text: `On pace: ${oddsText(chance)} likely.`, tone: 'good' }
  if (chance >= 0.2) return { text: `Ambitious: ${oddsText(chance)} likely.`, tone: 'info' }
  return { text: `Very unlikely (${oddsText(chance)}). Very few lifters gain that fast. A later date or a nearer step keeps it honest.`, tone: 'warn' }
}

/**
 * A lift goal that is large next to a total goal, compared with how the lifts usually share a total.
 * Null when it isn't.
 */
export function shareNote(liftGoal: Pick<StrengthGoal, 'targetKg' | 'lifts' | 'title'>, totalGoal: Pick<StrengthGoal, 'targetKg' | 'title'>, sex: SexCategory | null): string | null {
  const l = liftGoal.lifts[0]
  if (!l || liftGoal.lifts.length !== 1) return null
  const share = liftGoal.targetKg / totalGoal.targetKg
  const { high } = typicalShare(l, sex)
  if (share <= high) return null
  const who = sex === 'male' ? 'male lifters' : sex === 'female' ? 'female lifters' : 'lifters'
  return `A ${liftGoal.title} is ${Math.round(share * 100)}% of a ${totalGoal.title}. In 9 of 10 ${who} the ${LIFT_WORD[l]} is under ${Math.round(high * 100)}%, so this one usually takes longer than the total.`
}
