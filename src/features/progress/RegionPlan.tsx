import { useMemo } from 'react'
import { useTodayPlan } from '../../app/useToday'
import { suggestionSettled } from '../../data/repositories/planEdits'
import { REGION_INFO, VOLUME_RANGES, type BodyRegionId } from '../../domain/body/muscleBalance'
import { exerciseName } from '../../domain/catalog/catalog'
import { muscleFix, setsAWeek, type NoFix } from '../../domain/planner/fixes'
import { regionKey } from '../../domain/planner/suggest'
import { SuggestedChange } from '../train/SuggestedChange'

const NO_FIX: Record<Exclude<NoFix, 'enough'>, (minutes: number) => string> = {
  'no-room': (m) => `More work here would push out something your ${m} minutes need more. A longer workout or one more training day makes room.`,
  'no-exercise': () => 'None of the exercises for this area fit your equipment and limits right now.',
}

/** What the weekly plan gives a muscle, and one change when that is too little. */
export function RegionPlan({ region }: { region: BodyRegionId }) {
  const { state } = useTodayPlan()
  const view = useMemo(() => {
    if (!state) return null
    const c = state.planContext()
    const settled = suggestionSettled(state.planEdits, regionKey(region), c.measure.asOf)
    const { fix, because } = muscleFix(region, c)
    return {
      sets: c.week.sets(region),
      evenedOut: c.week.days.flatMap((d) => d.slots.flatMap((s) => (s.from === 'balance' && s.region === region ? [`${exerciseName(s.exerciseId)} on ${d.title}`] : []))),
      fix: settled ? null : fix,
      why: settled ? 'You already decided on a change for this area. See your plan changes.' : because && because !== 'enough' ? NO_FIX[because](c.usualMin) : null,
    }
  }, [state, region])
  if (!state || !view) return null
  const { low } = VOLUME_RANGES[REGION_INFO[region].tier]
  return (
    <section className="mt-4 space-y-2 border-t border-line pt-3" data-testid="region-plan">
      <h3 className="text-[16px] font-bold">In your plan</h3>
      <p className="num text-[15px] text-text-2">
        A normal week gives about <strong className="text-text">{setsAWeek(view.sets)}</strong>
        {view.sets >= low ? ', within the typical range or above.' : `. A typical week has at least ${low}.`}
      </p>
      {view.evenedOut.length ? <p className="text-[14px] text-text-2">APEX added {view.evenedOut.join(' and ')} to even out your week.</p> : null}
      {view.fix ? <SuggestedChange edit={view.fix} view={state} headingLevel={4} /> : view.why ? <p className="text-[14px] text-text-2">{view.why}</p> : null}
    </section>
  )
}
