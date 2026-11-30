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
import { buildIntervention, buildWorkout, ProposalError, ProposalStore } from './proposals'
import { runTool, toolCategory, TOOL_NAMES, type ToolName } from './tools'
import { planSession } from '../domain/planner/generate'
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

const lowerFirst = (t: string) => (/^[A-Z][a-z]/.test(t) ? t[0]!.toLowerCase() + t.slice(1) : t)
/** Ends with exactly one full stop (no "..", no stop after "?" or "!"). */
const sentence = (t: string) => (/[.!?]$/.test(t.trim()) ? t.trim() : `${t.trim()}.`)

export async function localAnswer(call: IntentCall, env: CoachEnv): Promise<LocalResult> {
  const local: CoachEnv = { ...env, consent: ALL }
  const registry = new EvidenceRegistry()
  const proposals = new ProposalStore()
  const sharedCategories = new Set<DataCategory>()
  const read = async (name: ToolName, input: Row = {}): Promise<Row | null> => {
    const r = await runTool(name, input, TOOL_NAMES, local, { proposals })
    if (!r.ok || !r.result) return null
    sharedCategories.add(toolCategory(name))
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
          text: `${opts[0].title as string}. Test: ${opts[0].test as string} (review in ${opts[0].reviewDays as number} days).`,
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
      const data = await read('get_goal_status')
      const goals = (data?.goals as Row[] | undefined) ?? []
      const points = goals.map((g): Point => ({
        type: 'observation',
        text: g.achieved
          ? `${g.title as string}: achieved (${g.achievedValue as string}).`
          : `${g.title as string}: ${g.remaining ? `${g.remaining as string} to go` : 'no confirmed result yet'}${g.estimatedTotalFromEstimates ? `; estimates put you at ${g.estimatedTotalFromEstimates as string}` : ''}.`,
        evidence: [g.ref as string, ...((g.qualifyingSets as string[]) ?? []).slice(0, 3)],
      }))
      return answer({
        headline: goals.length
          ? `${goals.filter((g) => g.achieved).length} of ${goals.length} goals achieved.`
          : 'No goals set yet.',
        summary: 'Goals count confirmed singles only; estimates are shown separately.',
        points,
      })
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
      const notable = areas.filter(
        (a) => !['In usual range', 'No recent data'].includes(a.status as string),
      )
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
      // Cross-data review on this device: the most important finding from each area, ranked.
      const points: Point[] = []
      const plateaus = ((await read('detect_plateaus'))?.lifts as Row[] | undefined) ?? []
      for (const r of plateaus.filter((x) => x.status === 'plateau' || x.status === 'regression'))
        points.push({
          type: 'observation',
          text: `${r.headline as string}`,
          evidence: [r.ref as string, ...(r.recentPoints as string[]).slice(-2)],
        })
      const goals = ((await read('get_goal_status'))?.goals as Row[] | undefined) ?? []
      for (const g of goals.filter((x) => !x.achieved).slice(0, 2))
        points.push({
          type: 'observation',
          text: `${g.title as string}: ${g.remaining ? `${g.remaining as string} to go` : 'no confirmed result yet'}${g.estimatedTotalFromEstimates ? ` (estimates: ${g.estimatedTotalFromEstimates as string})` : ''}.`,
          evidence: [g.ref as string],
        })
      const work = await read('get_muscle_workload')
      const regions = ((work?.regions as Row[] | undefined) ?? []).filter(
        (r) => r.status === 'red' || r.weakSpotHypothesis,
      )
      for (const r of regions.slice(0, 2))
        points.push({
          type: 'hypothesis',
          text: sentence(
            `${(r.name as string | undefined) ?? String(r.region)} — ${lowerFirst((r.reasons as string[])[0] ?? 'below its typical range')}`,
          ),
          evidence: [r.ref as string],
        })
      const tendon = ((await read('get_tendon_exposure'))?.areas as Row[] | undefined) ?? []
      for (const a of tendon
        .filter((x) => !['In usual range', 'No recent data'].includes(x.status as string))
        .slice(0, 2))
        points.push({
          type: 'uncertainty',
          text: `${a.area as string}: ${a.status as string} this week.`,
          evidence: [a.ref as string],
        })
      const top = plateaus.find(
        (x) =>
          (x.status === 'plateau' || x.status === 'regression') && (x.safeOptions as Row[]).length,
      )
      if (top) {
        const o = (top.safeOptions as Row[])[0]!
        points.push({
          type: 'recommendation',
          text: `${top.lift as string}: ${o.title as string}. Test: ${o.test as string}.`,
          evidence: [top.ref as string],
        })
        try {
          proposals.add(
            buildIntervention(local, {
              lift: top.lift as 'bench' | 'squat' | 'deadlift',
              kind: o.kind as string,
              reason: 'Top-ranked safe option from the on-device review.',
            }),
          )
        } catch (e) {
          if (!(e instanceof ProposalError)) throw e
        }
      }
      const findings = points.length
      const program = await read('get_program')
      const week = program?.thisWeek as Row | null | undefined
      if (week)
        points.push({
          type: 'observation',
          text: `Plan: ${week.message as string}`,
          evidence: program?.active ? [(program.active as Row).ref as string] : [],
        })
      return answer({
        headline: points.length
          ? `${findings} thing${findings === 1 ? '' : 's'} stand out across your training.`
          : 'Nothing stands out — training looks on track.',
        summary:
          'On-device review of trends, plateaus, workload, tendon load, goals and your plan.',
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
      const active = await read('get_active_session')
      if (!active || active.active === false)
        return answer({ kind: 'insufficient-data', headline: 'No workout is in progress.' })
      const ref = active.ref as string
      const remaining = ((active.exercises as Row[]) ?? []).filter(
        (x) => x.status === 'pending' || x.status === 'active',
      )
      const order: Record<string, number> = { accessory: 0, secondary: 1, resilience: 2, main: 3 }
      const sorted = [...remaining].sort(
        (a, b) => (order[a.role as string] ?? 0) - (order[b.role as string] ?? 0),
      )
      const skip = sorted.filter((x) => x.role === 'accessory')
      const keep = remaining.filter((x) => !skip.includes(x))
      return answer({
        headline: skip.length
          ? `Skip ${skip.map((x) => x.exercise as string).join(', ')}; keep the rest.`
          : 'Keep what is left; trim back-off sets if needed.',
        summary: `About ${minutes} minutes left. Warm-ups, rests and safety work stay.`,
        points: [
          ...keep.map((x): Point => ({
            type: 'recommendation',
            text: `Keep ${x.exercise as string} (${x.role as string}).`,
            evidence: [ref],
          })),
          ...skip.map((x): Point => ({
            type: 'recommendation',
            text: `Skip ${x.exercise as string} today (optional accessory).`,
            evidence: [ref],
          })),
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
            text: `${r.lift as string}: estimate ${(r.latestEstimatedMax as string) ?? '—'}, ${t.slope ? `${t.slope as string}/week (range ${t.low as string} to ${t.high as string})` : `trend: ${(t.reason as string) ?? 'not enough data'}`} over ${r.comparableSessions as number} sessions.`,
            evidence: [r.ref as string],
          }
        }),
      })
    }
    case 'forecast': {
      const data = await read('get_strength_trends')
      const rows = ((data?.lifts as Row[] | undefined) ?? []).filter((r) => r.forecast)
      return answer({
        headline: 'Scenario ranges if current trends continued — not promises.',
        points: rows.map((r): Point => ({
          type: 'uncertainty',
          text: `${r.lift as string}: ${(r.forecast as Row).note as string}`,
          evidence: [r.ref as string],
        })),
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
