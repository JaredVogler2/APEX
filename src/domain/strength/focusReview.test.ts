import { describe, expect, it } from 'vitest'
import { addDays, type LocalDate } from '../time/time'
import {
  captureFocusBaseline,
  reviewInvestigationCheck,
  reviewTrainingFocus,
  trainingFocusDose,
  type FocusMetricSpec,
  type FocusSession,
  type FocusSet,
  type FocusSlot,
  type ReviewableFocus,
} from './focusReview'

const start: LocalDate = '2026-10-01'
const reviewOn = addDays(start, 7)
const asOf = reviewOn
const measurements: FocusMetricSpec[] = [
  { id: 'plank', label: 'Plank hold', kind: 'capacity', exerciseId: 'plank', tracking: 'duration' },
  {
    id: 'brace',
    label: 'Bench brace',
    kind: 'movement',
    exerciseId: 'bench-press',
    key: 'bench-press#paused',
    tracking: 'brace',
    target: 2 / 3,
  },
  {
    id: 'bench',
    label: 'Bench estimate',
    kind: 'lift',
    exerciseId: 'bench-press',
    key: 'bench-press#paused',
    tracking: 'e1rm',
  },
]

function session(id: string, days: number): FocusSession {
  return { id, localDate: addDays(start, days), status: 'completed', deletedAt: null }
}

function set(
  session: FocusSession,
  exerciseId: string,
  suffix: string,
  overrides: Partial<FocusSet>,
): FocusSet {
  return {
    id: `${session.id}:${suffix}`,
    sessionId: session.id,
    slotId: null,
    exerciseId,
    equipmentId: null,
    setType: 'working',
    loadKg: 100,
    reps: 5,
    rir: 2,
    rpe: null,
    completed: true,
    completedAt: 0,
    localDate: session.localDate,
    verification: 'none',
    standard: { pause: 'paused' },
    loadConvention: 'total',
    side: 'both',
    durationSec: null,
    deletedAt: null,
    ...overrides,
  }
}

function planSlot(session: FocusSession, id = `${session.id}:plank`): FocusSlot {
  return {
    id,
    focusId: 'focus',
    focusTrial: 1,
    sessionId: session.id,
    exerciseId: 'plank',
    deletedAt: null,
    prescription: [{ setType: 'timed' }],
  }
}

function fixture() {
  const baseSessions = [session('base-1', -20), session('base-2', -12), session('base-3', -5)]
  const followSessions = [session('follow-1', 1), session('follow-2', 3), session('follow-3', 5)]
  const sessions = [...baseSessions, ...followSessions]
  const slots = followSessions.map((item) => planSlot(item))
  const sets = sessions.flatMap((item) => {
    const follow = item.id.startsWith('follow-')
    return [
      set(item, 'plank', 'hold', {
        slotId: `${item.id}:plank`,
        setType: 'timed',
        reps: null,
        loadKg: null,
        loadConvention: 'none',
        durationSec: follow ? 50 : 30,
        standard: null,
      }),
      set(item, 'bench-press', 'brace-check', { braceAssessment: follow ? 'held' : 'lost' }),
      set(item, 'bench-press', 'top', { loadKg: follow ? 110 : 100, setType: 'top' }),
    ]
  })
  const baseline = captureFocusBaseline({ measurements, sets, sessions, asOf: start })
  const focus: ReviewableFocus = {
    id: 'focus',
    trialNumber: 1,
    exerciseId: 'plank',
    startedOn: start,
    reviewOn,
    dose: { sessionsPerWeek: 3, setsPerSession: 1 },
    baseline,
    pauses: [],
  }
  return { focus, sessions, slots, sets, asOf }
}

it('uses explicit observations under the frozen load and effort for a movement check', () => {
  const input = fixture()
  const focus: ReviewableFocus = {
    ...input.focus,
    baseline: [{ ...measurements[1]!, fixedLoadKg: 100, rir: 2 }],
    investigation: {
      stage: 'check',
      measurementIds: ['brace'],
      decision: { measurementId: 'brace', supportsWhen: 'below', threshold: 2 / 3 },
    },
  }
  const sets = input.sets.map((item) =>
    item.id === 'follow-1:brace-check' || item.id === 'follow-2:brace-check'
      ? { ...item, braceAssessment: 'lost' as const }
      : item,
  )
  expect(reviewInvestigationCheck({ ...input, focus, sets })).toMatchObject({ outcome: 'mixed' })
  const unmatched = sets.map((item) =>
    item.id === 'follow-3:brace-check' ? { ...item, rir: 4 } : item,
  )
  expect(reviewInvestigationCheck({ ...input, focus, sets: unmatched })).toMatchObject({
    outcome: 'supports',
    measurements: [{ followupCount: 2, evidenceIds: ['follow-1', 'follow-2'] }],
  })
  const inferred = unmatched.map((item) =>
    item.id === 'follow-2:brace-check'
      ? { ...item, braceAssessment: undefined, braceLoss: true }
      : item,
  )
  expect(reviewInvestigationCheck({ ...input, focus, sets: inferred })).toMatchObject({
    outcome: 'more-data',
  })
})

