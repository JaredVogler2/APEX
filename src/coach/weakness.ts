import { z } from 'zod'
import { fnv1a } from '../domain/ids/ids'
import { checkExercise } from '../domain/resilience/safety'
import { investigationRestricted } from '../domain/strength/focusReview'
import { LIFT_NAMES } from '../domain/strength/goalPaths'
import { investigateWeaknesses, type WeaknessCheck } from '../domain/strength/weaknessInvestigation'
import { formatLocalDate } from '../domain/time/time'
import { formatMass } from '../domain/units/mass'
import type { CoachAnswer } from './answer'
import type { CoachEnv } from './env'
import { EVIDENCE_ID_RE, type EvidenceRecord } from './evidence'
import type { WeaknessScope } from './intents'

export const WeaknessReviewSelection = z.object({
  pathRefs: z.array(z.string().max(160)).max(3),
  alternativeRef: z.string().max(160).nullable(),
  comparison: z.string().max(160).nullable(),
  checkRef: z.string().max(160).nullable(),
})

type Selection = z.infer<typeof WeaknessReviewSelection>

export async function weaknessEvidence(scope: WeaknessScope, env: CoachEnv) {
  const openGoals = env.dashboard.goals.filter((goal) =>
    goal.kind !== 'bodyweight' && !goal.achieved && (!scope.goalId || scope.goalId === goal.goalId))
  const investigation = scope.goalId
    ? investigateWeaknesses({ ...env.dashboard, goals: openGoals }, env.strengthBenchmarks ?? {}, env.weaknessHistory)
    : env.planner?.investigation ?? investigateWeaknesses(env.dashboard, env.strengthBenchmarks ?? {}, env.weaknessHistory)
  const goalIds = new Set(openGoals.map((goal) => goal.goalId))
  const scoped = investigation.candidates.filter(({ priority }) =>
    priority.goalLinks.some((goal) => goalIds.has(goal.id)))
  const openFocus = env.trainingFocus?.focus
  const focus = openFocus?.status === 'closed' ? null : openFocus
  const saved = focus?.investigation
  const savedCandidate = scoped.find(({ id }) => id === saved?.candidateId)
  const selected = scope.candidateId ? scoped.find(({ id }) => id === scope.candidateId) : savedCandidate ?? scoped[0]
  const candidates = selected ? [selected, ...scoped.filter(({ id }) => id !== selected.id)].slice(0, 3) : []
  const review = saved?.stage === 'check' ? env.trainingFocus?.checkReview : null
  const sessionIds = [...new Set([
    ...(review?.measurements.flatMap((metric) => metric.evidenceIds ?? []) ?? []),
    ...candidates.flatMap(({ priority }) => priority.paths.flatMap((path) => path.links.flatMap((link) => link.evidenceIds.slice(0, 2)))),
  ])].slice(0, 16)
  const sessions = await Promise.all(sessionIds.map((id) => env.data.session(id)))
  const evidence: EvidenceRecord[] = []
  for (const session of sessions) {
    if (session?.deletedAt !== null || session.status !== 'completed') continue
    const id = `session:${session.id}`
    if (!EVIDENCE_ID_RE.test(id)) continue
    evidence.push({
      id,
      kind: 'session',
      label: `Training record · ${formatLocalDate(session.localDate)}`,
      date: session.localDate,
      link: { route: 'session-review', id: session.id },
    })
  }
  const sessionRefs = new Set(evidence.map((record) => record.id))
  const goals = openGoals.slice(0, 6).map((goal) => {
    const ref = `goal:${goal.goalId}`
    const remaining = goal.remainingKg === null ? null : formatMass(goal.remainingKg, env.unit)
    evidence.push({
      id: ref,
      kind: 'goal',
      label: `${goal.title}: ${remaining ? `${remaining} to go` : 'confirmed singles missing'}`,
      link: { route: 'progress' },
    })
    return { ref, title: goal.title, remaining, lifts: goal.lines.map(({ lift }) => LIFT_NAMES[lift]) }
  })
  const goalRefs = new Set(goals.map((goal) => goal.ref))
  const rows = candidates.map((candidate) => {
    const { id, priority, evidenceLevel, competing } = candidate
    const ref = `weakness:candidate:${id}`
    evidence.push({ id: ref, kind: 'investigation', label: priority.title, link: { route: 'investigation' } })
    const paths = priority.paths.flatMap((path, index) => {
      const affectedGoals = path.goalIds.map((id) => `goal:${id}`).filter((ref) => goalRefs.has(ref))
      if (!affectedGoals.length) return []
      const pathRef = `weakness:path:${id}:${index}`
      const lift = LIFT_NAMES[path.lift]
      evidence.push({ id: pathRef, kind: 'investigation', label: `${priority.title} · ${lift}`, link: { route: 'investigation' } })
      return [{
        ref: pathRef,
        lift,
        phase: path.phase,
        corroboration: candidate.corroboratedLifts.includes(path.lift) ? 'corroborated'
          : candidate.observedLifts.includes(path.lift) ? 'observed' : 'possible',
        capacity: path.capacity,
        movement: path.function,
        goalRefs: affectedGoals,
        links: path.links.slice(0, 8).map((link) => ({
          from: link.from,
          to: link.to,
          evidenceLevel: link.rank,
          explanation: link.explanation,
          sessionRefs: link.evidenceIds.map((id) => `session:${id}`).filter((ref) => sessionRefs.has(ref)).slice(0, 6),
        })),
      }]
    }).slice(0, 3)
    const comparisons = [...new Set([...competing, ...priority.paths.flatMap((path) => path.alternatives)])]
      .slice(0, 5).map((text, index) => {
        const ref = `weakness:comparison:${id}:${index}`
        evidence.push({ id: ref, kind: 'investigation', label: 'Competing explanation', detail: text.slice(0, 400), link: { route: 'investigation' } })
        return { ref, text }
      })
    return { ref, title: priority.title, evidenceLevel, paths, comparisons }
  })
  const active = focus
    ? {
        ref: `focus:${focus.id}`,
        candidateId: saved?.candidateId ?? null,
        checkId: saved?.checkId ?? null,
        stage: saved?.stage ?? 'training',
        title: saved?.title ?? focus.title,
        status: focus.status,
        reviewOn: focus.reviewOn,
        measurements: focus.baseline.filter((metric) => !saved || saved.measurementIds.includes(metric.id))
          .slice(0, 6).map((metric) => metric.label),
        review: review ? {
          outcome: review.outcome,
          summary: review.summary,
          sessionRefs: [...new Set(review.measurements.flatMap((metric) => metric.evidenceIds ?? []))]
            .map((id) => `session:${id}`).filter((ref) => sessionRefs.has(ref)).slice(0, 4),
        } : null,
      }
    : null
  if (active) {
    evidence.push({ id: active.ref, kind: 'focus', label: active.title, link: { route: 'investigation' } })
  }
  const check = scope.candidateId ? selected?.check : investigation.nextCheck
  const nextCheck = check && !active ? describeCheck(check, env, evidence) : null
  return {
    title: 'Strength goal investigation',
    data: {
      asOf: env.asOf,
      goals,
      candidates: rows,
      nextCheck,
      active,
      selectionUnavailable: !!scope.candidateId && !selected,
      rule: 'Goal gaps use qualifying singles. Path evidence describes a possible bottleneck and does not estimate gains or prove a muscle caused the issue.',
    },
    evidence: evidence.filter((record) => EVIDENCE_ID_RE.test(record.id)),
  }
}

