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
import { planSession } from '../domain/planner/generate'
import { LIFT_NAMES } from '../domain/strength/goalPaths'
import { checkedAgain, inWords } from '../domain/words'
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
      const lift = p.lift as 'bench' | 'squat' | 'deadlift'
      const data = await read('detect_plateaus', { lift })
      const row = (data?.lifts as Row[] | undefined)?.[0]
      if (!row)
        return answer({
          kind: 'insufficient-data',
          headline: 'Not enough comparable sessions to judge yet.',
          needs: ['Log a few more sessions of this lift with RIR.'],
        })
      const ref = row.ref as string
      const recent = (row.recentPoints as string[]).slice(-3)
      const points: Point[] = [
        ...(row.reasons as string[])
          .slice(0, 3)
          .map((t): Point => ({ type: 'observation', text: t, evidence: [ref, ...recent] })),
        ...(row.hypotheses as Row[]).slice(0, 2).map((h): Point => ({
          type: 'hypothesis',
          text: `${h.title as string}${(h.for as string[])[0] ? ` — ${(h.for as string[])[0]}` : ''}`,
          evidence: [ref],
        })),
      ]
      const opts = row.safeOptions as Row[]
      if (opts[0])
        points.push({
          type: 'recommendation',
          text: `${opts[0].title as string}. ${sentence(opts[0].test as string)} ${checkedAgain(opts[0].reviewDays as number)}`,
          evidence: [ref],
        })
      for (const m of (row.missingData as string[]).slice(0, 1))
        points.push({ type: 'uncertainty', text: m, evidence: [ref] })
      if (row.recommended && (row.status === 'plateau' || row.status === 'regression')) {
        try {
          proposals.add(
            buildIntervention(local, {
              lift,
              kind: row.recommended as string,
              reason: 'Top-ranked safe option from the on-device plateau check.',
            }),
          )
        } catch (e) {
          if (!(e instanceof ProposalError)) throw e
        }
      }
      return answer({
        headline: row.headline as string,
        summary: `${row.confidence as string} confidence.`,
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
      const points: Point[] = [
        ...ex
          .filter((e) => e.role === 'main' || e.role === 'secondary')
          .map((e): Point => ({
            type: 'observation',
            text: `${e.exercise as string}: ${e.sets as string}`,
            evidence: [ref],
          })),
        ...(data.leftOut as Row[]).slice(0, 3).map((l): Point => ({
          type: 'observation',
          text: `Left out: ${l.exercise as string}${l.what && l.what !== l.exercise ? ` (${l.what as string})` : ''} — ${l.reason as string}`,
          evidence: [ref],
        })),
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
      const data = await read('get_exercise_supports', { lift: p.lift })
      const supports = (data?.supports as Row[] | undefined) ?? []
      const points = supports.slice(0, 6).map((s): Point => ({
        type: 'observation',
        text: `${s.exercise as string}${s.phase ? ` — often used for ${String(s.phase).replace('-', ' ')}` : ''} (evidence: ${s.evidence as string}).`,
        evidence: [s.ref as string],
      }))
      return answer({
        headline: supports.length
          ? `${supports.length} exercises are commonly used to support this lift.`
          : 'No curated support relationships for this lift.',
        points,
      })
    }
    case 'compare-blocks': {
      const weeks = p.weeks as number
      const data = await read('compare_blocks', { weeks })
      if (!data)
        return answer({ kind: 'insufficient-data', headline: 'Not enough training to compare.' })
      const ref = data.ref as string
      const a = data.recent as Row
      const b = data.previous as Row
      const points: Point[] = [
        {
          type: 'observation',
          text: `Sessions: ${a.sessions as number} vs ${b.sessions as number}. Hard sets: ${a.hardSets as number} vs ${b.hardSets as number}.`,
          evidence: [ref],
        },
        ...Object.entries(a.lifts as Record<string, Row>).map(([lift, v]): Point => ({
          type: 'observation',
          text: `${lift}: best estimate ${(v.bestEstimatedMax as string) ?? '—'} vs ${((b.lifts as Record<string, Row>)[lift]?.bestEstimatedMax as string) ?? '—'}.`,
          evidence: [ref],
        })),
        { type: 'uncertainty', text: data.note as string, evidence: [ref] },
      ]
      return answer({ headline: `Last ${weeks} weeks compared with the ${weeks} before.`, points })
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
      const points: Point[] = (data.exercises as Row[]).slice(0, 6).map((e): Point => ({
        type: 'observation',
        text: `${e.exercise as string}: ${(e.sets as Row[]).length} sets, ${e.hardSets as number} hard.`,
        evidence: [ref, ...(e.sets as Row[]).slice(0, 2).map((s) => s.ref as string)],
      }))
      return answer({
        headline: `${data.title as string}: ${data.durationMinutes as number} of ${data.timeBudgetMinutes as number} planned minutes, ${data.hardSets as number} hard sets.`,
        points,
      })
    }
    case 'explain-exposure': {
      const data = await read('get_tendon_exposure')
      const areas = (data?.areas as Row[] | undefined) ?? []
      const notable = areas.filter((a) => a.differsFromUsual)
      const points = (notable.length ? notable : areas.slice(0, 3)).slice(0, 6).map((a): Point => ({
        type: 'observation',
        text: `${a.area as string}: ${a.status as string} (${a.last7DaysUnits as number} units in 7 days${a.baselineWeeklyUnits !== null ? ` vs ~${a.baselineWeeklyUnits as number} usual` : ''}).`,
        evidence: [a.ref as string],
      }))
      return answer({
        headline: notable.length
          ? `${notable.length} area${notable.length === 1 ? '' : 's'} differ from usual this week.`
          : 'Tendon load is in your usual range.',
        summary: 'A qualitative proxy from exercise tags, not tendon force.',
        points,
      })
    }
    case 'full-review': {
      // The ranked answer with its one change first, then a line on what else matters.
      const points: Point[] = []
      const ranked = await read('get_limiters')
      const [top, ...rest] = (ranked?.findings as Row[] | undefined) ?? []
      const state = ranked?.state as LimiterAnswer['state'] | undefined
      const good = (ranked?.goingWell as LimiterAnswer['good'] | undefined) ?? []
      const unclear = (ranked?.notClearYet as LimiterAnswer['unclear'] | undefined) ?? []
      const eachLift = [...good, ...unclear].map((g) => sentence(`${LIFT_NAMES[g.lift]}: ${lowerFirst(g.text)}`)).join(' ')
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
      const area = tendon.find((x) => x.differsFromUsual)
      if (area) points.push({ type: 'uncertainty', text: `${area.area as string}: ${area.status as string}.`, evidence: [area.ref as string] })
      const program = await read('get_program')
      const week = program?.thisWeek as Row | null | undefined
      if (week)
        points.push({
          type: 'observation',
          text: `Plan: ${week.message as string}`,
          evidence: program?.active ? [(program.active as Row).ref as string] : [],
        })
      return answer({
        headline: top
          ? sentence(top.title as string)
          : state === 'trying'
            ? ranked!.waitingFor === 'lighter-week'
              ? 'Your lighter week comes first. After it, APEX judges your stalled lifts again.'
              : 'A change for your stalled lifts is already running. Give it time.'
            : state === 'on-track'
              ? unclear.length
                ? 'Nothing stands out so far, but not every lift is clear yet.'
                : 'Nothing is holding you back right now. Keep going.'
              : 'There isn’t enough logged yet to say what holds you back.',
        summary: top
          ? `${top.whyThisComesHere as string}${state !== 'improve' ? '' : good.length && !unclear.length ? ' Your lifts are still going up, so this is about getting more out of your training.' : unclear.length ? ` ${eachLift}` : ''}`
          : eachLift,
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
            text: `${o.exercise as string} — ${((o.why as string[]) ?? []).join(', ') || 'similar movement'}${o.holdLoads ? ' (hold loads)' : ''}.`,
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
              .map((c): Point => ({ type: 'recommendation', text: c, evidence: [ref] })),
            // A caution is safety advice, not uncertainty.
            ...(info.cautions as string[])
              .slice(0, 1)
              .map((c): Point => ({ type: 'recommendation', text: `Safety: ${c}`, evidence: [ref] })),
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
        headline: `${info.name as string}: load comes from your recent comparable sets and plan progression.`,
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
      const data = await read('get_strength_trends', p.lift ? { lifts: [p.lift] } : {})
      const rows = (data?.lifts as Row[] | undefined) ?? []
      return answer({
        headline: rows.length
          ? 'Trends from your comparable sessions.'
          : 'No comparable sessions yet.',
        points: rows.map((r): Point => {
          const t = r.trendPerWeek as Row
          return {
            type: 'observation',
            text: `${r.lift as string}: estimate ${(r.estimatedMax as string) ?? '—'}, ${t.slope ? `${t.slope as string}/week (range ${t.low as string} to ${t.high as string})` : `trend: ${(t.reason as string) ?? 'not enough data'}`} over ${r.comparableSessions as number} sessions.`,
            evidence: [r.ref as string],
          }
        }),
      })
    }
    case 'forecast': {
      const rows = goalRows(await read('get_goal_status')).filter((g) => g.target)
      const basis = rows.flatMap((g) => (g.forecastBasis ? [{ type: 'uncertainty' as const, text: g.forecastBasis as string, evidence: [g.ref as string] }] : []))
      return answer({
        headline: 'When your strength goals are likely: a forecast, not a promise.',
        summary: 'It blends your own trend with what lifters at your level usually gain, and gets sharper as you log.',
        points: [
          ...rows.map((g): Point => ({ type: 'hypothesis', text: `${g.title as string}: ${lowerFirst(g.outlook as string)}. ${(g.facts as string[]).filter((f) => /^(Even odds|Needed|Expected)/.test(f)).map(sentence).join(' ')}`.trim(), evidence: [g.ref as string] })),
          ...basis.filter((p, i) => basis.findIndex((q) => q.text === p.text) === i),
        ].slice(0, 8),
      })
    }
    case 'review-conditioning': {
      const data = await read('get_tendon_exposure')
      const areas = (data?.areas as Row[] | undefined) ?? []
      const targeted = areas.filter((a) => (a.targetedLast7 as number) > 0)
      return answer({
        headline: targeted.length
          ? `Targeted work reached ${targeted.length} area${targeted.length === 1 ? '' : 's'} this week.`
          : 'No targeted tendon work in the last 7 days.',
        points: areas
          .slice(0, 6)
          .map((a): Point => ({
            type: (a.targetedLast7 as number) > 0 ? 'observation' : 'recommendation',
            text: `${a.area as string}: ${(a.targetedLast7 as number) > 0 ? `${a.targetedLast7 as number} targeted units` : 'no targeted work — a short isometric or slow-tempo set helps'} (${a.status as string}).`,
            evidence: [a.ref as string],
          })),
      })
    }
    case 'safety-check': {
      const data = await read('get_recovery_profile')
      const rules = (data?.safetyRules as Row[] | undefined) ?? []
      return answer({
        kind: rules.some((r) => r.level === 'urgent' || r.level === 'stop')
          ? 'safety-notice'
          : 'evidence-report',
        headline: rules.length
          ? `${rules.length} safety rule${rules.length === 1 ? '' : 's'} active.`
          : 'No active safety rules.',
        summary:
          'APEX applies conservative rules and does not diagnose. Sudden pain, a pop, major weakness or numbness: stop and get checked.',
        points: rules.map((r): Point => ({
          type: r.level === 'urgent' || r.level === 'stop' ? 'recommendation' : 'observation',
          text: `${r.area as string}: ${r.level as string}${r.clinicianReview ? ' — consider a clinician review' : ''}.`,
          evidence: [],
        })),
      })
    }
    case 'compare-plans': {
      const data = await read('get_program')
      const active = data?.active as Row | null | undefined
      const days = data?.athleteDaysPerWeek as number | null
      const options = ((data?.templates as Row[] | undefined) ?? []).filter(
        (t) => days === null || (t.daysPerWeek as number) <= days,
      )
      return answer({
        headline: active ? `You are on ${active.name as string}.` : 'No weekly plan yet.',
        summary: 'Open Plan to preview any option; changes need your confirmation.',
        points: options
          .slice(0, 5)
          .map((t): Point => ({
            type: 'observation',
            text: `${t.name as string} (${t.daysPerWeek as number} days, ${t.level as string}): ${t.description as string}`,
            evidence: active ? [active.ref as string] : [],
          })),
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
        inconclusive: 'Keep collecting sessions, or decide on preference — the data cannot tell yet.',
        insufficient: 'Not enough sessions yet; review at the due date.',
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
