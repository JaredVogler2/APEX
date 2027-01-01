import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { DbProvider, useDb, useProfile, useSetting } from './db-context'
import { ErrorBoundary } from './ErrorBoundary'
import { BottomNav, tabForRoute } from './BottomNav'
import { Sidebar } from './Sidebar'
import { Link, navigate, useRoute, type Route } from './router'
import { useLiveQuery } from 'dexie-react-hooks'
import { useCatalog } from './useCatalog'
import { useNow } from './useNow'
import { getActiveSession } from '../data/repositories/sessions'
import type { SessionRecord } from '../data/records'
import { activeElapsedSec, isPaused } from '../domain/session/state'
import { formatDuration } from '../domain/time/time'
import { useApplyTheme } from './theme'
import { useOnline } from './useOnline'
import { applyUpdate, subscribeUpdate, type UpdateState } from './pwa'
import { SETTINGS } from '../data/settings'
import { ToastProvider } from '../ui/Toast'
import { Banner, Skeleton } from '../ui/primitives'
import { Button } from '../ui/Button'
import { Icon } from '../ui/Icon'
import { CreatorLink } from '../ui/Brand'
import { Onboarding } from '../features/onboarding/Onboarding'
import { Home } from '../features/home/Home'
import { NotFound } from '../features/NotFound'

const Settings = lazy(() =>
  import('../features/settings/Settings').then((m) => ({ default: m.Settings })),
)
const SettingsData = lazy(() =>
  import('../features/settings/SettingsData').then((m) => ({ default: m.SettingsData })),
)
const SettingsDisplay = lazy(() =>
  import('../features/settings/SettingsDisplay').then((m) => ({ default: m.SettingsDisplay })),
)
const SettingsProfile = lazy(() =>
  import('../features/settings/SettingsProfile').then((m) => ({ default: m.SettingsProfile })),
)
const GoalsScreen = lazy(() => import('../features/goals/GoalsScreen').then((m) => ({ default: m.GoalsScreen })))
const GoalScreen = lazy(() => import('../features/goals/GoalScreen').then((m) => ({ default: m.GoalScreen })))
const SettingsAbout = lazy(() =>
  import('../features/settings/SettingsAbout').then((m) => ({ default: m.SettingsAbout })),
)
const SettingsPrivacy = lazy(() =>
  import('../features/settings/SettingsPrivacy').then((m) => ({ default: m.SettingsPrivacy })),
)
const SettingsEquipment = lazy(() =>
  import('../features/settings/SettingsEquipment').then((m) => ({ default: m.SettingsEquipment })),
)
const ExercisesScreen = lazy(() =>
  import('../features/exercises/ExercisesScreen').then((m) => ({ default: m.ExercisesScreen })),
)
const ExerciseDetail = lazy(() =>
  import('../features/exercises/ExerciseDetail').then((m) => ({ default: m.ExerciseDetail })),
)
const TrainScreen = lazy(() =>
  import('../features/train/TrainScreen').then((m) => ({ default: m.TrainScreen })),
)
const PaperWorkoutScreen = lazy(() => import('../features/paper/PaperWorkoutScreen'))
const History = lazy(() =>
  import('../features/train/History').then((m) => ({ default: m.History })),
)
const SessionRunner = lazy(() =>
  import('../features/session/SessionRunner').then((m) => ({ default: m.SessionRunner })),
)
const MuscleMap = lazy(() =>
  import('../features/progress/MuscleMapScreen').then((m) => ({ default: m.MuscleMapScreen })),
)
const StrengthBalance = lazy(() =>
  import('../features/progress/StrengthBalanceScreen').then((m) => ({ default: m.StrengthBalanceScreen })),
)
const Progress = lazy(() =>
  import('../features/progress/Progress').then((m) => ({ default: m.Progress })),
)
const WeakLinks = lazy(() =>
  import('../features/progress/WeakLinksScreen').then((m) => ({ default: m.WeakLinksScreen })),
)
const LiftDetail = lazy(() =>
  import('../features/progress/LiftDetail').then((m) => ({ default: m.LiftDetail })),
)
const PlateauScreen = lazy(() =>
  import('../features/progress/PlateauScreen').then((m) => ({ default: m.PlateauScreen })),
)
const PlanScreen = lazy(() => import('../features/train/PlanScreen').then((m) => ({ default: m.PlanScreen })))
const PlanChangesScreen = lazy(() =>
  import('../features/train/PlanChangesScreen').then((m) => ({ default: m.PlanChangesScreen })),
)
const BodyScreen = lazy(() =>
  import('../features/progress/BodyScreen').then((m) => ({ default: m.BodyScreen })),
)
const ResilienceScreen = lazy(() => import('../features/resilience/ResilienceScreen').then((m) => ({ default: m.ResilienceScreen })))
const SettingsRestrictions = lazy(() => import('../features/settings/SettingsRestrictions').then((m) => ({ default: m.SettingsRestrictions })))
const CoachThread = lazy(() =>
  import('../features/coach/CoachThread').then((m) => ({ default: m.CoachThread })),
)
const LabScreen = lazy(() => import('../features/lab/LabScreen').then((m) => ({ default: m.LabScreen })))
const SettingsLabs = lazy(() =>
  import('../features/settings/SettingsLabs').then((m) => ({ default: m.SettingsLabs })),
)
const SettingsAi = lazy(() =>
  import('../features/settings/ai/SettingsAi').then((m) => ({ default: m.SettingsAi })),
)
const CoachScreen = lazy(() =>
  import('../features/coach/CoachScreen').then((m) => ({ default: m.CoachScreen })),
)
const WeeklyReviewScreen = lazy(() => import('../features/review/WeeklyReviewScreen').then((m) => ({ default: m.WeeklyReviewScreen })))
const SessionReview = lazy(() =>
  import('../features/session/SessionReview').then((m) => ({ default: m.SessionReview })),
)

