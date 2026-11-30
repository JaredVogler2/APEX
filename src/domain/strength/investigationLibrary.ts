import type { BodyRegionId } from '../body/muscleBalance'
import type { FocusPhase } from './focusReview'
import type { LiftGroup } from './goals'

export interface InvestigationNode {
  id: string
  label: string
  kind: 'capacity' | 'function' | 'phase'
}

export interface InvestigationWitness {
  exerciseId: string
  comparisonExerciseId?: string
  tracking?: 'load' | 'duration'
}

export interface InvestigationCheck extends InvestigationWitness {
  id: string
  title: string
  instructions: string
}

export interface InvestigationRoot {
  id: string
  nodeId?: string
  title: string
  region: BodyRegionId
  /** Catalog exercise for a trial when the athlete has evidence and can use the equipment. */
  exerciseId: string
  check: InvestigationCheck
  alternatives: string[]
}

export interface InvestigationEdge {
  from: string
  to: string
  explanation: string
  /** A movement proxy. Compare each exercise to its own matched history. */
  witness?: InvestigationWitness
  /** Research informing the mechanics of this edge. */
  reference?: keyof typeof INVESTIGATION_REFERENCES
}

export interface InvestigationTerminal {
  nodeId: string
  lift: LiftGroup
  phase: FocusPhase
  phaseLabel?: string
  /** The proposed movement can also be checked with a separate logged brace assessment. */
  brace?: boolean
}

// These studies justify checking movement relationships. They provide no individual diagnostic cutoffs.
export const INVESTIGATION_REFERENCES = {
  squatDemand: 'https://pubmed.ncbi.nlm.nih.gov/22797000/',
  squatHipStrategy: 'https://pubmed.ncbi.nlm.nih.gov/25895990/',
  benchSticking: 'https://pubmed.ncbi.nlm.nih.gov/20373201/',
  benchSetup: 'https://pubmed.ncbi.nlm.nih.gov/38974522/',
  benchJointDemand: 'https://pubmed.ncbi.nlm.nih.gov/33555823/',
  deadliftPositions: 'https://pubmed.ncbi.nlm.nih.gov/10912892/',
  deadliftTrunk: 'https://pubmed.ncbi.nlm.nih.gov/1758295/',
  deadliftGrip: 'https://pubmed.ncbi.nlm.nih.gov/33306977/',
} as const

