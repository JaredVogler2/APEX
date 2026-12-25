/**
 * One ranked answer to "what's holding me back?". Other modules work out the facts; this one only
 * decides what comes first and says it in plain words, with one thing to do about it.
 *
 * The order is fixed, so it can be explained: pain, missed workouts, workouts too short for the
 * lifts, every lift stalling at once, one lift stalling, a lift or muscle behind the others, gaps in
 * muscles and sides, then missing information. Within a step, the lift furthest from its goal comes
 * first. Nothing changes until the athlete accepts it. Pure.
 */
import type { Dashboard, LiftSummary } from '../analytics/dashboard'
import { lastWeeks, muscleBalance, recentWeeks, REGION_INFO, regionOfExercise, type BodyRegionId } from '../body/muscleBalance'
import { REGION_TISSUES, REGION_WORD } from '../body/regions'
import { exerciseName, getExercise, inSentence } from '../catalog/catalog'
import { inEffect } from '../planner/changes'
import { regionWeight, targetsFor } from '../planner/coverage'
import { covers, fixSide, hasExtraSet, liftFix, liftKey, muscleFix, setsAWeek, sideKey, type PlanContext } from '../planner/fixes'
import { capitalized, inWords } from '../words'
import { regionKey, type SuggestedEdit } from '../planner/suggest'
import { recommendedTemplate, templateById, type Level, type LiftKey } from '../planner/templates'
import { tendonWithoutRoom } from '../planner/tendon'
import { liftSets } from '../planner/week'
import { LIFT_REGIONS, type Hypothesis, type HypothesisId } from '../plateau/diagnose'
import { inTenths, oddsText, PLATEAU_DEFAULTS, type DateRange, type PlateauStatus } from '../plateau/engine'
import { noneGainedOdds } from '../plateau/odds'
import { fitReport, needsTimeText, needyLifts, optionDetail } from '../plateau/onPlan'
import type { InterventionKind } from '../plateau/interventions'
import type { PlateauReport } from '../plateau/report'
import type { TrialOutcome } from '../plateau/trialReview'
import { checkExercise, type SafetyConstraints } from '../resilience/safety'
import { LIFT_NAMES } from '../strength/goalPaths'
import { comparedName, comparisonText, COMPETITION_LIFT, weakLifts, type LiftComparison } from '../strength/ratios'
import type { SideGap } from '../strength/sideBalance'
import type { WeaknessInvestigation } from '../strength/weaknessInvestigation'
import { addDays, dayNumber, formatLocalDate, weekStart, type LocalDate } from '../time/time'
import { enoughMinutes, fewestMinutes, liftRoom, minutesOn, planForDays } from './room'

export type LimiterKind = 'stop' | 'pain' | 'consistency' | 'time' | 'all-lifts' | 'lift' | 'weak-lift' | 'weak-link' | 'muscle' | 'room' | 'side' | 'effort'
/** Where the details are. */
export type LimiterPlace = 'resilience' | 'plan' | 'plateau' | 'balance' | 'muscles' | 'weak-links'

interface Described {
  title: string
  detail: string
  /** How to tell whether it worked. */
  test: string | null
  reviewDays: number | null
}

export type LimiterAction =
  /** A change to the weekly plan. */
  | { type: 'edit'; edit: SuggestedEdit }
  /** A change that one lift is judged by, or effort logging for every lift. */
  | ({ type: 'trial'; lift: LiftKey | 'all'; kind: InterventionKind; exerciseId: string | null; dayKey?: string; hypothesis: HypothesisId | null; status: PlateauStatus | null } & Described)
  | ({ type: 'lighter-week' } & Described)
  /** Another plan, or longer workouts. */
  | ({ type: 'plan'; templateId: string; minutes: number } & Described)
  | ({ type: 'open'; to: LimiterPlace } & Described)

export interface Limiter {
  /** The same while the situation is the same, so a "not now" holds. */
  key: string
  kind: LimiterKind
  title: string
  why: string
  /** How sure it is that this holds the athlete back. */
  confidence: 'clear' | 'likely' | 'possible'
  /**
   * For what the log can only make more or less likely: the finding as an open question, and the odds
   * of it in words. A second opinion gets the question without the odds.
   */
  judged: { asked: string; odds: string } | null
  /** Why it comes before the rest. */
  first: string
  evidence: { label: string; value: string }[]
  cause: { title: string; facts: string[] } | null
  others: { title: string; detail: string }[]
  /** What was already tried for it, and what came of it. */
  tried: { title: string; detail: string }[]
  lifts: LiftKey[]
  sessionIds: string[]
  action: LimiterAction | null
  /** Other safe changes for the same thing. */
  alternatives: LimiterAction[]
  details: LimiterPlace | null
}

export interface LimiterAnswer {
  /**
   * stop, limited: pain decides. holding: something keeps the lifts from going up. improve: nothing
   * does, and this is the best place for extra work. trying: a change for the stalled lifts runs
   * already. aside: nothing new, because the athlete turned down or stopped what would help. learning:
   * too little logged to judge a lift.
   */
  state: 'stop' | 'limited' | 'holding' | 'improve' | 'trying' | 'on-track' | 'aside' | 'learning'
  /** Best first. */
  items: Limiter[]
  /** Stalled lifts that a running change or a lighter week is for. */
  trying: LiftKey[]
  /** What those lifts wait for. Null when none do. */
  waitingFor: 'change' | 'lighter-week' | null
  /** Stalled lifts nothing is done about, because the athlete put the answers aside. */
  stuck: { lift: LiftKey; text: string }[]
  /** Findings that still hold and that the athlete turned down or put aside, by key. */
  aside: string[]
  /** Lifts that are going up. */
  good: { lift: LiftKey; text: string }[]
  /** Lifts whose workouts fit progress and none about as well, with the odds. */
  unclear: { lift: LiftKey; text: string }[]
  /** What it takes to judge the other lifts. */
  needs: { lift: LiftKey; text: string }[]
}

export interface LimiterInput {
  asOf: LocalDate
  dash: Dashboard
  reports: readonly PlateauReport[]
  safety: SafetyConstraints
  symptoms: readonly { id: string; pain: number; localDate: LocalDate }[]
  comparisons: readonly LiftComparison[]
  sides: readonly SideGap[]
  investigation: Pick<WeaknessInvestigation, 'candidates'>
  plan: {
    level: Level | 'unknown'
    templateId: string
    /** Workouts a week the athlete means to do; null when they never said. */
    daysPerWeek: number | null
    /** Start of the current plan; null without one. */
    startedOn: LocalDate | null
    /** The plan's own lighter week is on. */
    lighterNow: boolean
  }
  /** A normal week of the plan, worked out on first use. */
  context: () => PlanContext
  /** Running plan changes, by the thing they should move. */
  running: ReadonlySet<string>
  interventions: readonly { liftKey: LiftKey | 'all'; kind: string; title: string; status: string; outcome: TrialOutcome | null; startedOn: LocalDate; reviewOn: LocalDate | null }[]
  /** Lighter weeks so far, the plan's own and those asked for. */
  lighterWeeks: readonly DateRange[]
  /** What the athlete wants their body weight to do, and what it does. */
  weight: { goal: 'lose' | 'maintain' | 'gain' | null; pctPerWeek: number | null }
  /** Leave pain and limits out, for an answer that may be shared without them. */
  withoutPain?: boolean
  /** The muscle group of the athlete's current focus. */
  focusRegion: BodyRegionId | null
  /** Suggestions left alone for now: turned down, stopped or still running. */
  declined: ReadonlySet<string>
  /** Of these, the ones the athlete turned down. */
  turnedDown: ReadonlySet<string>
  /** Answers the athlete put aside. */
  hidden: ReadonlySet<string>
  formatMax: (kg: number) => string
  formatToGo: (kg: number) => string
  /** A weekly gain, as "1.9 lb a week"; null when it would read as none. */
  formatGain: (kgPerWeek: number) => string | null
}

