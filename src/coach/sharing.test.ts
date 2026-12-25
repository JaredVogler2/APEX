/**
 * Training tools may not reveal pain, limits or how the athlete felt unless recovery data is shared.
 * Every tool is run for an athlete with all three, so a new sentence or a new tool is covered too.
 */
import 'fake-indexeddb/auto'
import { beforeAll, describe, expect, it } from 'vitest'
import { NO_CONSENT, type Consent } from '../ai/consent'
import { startPlannedSession } from '../app/startPlan'
import { addBodyMass } from '../data/repositories/body'
import { saveCustomExercise } from '../data/repositories/exercises'
import { startExperiment } from '../data/repositories/experiments'
import { acceptIntervention } from '../data/repositories/interventions'
import { acceptPlanEdit } from '../data/repositories/planEdits'
import { changeToday } from '../data/repositories/settings'
import { addSymptom, NO_RED_FLAGS, saveRestriction } from '../data/repositories/symptoms'
import { getExercise } from '../domain/catalog/catalog'
import { addDays } from '../domain/time/time'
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

describe('what else is not training data', () => {
  let env: CoachEnv
  const ownExercise = 'custom-hinge'
  /** Everything the training tools say with a set of categories, in one text. */
  const said = async (over: Partial<Consent>) => {
    const texts: string[] = []
    for (const name of TOOL_NAMES.filter((n) => TOOLS[n].category === 'training' && !n.startsWith('propose_')))
      for (const input of [...(INPUTS[name] ?? [{}]), ...(name === 'get_exercise_info' ? [{ exerciseId: ownExercise }] : [])]) {
        const r = await runTool(name, input, TOOL_NAMES, { ...env, consent: { ...TRAINING, ...over } }, { proposals: new ProposalStore() })
        if (r.ok) texts.push(JSON.stringify([r.result.title, r.result.data]))
      }
    return texts.join('\n')
  }
  beforeAll(async () => {
    const s = await knownAthlete({
      ...CASES.allStalled,
      sim: {
        ...CASES.allStalled.sim,
        setup: async (ctx, on) => {
          for (let week = 0; week < 9; week++) {
            on(addDays('2026-10-05', week * 7))
            await addBodyMass(ctx, { entered: { value: 90 - week, unit: 'kg' } })
          }
          on('2026-11-10')
          const { id: _id, resilience: _r, aliases, equipment, primary, secondary, cues, setTypes, tissues, typical, ...hinge } = getExercise('romanian-deadlift')!
          await saveCustomExercise(ctx, { ...hinge, aliases: [...aliases], equipment: [...equipment], primary: [...primary], secondary: [...secondary], cues: [...cues], setTypes: [...setTypes], tissues: [...tissues], typical: { ...typical, restSec: [...typical.restSec], repRange: [...typical.repRange] }, name: 'My hinge', cautions: [], variationOf: undefined, liftGroup: undefined, action: 'Slow, because my divorce keeps me up at night.' } as never)
          await acceptIntervention(ctx, { liftKey: 'all', kind: 'recovery-focus', title: 'Eat enough to hold your weight for two weeks', hypothesis: 'recovery', evidenceIds: [], exerciseId: null, reviewDays: 14, test: 'Worked if your weight is steady and a lift beats its recent best.', analysisStatus: 'plateau' })
          await acceptPlanEdit(ctx, { kind: 'add', exerciseId: 'dip', sets: 2, title: 'Add dips', purpose: 'muscle', origin: 'coach', reason: 'You told me about your new job.', reviewDays: 28 }, 'novice-3')
          const lab = await startExperiment(ctx, { templateId: 'rest-duration', variable: 'rest-duration', liftKey: 'bench', title: 'Longer rests', hypothesis: 'Longer rests help.', change: 'Rest 4 minutes.', safety: 'Longer rests only.', evidenceIds: [], weeks: 6, planChange: null })
          await ctx.db.experiments.update(lab.id, { reported: { sleep: true, technique: false, otherProgramming: false, note: '' } })
        },
      },
    })
    const last = (await s.db.sessions.orderBy('startedAt').last())!
    await s.db.sessions.update(last.id, { endReason: 'fatigue' })
    const own = (await s.db.exercises.toArray()).find((x) => x.name === 'My hinge')!
    await s.db.exercises.delete(own.id)
    await s.db.exercises.put({ ...own, id: ownExercise })
    env = await s.again()
  }, 60_000)

  it.each<[string, RegExp, Partial<Consent>]>([
    ['a note about how to do an own exercise', /divorce/, { notes: true }],
    ['why a workout ended', /"endReason":"fatigue"/, { recovery: true }],
    ['a reported change in sleep', /change in sleep/, { recovery: true }],
    ['body weight next to an experiment', /body weight fell/, { profile: true }],
    ['the name of a trial against losing weight', /hold your weight/, { profile: true }],
  ])('%s needs its own yes', async (_what, tells, consent) => {
    expect(await said({})).not.toMatch(tells)
    expect(await said(consent)).toMatch(tells)
    const others = Object.fromEntries((['recovery', 'profile', 'nutrition', 'notes'] as const).map((c) => [c, !(c in consent)]))
    expect(await said(others)).not.toMatch(tells)
  }, 60_000)

  it('the trial is still there, under a name that says nothing', async () => {
    expect(await said({})).toContain('Two weeks for sleep and food')
  }, 60_000)

  it('a reason an AI once gave is not passed on, whatever is shared', async () => {
    const all = await said({ recovery: true, profile: true, nutrition: true, notes: true })
    expect(all).toContain('Add dips')
    expect(all).not.toContain('new job')
  }, 60_000)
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
