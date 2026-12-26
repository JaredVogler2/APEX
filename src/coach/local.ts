/**
 * On-device answers: the same local tools and deterministic modules, composed into the same
 * answer shape without any model or network. Used when AI is off, offline, locked, over budget
 * or failed — the coach always has something truthful to show.
 */
import type { Consent, DataCategory } from '../ai/consent'
import type { CoachAnswer, FinalAnswer } from './answer'
import { finalizeAnswer } from './answer'
import type { CoachEnv } from './env'
import { EvidenceRegistry } from './evidence'
import { resolveIntent, type IntentCall } from './intents'
import { buildIntervention, buildWorkout, offerLimiter, ProposalError, ProposalStore } from './proposals'
import { runTool, TOOL_NAMES, type ToolName } from './tools'
import type { Limiter, LimiterAnswer } from '../domain/insights/limiters'
import { inSentence } from '../domain/catalog/catalog'
import type { CatalogEdge } from '../domain/catalog/types'
import { planSession } from '../domain/planner/generate'
import { levelOf, recommendedTemplate, type LiftKey } from '../domain/planner/templates'
import { noChangeText } from '../domain/plateau/engine'
import { needsTimeText } from '../domain/plateau/onPlan'
import { clearWords } from '../domain/review/words'
import { LIFT_NAMES } from '../domain/strength/goalPaths'
import { formatLocalDate } from '../domain/time/time'
import { capitalized, checkedAgain, inWords } from '../domain/words'
import { composeWeaknessReview, type WeaknessPacket } from './weakness'

type Point = CoachAnswer['points'][number]

// Nothing leaves the device here, so every category is readable locally.
const ALL: Consent = { training: true, recovery: true, profile: true, nutrition: true, notes: true, media: false }

interface Row {
  [k: string]: unknown
}

export interface LocalResult extends FinalAnswer {
  source: 'local'
}

const lowerFirst = (t: string) => (/^(A |[A-Z][a-z])/.test(t) ? t[0]!.toLowerCase() + t.slice(1) : t)
/** Ends with exactly one full stop (no "..", no stop after "?" or "!"). */
const sentence = (t: string) => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`)

const goalRows = (data: Row | null) => (data?.goals as Row[] | undefined) ?? []
/** Where one goal stands, with the singles that count for it. */
const goalPoint = (g: Row): Point => ({
  type: 'observation',
  text: `${g.title as string}: ${lowerFirst(g.outlook as string)}. ${g.inBrief as string}.`,
  evidence: [g.ref as string, ...((g.qualifyingSets as string[] | undefined) ?? []).slice(0, 3)],
})
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`
const lifts = (keys: readonly LiftKey[]) => inWords(keys.map((k) => inSentence(LIFT_NAMES[k])))
/** A value against the one before: "358 lb, up from 352 lb". */
function against(now: string | null, before: string | null): string {
  if (!now) return before ? `none, before that ${before}` : 'none in either'
  if (!before) return `${now}, none before that`
  if (now === before) return `${now}, the same as before`
  const n = (t: string) => Number.parseFloat(t.replaceAll(',', ''))
  return `${now}, ${n(now) > n(before) ? 'up' : 'down'} from ${before}`
}
/** What an area's symptoms ask for. Symptoms come before how much it was loaded. */
const SYMPTOM_TEXT: Record<string, string> = {
  'Get care': 'your symptoms need a professional’s look before you train it again',
  Paused: 'paused until the symptoms settle',
  'Hold loads': 'no more weight until a check-in shows the symptoms settling',
  Monitor: 'keep an eye on the symptoms',
}
/** An area's name inside a sentence. */
const areaName = (a: Row) => ((a.area as string).startsWith('Achilles') ? (a.area as string) : lowerFirst(a.area as string))
/** How an area is doing, against a usual week. */
function areaText(a: Row): string {
  const symptoms = SYMPTOM_TEXT[a.status as string]
  const share = a.percentOfUsualWeek ? `about ${a.percentOfUsualWeek as number}% of a usual week` : null
  if (symptoms) return `${a.area as string}: ${symptoms}.${share ? ` Load: ${share}.` : ''}`
  return `${a.area as string}: ${lowerFirst(a.status as string)}${share ? `, ${share}` : ''}.`
}
/** Where in a lift an exercise helps, in the order of the movement. */
const PHASES: readonly [NonNullable<CatalogEdge['phase']>, string][] = [
  ['bottom', 'Out of the bottom'],
  ['off-chest', 'Off the chest'],
  ['floor', 'Off the floor'],
  ['knee', 'At the knee'],
  ['midrange', 'In mid-range'],
  ['top', 'Near the top'],
  ['lockout', 'At lockout'],
  ['grip', 'For your grip'],
  ['general', 'For the whole lift'],
]
/** A change by its name when its card stands below the answer, in full when it doesn't. */
const changeText = (c: Row | null, offered: boolean) => (c ? (offered ? [c.title] : [c.title, c.detail, c.test]).filter(Boolean).map((x) => sentence(x as string)).join(' ') : '')