const LIFTS: readonly LiftKey[] = ['bench', 'squat', 'deadlift']
const STEP = { pain: 0, missed: 1, time: 2, together: 3, stalled: 4, behind: 5, gaps: 6, outside: 7, unseen: 8 } as const
type Step = (typeof STEP)[keyof typeof STEP]

/** The order, as the athlete reads it. */
export const HOW_IT_RANKS: readonly { title: string; why: string }[] = [
  { title: 'Pain', why: 'It always comes first.' },
  { title: 'Missed workouts', why: 'Training regularly matters more than any single change.' },
  { title: 'Workouts too short for your lifts', why: 'A lift needs enough sets before anything else can help it.' },
  { title: 'Lifts stalling together', why: 'They rarely all stop because of one muscle, so shared causes come first.' },
  { title: 'One lift stalling', why: 'A lift that stopped needs a change more than one that is still going up.' },
  { title: 'A lift or muscle behind the others', why: 'It has the most room to grow.' },
  { title: 'Gaps in muscles and sides', why: 'Filling them helps, and costs little.' },
  { title: 'Missing information', why: 'It makes the next answer better.' },
]

/** Weeks of attendance to look at, and how much of the plan is enough. */
const WEEKS = 4
const REGULAR = 0.75
const AWAY_DAYS = 14
/** A lift with less than this share of its planned sets is short of time; this much is fine again. */
const CUT_SHORT = 0.7
const NEARLY_ALL = 0.8
/** A muscle with less than this share of its weekly target is clearly short; the second is close enough. */
const SHORT = 0.6
const CLOSE = 0.75
/** Only the biggest gaps are tried on the plan. */
const MOST_MUSCLES = 4
/** An option turned down this recently isn't offered again for the lift. */
const TURNED_DOWN_DAYS = 28
/** Hard training for this long without a lighter week is a reason for one. With signs of tiredness, sooner. */
const LONG_WITHOUT_REST_DAYS = 42
const AFTER_LIGHTER_DAYS = 14
/** Two weeks for sleep and food aren't asked for again within this time. */
const TRIED_DAYS = 60
/** How long a finished change is worth telling about. */
const TRIED_LATELY_DAYS = 180
/** Odds that no lift gained from which they stopped together, from which that is likely, and clear. */
const TOGETHER = { possible: 0.5, likely: 0.6, clear: 0.8 } as const
/** Body weight falling faster than this costs strength. */
const LOSING_PCT = 0.4
const EFFORT_SHARE = 0.4
const EFFORT_SETS = 20

interface Candidate {
  key: string
  step: Step
  /** Within the step, the highest first. */
  weight: number
  /** It still holds, but the athlete turned it down or stopped the change for it lately. */
  aside?: boolean
  /** Works out the full answer; null when there turns out to be nothing to say. */
  make: () => Limiter | null
}

const lower = (lift: LiftKey) => inSentence(LIFT_NAMES[lift])
const names = (lifts: readonly LiftKey[]) => inWords(lifts.map(lower))
const r1 = (x: number) => Math.round(x * 10) / 10
const percent = (x: number) => `${Math.round(x * 100)}%`
const worth = (l: LiftSummary) => l.now?.kg ?? null

/** What the finders share: which lifts matter, how far each is from its goal, and what already runs. */
function facts(i: LimiterInput) {
  const pending = new Set(i.dash.goals.filter((g) => !g.achieved && g.kind !== 'bodyweight').flatMap((g) => g.lines.map((l) => l.lift)))
  const gap = Object.fromEntries(i.dash.lifts.map((l) => [l.lift, worth(l) && l.targetKg ? Math.min(1, Math.max(0, 1 - worth(l)! / l.targetKg)) : 0])) as Partial<Record<LiftKey, number>>
  const on = i.interventions.filter((x) => x.status === 'active' && x.outcome === null && (x.kind !== 'deload' || inEffect({ ...x }, i.asOf)))
  const held = new Set(LIFTS.filter((l) => checkExercise(getExercise(COMPETITION_LIFT[l])!, i.safety).mode !== 'ok'))
  return {
    matters: (lift: LiftKey) => !pending.size || pending.has(lift),
    /** 0 at the goal, 0.25 with a quarter still to go. */
    toGo: (lift: LiftKey) => gap[lift] ?? 0,
    /** Lifts whose weights are on hold or out of the plan because of pain or a limit the athlete set. */
    held,
    /** A change for this lift is running. One at a time, or nobody can tell what helped. */
    trying: (lift: LiftKey) => on.some((x) => x.liftKey === lift || (x.liftKey === 'all' && x.kind === 'recovery-focus')),
    lighterWeek: i.plan.lighterNow || on.some((x) => x.kind === 'deload'),
    stalled: i.reports.filter((r) => (r.analysis.status === 'plateau' || r.analysis.status === 'regression') && !held.has(r.lift)),
    improving: new Set(i.reports.flatMap((r) => (r.analysis.status === 'progressing' ? [r.lift] : []))),
    unjudged: new Set(i.reports.flatMap((r) => (r.analysis.status === 'insufficient' ? [r.lift] : []))),
  }
}
type Facts = ReturnType<typeof facts>

/** How far a lift is from its goal, as one line of evidence. `kg` is the estimate the card already shows. */
function goalLine(i: LimiterInput, lift: LiftKey, kg?: number): Limiter['evidence'] {
  const l = i.dash.lifts.find((x) => x.lift === lift)
  const best = kg ?? (l && worth(l))
  if (!best || !l?.targetKg || best >= l.targetKg) return []
  return [{ label: l.targetBasis === 'goal' ? 'Goal' : 'For your total goal', value: `${i.formatMax(l.targetKg)}, about ${i.formatToGo(l.targetKg - best)} to go` }]
}

const base = { judged: null, cause: null, others: [], tried: [], lifts: [], sessionIds: [], alternatives: [], details: null, evidence: [] } satisfies Partial<Limiter>
const open = (to: LimiterPlace, title: string, detail: string): LimiterAction => ({ type: 'open', to, title, detail, test: null, reviewDays: null })