export const INVESTIGATION_ROOTS: readonly InvestigationRoot[] = [
  {
    id: 'trunk-bracing',
    title: 'Abdominal bracing capacity',
    region: 'abs',
    exerciseId: 'plank',
    check: {
      id: 'trunk-bracing-plank',
      exerciseId: 'plank',
      tracking: 'duration',
      title: 'Repeat a front plank',
      instructions:
        'Repeat a comfortable hold with the same forearm and foot positions. Record controlled seconds and end the hold when you lose position. Compare with your own holds under the same setup. For lift transfer, also record whether you keep your brace in working sets at comparable loads.',
    },
    alternatives: [
      'Breathing or setup cues can change bracing immediately.',
      'Grip or hip fatigue can reduce unsupported-row performance.',
      'A plank tests an endurance task with different forces from a heavy lift.',
    ],
  },
  {
    id: 'spinal-extensors',
    title: 'Spinal extensor capacity',
    region: 'lower-back',
    exerciseId: 'back-extension',
    check: {
      id: 'spinal-extensors-back-extension',
      exerciseId: 'back-extension',
      title: 'Repeat a back-extension set',
      instructions:
        'Use a familiar 45° bench, pad position, range and tempo. Compare load for the same reps and effort with your own sets. Pair the result with a side-view check of whether your torso position changes before the bar slows.',
    },
    alternatives: [
      'Back extensions also train hip extensors.',
      'Load, fatigue and a change in starting torso angle can look like reduced back capacity.',
    ],
  },
  {
    id: 'upper-back-position',
    title: 'Upper-back pulling capacity',
    region: 'upper-back',
    exerciseId: 'chest-supported-row',
    check: {
      id: 'upper-back-chest-supported-row',
      exerciseId: 'chest-supported-row',
      title: 'Repeat a chest-supported row',
      instructions:
        'Use a familiar bench angle, grip, range, reps and effort. Compare with your own matched rows. The bench reduces the need to support your torso during the row. Elbow flexors and grip still contribute.',
    },
    alternatives: [
      'Bench grip, touch point and shoulder setup can change the press.',
      'Squat bar placement or rack grip can change how the bar sits.',
      'Rows involve the lats, elbow flexors and grip.',
    ],
  },
  {
    id: 'lat-capacity',
    title: 'Lat pulling capacity',
    region: 'lats',
    exerciseId: 'lat-pulldown',
    check: {
      id: 'lat-capacity-pulldown',
      exerciseId: 'lat-pulldown',
      title: 'Repeat a lat pulldown and check bar path',
      instructions:
        'Match the cable station, handle, thigh pad, torso angle, reps and effort. Compare with your own pulldowns. On a familiar submaximal deadlift, check whether the bar moves forward before it slows and whether a consistent setup changes that.',
    },
    alternatives: [
      'The bar may start too far forward or drift when hips rise first.',
      'Grip, range and body swing affect pulldowns.',
      'A pulldown loads a different movement from a deadlift.',
    ],
  },
  {
    id: 'knee-extensors',
    title: 'Quad strength',
    region: 'quads',
    exerciseId: 'leg-extension',
    check: {
      id: 'knee-extensors-leg-extension',
      exerciseId: 'leg-extension',
      title: 'Repeat a leg-extension set',
      instructions:
        'Use the same machine, seat and pad settings, range, tempo, reps and effort. Compare with your own leg-extension sets. Observe knee and hip timing in familiar working sets at the lift phase that slows.',
    },
    alternatives: [
      'Squat depth and bar placement change knee and hip demands.',
      'Stance and starting knee position change deadlift demands.',
      'Ankle mobility, fatigue or a change in technique can alter the same phase.',
    ],
  },
  {
    id: 'hip-extensors',
    title: 'Glute-driven hip extension',
    region: 'glutes',
    exerciseId: 'hip-thrust',
    check: {
      id: 'hip-extensors-hip-thrust',
      exerciseId: 'hip-thrust',
      title: 'Repeat a hip-thrust set',
      instructions:
        'Use the same bench height, foot placement, range, reps and effort. Compare with your own hip-thrust sets at full hip extension. Check whether hip extension slows on the goal lift while your torso position and bar path stay consistent.',
    },
    alternatives: [
      'Hamstrings and adductors also contribute to hip extension.',
      'Loss of position earlier in the lift can make the finish look weak.',
      'The hip thrust tests a different range and force direction.',
    ],
  },
  {
    id: 'hamstring-capacity',
    title: 'Hamstring strength',
    region: 'hamstrings',
    exerciseId: 'leg-curl',
    check: {
      id: 'hamstring-capacity-leg-curl',
      exerciseId: 'leg-curl',
      title: 'Repeat a leg-curl set',
      instructions:
        'Repeat a familiar leg curl with the same machine, pad, range, reps and effort. Compare with your own matched sets. The curl checks knee flexion. A separate hinge check can help determine whether the pattern shows up under hip-extension demand.',
    },
    alternatives: [
      'The knee-flexion and hip-extension roles of the hamstrings have different demands.',
      'A change in Romanian deadlift range, grip or torso control can shift performance.',
    ],
  },
  {
    id: 'pectoral-capacity',
    title: 'Chest pressing capacity',
    region: 'chest',
    exerciseId: 'db-bench',
    check: {
      id: 'pectoral-capacity-cable-fly',
      exerciseId: 'cable-fly',
      title: 'Repeat a cable-fly set',
      instructions:
        'Match the cable station, pulley height, elbow bend, range, tempo, reps and effort. Compare with your own fly sets. Use your normal touch point and pause in working bench sets to check what happens as the bar leaves the chest.',
    },
    alternatives: [
      'Front delts and triceps contribute from the start of a press.',
      'Grip, touch point, pause, bar path and bench setup change the demands.',
    ],
  },
  {
    id: 'elbow-extensors',
    title: 'Triceps strength',
    region: 'triceps',
    exerciseId: 'triceps-pushdown',
    check: {
      id: 'elbow-extensors-pushdown',
      exerciseId: 'triceps-pushdown',
      title: 'Repeat a triceps pushdown set',
      instructions:
        'Match the cable station, attachment, stance, elbow position, range, reps and effort. Compare with your own pushdown sets. Look for repeated slowing as the elbows extend in bench work while bar path and setup are consistent.',
    },
    alternatives: [
      'Early bar-path changes can carry through to the top.',
      'Fatigue and grip width change the demands at lockout.',
      'A pushdown uses a different shoulder position from the bench.',
    ],
  },
  {
    id: 'grip-capacity',
    title: 'Grip endurance',
    region: 'forearms',
    exerciseId: 'farmer-carry',
    check: {
      id: 'grip-capacity-carry',
      exerciseId: 'farmer-carry',
      tracking: 'duration',
      title: 'Repeat a loaded carry',
      instructions:
        'Use familiar handles, load per hand, route, pace and chalk. Stop before you lose your grip and record controlled seconds. If you already use straps in training, a pair of familiar submaximal pulls with and without them can help check whether the hand hold changes while the rest of the setup stays the same.',
    },
    alternatives: [
      'Chalk, knurling, handle diameter and grip style affect security.',
      'Carry performance can also drop with posture or conditioning fatigue.',
      'Straps change the setup and are a training comparison only.',
    ],
  },
]

