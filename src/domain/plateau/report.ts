/**
 * Lift-level plateau report (observed status → hypotheses → ranked options) and the typed,
 * minimal diagnostic context handed to the coach model. The context contains numbers, labels and
 * record IDs only — no free-text notes — and is deterministic for the same inputs.
 */
import { analyzeSeries, reviewDate, SYMPTOM_HEADLINE, SYMPTOM_REASON, type PlateauAnalysis, type PlateauConfig, type PlateauContext, type SeriesInput } from './engine'
import { diagnose, type DiagnosisInput, type EvidenceItem, type Hypothesis, type LiftKey } from './diagnose'
import { rankInterventions, type InterventionKind, type InterventionOption, type OptionRules } from './interventions'
import type { LocalDate } from '../time/time'

export interface PlateauReport {
  lift: LiftKey
  asOf: LocalDate
  analysis: PlateauAnalysis
  hypotheses: Hypothesis[]
  options: InterventionOption[]
  recommended: InterventionOption | null
  reviewOn: LocalDate | null
  safety: 'ok' | 'hold' | 'blocked'
  /** The first choice, when the athlete's workouts are too short for it (onPlan.ts). */
  needsTime?: { kind: InterventionKind; title: string; minutes: number }
}

export interface ReportInput extends Omit<DiagnosisInput, 'analysis' | 'points' | 'weeks' | 'lighterWeeks'> {
  context: PlateauContext
  safety: 'ok' | 'hold' | 'blocked'
  rejected?: readonly InterventionKind[]
  active?: readonly InterventionKind[]
  failed?: readonly InterventionKind[]
  rules?: OptionRules
  config?: Partial<PlateauConfig>
}

export function plateauReport(points: readonly SeriesInput[], input: ReportInput): PlateauReport {
  const analysis = analyzeSeries(points, input.asOf, input.context, input.config)
  const hypotheses = diagnose({ ...input, points, analysis, weeks: input.context.weeks ?? [], lighterWeeks: input.context.lighterWeeks })
  const total = Object.values(input.sticking).reduce((a, b) => a + b, 0)
  const top = Object.entries(input.sticking).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]
  const sticking = top && total >= 3 && top[1] / total >= 0.5 ? top[0] : null
  const options = rankInterventions({ lift: input.lift, analysis, hypotheses, safety: input.safety, sticking, rejected: input.rejected, active: input.active, failed: input.failed, rules: input.rules })
  const recommended = analysis.status === 'stable' ? null : (options[0] ?? null)
  return { lift: input.lift, asOf: input.asOf, analysis, hypotheses, options, recommended, reviewOn: recommended ? reviewDate(input.asOf, recommended.reviewDays) : null, safety: input.safety }
}

/** The report without what the athlete has not agreed to share: symptoms and how they felt, or body weight. */
export function shareableReport(r: PlateauReport, allowed: { recovery: boolean; profile: boolean }): PlateauReport {
  const may = (e: EvidenceItem) => !e.needs || allowed[e.needs]
  return {
    ...r,
    analysis: allowed.recovery
      ? r.analysis
      : { ...r.analysis, headline: r.analysis.headline.replace(SYMPTOM_HEADLINE, ''), reasons: r.analysis.reasons.filter((x) => x !== SYMPTOM_REASON), symptomContext: false },
    hypotheses: r.hypotheses.map((h) => ({ ...h, for: h.for.filter(may), against: h.against.filter(may) })),
  }
}

export interface DiagnosticContext {
  version: 1
  lift: LiftKey
  asOf: LocalDate
  status: PlateauAnalysis['status']
  headline: string
  confidence: PlateauAnalysis['confidence']
  metrics: Pick<PlateauAnalysis['metrics'], 'exposures' | 'spanDays' | 'slopePerWeek' | 'slopeLow' | 'slopeHigh' | 'changePct' | 'noiseKg' | 'odds' | 'flatWeeks' | 'weeksSinceNewBest' | 'rirCoverage' | 'volumeRatio'>
  safety: PlateauReport['safety']
  symptomContext: boolean
  hypotheses: { id: Hypothesis['id']; level: Hypothesis['level']; plausibility: number; for: string[]; against: string[]; missing: string[] }[]
  options: { kind: InterventionKind; title: string; addresses: string[]; fatigue: number; minutesPerWeek: number; evidence: string; progressesLoad: boolean }[]
  recommended: InterventionKind | null
  evidenceSessionIds: string[]
}

export function toDiagnosticContext(r: PlateauReport): DiagnosticContext {
  const m = r.analysis.metrics
  return {
    version: 1,
    lift: r.lift,
    asOf: r.asOf,
    status: r.analysis.status,
    headline: r.analysis.headline,
    confidence: r.analysis.confidence,
    metrics: { exposures: m.exposures, spanDays: m.spanDays, slopePerWeek: m.slopePerWeek, slopeLow: m.slopeLow, slopeHigh: m.slopeHigh, changePct: m.changePct, noiseKg: m.noiseKg, odds: m.odds, flatWeeks: m.flatWeeks, weeksSinceNewBest: m.weeksSinceNewBest, rirCoverage: Math.round(m.rirCoverage * 100) / 100, volumeRatio: m.volumeRatio !== null ? Math.round(m.volumeRatio * 100) / 100 : null },
    safety: r.safety,
    symptomContext: r.analysis.symptomContext,
    hypotheses: r.hypotheses.map((h) => ({ id: h.id, level: h.level, plausibility: h.plausibility, for: h.for.map((e) => e.text), against: h.against.map((e) => e.text), missing: h.missing })),
    options: r.options.slice(0, 4).map((o) => ({ kind: o.kind, title: o.title, addresses: o.addresses, fatigue: o.fatigue, minutesPerWeek: o.minutesPerWeek, evidence: o.evidence, progressesLoad: o.progressesLoad })),
    recommended: r.recommended?.kind ?? null,
    evidenceSessionIds: r.analysis.evidence.sessionIds.slice(-24),
  }
}