function pain(i: LimiterInput, f: Facts): Candidate[] {
  const latest = (ids: readonly string[]) => i.symptoms.filter((s) => ids.includes(s.id)).sort((a, b) => b.localDate.localeCompare(a.localDate))[0]
  const byArea = i.safety.regions.flatMap((r): Candidate[] => {
    const serious = r.level === 'stop' || r.level === 'urgent'
    if (!serious && r.level !== 'caution') return []
    const tissues = new Set(REGION_TISSUES[r.region])
    const lifts = LIFTS.filter((l) => f.held.has(l) && getExercise(COMPETITION_LIFT[l])!.tissues.some((t) => tissues.has(t.id)))
    // Something that hurts but touches no big lift is for the Resilience page.
    if (!serious && !lifts.length) return []
    const area = REGION_WORD[r.region]
    const seen = latest(r.symptomIds)
    const shared = {
      ...base,
      key: `pain:${r.region}:${r.since}`,
      confidence: 'clear' as const,
      first: HOW_IT_RANKS[0]!.why,
      lifts: [...lifts],
      evidence: [...(seen ? [{ label: 'Latest check-in', value: `${seen.pain} out of 10 on ${formatLocalDate(seen.localDate)}` }] : []), ...(lifts.length ? [{ label: 'On hold', value: capitalized(names(lifts)) }] : [])],
      details: 'resilience' as const,
    }
    const make = (): Limiter =>
      r.level === 'urgent'
        ? { ...shared, kind: 'stop', title: 'Stop and get urgent care', why: i.safety.messages.find((m) => m.level === 'urgent' && m.region === r.region)?.body ?? 'You reported signs that need prompt medical attention. Stop training.', action: null }
        : r.level === 'stop'
          ? { ...shared, kind: 'stop', title: `Your ${area} needs attention first`, why: 'Exercises that load it are paused until a calm check-in. Have sharp or sudden pain, weakness or numbness looked at by a clinician.', action: open('resilience', 'Check in again', 'When it has settled, a new check-in lets your plan load it again. Until then you can train what doesn’t load it.') }
          : { ...shared, kind: 'pain', title: `${capitalized(area)} pain is holding back your ${names(lifts)}`, why: 'Your weights stay where they are until a check-in shows the pain is gone, or until 7 days pass without it.', action: open('resilience', 'Check in again', 'A quick check-in tells your plan whether it can add weight.') }
    return [{ key: shared.key, step: STEP.pain, weight: r.level === 'urgent' ? 3 : serious ? 2 : 1 + lifts.length / 10, make }]
  })
  const explained = new Set(byArea.flatMap((c) => c.make()?.lifts ?? []))
  const limited = [...f.held].filter((l) => !explained.has(l) && f.matters(l))
  if (!limited.length || i.safety.trainingBlocked) return byArea
  return [
    ...byArea,
    {
      key: 'limit',
      step: STEP.pain,
      weight: 0,
      make: () => ({ ...base, key: 'limit', kind: 'pain', title: `A limit in Resilience is holding back your ${names(limited)}`, why: 'Your plan follows it until you change or end it.', confidence: 'clear', first: HOW_IT_RANKS[0]!.why, lifts: limited, action: open('resilience', 'Look at your limits', 'Keep a clinician’s limit until they change it.'), details: 'resilience' }),
    },
  ]
}

function missedWorkouts(i: LimiterInput, f: Facts): Candidate[] {
  const last = i.dash.lastSession?.localDate
  if (!last) return []
  const shared = { ...base, kind: 'consistency' as const, confidence: 'clear' as const, first: HOW_IT_RANKS[1]!.why, lifts: LIFTS.filter(f.matters), details: 'plan' as const }
  const away = dayNumber(i.asOf) - dayNumber(last)
  if (away >= AWAY_DAYS)
    return [
      {
        key: `away:${last}`,
        step: STEP.missed,
        weight: 1,
        make: () => ({
          ...shared,
          key: `away:${last}`,
          title: `No workout in the last ${away} days`,
          why: 'Strength mostly holds for about three weeks without training and drops faster after that.',
          evidence: [{ label: 'Last workout', value: formatLocalDate(last) }],
          action: open('plan', 'See your next workout', 'It is ready, and starts lighter if you have been away for three weeks or more.'),
        }),
      },
    ]
  const target = i.plan.daysPerWeek
  // Only full weeks count: not the one the plan or the log started in.
  const from = i.plan.startedOn ?? (i.dash.weeks[0] ? addDays(i.dash.weeks[0].start, 7) : i.asOf)
  const weeks = Array.from({ length: WEEKS }, (_, k) => addDays(weekStart(i.asOf), -7 * (WEEKS - k))).filter((w) => w >= from)
  if (!target || weeks.length < 2) return []
  const done = weeks.map((start) => ({ start, n: i.dash.weeks.find((w) => w.start === start)?.sessions ?? 0 }))
  const count = done.reduce((t, w) => t + Math.min(target, w.n), 0)
  const planned = target * weeks.length
  if (count / planned >= REGULAR) return []
  const key = 'consistency'
  return [
    {
      key,
      step: STEP.missed,
      weight: 1 - count / planned,
      make: () => {
        const c = i.context()
        // Neither fewer days nor fewer minutes may leave a lift without its sets.
        const liftsFit = (m: PlanContext) => !cutShort(f, m).length
        const fewer = planForDays(i.plan.level, target, count / weeks.length)
        const minutes = fewer && minutesOn(c, fewer, liftsFit)
        const shorter = fewer ? null : fewestMinutes(c, liftsFit)
        return {
          ...shared,
          key,
          title: 'You miss many of your planned workouts',
          why: `You did ${count} of ${planned} in the last ${weeks.length} weeks, so each lift is trained less often than your plan counts on.`,
          evidence: done.map((w) => ({ label: `Week of ${formatLocalDate(w.start)}`, value: `${w.n} of ${target}` })),
          others: [{ title: 'A busy stretch', detail: 'If this was a holiday, travel or illness, keep your plan. It carries on where you left off.' }],
          action:
            fewer && minutes
              ? {
                  type: 'plan',
                  templateId: fewer.id,
                  minutes,
                  title: `Switch to a plan for ${fewer.daysPerWeek} days`,
                  detail: `${fewer.days.map((d) => d.label).join(', ')}. Every lift then gets its turn each week, even in a week with ${fewer.daysPerWeek} workouts.${minutes > c.usualMin ? ` Each one takes ${minutes} minutes instead of ${Math.round(c.usualMin)}, so that every lift fits.` : ''}`,
                  test: `Worked if you do ${fewer.daysPerWeek} workouts in most of the next four weeks.`,
                  reviewDays: 28,
                }
              : shorter
                ? { type: 'plan', templateId: i.plan.templateId, minutes: shorter, title: `Plan ${shorter}-minute workouts`, detail: 'A shorter workout you do beats a longer one you skip, and your lifts still fit. You can pick more minutes on any day.', test: `Worked if you do ${target === 1 ? 'your workout' : target === 2 ? 'both workouts' : `your ${target} workouts`} in most of the next four weeks.`, reviewDays: 28 }
                : open('plan', 'Do a short one', 'On a busy day, even 20 minutes counts. Pick the minutes you have before you start, and your plan makes the most of them.'),
        }
      },
    },
  ]
}

/** What a normal week has no room for: muscles, and tendon work for these lifts. */
interface Crowded {
  muscles: readonly { region: BodyRegionId; sets: number; target: number }[]
  tendons: readonly LiftKey[]
}
const NOTHING: Crowded = { muscles: [], tendons: [] }
const isCrowded = (x: Crowded) => x.muscles.length + x.tendons.length > 0
const crowdedLines = (x: Crowded): Limiter['evidence'] => [
  ...x.muscles.map((m) => ({ label: REGION_INFO[m.region].label, value: `${r1(m.sets)} of ${m.target} sets a week` })),
  ...(x.tendons.length ? [{ label: 'Tendon work', value: `none for your ${names(x.tendons)}` }] : []),
]
/** "your calves and lats, or for tendon work for your squat" */
const crowdedWords = (x: Crowded) =>
  [
    ...(x.muscles.length ? [`your ${inWords(x.muscles.map((m) => REGION_INFO[m.region].label.toLowerCase()))}`] : []),
    ...(x.tendons.length ? [`tendon work for your ${names(x.tendons)}`] : []),
  ].join(', or for ')
