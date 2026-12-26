/**
 * Symptom-aware safety gates. Conservative product rules — not a diagnosis, not a rehab protocol.
 * Safety always outranks goals: these constraints can only remove or hold work, never add it.
 *
 *   urgent  systemic signs (chest pain, fainting, breathing trouble) or a pop with loss of
 *           function / severe weakness, or numbness with rapid swelling → stop training, seek
 *           urgent care.
 *   stop    sudden pop, severe weakness, loss of function, numbness, worsening, sharp pain ≥ 4,
 *           or any pain ≥ 7 → stop loading the affected area; get it evaluated.
 *   caution pain 3–6 or notable stiffness → hold loads for the area (no progression); check again.
 *   monitor pain 1–2 → train, keep checking in.
 * A stop/urgent flag stays active until a later check-in for that region shows pain ≤ 2 with no
 * red flags. Caution lapses after 7 days without new symptoms. Repeated or lasting symptoms
 * (≥ 3 check-ins with pain ≥ 3 spanning ≥ 14 days) prompt a clinician review.
 */
import { REGION_LABEL, REGION_TISSUES, TISSUE_LABEL, type RegionId, type TissueId } from '../body/regions'
import type { CatalogExercise, ExposureLevel } from '../catalog/types'
import { dayNumber, type LocalDate } from '../time/time'

export type SafetyLevel = 'none' | 'monitor' | 'caution' | 'stop' | 'urgent'
const RANK: Record<SafetyLevel, number> = { none: 0, monitor: 1, caution: 2, stop: 3, urgent: 4 }

export interface SymptomLike {
  id: string
  at: number
  localDate: LocalDate
  region: RegionId
  pain: number
  quality: 'ache' | 'sharp' | 'stiffness' | 'burning' | 'tingling' | 'other' | null
  morningStiffnessMin: number | null
  redFlags: {
    suddenPop: boolean
    severeWeakness: boolean
    lossOfFunction: boolean
    numbness: boolean
    rapidSwelling: boolean
    worsening: boolean
    systemic: boolean
  }
  deletedAt: number | null
}

export interface RestrictionLike {
  id: string
  regions: readonly RegionId[]
  exerciseIds: readonly string[]
  patterns: readonly string[]
  rule: 'avoid' | 'no-progression' | 'max-load' | 'rom-limit'
  maxLoadKg: number | null
  startsOn: LocalDate
  reviewOn: LocalDate | null
  active: boolean
  origin: 'clinician' | 'self'
  deletedAt: number | null
}

export function classifySymptom(s: SymptomLike): SafetyLevel {
  const f = s.redFlags
  if (f.systemic || ((f.suddenPop || f.numbness) && (f.lossOfFunction || f.severeWeakness)) || (f.numbness && f.rapidSwelling)) return 'urgent'
  if (f.suddenPop || f.severeWeakness || f.lossOfFunction || f.numbness || f.worsening || s.pain >= 7 || (s.quality === 'sharp' && s.pain >= 4)) return 'stop'
  if (s.pain >= 3 || (s.morningStiffnessMin !== null && s.morningStiffnessMin >= 30)) return 'caution'
  if (s.pain >= 1 || s.quality === 'stiffness') return 'monitor'
  return 'none'
}

export interface RegionState {
  region: RegionId
  level: SafetyLevel
  since: LocalDate
  symptomIds: string[]
  clinicianReview: boolean
}

export interface SafetyMessage {
  level: SafetyLevel
  region: RegionId | null
  title: string
  body: string
}

export interface SafetyConstraints {
  level: SafetyLevel
  regions: RegionState[]
  /** Tissue → highest exposure level still allowed ('none' = do not load). */
  tissueLimits: Map<TissueId, ExposureLevel | 'none'>
  /** Tissues whose loads must not progress (hold or reduce). */
  holdTissues: Set<TissueId>
  blockedExerciseIds: Set<string>
  holdExerciseIds: Set<string>
  maxLoadByExercise: Map<string, number>
  blockedPatterns: Set<string>
  trainingBlocked: boolean
  messages: SafetyMessage[]
  evidence: string[]
}

const CAUTION_DAYS = 7

