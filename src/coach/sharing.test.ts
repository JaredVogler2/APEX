/**
 * Training tools may not reveal pain, limits or how the athlete felt unless recovery data is shared.
 * Every tool is run for an athlete with all three, so a new sentence or a new tool is covered too.
 */
import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { NO_CONSENT, type Consent } from '../ai/consent'
import { startPlannedSession } from '../app/startPlan'
import { changeToday } from '../data/repositories/settings'
import { addSymptom, NO_RED_FLAGS, saveRestriction } from '../data/repositories/symptoms'
import { CASES, knownAthlete } from '../test/knownAthlete'
import type { CoachEnv } from './env'
import { ProposalStore } from './proposals'
import { NOT_NOW, refusal, withoutHealth, withoutHealthText } from './sharing'
import { runTool, TOOL_NAMES, TOOLS, type ToolName } from './tools'

const TRAINING: Consent = { ...NO_CONSENT, training: true }
/** More than one input where refusals and results read differently. */
const INPUTS: Partial<Record<ToolName, object[]>> = {
  get_lift_history: [{ lift: 'bench' }],
  optimize_session: [{ minutes: 50 }, { minutes: 20 }],
  compare_blocks: [{ weeks: 4 }],
  get_exercise_supports: [{ lift: 'bench' }],
  get_exercise_info: [{ exerciseId: 'bench-press' }],
  get_substitutes: [{ exerciseId: 'bench-press' }, { exerciseId: 'back-squat' }],
  simulate_program_change: [{ templateId: 'apex-2', minutesPerSession: 60 }],
  propose_program_change: [{ templateId: 'apex-2', minutesPerSession: 60, reason: 'Two days a week' }],
  propose_plan_edit: ['dip', 'plank', 'overhead-press'].map((exerciseId) => ({ change: 'add', exerciseId, sets: 3, purpose: 'muscle', reason: 'More work' })),
  propose_workout: [{ minutes: 50, reason: 'Today' }],
  propose_set_log: [
    { exerciseId: 'bench-press', load: 135, reps: 5, rir: 2, setType: 'working', reason: 'As planned' },
    { exerciseId: 'overhead-press', load: 65, reps: 5, rir: 2, setType: 'working', reason: 'As planned' },
  ],
  propose_shorter_workout: [{ minutesLeft: 15, reason: 'Short on time' }],
  propose_intervention: [{ lift: 'bench', kind: 'variation', reason: 'Stalled' }, { lift: 'squat', kind: 'add-backoff', reason: 'More work' }],
}
const TELLS = /Hold loads|"Paused"|\bpain|symptom|restrict|\bhurt|\bsore|run down|readiness|paused by|cautioned|calm check|clinician|"(safety|holdLoads|blockedBySafety)"/i

describe('training tools without recovery consent', () => {
  let env: CoachEnv
  /** What each tool says before today's workout and while it runs, without and with recovery consent. */
  const said: Record<'withheld' | 'shared', [string, string][]> = { withheld: [], shared: [] }
  const collect = async (now: CoachEnv) => {
    for (const [key, recovery] of [['withheld', false], ['shared', true]] as const)
      for (const name of TOOL_NAMES.filter((n) => TOOLS[n].category === 'training' && n !== 'get_exercise_info'))
        for (const input of INPUTS[name] ?? [{}]) {
          const r = await runTool(name, input, TOOL_NAMES, { ...now, consent: { ...TRAINING, recovery } }, { proposals: new ProposalStore() })
          expect(r.error ?? '', name).not.toMatch(/Invalid input|failed on local data/)
          const text = r.ok ? JSON.stringify([r.result.title, r.result.data]) : r.error
          said[key].push([`${name} ${JSON.stringify(input)}`, text])
          // An answer made from it has to remember that health was part of it.
          if (r.ok && TELLS.test(text)) expect(r.used, name).toContain('recovery')
        }
  }
  beforeAll(async () => {
    const s = await knownAthlete({
      ...CASES.benchStalled,
      sim: {
        setup: async (ctx, on) => {
          on('2026-12-25')
          await addSymptom(ctx, { phase: 'after', region: 'elbow', side: 'right', pain: 5, quality: 'ache', morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
          await addSymptom(ctx, { phase: 'after', region: 'knee', side: 'left', pain: 8, quality: 'sharp', morningStiffnessMin: null, redFlags: NO_RED_FLAGS } as never)
          await saveRestriction(ctx, { origin: 'self', regions: [], exerciseIds: ['overhead-press'], patterns: [], rule: 'avoid', maxLoadKg: null, startsOn: '2026-12-20', reviewOn: null, active: true })
        },
      },
    })
    await changeToday(s.ctx, (t) => ({ ...t, readiness: 'low' }))
    env = await s.again()
    await collect(env)
    await startPlannedSession(s.ctx, env.planner!.plan, { programId: env.programs[0]!.id, budgetMin: 50 })
    await collect(await s.again())
  }, 60_000)

  it('say nothing about them, in results or refusals', () => {
    for (const [name, text] of said.withheld) expect(text, name).not.toMatch(TELLS)
  })

  it('do say it once recovery is shared, so the check above means something', () => {
    const telling = new Set(said.shared.filter(([, text]) => TELLS.test(text)).map(([name]) => name.split(' ')[0]))
    for (const name of ['get_limiters', 'detect_plateaus', 'get_tendon_exposure', 'optimize_session', 'get_active_session', 'propose_plan_edit', 'propose_workout', 'propose_set_log']) expect(telling, name).toContain(name)
  })

  it('keep the general advice of the exercise guide', async () => {
    const r = await runTool('get_exercise_info', { exerciseId: 'nordic-curl' }, TOOL_NAMES, { ...env, consent: TRAINING }, { proposals: new ProposalStore() })
    expect(JSON.stringify(r.result!.data)).toContain('Expect marked soreness at first')
  })
})

describe('leaving out health', () => {
  it('drops the sentence, not the training content around it', () => {
    expect(withoutHealthText('Same weight. Capped by a restriction. Aim for 8.')).toBe('Same weight. Aim for 8.')
    expect(withoutHealthText('Paused squat takes the place of Back squat.')).toBe('Paused squat takes the place of Back squat.')
    expect(withoutHealth({ warnings: ['Bench press → Cable fly: easier on your elbow after your check-in.', 'Dip is left out because of a restriction, and nothing else fits.', 'Long rests.'], safety: 'hold', sets: 3, plan: null })).toEqual({ warnings: ['Long rests.'], sets: 3, plan: null })
  })

  it('refuses without the reason', () => {
    const why = 'Dip is paused by a safety rule (High load on a cautioned area: triceps tendon).'
    expect(refusal(why, true)).toBe(why)
    expect(refusal(why, false)).toBe(NOT_NOW)
    expect(refusal('At most 6 sets of one exercise in a session.', false)).toBe('At most 6 sets of one exercise in a session.')
  })
})