/** Whether another version of the plan has room for all of it. */
const hasRoomFor = (x: Crowded) => (c: PlanContext) =>
  x.muscles.every((m) => c.week.sets(m.region) >= m.target * CLOSE) && !tendonWithoutRoom(c.input.tendon, c.week.days).some((l) => x.tendons.includes(l))

/** The lifts that count, and how many of their sets a normal week has room for. */
const roomForLifts = (f: Facts, c: PlanContext) => liftRoom(c).filter((x) => f.matters(x.lift) && !f.held.has(x.lift))
const cutShort = (f: Facts, c: PlanContext) => roomForLifts(f, c).filter((x) => x.sets / x.full < CUT_SHORT)

/** Lifts a normal week has too little time for; `crowded` adds what it has no room for at all. */
function shortOfTime(i: LimiterInput, f: Facts): { slows: boolean; item: (crowded: Crowded) => Candidate } | null {
  if (i.safety.trainingBlocked) return null
  const c = i.context()
  const room = roomForLifts(f, c)
  const cut = room.filter((x) => x.sets / x.full < CUT_SHORT)
  if (!cut.length) return null
  const none = cut.filter((x) => !x.sets).map((x) => x.lift)
  // A lift that goes up on fewer sets has enough for now, and a new one gets time to show it.
  const slows = none.length > 0 || cut.some((x) => !f.improving.has(x.lift) && !f.unjudged.has(x.lift))
  const normal = `a normal week of ${Math.round(c.usualMin)}-minute workouts`
  const [these, many] = [names(cut.map((x) => x.lift)), cut.length > 1]
  const leavesOut = cut.every((x) => f.improving.has(x.lift))
    ? `Your ${these} still ${many ? 'go' : 'goes'} up, but ${normal} leaves out some of ${many ? 'their' : 'its'} sets`
    : `${capitalized(normal)} leaves out some of the sets for your ${these}`
  const liftsFit = (m: PlanContext) => cut.every((x) => liftSets(m.week, x.lift) / x.full >= NEARLY_ALL)
  const item = (crowded: Crowded): Candidate => ({
    key: 'time',
    step: slows ? STEP.time : STEP.gaps,
    // Among the gaps it comes first: one answer that makes room for several others.
    weight: slows ? Math.max(...cut.map((x) => 1 - x.sets / x.full)) : 10,
    make: () => {
      const covers = hasRoomFor(crowded)
      const all = isCrowded(crowded) ? enoughMinutes(c, (m) => liftsFit(m) && covers(m)) : null
      const minutes = all ?? enoughMinutes(c, liftsFit)
      return {
        ...base,
        key: 'time',
        kind: 'time',
        title: slows ? `Your workouts are too short for your ${none.length ? names(none) : these}` : 'Longer workouts would fit more of your plan',
        why: none.length
          ? `There is no room for ${none.length > 1 ? 'them' : 'it'} in ${normal}.`
          : slows
            ? `In ${normal}, some of your main lifts’ sets don’t fit.`
            : `${leavesOut}${isCrowded(crowded) ? ` and has no room for ${crowdedWords(crowded)}` : ''}.`,
        confidence: slows ? 'likely' : 'possible',
        first: HOW_IT_RANKS[slows ? 2 : 6]!.why,
        evidence: [...room.map((x) => ({ label: LIFT_NAMES[x.lift], value: `${x.sets} of ${x.full} sets a week` })), ...crowdedLines(crowded)],
        lifts: cut.map((x) => x.lift),
        action: minutes
          ? { type: 'plan', templateId: i.plan.templateId, minutes, title: `Plan ${minutes}-minute workouts`, detail: `That is ${minutes - Math.round(c.usualMin)} minutes more, and nearly all of your lifts’ sets fit${all ? ', with room for the rest' : ''}. You can still pick fewer minutes on a busy day.`, test: slows ? 'Worked if your lifts go up again within six weeks.' : null, reviewDays: slows ? 42 : null }
          : open('plan', 'Add a training day', 'Another day spreads the same work over shorter workouts. Choose it under Change plan.'),
        details: 'plan',
      }
    },
  })
  return { slows, item }
}

/** Causes in plain words. */
export const CAUSE: Record<HypothesisId, string> = {
  'inadequate-stimulus': 'Too little work for this lift',
  'excessive-fatigue': 'Tiredness that has built up',
  'inconsistent-execution': 'Sets that are hard to compare',
  'insufficient-specificity': 'Too few heavy sets',
  recovery: 'Sleep, food or stress',
  equipment: 'A change of equipment or setup',
  technique: 'Technique',
  'tissue-limitation': 'A muscle that can’t keep up',
  'same-work': 'The same work for a long time',
}
const plausible = (r: PlateauReport): Hypothesis[] => r.hypotheses.filter((h) => (h.level === 'likely' || h.level === 'possible') && h.for.length)

const RESULT: Record<TrialOutcome, string> = { improved: 'a new best', 'no-change': 'no new best', worse: 'the lift went down', inconclusive: 'too few workouts to tell' }
/** Finished changes for these lifts, the newest first. */
const triedFor = (i: LimiterInput, lifts: readonly (LiftKey | 'all')[]): Limiter['tried'] =>
  i.interventions
    .filter((x) => lifts.includes(x.liftKey) && x.status === 'completed' && x.outcome !== null && x.kind !== 'deload' && dayNumber(i.asOf) - dayNumber(x.startedOn) <= TRIED_LATELY_DAYS)
    .sort((a, b) => b.startedOn.localeCompare(a.startedOn))
    .slice(0, 3)
    .map((x) => ({ title: x.title, detail: `From ${formatLocalDate(x.startedOn)}: ${RESULT[x.outcome!]}.` }))

/** How much a lift lost, in percent; null when the last four weeks don't show it yet. */
const drop = (m: PlateauReport['analysis']['metrics']) => ((m.changePct ?? 0) <= -1 ? Math.abs(m.changePct!) : null)
function howItStands(r: PlateauReport): string {
  const { status, metrics: m } = r.analysis
  if (status === 'regression') return drop(m) ? `Down ${drop(m)}% on the weeks before` : 'Going down lately'
  return status === 'plateau' ? `No clear gain for about ${m.flatWeeks} weeks` : 'Not clear on its own'
}

function stalls(i: LimiterInput, f: Facts): Candidate[] {
  // A lighter week is the answer to a stall; the lifts are judged again after it.
  if (f.lighterWeek) return []
  const free = f.stalled.filter((r) => !f.trying(r.lift))
  const shortOfWork = free.filter((r) => plausible(r)[0]?.id === 'inadequate-stimulus')
  // One lift alone can be hard to read. Together they say more, also those that aren't clear on their own.
  const judged = i.reports.filter((r) => r.analysis.metrics.odds && r.analysis.status !== 'deload' && !f.held.has(r.lift))
  const open = judged.filter((r) => !f.trying(r.lift))
  const odds = noneGainedOdds(judged.map((r) => r.analysis.metrics.odds!))
  const shared = open.length >= 2 && odds >= TOGETHER.possible && !f.improving.size && shortOfWork.length * 2 < free.length ? together(i, open, odds) : null
  if (shared && !i.hidden.has(shared.key)) return [shared]
  // Put aside, each lift gets its own answer instead.
  return [...(shared ? [shared] : []), ...free.map((r) => stalledLift(i, f, r))]
}