export function evaluateSafety(symptoms: readonly SymptomLike[], restrictions: readonly RestrictionLike[], asOf: LocalDate): SafetyConstraints {
  const live = symptoms.filter((s) => s.deletedAt === null && dayNumber(s.localDate) <= dayNumber(asOf)).sort((a, b) => a.at - b.at || a.id.localeCompare(b.id))
  const byRegion = new Map<RegionId, SymptomLike[]>()
  for (const s of live) byRegion.set(s.region, [...(byRegion.get(s.region) ?? []), s])
  const regions: RegionState[] = []
  let systemic = false
  for (const [region, list] of byRegion) {
    let state: RegionState | null = null
    for (const s of list) {
      const lvl = classifySymptom(s)
      if (s.redFlags.systemic && dayNumber(asOf) - dayNumber(s.localDate) <= 1) systemic = true
      const cur = state as RegionState | null // assertion avoids circular loop narrowing
      if (cur && RANK[cur.level] >= RANK.stop) {
        // Stop/urgent resolve only with a calm follow-up.
        if (lvl === 'none' || (lvl === 'monitor' && s.pain <= 2)) state = null
        else if (RANK[lvl] > RANK[cur.level]) state = { ...cur, level: lvl, symptomIds: [...cur.symptomIds, s.id] }
        else state = { ...cur, symptomIds: [...cur.symptomIds, s.id] }
        continue
      }
      if (lvl === 'none') {
        state = null
        continue
      }
      state = state && RANK[state.level] >= RANK[lvl] ? { ...state, symptomIds: [...state.symptomIds, s.id] } : { region, level: lvl, since: s.localDate, symptomIds: [...(state?.symptomIds ?? []), s.id], clinicianReview: false }
    }
    if (!state) continue
    const lastDate = list[list.length - 1]!.localDate
    if (RANK[state.level] <= RANK.caution && dayNumber(asOf) - dayNumber(lastDate) > CAUTION_DAYS) continue
    const painful = list.filter((s) => s.pain >= 3)
    state.clinicianReview = RANK[state.level] >= RANK.stop || (painful.length >= 3 && dayNumber(painful[painful.length - 1]!.localDate) - dayNumber(painful[0]!.localDate) >= 14)
    regions.push(state)
  }

  const tissueLimits = new Map<TissueId, ExposureLevel | 'none'>()
  const holdTissues = new Set<TissueId>()
  const tighten = (t: TissueId, lim: ExposureLevel | 'none') => {
    const order = { none: 0, low: 1, moderate: 2, high: 3 }
    const cur = tissueLimits.get(t)
    if (cur === undefined || order[lim] < order[cur]) tissueLimits.set(t, lim)
  }
  const messages: SafetyMessage[] = []
  for (const r of regions) {
    const tissues = REGION_TISSUES[r.region]
    const name = REGION_LABEL[r.region].toLowerCase()
    if (r.level === 'urgent') {
      tissues.forEach((t) => tighten(t, 'none'))
      messages.push({ level: 'urgent', region: r.region, title: 'Stop and get urgent care', body: `Your check-in for the ${name} included signs that need prompt medical attention. Stop training. For chest pain, fainting or trouble breathing, call emergency services now.` })
    } else if (r.level === 'stop') {
      tissues.forEach((t) => tighten(t, 'none'))
      messages.push({ level: 'stop', region: r.region, title: `Stop loading the ${name}`, body: `Exercises that load the ${name} are paused. Sharp, sudden or worsening pain, a pop, weakness or numbness should be evaluated by a clinician before loading it again. APEX can't diagnose what's going on.` })
    } else if (r.level === 'caution') {
      tissues.forEach((t) => {
        tighten(t, 'moderate')
        holdTissues.add(t)
      })
      messages.push({ level: 'caution', region: r.region, title: `Hold loads for the ${name}`, body: `No load increases for exercises that load the ${name} until a check-in shows it settling. Choose lower-exposure options where possible and check in again tomorrow.` })
    }
    if (r.clinicianReview && r.level !== 'urgent') {
      messages.push({ level: 'caution', region: r.region, title: `Consider a clinician review for the ${name}`, body: 'Symptoms have been significant or have kept coming back. A clinician can assess it; you can enter any restrictions they give you in APEX.' })
    }
  }

  const blockedExerciseIds = new Set<string>()
  const holdExerciseIds = new Set<string>()
  const maxLoadByExercise = new Map<string, number>()
  const blockedPatterns = new Set<string>()
  for (const r of restrictions) {
    if (r.deletedAt !== null || !r.active) continue
    if (dayNumber(r.startsOn) > dayNumber(asOf)) continue
    if (r.rule === 'avoid') {
      r.exerciseIds.forEach((id) => blockedExerciseIds.add(id))
      r.patterns.forEach((p) => blockedPatterns.add(p))
      r.regions.forEach((reg) => REGION_TISSUES[reg].forEach((t) => tighten(t, 'none')))
    } else if (r.rule === 'no-progression') {
      r.exerciseIds.forEach((id) => holdExerciseIds.add(id))
      r.regions.forEach((reg) => REGION_TISSUES[reg].forEach((t) => holdTissues.add(t)))
    } else if (r.rule === 'max-load' && r.maxLoadKg !== null) {
      r.exerciseIds.forEach((id) => maxLoadByExercise.set(id, Math.min(maxLoadByExercise.get(id) ?? Infinity, r.maxLoadKg!)))
    }
    if (r.reviewOn && dayNumber(r.reviewOn) <= dayNumber(asOf)) {
      messages.push({ level: 'monitor', region: r.regions[0] ?? null, title: 'Restriction review date reached', body: `A ${r.origin === 'clinician' ? 'clinician' : 'self-set'} restriction is due for review. Keep following it until it's updated.` })
    }
  }

  const level = regions.reduce<SafetyLevel>((m, r) => (RANK[r.level] > RANK[m] ? r.level : m), 'none')
  const order: Record<SafetyLevel, number> = { urgent: 0, stop: 1, caution: 2, monitor: 3, none: 4 }
  return {
    level,
    regions,
    tissueLimits,
    holdTissues,
    blockedExerciseIds,
    holdExerciseIds,
    maxLoadByExercise,
    blockedPatterns,
    trainingBlocked: systemic || regions.some((r) => r.level === 'urgent'),
    messages: messages.sort((a, b) => order[a.level] - order[b.level]),
    evidence: regions.flatMap((r) => r.symptomIds),
  }
}

