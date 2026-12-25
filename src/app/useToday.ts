import { useCallback, useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { changeToday, getSetting } from '../data/repositories/settings'
import { NOTHING_CHOSEN, planReadiness, SETTINGS, type Today, type TodayChoice } from '../data/settings'
import { localDateOf, systemClock, type LocalDate } from '../domain/time/time'
import { useDb } from './db-context'
import { useNow } from './useNow'
import { usePlanner, type PlannerState } from './usePlanner'

/** Choices made earlier today; anything from another day no longer applies. */
export const todayFrom = (stored: TodayChoice | null, asOf: LocalDate): Today =>
  stored?.date === asOf ? stored : NOTHING_CHOSEN

/** What was just tapped, until the database has caught up with it. */
export const newestChoice = (tapped: TodayChoice | null, stored: TodayChoice | null): TodayChoice | null =>
  tapped && tapped.rev > (stored?.rev ?? 0) ? tapped : stored

export interface TodayPlan {
  today: Today
  /** Null while loading. */
  state: PlannerState | null
  change: (patch: Partial<Today> | ((t: Today) => Partial<Today>)) => Promise<void>
}

/**
 * Today's workout. Home, Train and the plan screen share these choices, so the minutes picked in one
 * place are the minutes everywhere, and they survive a reload at the gym.
 */
export function useTodayPlan(): TodayPlan {
  const { db, ctx } = useDb()
  const asOf = localDateOf(useNow(60_000), systemClock.timeZone())
  const stored = useLiveQuery(() => getSetting(db, SETTINGS.today), [db])
  const [tapped, setTapped] = useState<TodayChoice | null>(null)
  const saved = stored ?? null
  const today = useMemo(() => todayFrom(newestChoice(tapped, saved), asOf), [tapped, saved, asOf])
  const state = usePlanner({
    dayKey: today.dayKey,
    budgetMin: today.budgetMin,
    readiness: planReadiness(today.readiness),
    todayEdits: today.edits,
  })
  const change = useCallback<TodayPlan['change']>(
    async (patch) => {
      const next = typeof patch === 'function' ? patch : () => patch
      setTapped((t) => {
        const latest = newestChoice(t, saved)
        const current = todayFrom(latest, asOf)
        return { ...current, ...next(current), date: asOf, rev: (latest?.rev ?? 0) + 1 }
      })
      try {
        await changeToday(ctx(), next)
      } catch (e) {
        setTapped(null)
        throw e
      }
    },
    [ctx, saved, asOf],
  )
  return { today, state: stored === undefined ? null : state, change }
}