/** Routes that work before onboarding (restore from backup, privacy info). */
function allowedBeforeOnboarding(r: Route): boolean {
  return (
    r.name === 'onboarding' ||
    (r.name === 'settings-section' &&
      (r.section === 'data' || r.section === 'privacy' || r.section === 'about'))
  )
}

function Screen({ route }: { route: Route }): ReactNode {
  switch (route.name) {
    case 'home':
      return <Home />
    case 'onboarding':
      return <Onboarding />
    case 'train':
      return <TrainScreen />
    case 'paper':
      return <PaperWorkoutScreen />
    case 'history':
      return <History />
    case 'session':
      return <SessionRunner id={route.id} />
    case 'session-review':
      return <SessionReview id={route.id} />
    case 'weekly-review':
      return <WeeklyReviewScreen />
    case 'progress':
      return <Progress />
    case 'weak-links':
      return <WeakLinks />
    case 'muscle-map':
      return <MuscleMap />
    case 'strength-balance':
      return <StrengthBalance />
    case 'coach':
      return <CoachScreen />
    case 'coach-thread':
      return <CoachThread id={route.id} />
    case 'resilience':
      return <ResilienceScreen />
    case 'lift':
      return <LiftDetail liftKey={route.key} />
    case 'body':
      return <BodyScreen />
    case 'plateau':
      return <PlateauScreen />
    case 'lab':
      return <LabScreen />
    case 'plan':
      return <PlanScreen />
    case 'plan-changes':
      return <PlanChangesScreen />
    case 'goals':
      return <GoalsScreen />
    case 'goal':
      return <GoalScreen key={route.id} id={route.id} />
    case 'exercises':
      return <ExercisesScreen />
    case 'exercise':
      return <ExerciseDetail id={route.id} />
    case 'settings':
      return <Settings />
    case 'settings-section':
      switch (route.section) {
        case 'data':
          return <SettingsData />
        case 'display':
          return <SettingsDisplay />
        case 'profile':
          return <SettingsProfile />
        case 'goals':
          return <GoalsScreen />
        case 'about':
          return <SettingsAbout />
        case 'privacy':
          return <SettingsPrivacy />
        case 'equipment':
          return <SettingsEquipment />
        case 'restrictions':
          return <SettingsRestrictions />
        case 'ai':
          return <SettingsAi />
        case 'labs':
          return <SettingsLabs />
        default:
          return <NotFound />
      }
    default:
      return <NotFound />
  }
}

function Loading() {
  return (
    <div
      className="mx-auto max-w-xl space-y-3 px-4 pt-10"
      role="status"
      aria-busy="true"
      aria-label="Loading"
    >
      <Skeleton className="h-8 w-40" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  )
}

function UpdatePrompt({ session }: { session: SessionRecord | null | undefined }) {
  const [state, setState] = useState<UpdateState>({ updateReady: false, offlineReady: false })
  useEffect(() => subscribeUpdate(setState), [])
  if (!state.updateReady || session === undefined) return null
  const pauseRequired = session !== null && !isPaused(session.pauses)
  return (
    <aside
      className="px-3 pt-[max(0.5rem,env(safe-area-inset-top))] lg:pl-64"
      aria-label="APEX update"
    >
      <div className="mx-auto flex max-w-xl items-center gap-3 rounded-2xl border border-line bg-surface px-3 py-2.5 text-text">
        <Icon name="refreshCw" size={18} className="shrink-0 text-accent-ink" />
        <div className="min-w-0 flex-1 text-sm" role="status">
          <p className="font-semibold">A new version of APEX is ready.</p>
          {session ? (
            <p className="text-text-2">
              {pauseRequired ? 'Pause your workout to update.' : 'Your logged sets are saved.'}
            </p>
          ) : null}
        </div>
        {!pauseRequired ? (
          <Button variant="primary" className="shrink-0" onClick={applyUpdate}>
            Update
          </Button>
        ) : null}
      </div>
    </aside>
  )
}