/** Days since the last lighter week ended; null when there was none. */
function sinceLighterWeek(i: LimiterInput): number | null {
  const ends = i.lighterWeeks.filter((w) => w.from <= i.asOf).map((w) => Math.max(0, dayNumber(i.asOf) - dayNumber(w.to)))
  return ends.length ? Math.min(...ends) : null
}

/** What a trial for all lifts is called. Its other name says that the athlete is losing weight. */
const SLEEP_AND_FOOD = { title: 'Two weeks for sleep and food', test: 'Worked if a lift beats its recent best after the two weeks.' }

/** The same trials, by names that give nothing away about body weight. */
export const withoutWeight = <T extends { kind: string; liftKey: string | null; title: string; test: string | null }>(trials: readonly T[]): T[] =>
  trials.map((x) => (x.kind === 'recovery-focus' && x.liftKey === 'all' ? { ...x, ...SLEEP_AND_FOOD } : x))

/**
 * Lifts that stop at the same time: shared causes one by one, the cheapest to rule out first. Null
 * once they have been tried, so that each lift gets its own change.
 */
function together(i: LimiterInput, reports: readonly PlateauReport[], odds: number): Candidate | null {
  const key = 'all-lifts'
  const lifts = reports.map((r) => r.lift)
  const tired = reports.some((r) => plausible(r).some((h) => h.id === 'excessive-fatigue' && h.for.some((e) => !e.others)))
  const rested = sinceLighterWeek(i)
  const { goal, pctPerWeek } = i.weight
  const losing = pctPerWeek !== null && pctPerWeek <= -LOSING_PCT
  const onPurpose = losing && goal === 'lose'
  const needsRest = rested === null || rested > LONG_WITHOUT_REST_DAYS || (tired && rested > AFTER_LIGHTER_DAYS)
  const tried = i.interventions.find((x) => x.kind === 'recovery-focus' && dayNumber(i.asOf) - dayNumber(x.startedOn) < TRIED_DAYS)
  const novice = templateById(i.plan.templateId)?.level === 'novice'
  if (!losing && !needsRest && tried && !novice) return null

  const action = (): LimiterAction | null => {
    if (onPurpose) return null
    if (losing && !tried)
      return { type: 'trial', lift: 'all', kind: 'recovery-focus', exerciseId: null, hypothesis: 'recovery', status: 'plateau', title: 'Eat enough to hold your weight for two weeks', detail: 'Keep training with the weights you have, and stop losing weight for now. Strength needs food.', test: 'Worked if your weight is steady and a lift beats its recent best.', reviewDays: 14 }
    if (needsRest)
      return { type: 'lighter-week', title: 'Take a lighter week now', detail: 'Fewer sets and lighter weights for 7 days, starting today. Your plan does it for you.', test: 'Worked if your next two normal weeks match or beat your best.', reviewDays: 7 }
    if (!tried)
      return { type: 'trial', lift: 'all', kind: 'recovery-focus', exerciseId: null, hypothesis: 'recovery', status: 'plateau', ...SLEEP_AND_FOOD, detail: `${rested !== null && rested <= LONG_WITHOUT_REST_DAYS ? 'You had a lighter week recently, so rest from training isn’t what is missing. ' : ''}Keep training with the weights you have, and give sleep and food the attention.`, reviewDays: 14 }
    const next = recommendedTemplate('intermediate', i.plan.daysPerWeek ?? templateById(i.plan.templateId)?.daysPerWeek ?? null).template
    return { type: 'plan', templateId: next.id, minutes: i.context().usualMin, title: `Move up to ${next.name}`, detail: 'You have got what you can from adding weight every workout. This plan mixes heavier and lighter days, so each lift gets a new reason to grow.', test: 'Worked if two of your lifts have a new best within six weeks.', reviewDays: 42 }
  }
  const unsure = odds < TOGETHER.likely
  const asked = `Your ${names(lifts)} may have stalled together`
  return {
    key,
    step: unsure ? STEP.behind : STEP.together,
    weight: 1,
    make: () => {
      const signs = [...new Set(reports.flatMap((r) => plausible(r).filter((h) => h.id === 'recovery' || h.id === 'excessive-fatigue').flatMap((h) => h.for.filter((e) => !e.others).map((e) => e.text))))]
      return {
        ...base,
        key,
        kind: 'all-lifts',
        title: onPurpose ? `Your ${names(lifts)} hold steady while you lose weight` : unsure ? asked : `Your ${names(lifts)} stalled together`,
        why: onPurpose
          ? 'That is normal while you eat less than you use, and holding your strength is a good result. It usually goes up again once your weight is steady.'
          : 'When lifts stop at the same time, the reason is usually something they share: sleep, food, stress or tiredness that has built up.',
        confidence: odds >= TOGETHER.clear ? 'clear' : unsure ? 'possible' : 'likely',
        judged: { asked, odds: `${inTenths(odds)} that none of them gained over the last four weeks` },
        first: HOW_IT_RANKS[3]!.why,
        evidence: [
          ...reports.map((r) => ({ label: LIFT_NAMES[r.lift], value: howItStands(r) })),
          { label: 'Last lighter week', value: rested === null ? 'none on record' : rested === 0 ? 'this week' : `${rested} ${rested === 1 ? 'day' : 'days'} ago` },
        ],
        cause: signs.length && !onPurpose ? { title: 'Your log points to it too', facts: signs.slice(0, 3) } : null,
        others: onPurpose
          ? []
          : [
              { title: 'Too little work', detail: 'If you sleep and eat well and your sets feel easy, the lifts may need more sets instead.' },
              { title: 'A change you made at the same time', detail: 'New shoes, another gym or a different way of logging can move all numbers at once.' },
            ],
        tried: triedFor(i, ['all', ...lifts]),
        lifts,
        sessionIds: [...new Set(reports.flatMap((r) => r.analysis.evidence.sessionIds))],
        action: action(),
        details: 'plateau',
      }
    },
  }
}