export type CheckCause = 'urgent' | 'restriction' | 'paused' | 'caution'

export interface ExerciseCheck {
  mode: 'ok' | 'hold' | 'blocked'
  /** Most serious reason for a block (urgent > restriction > paused > caution); null when not blocked. */
  cause: CheckCause | null
  reasons: string[]
  maxLoadKg: number | null
}

const LVL = { none: 0, low: 1, moderate: 2, high: 3 } as const

/** The area with a check-in that keeps this exercise out; null when a restriction does. */
export function soreArea(ex: CatalogExercise, c: SafetyConstraints): RegionId | null {
  if (checkExercise(ex, c).cause === 'restriction') return null
  const over = new Set(ex.tissues.filter((t) => c.tissueLimits.has(t.id) && LVL[t.level] > LVL[c.tissueLimits.get(t.id)!]).map((t) => t.id))
  return c.regions.find((r) => RANK[r.level] >= RANK.caution && REGION_TISSUES[r.region].some((t) => over.has(t)))?.region ?? null
}

/** How the constraints apply to one exercise. Blocked beats hold beats ok. */
export function checkExercise(ex: CatalogExercise, c: SafetyConstraints): ExerciseCheck {
  if (c.trainingBlocked) return { mode: 'blocked', cause: 'urgent', reasons: ['Training paused: urgent symptoms reported.'], maxLoadKg: null }
  const reasons: string[] = []
  let cause: CheckCause | null = null
  const raise = (k: CheckCause) => {
    const order: CheckCause[] = ['caution', 'paused', 'restriction', 'urgent']
    if (cause === null || order.indexOf(k) > order.indexOf(cause)) cause = k
  }
  if (c.blockedExerciseIds.has(ex.id)) {
    reasons.push('Restricted: avoid this exercise')
    raise('restriction')
  }
  if (c.blockedPatterns.has(ex.pattern)) {
    reasons.push('Restricted movement pattern')
    raise('restriction')
  }
  for (const t of ex.tissues) {
    const lim = c.tissueLimits.get(t.id)
    if (lim !== undefined && LVL[t.level] > LVL[lim]) {
      reasons.push(lim === 'none' ? `Loads a paused area: ${TISSUE_LABEL[t.id].toLowerCase()}` : `High load on a cautioned area: ${TISSUE_LABEL[t.id].toLowerCase()}`)
      raise(lim === 'none' ? 'paused' : 'caution')
    }
  }
  if (reasons.length) return { mode: 'blocked', cause, reasons, maxLoadKg: null }
  const hold = c.holdExerciseIds.has(ex.id) || ex.tissues.some((t) => c.holdTissues.has(t.id))
  return { mode: hold ? 'hold' : 'ok', cause: null, reasons: hold ? ['Hold loads: symptoms or a no-progression restriction'] : [], maxLoadKg: c.maxLoadByExercise.get(ex.id) ?? null }
}