export const INVESTIGATION_TERMINALS: readonly InvestigationTerminal[] = [
  {
    nodeId: 'squat-bottom',
    lift: 'squat',
    phase: 'bottom',
    phaseLabel: 'Out of the bottom',
    brace: true,
  },
  {
    nodeId: 'squat-midrange',
    lift: 'squat',
    phase: 'midrange',
    phaseLabel: 'Midrange',
    brace: true,
  },
  { nodeId: 'squat-lockout', lift: 'squat', phase: 'lockout', phaseLabel: 'Top of the ascent' },
  {
    nodeId: 'bench-off-chest',
    lift: 'bench',
    phase: 'off-chest',
    phaseLabel: 'Off the chest',
    brace: true,
  },
  { nodeId: 'bench-midrange', lift: 'bench', phase: 'midrange', phaseLabel: 'Midrange' },
  { nodeId: 'bench-lockout', lift: 'bench', phase: 'lockout', phaseLabel: 'Lockout' },
  {
    nodeId: 'deadlift-floor',
    lift: 'deadlift',
    phase: 'floor',
    phaseLabel: 'Off the floor',
    brace: true,
  },
  {
    nodeId: 'deadlift-knee',
    lift: 'deadlift',
    phase: 'knee',
    phaseLabel: 'At the knees',
    brace: true,
  },
  { nodeId: 'deadlift-lockout', lift: 'deadlift', phase: 'lockout', phaseLabel: 'Lockout' },
  { nodeId: 'deadlift-grip', lift: 'deadlift', phase: 'grip', phaseLabel: 'Grip' },
]

export const INVESTIGATION_NODES: readonly InvestigationNode[] = [
  ...INVESTIGATION_ROOTS.map(({ id, title }): InvestigationNode => ({
    id,
    label: title,
    kind: 'capacity',
  })),
  { id: 'unsupported-torso-support', label: 'Support the torso without a bench', kind: 'function' },
  {
    id: 'loaded-torso-position',
    label: 'Maintain torso position as the bar starts',
    kind: 'function',
  },
  { id: 'bench-platform', label: 'Keep bench setup through the pause', kind: 'function' },
  { id: 'squat-bar-support', label: 'Keep the bar settled on the back', kind: 'function' },
  { id: 'deadlift-bar-proximity', label: 'Keep the bar close on the pull', kind: 'function' },
  { id: 'knee-drive', label: 'Extend the knees during initial drive', kind: 'function' },
  { id: 'hinge-control', label: 'Control the hinge under load', kind: 'function' },
  { id: 'hip-drive', label: 'Extend the hips under load', kind: 'function' },
  { id: 'press-start', label: 'Press through the start of the range', kind: 'function' },
  {
    id: 'press-elbow-extension',
    label: 'Continue extending the elbows under load',
    kind: 'function',
  },
  { id: 'bar-hold', label: 'Keep a secure hold on the bar', kind: 'function' },
  ...INVESTIGATION_TERMINALS.map(({ nodeId, lift, phaseLabel }): InvestigationNode => ({
    id: nodeId,
    label: `${lift === 'bench' ? 'Bench press' : lift === 'squat' ? 'Squat' : 'Deadlift'} · ${phaseLabel}`,
    kind: 'phase',
  })),
]