function stalledLift(i: LimiterInput, f: Facts, r: PlateauReport): Candidate {
  const { lift, analysis: a } = r
  const key = `stall:${lift}`
  const unsure = a.confidence === 'low'
  const down = a.status === 'regression'
  const asked = `Your ${lower(lift)} may ${down ? 'be going down' : 'have stopped improving'}`
  const odds = oddsText(a)
  return {
    key,
    step: !f.matters(lift) ? STEP.outside : unsure ? STEP.behind : STEP.stalled,
    weight: (down ? 1 : 0) + f.toGo(lift),
    make: () => {
      const { options, needsTime } = fitReport(r, i.context(), needyLifts(i.reports))
      const [cause, ...rest] = plausible(r)
      const turnedDown = new Set(i.interventions.filter((x) => x.liftKey === lift && x.status === 'rejected' && dayNumber(i.asOf) - dayNumber(x.startedOn) < TURNED_DOWN_DAYS).map((x) => x.kind))
      const [first, ...alternatives] = options
        // Sleep and food were the answer for all lifts, which the athlete put aside.
        .filter((o) => !turnedDown.has(o.kind) && !(o.kind === 'recovery-focus' && i.hidden.has('all-lifts')))
        .map((o): Extract<LimiterAction, { type: 'trial' }> => ({ type: 'trial', lift, kind: o.kind, exerciseId: o.exerciseId ?? null, ...(o.dayKey ? { dayKey: o.dayKey } : {}), hypothesis: o.addresses[0] ?? null, status: a.status, title: o.title, detail: optionDetail(o), test: o.test.replace(/^Success: /, 'Worked if you see: '), reviewDays: o.reviewDays }))
      const usual = Math.round(i.context().usualMin)
      const longer: LimiterAction | null =
        needsTime && !turnedDown.has(needsTime.kind)
          ? { type: 'plan', templateId: i.plan.templateId, minutes: needsTime.minutes, title: `Plan ${needsTime.minutes}-minute workouts`, detail: `Your ${usual} minutes are full. With ${needsTime.minutes}, there is room for “${needsTime.title}”.`, test: null, reviewDays: null }
          : null
      const m = a.metrics
      const furthest = f.stalled.length > 1 && f.toGo(lift) > 0 && f.stalled.every((x) => f.toGo(x.lift) <= f.toGo(lift))
      // Behind the other lifts as well: one answer for the lift, not two.
      const weak = weakLifts(i.comparisons).find((w) => w.kind === 'total' && w.lift === lift)
      return {
        ...base,
        key,
        kind: 'lift',
        title: unsure ? asked : `Your ${lower(lift)} ${down ? 'is going down' : 'has stopped improving'}`,
        why: a.status === 'plateau' ? `No clear gain for about ${m.flatWeeks} weeks, over ${m.flatWorkouts} workouts.` : drop(m) ? `The last four weeks are ${drop(m)}% below the weeks before.` : 'Your last workouts point down.',
        confidence: a.confidence === 'high' ? 'clear' : unsure ? 'possible' : 'likely',
        judged: odds ? { asked, odds } : null,
        first: `${HOW_IT_RANKS[4]!.why}${furthest ? ` Of the ones that stopped, your ${lower(lift)} is furthest from its goal.` : ''}`,
        evidence: [
          ...(m.best !== null && m.bestOn ? [{ label: 'Best estimate', value: `${i.formatMax(m.best)} on ${formatLocalDate(m.bestOn)}` }] : []),
          ...goalLine(i, lift, m.best ?? undefined),
        ],
        cause: cause ? { title: CAUSE[cause.id], facts: cause.for.map((e) => e.text).slice(0, 3) } : null,
        others: [...rest.slice(0, 2).map((h) => ({ title: CAUSE[h.id], detail: h.for[0]!.text })), ...(weak ? [{ title: 'It is behind your other lifts too', detail: comparisonText(weak) }] : [])],
        tried: triedFor(i, [lift]),
        lifts: [lift],
        sessionIds: [...a.evidence.sessionIds],
        action: first
          ? longer
            ? { ...first, detail: `${first.detail} ${needsTimeText(needsTime!, usual)}` }
            : first
          : (longer ?? open('plateau', 'Look at this lift', options.length ? 'You turned down the first changes for now. The others are here.' : 'What your workouts show about it, and what you could try.')),
        alternatives: [...alternatives, ...(first && longer ? [longer] : [])],
        details: 'plateau',
      }
    },
  }
}

/** Longer workouts, when a change has no room in the ones there are. */
function roomFor(i: LimiterInput, c: PlanContext, what: string, works: (c: PlanContext) => boolean): LimiterAction {
  const minutes = enoughMinutes(c, works)
  return minutes
    ? { type: 'plan', templateId: i.plan.templateId, minutes, title: `Plan ${minutes}-minute workouts`, detail: `Your ${Math.round(c.usualMin)} minutes are full. With ${minutes}, there is room for ${what}.`, test: null, reviewDays: null }
    : open('plan', 'Add a training day', `Your ${Math.round(c.usualMin)} minutes are full. Another day makes room for ${what}.`)
}

function behind(i: LimiterInput, f: Facts): Candidate[] {
  const answered = new Set(f.lighterWeek ? [] : f.stalled.filter((r) => !i.hidden.has(`stall:${r.lift}`)).map((r) => r.lift))
  const lifts = weakLifts(i.comparisons)
    .filter((w) => !i.running.has(liftKey(w.exerciseId)) && !f.held.has(w.lift) && !f.trying(w.lift) && !(w.kind === 'total' && answered.has(w.lift)))
    .map((w): Candidate => {
      const key = liftKey(w.exerciseId)
      const name = inSentence(comparedName(w))
      return {
        key,
        step: f.matters(w.lift) ? STEP.behind : STEP.outside,
        weight: f.toGo(w.lift) + (w.behindPct / 20) * (w.basis === 'convention' ? 0.7 : 1),
        aside: i.declined.has(key),
        make: () => {
          const c = i.context()
          const { fix, because } = liftFix(w, c)
          return {
            ...base,
            key,
            kind: 'weak-lift',
            title: w.kind === 'total' ? `Your ${name} is behind your other lifts` : `Your ${name} is low for your ${lower(w.lift)}`,
            why: comparisonText(w),
            confidence: w.basis === 'convention' ? 'possible' : 'likely',
            first: HOW_IT_RANKS[5]!.why,
            evidence: [
              ...(w.kg !== null ? [{ label: capitalized(name), value: `${i.formatMax(w.kg)} est.` }] : []),
              ...(w.againstKg !== null ? [{ label: w.kind === 'total' ? 'Three lifts together' : LIFT_NAMES[w.lift], value: `${i.formatMax(w.againstKg)} est.` }] : []),
              ...(w.kind === 'total' && w.kg !== null ? goalLine(i, w.lift, w.kg) : []),
              { label: 'Based on', value: w.sessions.length ? `${w.sessions.length} workouts` : 'the max you entered' },
            ],
            others: [
              { title: 'Your build', detail: 'The length of your arms, legs and torso shifts these numbers, so a small gap can be normal for you.' },
              { title: 'Practice', detail: 'A lift you learned later or train less often stays behind for a while.' },
            ],
            lifts: [w.lift],
            sessionIds: w.sessions.map((s) => s.id),
            action: fix ? { type: 'edit', edit: fix } : because === 'no-room' ? roomFor(i, c, `more ${name} work`, (m) => !!liftFix(w, m).fix) : null,
            details: 'balance',
          }
        },
      }
    })
  const links = i.investigation.candidates
    .filter((c) => c.evidenceLevel === 'corroborated' && c.priority.region !== i.focusRegion)
    .map((c): Candidate => {
      const key = `weak-link:${c.priority.region}`
      const { title, evidence, lifts, exerciseId } = c.priority
      return {
        key,
        step: STEP.behind,
        weight: Math.max(0, ...lifts.map(f.toGo)) + 0.3,
        make: () => ({
          ...base,
          key,
          kind: 'weak-link',
          title: `${title} looks like a weak link`,
          why: evidence[0] ?? 'Several of your workouts point to it.',
          confidence: 'likely',
          first: HOW_IT_RANKS[5]!.why,
          cause: evidence.length > 1 ? { title: 'More signs', facts: evidence.slice(1, 4) } : null,
          others: c.competing.slice(0, 2).map((x) => ({ title: x, detail: '' })),
          lifts: [...lifts],
          sessionIds: [...c.evidenceSessionIds],
          action: open('weak-links', 'Start a 4-week focus', `${exerciseName(exerciseId)} is the first exercise to try. APEX compares your numbers before and after.`),
          details: 'weak-links',
        }),
      }
    })
  return [...lifts, ...links]
}

