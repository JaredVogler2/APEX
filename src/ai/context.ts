/**
 * Builds minimized, category-tagged context from local data. Pure: no I/O. Identifiers (names,
 * record IDs, exact timestamps) are omitted; dates become relative ("3 days ago"); free text is
 * only included under the separate "notes" category.
 */
import type { Dashboard } from '../domain/analytics/dashboard'
import type { LiftGroup } from '../domain/strength/goals'
import { formatMass, type MassUnit } from '../domain/units/mass'
import { REGION_LABEL, type RegionId } from '../domain/body/regions'
import type { Consent, ContextFragment } from './consent'

export interface ContextSymptom {
  at: number
  region: RegionId
  side: string | null
  pain: number
  quality: string | null
  redFlagCount: number
  note?: string
}

export interface ContextInput {
  now: number
  unit: MassUnit
  dashboard: Dashboard | null
  profile: {
    experience: string
    trainingDaysPerWeek: number | null
    sessionMinutes: number
    dotsCategory: 'male' | 'female' | null
    heightCm: number | null
    limitationsNote?: string
  } | null
  symptoms: readonly ContextSymptom[]
  /** True when the open database is the isolated demo database. */
  demo: boolean
}

const LIFT_NAME: Record<LiftGroup, string> = {
  squat: 'Squat',
  bench: 'Bench press',
  deadlift: 'Deadlift',
}
const DAY = 86_400_000

function ago(now: number, at: number): string {
  const d = Math.max(0, Math.floor((now - at) / DAY))
  return d === 0 ? 'today' : d === 1 ? '1 day ago' : `${d} days ago`
}

function trainingFragment(input: ContextInput): ContextFragment | null {
  const d = input.dashboard
  if (!d || d.totalSessions === 0) return null
  const m = (kg: number | null) => formatMass(kg, input.unit, { decimals: 0 })
  const lines: string[] = []
  const recent = d.weeks.slice(-4)
  if (recent.length) {
    const sessions = recent.reduce((s, w) => s + w.sessions, 0)
    const hard = recent.reduce((s, w) => s + w.hardSets, 0)
    lines.push(`Last ${recent.length} weeks: ${sessions} sessions, ${hard} hard sets.`)
    lines.push(
      `Hard sets per week (squat/bench/deadlift/other): ${recent
        .map(
          (w) =>
            `${w.hardSetsByLift.squat}/${w.hardSetsByLift.bench}/${w.hardSetsByLift.deadlift}/${w.hardSetsByLift.other}`,
        )
        .join(', ')}.`,
    )
  }
  lines.push(`Total logged sessions: ${d.totalSessions}. Weekly streak: ${d.streakWeeks}.`)
  for (const l of d.lifts) {
    if (!l.now && l.bestSingleAllTime === null) continue
    const slope =
      l.trend.status === 'ok' && l.trend.slopePerWeek !== null
        ? `${l.trend.slopePerWeek >= 0 ? '+' : ''}${formatMass(l.trend.slopePerWeek, input.unit, { decimals: 1 })}/week`
        : 'not enough data for a trend'
    lines.push(
      `${LIFT_NAME[l.lift]}: estimated max ${m(l.now?.kg ?? null)}${l.now?.from === 'entered' ? ' (from a set entered at setup, nothing logged yet)' : l.now && !l.now.recent ? ' (from more than eight weeks ago)' : ''}, best actual single ${m(l.bestSingleAllTime)}, trend ${slope}${l.targetKg !== null ? `, target ${m(l.targetKg)}` : ''}.`,
    )
  }
  for (const g of d.goals) {
    lines.push(
      `Goal “${g.title}”: target ${m(g.targetKg)}, achieved ${g.achieved ? 'yes' : 'no'}${g.remainingKg !== null ? `, remaining ${m(g.remainingKg)}` : ''}${g.estimatedTotalKg !== null ? `, estimated total ${m(g.estimatedTotalKg)}` : ''}.`,
    )
  }
  lines.push('Estimated maxes are estimates, not lifts actually performed.')
  return { category: 'training', title: 'Training summary', body: lines.join('\n') }
}

function recoveryFragment(input: ContextInput): ContextFragment | null {
  const recent = input.symptoms.filter((s) => input.now - s.at <= 14 * DAY)
  if (!recent.length)
    return {
      category: 'recovery',
      title: 'Recovery',
      body: 'No symptoms reported in the last 14 days.',
    }
  const lines = recent
    .slice()
    .sort((a, b) => b.at - a.at)
    .slice(0, 20)
    .map(
      (s) =>
        `${REGION_LABEL[s.region]}${s.side && s.side !== 'center' ? ` (${s.side})` : ''}: pain ${s.pain}/10${s.quality ? `, ${s.quality}` : ''}, ${ago(input.now, s.at)}${s.redFlagCount ? `, ${s.redFlagCount} red-flag answer(s)` : ''}.`,
    )
  return { category: 'recovery', title: 'Recovery (last 14 days)', body: lines.join('\n') }
}

function profileFragment(input: ContextInput): ContextFragment | null {
  const p = input.profile
  if (!p) return null
  const d = input.dashboard
  const lines = [
    `Experience: ${p.experience}.`,
    `Schedule: ${p.trainingDaysPerWeek ?? 'unspecified'} days/week, ${p.sessionMinutes}-minute sessions.`,
    `Units: ${input.unit}.`,
  ]
  if (d?.body.currentKg != null)
    lines.push(`Body weight (trend): ${formatMass(d.body.currentKg, input.unit)}.`)
  if (p.heightCm != null) lines.push(`Height: ${Math.round(p.heightCm)} cm.`)
  if (p.dotsCategory) lines.push(`Strength-standard category: ${p.dotsCategory}.`)
  return { category: 'profile', title: 'Profile', body: lines.join('\n') }
}

function notesFragment(input: ContextInput): ContextFragment | null {
  const notes: string[] = []
  if (input.profile?.limitationsNote) notes.push(`Limitations: ${input.profile.limitationsNote}`)
  for (const s of input.symptoms.filter((x) => x.note && input.now - x.at <= 14 * DAY).slice(0, 10))
    notes.push(`${REGION_LABEL[s.region]} (${ago(input.now, s.at)}): ${s.note}`)
  if (!notes.length) return null
  return { category: 'notes', title: 'Notes', body: notes.join('\n') }
}

/** Fragments for the allowed categories only. Demo data is labelled as such. */
export function buildContext(input: ContextInput, consent: Consent): ContextFragment[] {
  const out: ContextFragment[] = []
  const add = (f: ContextFragment | null) => {
    if (f && consent[f.category])
      out.push(input.demo ? { ...f, body: `[Demo data — made-up example athlete]\n${f.body}` } : f)
  }
  if (consent.training) add(trainingFragment(input))
  if (consent.recovery) add(recoveryFragment(input))
  if (consent.profile) add(profileFragment(input))
  if (consent.notes) add(notesFragment(input))
  return out
}