function ActiveWorkoutBar({ session }: { session: SessionRecord }) {
  const now = useNow(1000)
  return (
    <div className="fixed inset-x-0 bottom-[calc(var(--nav-h)+env(safe-area-inset-bottom))] z-30 px-3 pb-2 lg:bottom-4 lg:pl-64">
      <Link
        to={{ name: 'session', id: session.id }}
        className="mx-auto flex max-w-xl items-center gap-3 rounded-2xl bg-text px-4 py-2.5 text-bg shadow-xl"
        aria-label={`Workout in progress: ${session.title}. Resume`}
      >
        <span className="relative flex size-2.5">
          <span className="absolute inline-flex size-full animate-ping rounded-full bg-accent opacity-75" />
          <span className="relative inline-flex size-2.5 rounded-full bg-accent" />
        </span>
        <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">{session.title}</span>
        <span className="num text-[14px] opacity-80">
          {formatDuration(activeElapsedSec(session.startedAt, session.pauses, now))}
        </span>
        <span className="text-[14px] font-bold text-accent-inverse">Resume</span>
      </Link>
    </div>
  )
}

function Shell() {
  const route = useRoute()
  const profile = useProfile()
  const { db, mode, connectionProblem, switchMode } = useDb()
  // Before any screen looks an exercise up by its ID.
  const { ready } = useCatalog()
  const online = useOnline()
  const active = useLiveQuery(async () => (await getActiveSession(db)) ?? null, [db])
  const [theme] = useSetting(SETTINGS.theme)
  const [motion] = useSetting(SETTINGS.reducedMotion)
  useApplyTheme(theme, motion)

  const needsOnboarding =
    profile === null || (profile !== undefined && !profile.onboardingCompletedAt)
  useEffect(() => {
    if (needsOnboarding && !allowedBeforeOnboarding(route))
      navigate({ name: 'onboarding' }, { replace: true })
    if (!needsOnboarding && profile && route.name === 'onboarding')
      navigate({ name: 'home' }, { replace: true })
  }, [needsOnboarding, profile, route])

  const tab = tabForRoute(route)
  const showNav =
    !needsOnboarding &&
    profile !== undefined &&
    route.name !== 'onboarding' &&
    route.name !== 'session'

  return (
    <div
      className={
        showNav
          ? active
            ? 'pb-[calc(var(--nav-h)+env(safe-area-inset-bottom)+84px)]'
            : 'pb-[calc(var(--nav-h)+env(safe-area-inset-bottom)+16px)]'
          : ''
      }
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[60] focus:rounded-xl focus:bg-surface focus:px-4 focus:py-2"
      >
        Skip to content
      </a>
      {mode === 'demo' && route.name !== 'onboarding' ? (
        <div
          className="sticky top-0 z-30 flex items-center justify-center gap-2 bg-info px-3 py-1.5 text-[13px] font-semibold text-white dark:text-[#0b0b0c]"
          role="status"
        >
          <Icon name="layers" size={15} /> Demo data — not your records
          <button type="button" className="reach ml-2 underline" onClick={() => switchMode('real')}>
            Exit
          </button>
        </div>
      ) : null}
      {!online ? (
        <div
          className="flex items-center justify-center gap-1.5 bg-surface-2 py-1 text-[12px] font-semibold text-text-2"
          role="status"
        >
          <Icon name="wifiOff" size={13} /> Offline · Workouts and on-device coaching available
        </div>
      ) : null}
      {connectionProblem ? (
        <div className="mx-auto max-w-xl px-4 pt-3">
          <Banner
            tone="warn"
            role="alert"
            title="Storage connection lost"
            action={
              <Button size="sm" variant="secondary" onClick={() => window.location.reload()}>
                Reload
              </Button>
            }
          >
            {connectionProblem}
          </Banner>
        </div>
      ) : null}
      <UpdatePrompt session={active} />
      <main id="main" tabIndex={-1} className={showNav ? 'lg:pl-64' : ''}>
        <ErrorBoundary key={route.name}>
          <Suspense fallback={<Loading />}>
            {profile === undefined || !ready ? <Loading /> : <Screen route={route} />}
          </Suspense>
        </ErrorBoundary>
      </main>
      {showNav ? (
        <footer className="hidden px-4 pb-6 pt-2 text-center text-[12px] text-text-3 lg:ml-64 lg:block">
          APEX — by <CreatorLink />
        </footer>
      ) : null}
      {showNav && active && route.name !== 'home' ? <ActiveWorkoutBar session={active} /> : null}
      {showNav ? <BottomNav active={tab} /> : null}
      {showNav ? <Sidebar active={tab} routeName={route.name} /> : null}
    </div>
  )
}

export function App() {
  return (
    <ErrorBoundary>
      <DbProvider>
        <ToastProvider>
          <Shell />
        </ToastProvider>
      </DbProvider>
    </ErrorBoundary>
  )
}
