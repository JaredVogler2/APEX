/**
 * Everything the coach's local tools can read. Built from the same hooks and deterministic
 * modules the rest of the app uses, so the coach and the screens never disagree.
 */
import type { Consent } from '../ai/consent'
import type { PlannerState } from '../app/usePlanner'
import type { LimiterShare } from '../app/useLimiters'
import type { PlateauState } from '../app/usePlateau'
import type { ResilienceState } from '../app/useResilience'
import type { WeeklyReview } from '../app/weeklyReview'
import type { FuelingState } from '../data/repositories/fueling'
import type {
  Equipment,
  Experiment,
  Profile,
  Program,
  SessionRecord,
  SetLog,
  Slot,
  TrainingFocus,
} from '../data/records'
import type { Dashboard } from '../domain/analytics/dashboard'
import type { CatalogExercise } from '../domain/catalog/types'
import type { GoalView } from '../domain/goals/board'
import type { LimiterAnswer } from '../domain/insights/limiters'
import type { FocusDose, InvestigationCheckReview, TrainingFocusReview } from '../domain/strength/focusReview'
import type { LocalDate } from '../domain/time/time'
import type { MassUnit } from '../domain/units/mass'

export interface CoachMemoryItem {
  id: string
  kind: 'preference' | 'note'
  text: string
  updatedAt: number
}

export interface CoachData {
  session(id: string): Promise<SessionRecord | undefined>
  /** Most recent sessions first (completed and abandoned; never in progress unless asked). */
  recentSessions(limit: number): Promise<SessionRecord[]>
  activeSession(): Promise<SessionRecord | undefined>
  setsForSession(id: string): Promise<SetLog[]>
  slotsForSession(id: string): Promise<Slot[]>
  sets(ids: readonly string[]): Promise<SetLog[]>
  setsSince(date: LocalDate): Promise<SetLog[]>
}

export interface CoachEnv {
  now: number
  asOf: LocalDate
  unit: MassUnit
  /** The open database is the isolated demo database (answers say so). */
  demo: boolean
  consent: Consent
  profile: Profile | null
  dashboard: Dashboard
  resilience: ResilienceState
  plateau: PlateauState | null
  planner: PlannerState | null
  /** Where every goal stands, as on the Goals screen. */
  goals: GoalView[]
  /** The ranked answer to "what's holding me back?", with only what may be shared. Null without a plan. */
  limiters: ((share: LimiterShare, limit?: number) => LimiterAnswer) | null
  /** The weekly review, as on its own screen, with only what may be shared. Null without a plan. */
  review?: ((share: LimiterShare) => WeeklyReview) | null
  strengthBenchmarks?: Record<string, number>
  weaknessHistory?: TrainingFocus[]
  trainingFocus?: {
    focus: TrainingFocus
    dose: FocusDose | null
    review: TrainingFocusReview | null
    checkReview?: InvestigationCheckReview | null
  } | null
  fueling?: Pick<FuelingState, 'summary' | 'review'> | null
  programs: Program[]
  /** N-of-1 experiments (Strength lab); empty when the athlete has none. */
  experiments: Experiment[]
  equipment: Equipment[]
  exercises: readonly CatalogExercise[]
  memories: CoachMemoryItem[]
  data: CoachData
}