function describeCheck(check: WeaknessCheck, env: CoachEnv, evidence: EvidenceRecord[]) {
  const ref = `weakness:check:${fnv1a(check.id).toString(36)}`
  evidence.push({ id: ref, kind: 'investigation', label: check.title, link: { route: 'investigation' } })
  return {
    ref,
    checkId: check.id,
    title: check.title,
    stage: check.stage,
    instructions: check.instructions,
    exerciseId: check.exerciseId,
    exercise: env.exercises.find((exercise) => exercise.id === check.exerciseId)?.name ?? check.exerciseId,
    comparisonExerciseId: check.comparisonExerciseId ?? null,
    measures: check.measurements.slice(0, 6).map((measure) => ({
      label: measure.label,
      kind: measure.kind,
      tracking: measure.tracking,
      exerciseId: measure.exerciseId,
      target: measure.target === undefined ? null
        : measure.tracking === 'duration' ? `${measure.target} s`
          : measure.tracking === 'load' || measure.tracking === 'e1rm' ? formatMass(measure.target, env.unit)
            : `${Math.round(measure.target * 100)}% of comparable sets controlled`,
    })),
  }
}

export type WeaknessPacket = Awaited<ReturnType<typeof weaknessEvidence>>['data']
type Point = CoachAnswer['points'][number]
const confidenceText = {
  corroborated: 'Several logged signals support investigating this bottleneck.',
  possible: 'The training record suggests this could be a bottleneck. A targeted check may narrow it down.',
  'needs-data': 'The movement relationship makes this a candidate. Comparable observations are still needed.',
} as const