/** Labels that take "gets" rather than "get". */
const ONE: ReadonlySet<BodyRegionId> = new Set(['chest', 'upper-back', 'lower-back'])
const LEGS: ReadonlySet<BodyRegionId | null> = new Set(['quads', 'hamstrings', 'glutes', 'adductors', 'calves'])
const AGAINST: Partial<Record<BodyRegionId, string>> = { 'upper-back': 'pressing', lats: 'pressing', 'rear-delts': 'pressing', hamstrings: 'squatting' }

function gaps(i: LimiterInput, f: Facts, time: ReturnType<typeof shortOfTime>): Candidate[] {
  const { status, regions } = muscleBalance({ weeks: i.dash.weeks, asOf: i.asOf })
  const targets = targetsFor((r) => regions[r].weeklySets ?? 0)
  const lagging = LIFTS.filter(f.matters).sort((a, b) => f.toGo(b) - f.toGo(a))
  const short = (status === 'ok' ? (Object.keys(regions) as BodyRegionId[]) : []).filter((region) => (regions[region].weeklySets ?? 0) < targets[region] * SHORT && !i.running.has(regionKey(region)))
  const left = (region: BodyRegionId) => i.declined.has(regionKey(region)) || i.hidden.has(regionKey(region))
  // Not needed any more once the plan covers it.
  const asides = short.filter((region) => left(region) && !covers(region, i.context())).map((region): Candidate => ({ key: regionKey(region), step: STEP.gaps, weight: 0, aside: true, make: () => null }))
  const biggest = short
    .filter((region) => !left(region))
    .map((region) => {
      const sets = regions[region].weeklySets ?? 0
      const target = Math.round(targets[region])
      const key = regionKey(region)
      const lifts = lagging.filter((l) => LIFT_REGIONS[l].includes(region))
      const weight = (1 - sets / targets[region]) * regionWeight(region) * (lifts[0] === lagging[0] && lifts.length ? 1.5 : lifts.length ? 1.2 : 1)
      return { region, key, sets, target, lifts, weight, label: REGION_INFO[region].label.toLowerCase() }
    })
    .sort((a, b) => b.weight - a.weight)
    .slice(0, MOST_MUSCLES)
  const tried = biggest.map((m) => ({ ...m, ...muscleFix(m.region, i.context()) }))
  // A muscle the plan already covers only has to catch up, so it is left out here.
  const muscles = tried.flatMap(({ fix, region, key, sets, target, lifts, weight, label }): Candidate[] => {
    if (!fix) return []
    const against = target > regions[region].range[0] ? AGAINST[region] : undefined
    return [
      {
        key,
        step: STEP.gaps,
        weight,
        make: () => ({
          ...base,
          key,
          kind: 'muscle',
          title: `Your ${label} ${ONE.has(region) ? 'gets' : 'get'} too little work`,
          why: `${capitalized(setsAWeek(sets))} over the ${lastWeeks(recentWeeks(i.dash.weeks, i.asOf).length)}. ${against ? `With the ${against} you do, at least ${target} fits better.` : `A typical week has at least ${target}.`}`,
          confidence: 'possible',
          first: HOW_IT_RANKS[6]!.why,
          evidence: [{ label: 'In your plan', value: setsAWeek(i.context().week.sets(region)) }, ...(lifts.length ? [{ label: 'Works in your', value: names(lifts) }] : [])],
          lifts,
          action: { type: 'edit', edit: fix },
          details: 'muscles',
        }),
      },
    ]
  })
  // Longer workouts are only worth asking for when the muscle does something for a goal, or is a large one.
  const tight = tried.filter((m) => m.because === 'no-room' && (m.lifts.length > 0 || REGION_INFO[m.region].tier === 'major' || !!i.context().input.moreFor?.[m.region]))
  const crowded: Crowded = { muscles: tight, tendons: tendonWithoutRoom(i.context().input.tendon, i.context().week.days).filter(f.matters) }
  const several = tight.length + crowded.tendons.length > 1
  const noRoom = (): Limiter => {
    const c = i.context()
    return {
      ...base,
      key: 'room',
      kind: 'room',
      title: `Your workouts have no room for ${crowdedWords(crowded)}`,
      why: `Your ${Math.round(c.usualMin)} minutes are full${tight.length ? `, so ${tight.length > 1 ? 'these muscles get' : 'this muscle gets'} too little work` : ''}.`,
      confidence: 'possible',
      first: HOW_IT_RANKS[6]!.why,
      evidence: crowdedLines(crowded),
      lifts: LIFTS.filter((l) => crowded.tendons.includes(l) || tight.some((m) => m.lifts.includes(l))),
      action: roomFor(i, c, several ? 'them' : 'it', hasRoomFor(crowded)),
      details: tight.length ? 'muscles' : 'resilience',
    }
  }
  // Lifts that are short of time too: one answer for both. A change that fits comes before 'room'.
  const room: Candidate[] = time && !time.slows ? [time.item(crowded)] : isCrowded(crowded) ? [{ key: 'room', step: STEP.gaps, weight: Math.max(0.4, ...tight.map((m) => m.weight)) / 2, make: noRoom }] : []
  // The same side behind on several exercises for the arms, or the legs, is one finding: one change at a time.
  const limbs = new Map<string, SideGap[]>()
  for (const g of i.sides.filter((x) => x.status === 'act')) {
    const ex = getExercise(g.exerciseId)
    const limb = `${g.weaker} ${LEGS.has(ex ? regionOfExercise(ex) : null) ? 'leg' : 'arm'}`
    limbs.set(limb, [...(limbs.get(limb) ?? []), g])
  }
  const sides = [...limbs.values()]
    .filter((group) => !group.some((g) => i.running.has(sideKey(g.exerciseId))))
    .map((group): Candidate => {
      const first = group[0]!
      const no = group.find((g) => i.declined.has(sideKey(g.exerciseId)) || i.hidden.has(sideKey(g.exerciseId)))
      return {
        key: sideKey((no ?? first).exerciseId),
        step: STEP.gaps,
        weight: first.gapPct / 20,
        aside: !!no,
        make: () => {
          // The clearest gap leads, unless only another one has a change that fits.
          const [best] = group.flatMap((g) => fixSide(g, i.context()) ?? [])
          const g = group.find((x) => x.exerciseId === best?.exerciseId) ?? first
          const edit = best ?? null
          const key = sideKey(g.exerciseId)
          return {
            ...base,
            key,
            kind: 'side',
            title: `Your ${g.weaker} side is behind on the ${inSentence(exerciseName(g.exerciseId))}`,
            why: `It was behind in ${g.behind} of ${g.sessions} workouts, by about ${Math.round(g.gapPct)}%.`,
            confidence: g.behind >= g.sessions * 0.8 ? 'likely' : 'possible',
            first: HOW_IT_RANKS[6]!.why,
            evidence: group.filter((x) => x !== g).slice(0, 3).map((x) => ({ label: 'Also behind', value: `${exerciseName(x.exerciseId)}, about ${Math.round(x.gapPct)}%` })),
            others: [{ title: 'Form', detail: 'The side you do last is more tired. Start with the weaker side for a few weeks and compare again.' }],
            sessionIds: [...g.sessionIds],
            action: edit
              ? { type: 'edit', edit }
              : open('muscles', `Start with your ${g.weaker} side`, `${hasExtraSet(g, i.context()) ? 'Your plan already gives it one more set.' : 'Your workouts have no room for more sets.'} Do that side first, then stop the other side at the same number.`),
            details: 'muscles',
          }
        },
      }
    })
  return [...muscles, ...room, ...sides, ...asides]
}

