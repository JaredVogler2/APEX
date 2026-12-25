import { useMemo } from 'react'
import { useDb, useProfile } from '../../app/db-context'
import type { PlannerState } from '../../app/usePlanner'
import { useAttempt } from '../../app/useAttempt'
import { useTodayPlan } from '../../app/useToday'
import { suggestionSettled } from '../../data/repositories/planEdits'
import { updateProfile } from '../../data/repositories/profile'
import { inSentence } from '../../domain/catalog/catalog'
import { liftFix, liftKey, type NoFix } from '../../domain/planner/fixes'
import { comparedName, comparedWith, typicalRange, type CompareStatus, type LiftComparison } from '../../domain/strength/ratios'
import { formatLocalDate } from '../../domain/time/time'
import { RangeBar } from '../../ui/charts'
import { Badge, Card, SectionTitle, Segmented } from '../../ui/primitives'
import { SuggestedChange } from '../train/SuggestedChange'
import { TestOffer } from '../train/TestOffer'

const STATUS: Record<Exclude<CompareStatus, 'untested'>, { label: string; tone: 'good' | 'info' | 'warn' }> = {
  low: { label: 'Behind', tone: 'warn' },
  typical: { label: 'Typical', tone: 'good' },
  high: { label: 'Strong', tone: 'info' },
}
const BASIS: Record<LiftComparison['basis'], string> = { meets: 'meet results', study: 'small studies', convention: 'a coaching rule of thumb' }
const NO_FIX: Record<Exclude<NoFix, 'enough'>, string> = {
  'no-room': 'More work for it would push out something your minutes need more. A longer workout or one more training day makes room.',
  'no-exercise': 'None of the exercises for it fit your equipment and limits right now.',
}
const pct = (v: number) => `${Math.round(v)}%`

/** How the lifts compare with each other, and one change for a lift that is clearly behind. */
export function LiftBalance() {
  const { ctx } = useDb()
  const attempt = useAttempt()
  const profile = useProfile()
  const { state } = useTodayPlan()
  const rows = useMemo(
    () =>
      state?.comparisons.flatMap((c) => {
        if (c.status === 'untested') return []
        const act = c.status === 'low' && c.sure
        const settled = act && suggestionSettled(state.planEdits, liftKey(c.exerciseId), state.measure.asOf)
        return [{ c, settled, found: act && !settled ? liftFix(c, state.planContext()) : null }]
      }),
    [state],
  )
  if (!state || !rows || !profile) return null
  const untested = state.comparisons.filter((c) => c.status === 'untested')
  return (
    <>
      <section aria-labelledby="lifts-h" data-testid="lift-balance">
        <SectionTitle id="lifts-h">Lift against lift</SectionTitle>
        <Card className="space-y-5">
          {rows.length ? (
            <>
              <ul className="space-y-5">
                {rows.map(({ c, settled, found }) => (
                  <li key={c.exerciseId} className="space-y-2">
                    <Compared c={c} />
                    {found?.fix ? <SuggestedChange edit={found.fix} view={state} brief /> : null}
                    {found?.because && found.because !== 'enough' ? <p className="text-[14px] text-text-2">{NO_FIX[found.because]}</p> : null}
                    {settled ? <p className="text-[14px] text-text-2">You already decided on a change for this. See your plan changes.</p> : null}
                  </li>
                ))}
              </ul>
              {rows.some((r) => r.c.kind === 'total') ? (
                <div className="space-y-1.5">
                  <p className="text-[14px] font-semibold">Compare my squat, bench and deadlift with</p>
                  <Segmented
                    label="Compare with"
                    value={profile.dotsCategory ?? 'all'}
                    onChange={(v) => void attempt(() => updateProfile(ctx(), { dotsCategory: v === 'all' ? null : v }))}
                    options={[{ value: 'all', label: 'All lifters' }, { value: 'male', label: 'Men' }, { value: 'female', label: 'Women' }]}
                  />
                </div>
              ) : null}
            </>
          ) : (
            <p className="text-[14px] text-text-2">Log your squat, bench press and deadlift, and APEX compares them with each other. It takes two workouts with each to be sure.</p>
          )}
          <details className="border-t border-line text-[14px] text-text-2">
            <summary className="min-h-11 cursor-pointer py-3 font-semibold text-text">How this works</summary>
            <div className="space-y-2 pb-1">
              <p>Your log shows what changes. A lift that has always been behind never changes, so APEX compares your lifts with each other instead.</p>
              <p>The ranges for squat, bench and deadlift cover 8 in 10 lifters in public meet results: 205,392 men and 100,254 women, drug-tested, without support gear. Lifters known to be under 18 or over 49 are left out. Ranges for the other lifts come from small studies or are coaching rules of thumb, as marked.</p>
              <p>Build, practice and technique change these numbers too. A low one is a lead worth testing, not a verdict, and two workouts must agree before APEX suggests a change.</p>
            </div>
          </details>
        </Card>
      </section>
      {untested.length ? <Untested rows={untested} state={state} /> : null}
    </>
  )
}