export function composeWeaknessReview(
  packet: WeaknessPacket,
  env: CoachEnv,
  choice: Selection | null,
): CoachAnswer {
  const [primary, ...alternatives] = packet.candidates
  const answer: CoachAnswer = {
    kind: primary?.evidenceLevel === 'corroborated' || primary?.evidenceLevel === 'possible'
      ? 'evidence-report'
      : 'insufficient-data',
    headline: 'More training evidence is needed to identify a weak link.',
    summary: '',
    points: goalPoints(packet.goals),
    proposalIds: [],
    followUps: [],
    needs: [],
  }
  const nextStep = investigationNextStep(packet, env, primary?.ref, choice?.checkRef)
  if (!primary) {
    if (packet.active) {
      answer.kind = 'evidence-report'
      answer.headline = `Your current ${packet.active.stage === 'check' ? 'check' : 'training focus'} is ${packet.active.title}.`
    } else if (packet.selectionUnavailable) {
      answer.headline = 'The evidence for this weak link has changed.'
      answer.needs = ['Open Progress to review the current candidates.']
    } else if (!packet.goals.length) {
      answer.headline = 'Set an open strength goal to investigate what could be holding it back.'
    } else if (!nextStep) {
      answer.needs = ['Log comparable working sets and where the lift slows down or loses position.']
    }
    if (nextStep) answer.points.push(nextStep)
    return answer
  }

  answer.headline = `${primary.title} is ${primary.evidenceLevel === 'needs-data' ? 'a weak link to check' : 'the leading weak link to investigate'}.`
  answer.summary = confidenceText[primary.evidenceLevel]
  const requestedPaths = [...new Set(choice?.pathRefs)]
    .flatMap((ref) => primary.paths.filter((path) => path.ref === ref))
  const shownPaths = [...new Set([...requestedPaths, ...primary.paths])].slice(0, 3)
  answer.points.unshift(...shownPaths.map((path): Point => {
    const measured = path.links.filter((link) => link.evidenceLevel === 'measured' && link.sessionRefs.length).slice(0, 2)
    const observed = path.links.find((link) => link.evidenceLevel === 'observed' && link.sessionRefs.length)
    const sessionRefs = [...new Set([
      ...measured.flatMap((link) => link.sessionRefs.slice(0, 2)),
      ...(observed?.sessionRefs ?? []).slice(0, 2),
    ])].slice(0, 4)
    const affectedGoals = packet.goals.filter((goal) => path.goalRefs.includes(goal.ref)).slice(0, 2)
    const evidence = [path.ref, ...affectedGoals.map((goal) => goal.ref), ...sessionRefs]
    const end = path.links.findIndex((link) => link.to === path.lift)
    const chain = path.links.slice(0, end >= 0 ? end + 1 : path.links.length).map((link) => link.to)
    const pathText = [...new Set(chain)].join(' → ')
    const detail = [measured[0]?.explanation, observed?.explanation].filter(Boolean).join(' ')
    const appliesTo = affectedGoals.length ? `Relevant to ${affectedGoals.map((goal) => goal.title).join(' and ')}.` : ''
    return {
      type: 'hypothesis',
      text: `${path.corroboration === 'corroborated' ? 'Corroborated' : 'Possible'} path · ${pathText || `${path.capacity} → ${path.movement} → ${path.phase} → ${path.lift}`}. ${appliesTo} ${detail}`.trim().slice(0, 500),
      evidence,
    }
  }))

  const comparable = alternatives.filter((candidate) =>
    candidate.paths.some((path) => shownPaths.some((shown) => shown.lift === path.lift)))
  const alternate = comparable.find((candidate) => candidate.ref === choice?.alternativeRef) ?? comparable[0]
  const comparison = primary.comparisons.find((item) => item.ref === choice?.comparison) ?? primary.comparisons[0]
  const uncheckedPath = shownPaths.find((path) => path.links.some((link) => link.evidenceLevel === 'missing'))
  const unchecked = uncheckedPath?.links.find((link) => link.evidenceLevel === 'missing')
  if (alternate || comparison || unchecked) {
    const text = [
      alternate ? `${alternate.title} could also affect the same lift.` : '',
      comparison?.text ?? '',
      unchecked ? `The link from ${unchecked.from} to ${unchecked.to} still needs a check. ${unchecked.explanation}` : '',
    ].filter(Boolean).join(' ')
    const evidence = [primary.ref, ...[alternate?.ref, comparison?.ref, uncheckedPath?.ref].filter((ref): ref is string => !!ref)]
    answer.points.push({ type: 'uncertainty', text: text.slice(0, 500), evidence })
  }
  if (nextStep) answer.points.push(nextStep)
  return answer
}