function unseenEffort(i: LimiterInput): Candidate[] {
  const from = addDays(weekStart(i.asOf), -7 * WEEKS)
  const weeks = i.dash.weeks.filter((w) => w.start >= from && w.start < weekStart(i.asOf))
  const sets = weeks.reduce((t, w) => t + w.workSets, 0)
  const known = sets ? 1 - weeks.reduce((t, w) => t + w.effortUnknown, 0) / sets : 1
  if (sets < EFFORT_SETS || known >= EFFORT_SHARE || i.interventions.some((x) => x.kind === 'log-effort' && (x.status === 'active' || dayNumber(i.asOf) - dayNumber(x.startedOn) < TRIED_DAYS))) return []
  const key = 'effort'
  return [
    {
      key,
      step: STEP.unseen,
      weight: 1 - known,
      make: () => ({
        ...base,
        key,
        kind: 'effort',
        title: 'APEX can’t see how hard your sets are',
        why: `${known ? `Only ${percent(known)}` : 'None'} of your sets in the last four weeks have reps in reserve. Without it, an easy set and a set to the limit look the same.`,
        confidence: 'clear',
        first: HOW_IT_RANKS[7]!.why,
        action: { type: 'trial', lift: 'all', kind: 'log-effort', exerciseId: null, hypothesis: 'inconsistent-execution', status: null, title: 'Log reps in reserve for two weeks', detail: 'After a hard set, tap how many more you could have done. One tap is enough.', test: 'Worked if most of your sets in the next two weeks have it.', reviewDays: 14 },
      }),
    },
  ]
}

/** With the weekly trend that every screen shows. It counts lighter weeks, which the judgement leaves out. */
function goodNews(i: LimiterInput): LimiterAnswer['good'] {
  return i.reports.flatMap((r) => {
    if (r.analysis.status !== 'progressing') return []
    const gain = i.formatGain(i.dash.lifts.find((l) => l.lift === r.lift)?.trend.slopePerWeek ?? 0)
    return [{ lift: r.lift, text: gain ? `Up about ${gain}` : 'Going up, lighter weeks left out' }]
  })
}

function notClear(i: LimiterInput, items: readonly Limiter[]): LimiterAnswer['unclear'] {
  const answered = new Set(items.filter((x) => x.kind === 'all-lifts').flatMap((x) => x.lifts))
  return i.reports.flatMap((r) => {
    const { odds } = r.analysis.metrics
    if (r.analysis.status !== 'stable' || !odds || answered.has(r.lift)) return []
    return [{ lift: r.lift, text: `Not clear yet (${inSentence(inTenths(odds.gaining))} that it goes up)` }]
  })
}

function stillNeeded(i: LimiterInput, f: Facts): LimiterAnswer['needs'] {
  return i.reports.flatMap((r) => {
    const { exposures, spanDays } = r.analysis.metrics
    const last = r.analysis.evidence.points.at(-1)?.localDate
    // A lift that no goal needs and that was never trained isn't missing.
    if (r.analysis.status !== 'insufficient' || (!last && !f.matters(r.lift))) return []
    const { minExposures, minSpanDays, recentDays } = PLATEAU_DEFAULTS
    const [n, unit] = exposures < minExposures ? [minExposures - exposures, 'workout'] : [Math.max(1, Math.ceil((minSpanDays - spanDays) / 7)), 'week']
    const text = !last
      ? 'No workouts logged yet'
      : dayNumber(i.asOf) - dayNumber(last) > recentDays
        ? `Last trained on ${formatLocalDate(last)}`
        : `${n} more ${unit}${n === 1 ? '' : 's'} to judge it`
    return [{ lift: r.lift, text }]
  })
}

/** Said instead of a second change to the plan. */
const MAKE_ROOM = open('plan', 'Make room first', 'Your workouts are full. With more minutes or another day, there is a change for this too.')
const PLAN_FIRST = open('plan', 'Settle your plan first', 'How often and how long you train comes first. After that, APEX looks again at what this needs.')

/** What holds the athlete back, the most important first. */
export function findLimiters(i: LimiterInput, limit = 4): LimiterAnswer {
  const f = facts(i)
  const found: { step: Step; item: Limiter }[] = []
  const left: string[] = []
  /** The same plan with more minutes. */
  const longer = (a?: LimiterAction | null) => a?.type === 'plan' && a.templateId === i.plan.templateId && a.minutes > i.context().usualMin
  const take = (candidates: readonly Candidate[]) => {
    for (const c of [...candidates].sort((a, b) => a.step - b.step || b.weight - a.weight || a.key.localeCompare(b.key))) {
      // Pain can't be put aside.
      if (c.step !== STEP.pain && (c.aside || i.hidden.has(c.key))) {
        left.push(c.key)
        continue
      }
      if (found.length === limit) continue
      const item = c.make()
      if (!item) continue
      // One answer about days and minutes is enough, and asking for more of them doesn't go with missed workouts.
      const first = item.action?.type === 'plan' ? found.find((x) => x.item.action?.type === 'plan' || x.item.kind === 'consistency')?.item : undefined
      if (first && (item.kind === 'room' || (item.kind === 'time' && first.action?.type === 'plan'))) continue
      found.push({ step: c.step, item: first ? { ...item, action: longer(first.action) ? MAKE_ROOM : PLAN_FIRST } : item })
    }
  }
  const time = shortOfTime(i, f)
  const early = [...(i.withoutPain ? [] : pain(i, f)), ...missedWorkouts(i, f), ...(time?.slows ? [time.item(NOTHING)] : []), ...stalls(i, f), ...behind(i, f)]
  take(early.filter((c) => c.step < STEP.gaps))
  // Gaps are tried on the plan one by one, which takes a moment, so only when there is room for them.
  if (found.length < limit) take([...early.filter((c) => c.step >= STEP.gaps), ...gaps(i, f, time), ...unseenEffort(i)])

  const top = found[0]
  const trying = f.stalled.filter((r) => f.lighterWeek || f.trying(r.lift)).map((r) => r.lift)
  const waitingFor = !trying.length ? null : trying.some(f.trying) ? 'change' : 'lighter-week'
  const stuck = f.stalled.filter((r) => !trying.includes(r.lift) && left.includes(`stall:${r.lift}`)).map((r) => ({ lift: r.lift, text: howItStands(r) }))
  const judged = i.reports.some((r) => r.analysis.status !== 'insufficient')
  const state: LimiterAnswer['state'] =
    top?.item.kind === 'stop' ? 'stop' : top?.step === STEP.pain ? 'limited' : top && top.step <= STEP.stalled ? 'holding' : !judged ? 'learning' : top ? 'improve' : trying.length ? 'trying' : left.length ? 'aside' : 'on-track'
  const items = found.map((x) => x.item)
  return { state, items, trying, waitingFor, stuck, aside: left.filter((key) => i.hidden.has(key) || i.turnedDown.has(key)), good: goodNews(i), unclear: notClear(i, items), needs: stillNeeded(i, f) }
}