function Compared({ c }: { c: LiftComparison }) {
  const { label, tone } = c.status === 'low' && !c.sure ? { label: 'First look', tone: 'neutral' as const } : STATUS[c.status as Exclude<CompareStatus, 'untested'>]
  const since = c.sessions[0]
  const n = c.sessions.length
  return (
    <>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[16px] font-semibold leading-snug">{comparedName(c)}</h3>
          <p className="num text-[14px] text-text-2">
            <strong className="text-text">{pct(c.pct!)}</strong> of your {comparedWith(c)}
            <span className="sr-only">. Typical is {typicalRange(c)}.</span>
          </p>
        </div>
        <Badge tone={tone}>{label}</Badge>
      </div>
      <RangeBar value={c.pct!} low={c.low} high={c.high} format={pct} tone={c.status === 'low' ? 'warn' : 'accent'} />
      {c.status === 'low' ? (
        <p className="text-[14px] text-text-2">
          {c.kind === 'total' ? 'Compared with your other two lifts, this one has the most room to grow.' : `That usually points to ${c.points}.`}
          {c.sure ? '' : ' One workout is a first look; a second one decides.'}
        </p>
      ) : null}
      <p className="text-[13px] text-text-2">
        Range from {BASIS[c.basis]}. {since ? `${n} ${n === 1 ? 'workout' : 'workouts'} since ${formatLocalDate(since.on)}.` : 'Uses an older max, or one you entered.'}
      </p>
    </>
  )
}

/** Lifts that aren't in the log yet, and the next one worth testing. */
function Untested({ rows, state }: { rows: LiftComparison[]; state: PlannerState }) {
  const { nextTest, test } = state
  const next = nextTest && inSentence(comparedName({ ...nextTest, kind: 'support' }))
  return (
    <section aria-labelledby="untested-h" data-testid="untested-lifts">
      <SectionTitle id="untested-h">Not compared yet</SectionTitle>
      <Card className="space-y-4">
        {test ? <TestOffer state={state} /> : null}
        <p className="text-[14px] text-text-2">
          {test
            ? 'One set in two different workouts is enough for each of these.'
            : next
              ? `Next: ${next}. A test needs more room than today’s ${Math.round(state.input.budgetMin)} minutes leave, so APEX offers it on a day with more time.`
              : 'APEX suggests a short test when the main lift has three recent workouts, at most one a week. Or just log any of these.'}
        </p>
        <ul className="divide-y divide-line">
          {rows.map((c) => (
            <li key={c.exerciseId} className="py-2.5 first:pt-0 last:pb-0">
              <p className="text-[15px] font-semibold">{comparedName(c)}</p>
              <p className="text-[13px] text-text-2">Against your {comparedWith(c)}. Tests {c.points}.</p>
            </li>
          ))}
        </ul>
      </Card>
    </section>
  )
}