export const INVESTIGATION_EDGES: readonly InvestigationEdge[] = [
  {
    from: 'trunk-bracing',
    to: 'unsupported-torso-support',
    explanation:
      'Abdominal bracing is one contributor to controlling the torso when it must support its own position.',
  },
  {
    from: 'spinal-extensors',
    to: 'unsupported-torso-support',
    explanation:
      'The spinal extensors help resist forward bending under load. Hip position and bracing contribute as well.',
    reference: 'deadliftTrunk',
  },
  {
    from: 'unsupported-torso-support',
    to: 'loaded-torso-position',
    explanation:
      'A change in unsupported rowing with stable chest-supported rowing can prompt a torso-position check on the goal lift. The rows also differ in grip, loading and coordination.',
    witness: { exerciseId: 'barbell-row', comparisonExerciseId: 'chest-supported-row' },
  },
  {
    from: 'loaded-torso-position',
    to: 'squat-bottom',
    explanation:
      'A change in torso angle as you start up can shift the demands at the hips and knees. Compare your own depth and bar position before interpreting it.',
    reference: 'squatDemand',
  },
  {
    from: 'loaded-torso-position',
    to: 'squat-midrange',
    explanation:
      'A change in torso angle earlier in the ascent can change leverage as you pass through the middle.',
    reference: 'squatHipStrategy',
  },
  {
    from: 'loaded-torso-position',
    to: 'deadlift-floor',
    explanation:
      'The starting position sets the demands as the bar leaves the floor. Check whether position changes before the bar moves.',
    reference: 'deadliftPositions',
  },
  {
    from: 'loaded-torso-position',
    to: 'deadlift-knee',
    explanation:
      'A shift in torso angle earlier in the pull can change leverage at the knees. Check the order of events on comparable sets.',
    reference: 'deadliftTrunk',
  },
  {
    from: 'trunk-bracing',
    to: 'bench-platform',
    explanation:
      'Torso tension may help a lifter keep their usual bench position. Check this path when you observe a setup or brace change during the press.',
  },
  {
    from: 'upper-back-position',
    to: 'bench-platform',
    explanation:
      'Shoulder-blade position can change loads at the shoulder. A row is a pulling benchmark and can prompt a bench setup check.',
    reference: 'benchSetup',
  },
  {
    from: 'bench-platform',
    to: 'press-start',
    explanation:
      'A change in setup or touch point can change the position from which you start pressing. A longer pause can help reproduce the setup during a check.',
    witness: { exerciseId: 'paused-bench' },
    reference: 'benchSetup',
  },
  {
    from: 'pectoral-capacity',
    to: 'press-start',
    explanation:
      'The chest contributes to bringing the upper arm across the torso. Compare a chest press on the same machine to see whether the change also appears with less barbell setup demand.',
    witness: { exerciseId: 'machine-chest-press' },
    reference: 'benchJointDemand',
  },
  {
    from: 'press-start',
    to: 'bench-off-chest',
    explanation:
      'Observe whether the bar slows soon after leaving the chest across comparable paused sets. More than one movement demand can explain it.',
    reference: 'benchSticking',
  },
  {
    from: 'press-start',
    to: 'bench-midrange',
    explanation:
      'A slower start or change in bar path may carry forward into midrange. Check the start as well as where you feel the slowdown.',
    reference: 'benchSticking',
  },
  {
    from: 'elbow-extensors',
    to: 'press-elbow-extension',
    explanation:
      'Triceps contribute to elbow extension. Grip and bar path change the elbow demand in a press.',
    reference: 'benchJointDemand',
  },
  {
    from: 'press-elbow-extension',
    to: 'bench-midrange',
    explanation:
      'Elbow extension contributes through midrange, along with shoulder motion. Repeat a familiar close-grip bench set as a grip-specific check, then compare it with its own history.',
    witness: { exerciseId: 'close-grip-bench' },
    reference: 'benchJointDemand',
  },
  {
    from: 'press-elbow-extension',
    to: 'bench-lockout',
    explanation:
      'If your start and bar path stay consistent but the finish repeatedly slows, check elbow extension. A close-grip bench set is a separate, grip-specific comparison.',
    witness: { exerciseId: 'close-grip-bench' },
    reference: 'benchJointDemand',
  },
  {
    from: 'upper-back-position',
    to: 'squat-bar-support',
    explanation:
      'The upper back helps support the bar on the torso. Bar placement, grip and rack position also affect whether it stays settled.',
  },
  {
    from: 'squat-bar-support',
    to: 'squat-bottom',
    explanation:
      'Check whether bar position changes before the slowdown coming out of the bottom. A familiar paused squat can make position easier to observe.',
    witness: { exerciseId: 'paused-squat' },
  },
  {
    from: 'lat-capacity',
    to: 'deadlift-bar-proximity',
    explanation:
      'The lats can contribute to keeping the bar nearer the body. Check bar position, grip and the timing of hip and knee movement.',
  },
  {
    from: 'deadlift-bar-proximity',
    to: 'deadlift-floor',
    explanation:
      'The distance between the bar and the body changes leverage. A familiar pause just off the floor can help reveal whether the bar starts forward or drifts during the pull.',
    witness: { exerciseId: 'paused-deadlift' },
    reference: 'deadliftPositions',
  },
  {
    from: 'deadlift-bar-proximity',
    to: 'deadlift-knee',
    explanation:
      'Bar drift before the knees can change the demand later in the pull. Check whether drift precedes the slowdown.',
    witness: { exerciseId: 'paused-deadlift' },
    reference: 'deadliftPositions',
  },
  {
    from: 'knee-extensors',
    to: 'knee-drive',
    explanation:
      'The quads supply knee extension. Their demand varies with knee position and with how the hips share the load.',
    reference: 'squatDemand',
  },
  {
    from: 'knee-drive',
    to: 'squat-bottom',
    explanation:
      'The knees and hips both extend as you stand. Reproduce depth and stance in a familiar paused squat to check whether the change also appears when you start the ascent from a pause.',
    witness: { exerciseId: 'paused-squat' },
    reference: 'squatDemand',
  },
  {
    from: 'knee-drive',
    to: 'deadlift-floor',
    explanation:
      'Knee extension helps start the pull. A consistent pause just above the floor tests the early pull in a second setup. Match stance and pause height and check hip timing.',
    witness: { exerciseId: 'paused-deadlift' },
    reference: 'deadliftPositions',
  },
  {
    from: 'hamstring-capacity',
    to: 'hinge-control',
    explanation:
      'The hamstrings contribute to hip extension in a hinge. A knee-flexion benchmark checks a separate role of the same muscles.',
  },
  {
    from: 'hinge-control',
    to: 'hip-drive',
    explanation:
      'A Romanian deadlift can test performance during a controlled hinge. Record its range, grip and torso demands, which can also limit the result.',
    witness: { exerciseId: 'romanian-deadlift' },
  },
  {
    from: 'hip-extensors',
    to: 'hip-drive',
    explanation:
      'Glutes help extend the hips alongside the hamstrings and adductors. Romanian deadlifts can show whether the change also appears under a different hip-extension demand.',
    witness: { exerciseId: 'romanian-deadlift' },
    reference: 'squatHipStrategy',
  },
  {
    from: 'hip-drive',
    to: 'squat-midrange',
    explanation:
      'The hips continue to extend through the ascent. Also check depth, bar position and knee drive, as each affects how the hips contribute.',
    reference: 'squatHipStrategy',
  },
  {
    from: 'hip-drive',
    to: 'squat-lockout',
    explanation:
      'When the finish feels difficult, check whether the hips are slow to finish extending or whether you lost speed earlier in the ascent.',
    reference: 'squatHipStrategy',
  },
  {
    from: 'hip-drive',
    to: 'deadlift-knee',
    explanation:
      'Hip-extension demand continues as the bar reaches the knees. Also review grip, bar drift and earlier torso position.',
    reference: 'deadliftPositions',
  },
  {
    from: 'hip-drive',
    to: 'deadlift-lockout',
    explanation:
      'The finish requires hip extension. Check a block pull at your usual block height as a shorter-range comparison. Slowdown may also reflect position or speed lost earlier.',
    witness: { exerciseId: 'block-pull' },
    reference: 'deadliftPositions',
  },
  {
    from: 'grip-capacity',
    to: 'bar-hold',
    explanation:
      'Hand and forearm capacity contribute to holding a bar. If you are comfortable hanging, compare controlled hold times on the same pull-up bar at a similar body weight, grip and chalk setup.',
    witness: { exerciseId: 'dead-hang', tracking: 'duration' },
    reference: 'deadliftGrip',
  },
  {
    from: 'bar-hold',
    to: 'deadlift-grip',
    explanation:
      'A bar that slips before the rest of the lift slows is a reason to check grip. A comparable submaximal training pull with straps can help separate grip security from the rest of the movement.',
    reference: 'deadliftGrip',
  },
]