describe('Training Focus review', () => {
  it('freezes the original baseline and requires distinct improvement on all three checks for closure', () => {
    const input = fixture()
    expect(input.focus.baseline.map((metric) => [metric.key, metric.observations?.length])).toEqual(
      [
        ['plank', 3],
        ['bench-press#paused', 3],
        ['bench-press#paused', 3],
      ],
    )
    const edited = input.sets.map((sample) =>
      sample.id.startsWith('base-') ? { ...sample, deletedAt: 1 } : sample,
    )
    const report = reviewTrainingFocus({ ...input, sets: edited })
    expect(report.verdict).toBe('resolved')
    expect(report.dose).toEqual({ completedSets: 3, plannedSets: 3, completedSessions: 3 })
    expect(report.metrics.map((metric) => [metric.kind, metric.verdict])).toEqual([
      ['capacity', 'improved'],
      ['movement', 'improved'],
      ['lift', 'improved'],
    ])
    expect(report.metrics[1]).toMatchObject({ baseline: 0, followup: 1, followupCount: 3 })
    expect(report.metrics[2]?.evidenceIds).toContain('follow-2')
  })

  it('reassesses transfer when capacity and movement improve while the goal lift stays steady', () => {
    const input = fixture()
    const sets = input.sets.map((sample) =>
      sample.id.startsWith('follow-') && sample.setType === 'top'
        ? { ...sample, loadKg: 100 }
        : sample,
    )
    expect(reviewTrainingFocus({ ...input, sets })).toMatchObject({
      verdict: 'transfer-unclear',
      metrics: [
        { kind: 'capacity', verdict: 'improved' },
        { kind: 'movement', verdict: 'improved' },
        { kind: 'lift', verdict: 'steady' },
      ],
    })
  })

  it('keeps an unmarked brace unknown and filters changed standards, work loads and effort', () => {
    const input = fixture()
    const sets = input.sets.map((sample): FocusSet => {
      if (sample.id === 'follow-1:brace-check') {
        const unobserved = { ...sample, braceLoss: false }
        delete unobserved.braceAssessment
        return unobserved
      }
      if (sample.id === 'follow-2:brace-check') return { ...sample, loadKg: 80 }
      if (sample.id === 'follow-3:brace-check') return { ...sample, rir: 5 }
      if (sample.id === 'follow-3:top') return { ...sample, standard: { pause: 'touch-and-go' } }
      return sample
    })
    expect(reviewTrainingFocus({ ...input, sets })).toMatchObject({
      verdict: 'insufficient',
      metrics: [
        { kind: 'capacity', verdict: 'improved' },
        { kind: 'movement', verdict: 'insufficient', followup: null, followupCount: 0 },
        { kind: 'lift', verdict: 'insufficient', followupCount: 2 },
      ],
    })
  })

  it('supports an explicitly assessed phase other than bracing', () => {
    const input = fixture()
    const sets = input.sets.map((sample): FocusSet =>
      !sample.id.endsWith(':brace-check')
        ? sample
        : {
            ...sample,
            phaseAssessment: {
              phase: 'off-chest',
              outcome: sample.id.startsWith('base-') ? 'limited' : 'controlled',
            },
          },
    )
    const metric = { ...measurements[1]!, tracking: 'phase', phase: 'off-chest' } as const
    const baseline = captureFocusBaseline({
      measurements: [measurements[0]!, metric, measurements[2]!],
      sets,
      sessions: input.sessions,
      asOf: start,
    })
    const report = reviewTrainingFocus({ ...input, sets, focus: { ...input.focus, baseline } })
    expect(report.verdict).toBe('resolved')
    expect(report.metrics[1]).toMatchObject({ tracking: 'phase', baseline: 0, followup: 1 })
  })

  it('deduplicates replacement dose, and excludes interrupted sessions, paused days and older trials', () => {
    const input = fixture()
    const replacement = {
      ...input.slots[0]!,
      id: 'replacement',
      substitutedFrom: input.slots[0]!.id,
    }
    const sets = input.sets.map((sample) =>
      sample.id === 'follow-1:hold' ? { ...sample, slotId: 'replacement' } : sample,
    )
    const addedSet = { ...sets.find((sample) => sample.id === 'follow-1:hold')!, id: 'additional' }
    const slots = [...input.slots, replacement]
    expect(trainingFocusDose({ ...input, slots, sets: [...sets, addedSet] })).toEqual({
      completedSets: 3,
      plannedSets: 3,
      completedSessions: 3,
    })
    const sessions = input.sessions.map((item): FocusSession =>
      item.id === 'follow-2' ? { ...item, status: 'abandoned' } : item,
    )
    expect(
      trainingFocusDose({
        ...input,
        sessions,
        slots,
        sets,
        focus: {
          ...input.focus,
          pauses: [{ startedOn: addDays(start, 5), endedOn: addDays(start, 6) }],
        },
      }),
    ).toEqual({ completedSets: 1, plannedSets: 1, completedSessions: 1 })
    expect(trainingFocusDose({ ...input, focus: { ...input.focus, trialNumber: 2 } })).toEqual({
      completedSets: 0,
      plannedSets: 0,
      completedSessions: 0,
    })
  })

  it('uses context to pause or reassess a trial instead of treating elapsed days as resolution', () => {
    const input = fixture()
    expect(reviewTrainingFocus({ ...input, restricted: true }).verdict).toBe('restricted')
    expect(reviewTrainingFocus({ ...input, programChanges: [addDays(start, 3)] })).toMatchObject({
      verdict: 'reassess',
      cautions: ['Also changed: your weekly plan changed during the experiment.'],
    })
    expect(reviewTrainingFocus({ ...input, slots: [] }).verdict).toBe('insufficient')
  })

  it('excludes paused weeks from dose and uses the accepted estimated-max method', () => {
    const input = fixture()
    const resumed = addDays(start, 14)
    const report = reviewTrainingFocus({
      ...input,
      asOf: resumed,
      method: 'brzycki',
      maxReps: 2,
      focus: {
        ...input.focus,
        reviewOn: resumed,
        pauses: [{ startedOn: reviewOn, endedOn: resumed }],
      },
    })
    expect(report.verdict).toBe('resolved')
    expect(report.metrics.find((metric) => metric.kind === 'lift')?.followup).toBeCloseTo(128.33, 1)
  })
})
