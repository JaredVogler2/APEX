/** The weekly review in plain words, the same on the screen and in the coach's answers. Pure. */
import type { LiftCheck, LiftExpectation } from '../goals/expectation'
import type { LimiterAnswer } from '../insights/limiters'
import { LIFT_NAMES } from '../strength/goalPaths'
import { formatLocalDate, type LocalDate } from '../time/time'
import { inWords } from '../words'
import type { LiftKey } from '../planner/templates'
import type { WeeklyDecision } from './decide'
import type { NewBest, WeekFacts } from './week'

type Format = (kg: number) => string
const LIFTS: readonly LiftKey[] = ['squat', 'bench', 'deadlift']

/** "Nov 16 to 22", "Nov 30 to Dec 6". */
export function weekRange({ start, end }: { start: LocalDate; end: LocalDate }): string {
  const last = formatLocalDate(end)
  return `${formatLocalDate(start)} to ${start.slice(0, 7) === end.slice(0, 7) ? last.split(' ')[1] : last}`
}

type Standing = Pick<LimiterAnswer, 'state' | 'trying' | 'waitingFor' | 'stuck' | 'unclear' | 'needs'>

/** What to read when there is nothing to suggest. */
export function clearWords({ state, trying, waitingFor, stuck, unclear, needs }: Standing): { title: string; text: string } {
  const names = (xs: readonly LiftKey[]) => inWords(xs.map((l) => LIFT_NAMES[l].toLowerCase()))
  const lifts = names(trying)
  if (state === 'trying' && waitingFor === 'lighter-week')
    return { title: 'Your lighter week comes first', text: `Your ${lifts} stopped improving. A lighter week lets tiredness fade, so APEX judges ${trying.length === 1 ? 'it' : 'them'} again after it.` }
  if (state === 'trying') return { title: `You’re already working on your ${lifts}`, text: 'Give the change time to show before you add another.' }
  if (state === 'learning') return { title: 'Too early to say', text: 'Log your main lifts for about three weeks. Then APEX can tell what limits them.' }
  if (state === 'aside')
    return {
      title: 'Nothing new to suggest',
      text: stuck.length
        ? `Your ${names(stuck.map((x) => x.lift))} still ${stuck.length === 1 ? 'isn’t' : 'aren’t'} going up. You turned down or stopped what APEX suggested. It comes back in a few weeks if nothing changes.`
        : 'There is still something to gain, but you turned down or stopped what APEX suggested. It comes back in a few weeks if it still holds.',
    }
  if (unclear.length)
    return { title: 'Nothing stands out so far', text: `Good and bad days still hide whether your ${names(unclear.map((x) => x.lift))} ${unclear.length === 1 ? 'goes' : 'go'} up. Keep going: every workout makes it clearer.` }
  if (needs.length) return { title: 'Nothing stands out so far', text: `There aren’t enough recent workouts to judge your ${names(needs.map((x) => x.lift))} yet.` }
  return { title: 'Nothing stands out', text: 'Your lifts are moving and your plan covers the rest. Keep going.' }
}

/** What the review comes to, as a heading and one or two sentences. */
export function decisionWords(d: WeeklyDecision, answer: Standing): { title: string; text: string } {
  switch (d.kind) {
    case 'safety':
    case 'change':
      return { title: d.item.title, text: d.item.why }
    case 'review':
      return { title: d.more ? `${d.more + 1} of your changes are ready to check` : 'One of your changes is ready to check', text: 'See what it did before you add anything new.' }
    case 'wait':
      return d.why === 'new'
        ? { title: 'Give your new change a week', text: `You started “${d.changes[0]!.title}” on ${formatLocalDate(d.changes[0]!.since)}. One change at a time shows what helps.` }
        : { title: 'You have enough changes running', text: `With ${d.changes.length} at once, it’s already hard to tell which one helps.${d.until ? ` The next one gets its check on ${formatLocalDate(d.until)}.` : ''}` }
    case 'steady':
    case 'trying':
    case 'learning':
      return clearWords(answer)
  }
}

/** "3 of 3 workouts, 48 minutes on average" */
export function workoutsText(w: Pick<WeekFacts, 'workouts' | 'planned' | 'minutes'>): string {
  const n = w.workouts.length
  const count = w.planned !== null ? `${n} of ${w.planned} workouts` : n === 1 ? '1 workout' : `${n} workouts`
  return w.minutes && n ? `${count}, ${w.minutes.average} minutes${n > 1 ? ' on average' : ''}` : count
}

export function bestText(b: NewBest, format: Format): string {
  if (b.kind === 'reps-at-weight') return `${b.reps} reps at ${format(b.loadKg)}, ${b.reps - b.previous} more than before`
  return `${format(b.loadKg)} ${b.kind === 'single' ? 'for one rep' : `× ${b.reps}`}, ${format(b.loadKg - b.previous)} more than before`
}

/** "All three lifts", or which ones had tendon work and which didn't. */
export function tendonText(days: WeekFacts['tendonDays']): { value: string; sub: string } {
  const [had, none] = [LIFTS.filter((l) => days[l] > 0), LIFTS.filter((l) => !days[l])]
  const names = (lifts: readonly LiftKey[]) => inWords(lifts.map((l) => LIFT_NAMES[l].toLowerCase()))
  return { value: `${had.length} of ${LIFTS.length} lifts`, sub: !none.length ? 'Every lift had some' : had.length ? `None for your ${names(none)}` : 'None this week' }
}

export const CHECK_RESULT: Record<LiftCheck['result'], string> = { above: 'Better than expected', 'as-expected': 'As expected', below: 'Less than expected' }

/** "237 lb now. Expected about 236 lb, most likely 228 to 244 lb." */
export const checkText = (c: LiftCheck, format: Format): string => `${format(c.nowKg)} now. Expected about ${format(c.kg)}, most likely ${rangeText(c, format)}.`

/** "228 to 244 lb": the unit once, at the end. */
export function rangeText(e: Pick<LiftExpectation, 'low' | 'high'>, format: Format): string {
  return `${format(e.low).replace(/\s\S+$/, '')} to ${format(e.high)}`
}

/** Said next to a lift that came in low when many workouts were missed. */
export function missedText(a: { done: number; planned: number } | null): string | null {
  return a && a.planned && a.done / a.planned < 0.75 ? `You did ${a.done} of ${a.planned} planned workouts in these four weeks. The expectation counts on most of them.` : null
}