function investigationNextStep(packet: WeaknessPacket, env: CoachEnv, candidateRef?: string, checkRef?: string | null): Point | null {
  const { active, nextCheck } = packet
  if (active) {
    const focus = env.trainingFocus?.focus
    const restricted = focus ? investigationRestricted(focus, env.resilience.constraints) : true
    const label = active.stage === 'check' ? 'check' : 'training focus'
    const review = active.review
    const detail = restricted ? 'Open Progress to review the current training limits.' : review?.summary ?? ''
    const action = active.status === 'paused' ? 'is paused' : `has a ${formatLocalDate(active.reviewOn)} review date`
    return {
      type: 'observation',
      text: `Your saved ${label} ${action}. ${detail}`.trim().slice(0, 500),
      evidence: [active.ref, ...(restricted ? [] : review?.sessionRefs ?? [])],
    }
  }
  if (!nextCheck) return null
  const exerciseIds = new Set([nextCheck.exerciseId, ...(nextCheck.comparisonExerciseId ? [nextCheck.comparisonExerciseId] : []), ...nextCheck.measures.map(({ exerciseId }) => exerciseId)])
  const allowed = [...exerciseIds].every((id) => {
      const exercise = env.exercises.find((item) => item.id === id)
      if (!exercise) return false
      const safety = checkExercise(exercise, env.resilience.constraints)
        return safety.mode === 'ok' && (safety.maxLoadKg === null || exercise.loadConvention === 'none')
    })
  const ref = checkRef === nextCheck.ref ? checkRef : nextCheck.ref
  return allowed
    ? {
        type: 'recommendation',
        text: `${nextCheck.title}. ${nextCheck.instructions} Open Progress to review the check.`.slice(0, 500),
        evidence: [ref],
      }
    : {
        type: 'uncertainty',
        text: 'The next check needs a safety review. Open Progress to see the available options.',
        evidence: candidateRef ? [candidateRef] : packet.goals.slice(0, 1).map((goal) => goal.ref),
      }
}

function goalPoints(goals: WeaknessPacket['goals']): Point[] {
  return goals.slice(0, 2).map((goal) => ({
    type: 'observation',
    text: goal.remaining
      ? `${goal.title}: ${goal.remaining} to go, going by confirmed singles.`
      : `${goal.title}: ${goal.lifts.length > 1 ? 'not every lift has a' : 'no'} confirmed single yet.`,
    evidence: [goal.ref],
  }))
}