export async function localAnswer(call: IntentCall, env: CoachEnv): Promise<LocalResult> {
  const local: CoachEnv = { ...env, consent: ALL }
  const registry = new EvidenceRegistry()
  const proposals = new ProposalStore()
  /** The one change for the first finding, ready to accept. */
  const offerFirst = (): boolean => {
    const item = local.limiters?.(ALL).items[0]
    return item ? offerLimiter(local, proposals, item) : false
  }
  const sharedCategories = new Set<DataCategory>()
  const read = async (name: ToolName, input: Row = {}): Promise<Row | null> => {
    const r = await runTool(name, input, TOOL_NAMES, local, { proposals })
    if (!r.ok) return null
    // The answer keeps in mind what it was made from: later questions may only pass on what is shared then.
    for (const used of r.used) sharedCategories.add(used)
    registry.add(...r.result.evidence)
    return r.result.data as Row
  }
  const answer = (a: Partial<CoachAnswer> & Pick<CoachAnswer, 'headline'>): LocalResult => ({
    ...finalizeAnswer(
      {
        kind: 'evidence-report',
        summary: '',
        points: [],
        proposalIds: [],
        followUps: [],
        needs: [],
        ...a,
      },
      registry,
      proposals,
    ),
    source: 'local',
    sharedCategories: [...sharedCategories],
  })
  const resolved = resolveIntent(call)
  if (!resolved)
    return answer({ kind: 'insufficient-data', headline: 'That action is not available.' })
  const p = resolved.params

  switch (call.id) {
    case 'investigate-weakness': {
      const data = await read('get_weakness_investigation', p)
      return data
        ? answer(composeWeaknessReview(data as WeaknessPacket, local, null))
        : answer({ kind: 'insufficient-data', headline: 'Open Progress to see the latest strength evidence.' })
    }
    case 'review-focus': {
      const data = await read('get_training_focus')
      if (!data?.active) {
        const candidate = (data?.candidates as Row[] | undefined)?.[0]
        if (candidate) return answer({
          headline: `${candidate.title as string} is the highest-ranked training focus to review.`,
          summary: `The evidence currently labels it ${candidate.confidence === 'supported' ? 'as having multiple signs' : 'as a possible contributor'}.`,
          points: [{ type: 'recommendation', text: candidate.nextTest as string ?? 'Open Progress to check the evidence.', evidence: [candidate.ref as string] }],
        })
        return answer({
          kind: 'insufficient-data',
          headline: 'Start a training focus in Progress to track the work and its effect.',
        })
      }
      const evidence = [data.ref as string]
      const dose = data.loggedDose as Row | null
      const review = data.review as Row | null
      return answer({
        headline: `Your training focus is ${data.title as string}.`,
        summary: review
          ? review.summary as string
          : data.decisionDue
            ? 'Your focus is due for review. Open Progress to see the latest evidence.'
            : `Your next review is on ${data.reviewOn as string}.`,
        points: [
          ...(dose ? [{
            type: 'observation' as const,
            text: `${dose.completedSets as number} of ${dose.plannedSets as number} assigned sets logged across ${dose.completedSessions as number} workouts.`,
            evidence,
          }] : []),
          {
            type: 'recommendation',
            text: data.status === 'paused' || data.decisionDue
              ? 'Open your focus in Progress to decide what to do next.'
              : `Follow the scheduled ${data.exercise as string} work and record the same checks for the next review.`,
            evidence,
          },
        ],
      })
    }
    case 'review-fueling': {
      const data = await read('get_fueling_plan')
      if (!data?.active)
        return answer({
          kind: 'insufficient-data',
          headline: 'Set a weight goal in Body → Fueling to establish daily targets.',
        })
      const evidence = [data.ref as string]
      const adjustment = data.suggestedAdjustmentKcal as number | null
      return answer({
        headline: `Your daily targets are ${(data.dailyCaloriesKcal as number).toLocaleString('en-US')} kcal and ${data.dailyProteinGrams as number} g protein.`,
        summary: 'Your calorie target includes usual training. The protein target applies on training and rest days.',
        points: [{
          type: 'recommendation',
          text: adjustment !== null
            ? `Review the proposed ${adjustment > 0 ? '+' : ''}${adjustment} kcal/day adjustment in Body → Fueling.`
            : 'Open Body → Fueling to see your weight trend and the current review.',
          evidence,
        }],
      })
    }
    case 'why-plateau': {
      const lift = p.lift as LiftKey
      const data = await read('detect_plateaus', { lift })
      const row = (data?.lifts as Row[] | undefined)?.[0]
      if (!row)
        return answer({
          kind: 'insufficient-data',
          headline: 'Not enough comparable workouts to judge yet.',
          needs: ['Log this lift in a few more workouts, with the reps you had left.'],
        })
      const ref = row.ref as string
      const evidence = [ref]
      const { sessions, spanDays } = row.metrics as { sessions: number; spanDays: number }
      const stuck = row.status === 'plateau' || row.status === 'regression'
      const points = (row.reasons as string[]).slice(0, 3).map((t): Point => ({ type: 'observation', text: sentence(t), evidence: [ref, ...(row.recentPoints as string[]).slice(-3)] }))
      const [running] = row.runningChange as { title: string; reviewOn: string | null }[]
      // Lifts that stopped together usually share the reason, so they get one change and not one each.
      const [first] = stuck ? (((await read('get_limiters'))?.findings as Row[] | undefined) ?? []) : []
      const together = first?.ref === 'limiter:all-lifts' && (first.lifts as LiftKey[]).includes(lift) ? first : null
      if (together) {
        points.push({ type: 'hypothesis', text: `Your ${lifts((together.lifts as LiftKey[]).filter((l) => l !== lift))} stopped too. ${together.why as string}`, evidence: [ref, together.ref as string] })
        const change = together.suggestedChange as Row | null
        if (change) points.push({ type: 'recommendation', text: `One change for all of them: ${changeText(change, offerFirst())}`, evidence: [together.ref as string] })
      } else if (stuck) {
        for (const h of (row.hypotheses as Row[]).filter((h) => (h.for as string[]).length && h.level !== 'unlikely').slice(0, 2))
          points.push({ type: 'hypothesis', text: `${h.level === 'likely' ? 'Likely' : 'Possible'} cause: ${lowerFirst(sentence(h.title as string))} ${sentence((h.for as string[])[0]!)}`, evidence })
      }
      const option = (row.safeOptions as Row[]).find((o) => o.kind === row.recommended)
      if (together) {
        // Its change is above.
      } else if (running) {
        points.push({ type: 'observation', text: `You are already trying something: ${lowerFirst(sentence(running.title))}${running.reviewOn ? ` The next look is on ${formatLocalDate(running.reviewOn)}.` : ''}`, evidence })
      } else if (option) {
        let offered = false
        if (stuck) {
          try {
            proposals.add(buildIntervention(local, { lift, kind: option.kind as string, reason: row.headline as string }))
            offered = true
          } catch (e) {
            if (!(e instanceof ProposalError)) throw e
          }
        }
        points.push({ type: 'recommendation', text: `${changeText(option, offered)} ${checkedAgain(option.reviewDays as number)}`, evidence })
      } else if (row.betterWithMoreTime) {
        const { title, fitsFromMinutes } = row.betterWithMoreTime as { title: string; fitsFromMinutes: number }
        points.push({ type: 'recommendation', text: needsTimeText({ title, minutes: fitsFromMinutes }, local.planner?.planContext().usualMin ?? 0), evidence })
      }
      for (const m of (row.missingData as string[]).slice(0, 1)) points.push({ type: 'uncertainty', text: `Missing: ${lowerFirst(sentence(m))}`, evidence })
      const judged = `${plural(sessions, 'workout')} over ${plural(Math.round(spanDays / 7), 'week')}`
      return answer({
        kind: row.status === 'insufficient' ? 'insufficient-data' : 'evidence-report',
        headline: `${LIFT_NAMES[lift]}: ${lowerFirst(row.headline as string)}`,
        summary: [
          row.howLikely ? `${row.howLikely as string}, judging by ${judged}.` : '',
          option || running ? '' : noChangeText(row as unknown as Parameters<typeof noChangeText>[0]),
        ].filter(Boolean).join(' '),
        points,
      })
    }
    case 'allocate-minutes': {
      const minutes = p.minutes as number
      const data = await read('optimize_session', { minutes })
      if (!data)
        return answer({ kind: 'insufficient-data', headline: 'The planner is not ready yet.' })
      const ref = data.ref as string
      const ex = data.exercises as Row[]
      const lead = (e: Row) => e.role === 'main' || e.role === 'secondary'
      const others = ex.filter((e) => !lead(e)).map((e) => inSentence(e.exercise as string))
      // What went for time in one line; a lighter week or a limit says its own reason.
      const out = data.leftOut as { exercise: string; what: string; reason: string }[]
      const timed = out.filter((l) => l.reason.startsWith('Time:'))
      const gone = timed.filter((l) => l.what === l.exercise).map((l) => inSentence(l.exercise))
      const points: Point[] = [
        ...ex.filter(lead).map((e): Point => ({ type: 'observation', text: `${e.exercise as string}: ${e.sets as string}.`, evidence: [ref] })),
        ...(others.length ? [{ type: 'observation' as const, text: `Then ${inWords(others)}.`, evidence: [ref] }] : []),
        ...(gone.length ? [{ type: 'observation' as const, text: `Left out to save time: ${inWords(gone)}.`, evidence: [ref] }] : []),
        ...timed.filter((l) => l.what !== l.exercise).slice(0, 2).map((l): Point => ({ type: 'observation', text: `${l.what}, to save time.`, evidence: [ref] })),
        ...out.filter((l) => !timed.includes(l)).slice(0, 2).map((l): Point => ({ type: 'observation', text: `${l.what}: ${lowerFirst(sentence(l.reason))}`, evidence: [ref] })),
        ...(data.warnings as string[])
          .slice(0, 2)
          .map((w): Point => ({ type: 'uncertainty', text: w, evidence: [ref] })),
      ]
      if (local.planner && !(await env.data.activeSession())) {
        try {
          const plan = planSession({ ...local.planner.input, budgetMin: minutes })
          proposals.add(
            buildWorkout(local, plan, {
              minutes,
              reason: `Planned on-device for ${minutes} minutes.`,
            }),
          )
        } catch (e) {
          if (!(e instanceof ProposalError)) throw e
        }
      }
      return answer({
        headline: `${data.title as string}: about ${data.estimatedMinutes as number} of ${minutes} minutes, warm-ups and rests included.`,
        points,
      })
    }
    case 'support-lift': {
      const lift = p.lift as LiftKey
      const data = await read('get_exercise_supports', { lift })
      const supports = ((data?.supports as Row[] | undefined) ?? []).filter((s) => s.relationship === 'supports')
      if (!supports.length) return answer({ kind: 'insufficient-data', headline: `No exercises are on record as helping your ${lifts([lift])}.` })
      const line = (label: string, xs: readonly Row[]): Point => ({ type: 'observation', text: `${label}: ${inWords(xs.map((x) => inSentence(x.exercise as string)))}.`, evidence: xs.map((x) => x.ref as string) })
      const planned = supports.filter((s) => s.inPlan)
      return answer({
        headline: `What helps your ${lifts([lift])} most depends on where your reps slow down.`,
        summary: 'These come from coaching practice, with little research on single exercises. Mark in a set’s details where it slowed down, and APEX can tell which group fits you.',
        points: [
          ...PHASES.flatMap(([phase, label]) => {
            const xs = supports.filter((s) => (s.phase ?? 'general') === phase)
            return xs.length ? [line(label, xs)] : []
          }),
          ...(planned.length ? [line('Already in your plan', planned)] : []),
        ],
      })
    }
    case 'compare-blocks': {
      const weeks = p.weeks as number
      const data = await read('compare_blocks', { weeks })
      if (!data)
        return answer({ kind: 'insufficient-data', headline: 'Not enough training to compare.' })
      const a = data.recent as Row
      const b = data.previous as Row
      const evidence = [data.ref as string]
      const dates = (x: Row) => `${formatLocalDate(x.from as string)} to ${formatLocalDate(x.to as string)}`
      const [now, before] = [a.workouts as number, b.workouts as number]
      if (!now || !before)
        return answer({
          kind: 'insufficient-data',
          headline: now ? 'There is nothing to compare with yet.' : `No workouts in the last ${weeks} full weeks.`,
          summary: `This compares ${dates(a)} with ${dates(b)}.${now ? ' Your log has no workouts in the earlier weeks.' : ''}`,
        })
      const more = now - before
      const known = [a, b].every((x) => (x.setsWithEffort as number) >= (x.workSets as number) / 2)
      return answer({
        headline: `${plural(now, 'workout')} in the last ${weeks} full weeks, ${more ? `${Math.abs(more)} ${more > 0 ? 'more' : 'fewer'} than` : 'as many as'} in the ${weeks} before.`,
        summary: `This compares ${dates(a)} with ${dates(b)}.${data.logBegins ? ` Your log begins in the week of ${formatLocalDate(data.logBegins as string)}, so the earlier weeks hold less.` : ''}`,
        points: [
          {
            type: 'observation',
            text: known
              ? `Hard sets: ${a.hardSets as number}, before that ${b.hardSets as number}. Your sets left ${a.averageRepsLeft as number} reps on average, before that ${b.averageRepsLeft as number}.`
              : `Work sets: ${a.workSets as number}, before that ${b.workSets as number}. Too few have reps in reserve to compare how hard they were.`,
            evidence,
          },
          ...Object.entries(a.lifts as Record<LiftKey, Row>).map(([lift, v]): Point => ({
            type: 'observation',
            text: `${LIFT_NAMES[lift as LiftKey]}: best estimated max ${against(v.bestEstimatedMax as string | null, (b.lifts as Record<string, Row>)[lift]?.bestEstimatedMax as string | null)}.`,
            evidence,
          })),
          { type: 'uncertainty', text: data.note as string, evidence },
        ],
      })
    }
    case 'goal-status': {
      const rows = goalRows(await read('get_goal_status'))
      if (!rows.length)
        return answer({
          kind: 'insufficient-data',
          headline: 'No goals set yet.',
          summary: 'A goal decides what your plan puts first: a weight, a muscle, your tendons or simply training every week.',
        })
      const behind = rows.filter((g) => g.needsWork)
      const points = [...behind, ...rows.filter((g) => !g.needsWork)].slice(0, 6).map(goalPoint)
      // What matters most for reaching them is the ranked answer's first finding.
      const ranked = await read('get_limiters')
      const [top] = (ranked?.findings as Row[] | undefined) ?? []
      if (top) {
        points.push({ type: 'recommendation', text: `What matters most now: ${lowerFirst(sentence(top.title as string))} ${changeText(top.suggestedChange as Row | null, offerFirst())}`.trim(), evidence: [top.ref as string] })
      }
      const n = behind.length
      return answer({
        headline: n
          ? `${n} of ${rows.length} ${rows.length === 1 ? 'goal' : 'goals'} ${n === 1 ? 'needs' : 'need'} attention${n <= 2 ? `: ${inWords(behind.map((g) => g.title as string))}` : ''}.`
          : rows.length === 1
            ? `${rows[0]!.title as string}: ${lowerFirst(rows[0]!.outlook as string)}.`
            : `None of your ${rows.length} goals is behind.`,
        summary: 'A strength goal is reached by confirmed singles only. Dates and odds are a forecast, not a promise.',
        points,
      })
    }
    case 'weekly-review': {
      // The review in short: its one decision, then what it rests on.
      const data = await read('get_weekly_review')
      if (!data || data.ready === false)
        return answer({ kind: 'insufficient-data', headline: 'Your first weekly review comes after your first week of training.' })
      const evidence = [data.ref as string]
      const decision = data.decision as Row
      const change = decision.suggestedChange as Row | null | undefined
      const due = decision.toCheck as Row | undefined
      const points: Point[] = []
      if (due) points.push({ type: 'recommendation', text: `Ready to check: ${sentence(due.change as string)} ${sentence(due.headline as string)} ${due.detail as string}`, evidence })
      if (change && !decision.comesLater) {
        points.push({ type: 'recommendation', text: changeText(change, offerFirst()), evidence: [decision.finding as string] })
      }
      const effort = data.averageRepsLeft as number | null
      points.push({ type: 'observation', text: `${data.week as string}: ${data.workouts as string}. ${data.sets as number} sets${effort !== null ? `, with ${effort} reps left on average` : ''}.${data.lighterWeek ? ' It was a lighter week.' : ''}`, evidence })
      for (const b of (data.newBests as Row[]).slice(0, 2)) points.push({ type: 'observation', text: `New best. ${b.exercise as string}: ${sentence(b.what as string)}`, evidence: [b.ref as string] })
      for (const c of data.lastFourWeeksAgainstExpectation as Row[]) points.push({ type: 'observation', text: `${c.lift as string}: ${sentence(lowerFirst(c.result as string))} ${c.detail as string}`, evidence: [c.ref as string] })
      return answer({ headline: sentence(decision.title as string), summary: decision.text as string, points: points.slice(0, 8) })
    }
    case 'review-session': {
      const data = await read('get_session_summary', p.sessionId ? { sessionId: p.sessionId } : {})
      if (!data || data.found === false)
        return answer({ kind: 'insufficient-data', headline: 'No logged workout to review yet.' })
      const ref = data.ref as string
      const logged = data.setsWithEffort as number
      const points: Point[] = (data.exercises as Row[]).slice(0, 7).map((e): Point => {
        const [sets, hard, rated] = [e.workSets, e.hardSets, e.setsWithEffort] as number[]
        return {
          type: 'observation',
          text: `${e.exercise as string}: ${sets ? `${plural(sets!, 'work set')}${rated ? `, ${hard === sets ? (sets === 1 ? 'hard' : 'all hard') : `${hard || 'none'} hard`}` : ''}. ${sets === 1 ? '' : 'Top set '}${e.topSet as string}` : 'warm-ups only'}.`,
          evidence: [ref, ...(e.sets as Row[]).filter((s) => s.type !== 'warmup').slice(0, 2).map((s) => s.ref as string)],
        }
      })
      if (!logged) points.push({ type: 'uncertainty', text: 'You didn’t log the reps you had left, so APEX can’t tell which sets were hard.', evidence: [ref] })
      return answer({
        headline: `${data.title as string}: ${plural(data.workSets as number, 'work set')} in ${plural(data.durationMinutes as number, 'minute')}${logged ? `, ${(data.hardSets as number) || 'none'} of them hard` : ''}.`,
        summary: `You had ${data.timeBudgetMinutes as number} minutes for it.${logged ? ' A set counts as hard with three or fewer reps left.' : ''}${data.lighterWeek ? ' It was a lighter week, so easier sets were the plan.' : ''}`,
        points,
      })
    }
    case 'explain-exposure': {
      const areas = ((await read('get_tendon_exposure'))?.areas as Row[] | undefined) ?? []
      const like = (...status: string[]) => areas.filter((a) => status.includes(a.status as string))
      const names = (xs: readonly Row[]) => inWords(xs.map(areaName))
      const sore = like(...Object.keys(SYMPTOM_TEXT))
      const sharp = like('Sharp increase')
      const less = like('Lower than usual', 'Not for 2+ weeks')
      const building = like('Building')
      const notable = [...sore, ...sharp, ...less, ...building]
      const shown = notable.length ? notable : [...areas].sort((a, b) => (b.last7DaysUnits as number) - (a.last7DaysUnits as number)).slice(0, 3)
      return answer({
        headline: sore.length
          ? `Symptoms come first for your ${names(sore)}.`
          : sharp.length
            ? `Much more than usual for your ${names(sharp)}.`
            : less.length
              ? `Less than usual for your ${names(less)}.`
              : building.length
                ? 'Your tendon load is building up, at a normal pace.'
                : 'Your tendon load is in its usual range.',
        summary: 'An estimate from the exercises and sets you did in the last seven days. It doesn’t measure the force on a tendon.',
        points: shown.slice(0, 6).map((a): Point => ({ type: sharp.includes(a) || sore.includes(a) ? 'uncertainty' : 'observation', text: areaText(a), evidence: [a.ref as string] })),
      })
    }
    case 'full-review': {
      // The ranked answer with its one change first, then a line on what else matters.
      const points: Point[] = []
      const ranked = await read('get_limiters')
      const [top, ...rest] = (ranked?.findings as Row[] | undefined) ?? []
      const standing = {
        state: ranked?.state ?? 'learning',
        trying: ranked?.alreadyTrying ?? [],
        waitingFor: ranked?.waitingFor ?? null,
        good: ranked?.goingWell ?? [],
        stuck: ranked?.stalledAndPutAside ?? [],
        unclear: ranked?.notClearYet ?? [],
        needs: ranked?.stillNeeded ?? [],
      } as Pick<LimiterAnswer, 'state' | 'trying' | 'waitingFor' | 'good' | 'stuck' | 'unclear' | 'needs'>
      const { good, stuck, unclear, needs } = standing
      const clear = clearWords(standing)
      const eachLift = [...good, ...stuck, ...unclear, ...needs].map((x) => sentence(`${LIFT_NAMES[x.lift]}: ${lowerFirst(x.text)}`)).join(' ')
      if (top) {
        const evidence = [top.ref as string]
        const cause = top.likelyCause as Limiter['cause']
        const change = top.suggestedChange as Row | null
        points.push({ type: 'observation', text: top.why as string, evidence })
        if (cause) points.push({ type: 'hypothesis', text: `${cause.title}: ${sentence(lowerFirst(cause.facts[0] ?? ''))}`, evidence })
        const offered = offerFirst()
        if (change) points.push({ type: 'recommendation', text: changeText(change, offered), evidence })
      }
      for (const r of rest.slice(0, 2)) points.push({ type: 'observation', text: `Also worth a look: ${lowerFirst(sentence(r.title as string))} ${r.why as string}`, evidence: [r.ref as string] })
      const goals = goalRows(await read('get_goal_status')).filter((g) => !g.achieved)
      points.push(...[...goals.filter((g) => g.needsWork), ...goals.filter((g) => !g.needsWork)].slice(0, 2).map(goalPoint))
      const tendon = ((await read('get_tendon_exposure'))?.areas as Row[] | undefined) ?? []
      // Symptoms are the first finding above, so this is only about how much a tendon got.
      const area = tendon.find((x) => x.differsFromUsual && !((x.status as string) in SYMPTOM_TEXT))
      if (area) points.push({ type: 'uncertainty', text: `Tendon load. ${areaText(area)}`, evidence: [area.ref as string] })
      const program = await read('get_program')
      const week = program?.thisWeek as Row | null | undefined
      if (week)
        points.push({
          type: 'observation',
          text: `Plan: ${week.message as string}`,
          evidence: program?.active ? [(program.active as Row).ref as string] : [],
        })
      return answer({
        headline: sentence(top ? (top.title as string) : clear.title),
        summary: top
          ? `${top.whyThisComesHere as string}${standing.state !== 'improve' ? '' : stuck.length + unclear.length + needs.length ? ` ${eachLift}` : good.length ? ' Your lifts are still going up, so this is about getting more out of your training.' : ''}`
          : `${clear.text}${eachLift ? ` ${eachLift}` : ''}`,
        points: points.slice(0, 8),
      })
    }
    case 'why-today': {
      const minutes = local.planner?.input.budgetMin ?? local.profile?.sessionMinutes ?? 50
      const data = await read('optimize_session', { minutes })
      if (!data)
        return answer({ kind: 'insufficient-data', headline: 'The planner is not ready yet.' })
      const ref = data.ref as string
      const points: Point[] = (data.exercises as Row[])
        .filter((e) => e.role !== 'accessory')
        .slice(0, 4)
        .map((e): Point => ({
          type: 'observation',
          text: `${e.exercise as string}: ${e.sets as string}. ${e.why as string}`,
          evidence: [ref],
        }))
      for (const w of (data.warnings as string[]).slice(0, 2))
        points.push({ type: 'uncertainty', text: w, evidence: [ref] })
      const goalWork = data.goalWork as Row | null
      if (goalWork) {
        const focus = await read('get_training_focus')
        if (focus?.active) points.push({
          type: 'observation',
          text: goalWork.status === 'scheduled'
            ? `${focus.exercise as string} is scheduled for your ${focus.title as string} focus.`
            : `Your focus is deferred because ${goalWork.reason as string}`,
          evidence: [ref, focus.ref as string],
        })
      }
      const energy = await read('get_workout_energy', { minutes })
      if (energy?.available) points.push({
        type: 'observation',
        text: `Estimated workout energy is ${energy.activeKcal as string} active kcal.`,
        evidence: [energy.ref as string],
      })
      const program = await read('get_program')
      const week = program?.thisWeek as Row | null | undefined
      if (week)
        points.push({
          type: 'observation',
          text: `Plan: ${week.message as string}`,
          evidence: program?.active ? [(program.active as Row).ref as string] : [],
        })
      return answer({
        headline: `${data.title as string}: built from your recent sets, plan week and any symptoms.`,
        points: points.slice(0, 8),
      })
    }
    case 'explain-load':
    case 'technique-cues':
    case 'substitute': {
      const exerciseId = p.exerciseId as string
      if (call.id === 'substitute') {
        const data = await read('get_substitutes', { exerciseId })
        const opts = (data?.options as Row[] | undefined) ?? []
        return answer({
          headline: opts.length
            ? `Best swap: ${opts[0]!.exercise as string}.`
            : 'No safe alternative with your equipment.',
          summary: 'Use Swap on the workout screen to change it.',
          points: opts.map((o): Point => ({
            type: 'recommendation',
            text: `${o.exercise as string}: ${((o.why as string[]) ?? []).map(lowerFirst).join(', ') || 'a similar movement'}.${o.holdLoads ? ' Don’t add weight on it for now.' : ''}`,
            evidence: [o.ref as string],
          })),
        })
      }
      const info = await read('get_exercise_info', { exerciseId })
      if (!info) return answer({ kind: 'insufficient-data', headline: 'Exercise not found.' })
      const ref = info.ref as string
      if (call.id === 'technique-cues')
        return answer({
          headline: `Cues for ${info.name as string}.`,
          points: [
            ...(info.cues as string[])
              .slice(0, 3)
              .map((c): Point => ({ type: 'recommendation', text: sentence(c), evidence: [ref] })),
            // A caution is safety advice, not uncertainty.
            ...(info.cautions as string[])
              .slice(0, 1)
              .map((c): Point => ({ type: 'recommendation', text: `Safety: ${sentence(c)}`, evidence: [ref] })),
          ],
        })
      const active = await read('get_active_session')
      const slot = ((active?.exercises as Row[] | undefined) ?? []).find(
        (x) => x.exerciseId === exerciseId,
      )
      if (!slot)
        return answer({
          kind: 'insufficient-data',
          headline: `${info.name as string} is not in a workout in progress.`,
        })
      const points: Point[] = [
        {
          type: 'observation',
          text: `Plan: ${slot.plan as string}.`,
          evidence: [active!.ref as string],
        },
      ]
      if (slot.why)
        points.push({
          type: 'observation',
          text: slot.why as string,
          evidence: [active!.ref as string],
        })
      const logged = slot.setsLogged as string[]
      if (logged.length)
        points.push({
          type: 'observation',
          text: `Logged so far: ${logged.join(', ')}.`,
          evidence: [active!.ref as string],
        })
      points.push({
        type: 'recommendation',
        text: 'Your own feel decides: if a set is harder than planned, the workout screen offers a lighter remainder.',
        evidence: [active!.ref as string],
      })
      return answer({
        headline: `${info.name as string}: the weight comes from your last workouts and your plan.`,
        points,
      })
    }
    case 'shorten-session': {
      const minutes = p.minutes as number
      const data = await read('propose_shorter_workout', { minutesLeft: minutes, reason: `You have about ${minutes} minutes left.` })
      if (!data) return answer({ kind: 'insufficient-data', headline: 'No workout is in progress.' })
      const evidence = [data.ref as string]
      const out = data.leavesOut as string[]
      const fewer = data.fewerSets as { exercise: string; sets: number; of: number }[]
      const stays = data.stays as { exercise: string; left: string }[]
      const names = (xs: string[]) => inWords(xs.map(inSentence))
      return answer({
        headline: out.length
          ? `Skip ${names(out)}; keep the rest.`
          : fewer.length
            ? `Do fewer sets of ${names(fewer.map((x) => x.exercise))}; keep the rest.`
            : data.everythingFits
              ? `Everything left fits in ${minutes} minutes.`
              : 'Only the most important work is left.',
        summary: (data.note as string | null) ?? `That is about ${data.workMinutesAfter as number} minutes of work. Warm-ups and rests stay as they are.`,
        points: [
          ...stays.map((x): Point => ({ type: 'recommendation', text: `Keep ${inSentence(x.exercise)}: ${x.left}.`, evidence })),
          ...fewer.map((x): Point => ({ type: 'recommendation', text: `Do ${x.sets} of ${x.of} sets of ${inSentence(x.exercise)}.`, evidence })),
        ].slice(0, 8),
      })
    }
    case 'explain-trends': {
      const input = p.lift ? { lift: p.lift } : {}
      const rows = ((await read('get_strength_trends', p.lift ? { lifts: [p.lift] } : {}))?.lifts as Row[] | undefined) ?? []
      const checks = ((await read('detect_plateaus', input))?.lifts as Row[] | undefined) ?? []
      const checkOf = (lift: unknown) => checks.find((c) => c.lift === lift)
      const known = rows.filter((r) => (r.comparableSessions as number) > 0)
      if (!known.length) return answer({ kind: 'insufficient-data', headline: 'No comparable workouts yet.' })
      const like = (...status: string[]) => known.filter((r) => status.includes(checkOf(r.lift)?.status as string)).map((r) => r.lift as LiftKey)
      const [up, stuck] = [like('progressing'), like('plateau', 'regression')]
      return answer({
        headline: up.length
          ? `Your ${lifts(up)} ${up.length === 1 ? 'is' : 'are'} going up${stuck.length ? `, your ${lifts(stuck)} ${stuck.length === 1 ? 'isn’t' : 'aren’t'}` : ''}.`
          : stuck.length
            ? `Your ${lifts(stuck)} ${stuck.length === 1 ? 'has' : 'have'} stopped going up.`
            : 'Your log doesn’t show a clear direction yet.',
        summary: 'The estimated max counts the reps you did and the reps you had left.',
        points: known.map((r): Point => {
          const check = checkOf(r.lift)
          return {
            type: 'observation',
            text: `${LIFT_NAMES[r.lift as LiftKey]}: ${r.estimatedMax ? `estimated max ${r.estimatedMax as string}` : 'no estimated max from the last eight weeks'}.${check ? ` ${sentence(check.headline as string)}` : ''}`,
            evidence: [r.ref as string, ...(check ? [check.ref as string] : [])],
          }
        }),
      })
    }
    case 'forecast': {
      const rows = goalRows(await read('get_goal_status')).filter((g) => g.target)
      const text = (g: Row) => {
        const outlook = g.outlook as string
        const facts = (g.facts as string[]).flatMap((f) => {
          const [, label, value, note] = /^(Needed[^:]*|Expected[^:]*|Even odds): (.*?)(?: \((.*)\))?$/.exec(f) ?? []
          if (!label) return []
          // The outlook often says when the odds are even already.
          if (label === 'Even odds' && outlook.toLowerCase().includes(value!.toLowerCase())) return note ? [`${capitalized(note)}.`] : []
          return [`${label}: ${lowerFirst(value!)}${note ? ` (${note})` : ''}.`]
        })
        return [`${g.title as string}: ${lowerFirst(sentence(outlook))}`, ...facts].join(' ')
      }
      const bases = new Map<string, Row[]>()
      for (const g of rows) if (g.forecastBasis) bases.set(g.forecastBasis as string, [...(bases.get(g.forecastBasis as string) ?? []), g])
      return answer({
        headline: 'When your strength goals are likely: a forecast, not a promise.',
        summary: 'It blends your own trend with what lifters at your level usually gain, and gets sharper as you log.',
        points: [
          ...rows.map((g): Point => ({ type: 'hypothesis', text: text(g), evidence: [g.ref as string] })),
          ...[...bases].map(([basis, goals]): Point => ({ type: 'uncertainty', text: bases.size > 1 ? `${inWords(goals.map((g) => g.title as string))}: ${lowerFirst(basis)}` : basis, evidence: goals.map((g) => g.ref as string) })),
        ].slice(0, 8),
      })
    }
    case 'review-conditioning': {
      const data = await read('get_tendon_exposure')
      const areas = (data?.areas as Row[] | undefined) ?? []
      // More is not the answer for an area that hurts or got a lot more than usual.
      const careful = areas.filter((a) => a.status === 'Sharp increase' || (a.status as string) in SYMPTOM_TEXT).slice(0, 3).map((a): Point => ({ type: 'uncertainty', text: areaText(a), evidence: [a.ref as string] }))
      const summary = 'Once a week for each lift is where APEX starts, on top of what your lifts already ask of your tendons.'
      const weekly = data?.weeklyTendonWork as { lift: LiftKey; state: string; exercise: string | null; detail: string }[] | undefined
      if (!weekly?.length) {
        const targeted = areas.filter((a) => (a.targetedLast7 as number) > 0)
        return answer({
          headline: targeted.length ? `Targeted tendon work reached ${targeted.length === 1 ? 'one area' : `${targeted.length} areas`} in the last seven days.` : 'No targeted tendon work in the last seven days.',
          summary,
          points: [...(targeted.length ? [{ type: 'observation' as const, text: `Trained: ${inWords(targeted.map(areaName))}.`, evidence: targeted.map((a) => a.ref as string) }] : []), ...careful],
        })
      }
      const program = await read('get_program')
      const evidence = program?.active ? [(program.active as Row).ref as string] : []
      const without = weekly.filter((r) => !['done', 'next', 'planned'].includes(r.state))
      const help: Record<string, string> = {
        'no-room': 'A few more minutes, or one more day, would make room for it.',
        declined: 'You can turn it on again in Resilience.',
        'no-exercise': 'Tell APEX what your gym has under Settings, Equipment, and it looks again.',
      }
      return answer({
        headline: without.length ? `Your ${lifts(without.map((r) => r.lift))} ${without.length === 1 ? 'has' : 'have'} no targeted tendon work right now.` : `Your plan has targeted tendon work for ${weekly.length === 3 ? 'all three lifts' : `your ${lifts(weekly.map((r) => r.lift))}`}.`,
        summary,
        points: [
          ...weekly.map((r): Point => ({ type: 'observation', text: `${LIFT_NAMES[r.lift]}: ${r.exercise ? `${inSentence(r.exercise)}. ` : ''}${r.exercise ? r.detail : lowerFirst(r.detail)}`, evidence })),
          ...careful,
          ...[...new Set(without.map((r) => r.state))].flatMap((state): Point[] => (help[state] ? [{ type: 'recommendation', text: help[state], evidence }] : [])),
        ],
      })
    }
    case 'safety-check': {
      await read('get_recovery_profile')
      // The same words as on the Resilience screen.
      const { messages } = local.resilience.constraints
      const urgent = messages.some((m) => m.level === 'urgent' || m.level === 'stop')
      return answer({
        kind: urgent ? 'safety-notice' : 'evidence-report',
        headline: messages.length ? sentence(messages[0]!.title) : 'Nothing to adjust: no symptoms or limits are active.',
        summary:
          'APEX applies conservative rules and does not diagnose. Sudden pain, a pop, major weakness or numbness: stop and get checked.',
        points: messages.slice(0, 8).map((m, i): Point => ({
          type: m.level === 'monitor' ? 'observation' : 'recommendation',
          text: `${i ? `${sentence(m.title)} ` : ''}${sentence(m.body)}`,
          evidence: [],
        })),
      })
    }
    case 'compare-plans': {
      const data = await read('get_program')
      const active = data?.active as Row | null | undefined
      const days = data?.athleteDaysPerWeek as number | null
      const evidence = active ? [active.ref as string] : []
      if (local.profile) sharedCategories.add('profile')
      const level = levelOf(local.profile?.experience ?? 'unknown')
      const best = recommendedTemplate(level, days).template
      // The ranked answer looks at the log too, so where it asks for another plan, that comes first.
      const [first] = ((await read('get_limiters'))?.findings as Row[] | undefined) ?? []
      const change = first?.suggestedChange as Row | null | undefined
      const fix = change?.tool === 'propose_program_change' ? change : null
      const picked = fix ? (fix.arguments as { templateId?: string }).templateId : best.id
      const WHO: Record<string, string> = { novice: 'For your first year.', intermediate: 'For lifters past their first year.', advanced: 'For experienced lifters.' }
      const line = (t: { name: string; description: string; level: string }) => `${t.name}: ${lowerFirst(t.description)} ${WHO[t.level]}`
      const options = ((data?.templates as Row[] | undefined) ?? [])
        .filter((t) => t.templateId !== active?.templateId && t.templateId !== picked && (days === null || (t.daysPerWeek as number) <= days))
        // Plans for the athlete's level first, the ones that use most of their days before the others.
        .sort((a, b) => Number(b.level === level) - Number(a.level === level) || (b.daysPerWeek as number) - (a.daysPerWeek as number))
      return answer({
        headline: !active ? 'No weekly plan yet.' : `You are on ${active.name as string}${picked === active.templateId && !fix ? ', the plan APEX picks for your experience and days' : ''}.`,
        summary: 'Open your plan to preview any of them. Nothing changes until you confirm it.',
        points: [
          ...(fix
            ? [{ type: 'recommendation' as const, text: `${sentence(first!.title as string)} ${first!.why as string} ${changeText(fix, offerFirst())}`, evidence: [first!.ref as string] }]
            : picked !== active?.templateId
              ? [{ type: 'recommendation' as const, text: `For your experience and days, APEX would pick ${line(best)}`, evidence }]
              : []),
          ...options.slice(0, 4).map((t): Point => ({ type: 'observation', text: line(t as never), evidence })),
        ],
      })
    }
    case 'evaluate-experiment': {
      const data = await read('get_experiments')
      const rows = (data?.experiments as Row[] | undefined) ?? []
      if (!rows.length)
        return answer({
          kind: 'insufficient-data',
          headline: 'No experiments yet.',
          summary: 'Start one in the Strength lab (Settings → Labs) to compare a single change with your baseline.',
        })
      const advice: Record<string, string> = {
        improved: 'Keeping it is reasonable if it still fits your week.',
        'no-clear-change': 'It did not move the needle either way — keep or revert based on preference and time.',
        worse: 'Reverting is the cautious choice.',
        inconclusive: 'Keep collecting workouts, or decide on preference — the data cannot tell yet.',
        insufficient: 'Not enough workouts yet; review at the due date.',
      }
      const points: Point[] = []
      for (const r of rows.slice(0, 4)) {
        const c = r.comparison as Row | null
        const d = r.decided as Row | null
        const verdict = (c?.verdict ?? d?.verdict ?? null) as string | null
        const headline = (c?.headline ?? d?.headline ?? 'No comparison yet.') as string
        points.push({ type: 'observation', text: `${r.title as string} (${r.status as string}): ${headline}`, evidence: [r.ref as string] })
        if (c && (r.status === 'active' || r.status === 'paused') && verdict)
          points.push({ type: 'recommendation', text: `${r.title as string}: ${advice[verdict] ?? advice.inconclusive!}`, evidence: [r.ref as string] })
      }
      points.push({
        type: 'uncertainty',
        text: 'Each comparison is one athlete without a control: a change after an experiment is not proof the experiment caused it.',
        evidence: rows.slice(0, 1).map((r) => r.ref as string),
      })
      const due = rows.filter((r) => r.dueForReview).length
      return answer({
        kind: 'evidence-report',
        headline: due ? `${due} experiment${due === 1 ? ' is' : 's are'} ready for review.` : `${rows.length} experiment${rows.length === 1 ? '' : 's'} on record.`,
        summary: 'Decide in the Strength lab: keep, adjust and re-test, or revert (which undoes any plan change).',
        points,
      })
    }
    case 'ask':
      return answer({
        kind: 'insufficient-data',
        headline: 'Free-form questions need an AI connection.',
        summary: 'The quick actions above work on this device without AI.',
        points: [],
      })
  }
}
