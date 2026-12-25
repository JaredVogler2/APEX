import { useMemo } from 'react'
import { useTodayPlan } from '../../app/useToday'
import { suggestionSettled } from '../../data/repositories/planEdits'
import { exerciseName } from '../../domain/catalog/catalog'
import { fixSide, SIDE_START_KEY, sideKey, sideStart, sideValue } from '../../domain/planner/fixes'
import type { SideGap } from '../../domain/strength/sideBalance'
import { formatLocalDate } from '../../domain/time/time'
import { cx } from '../../ui/cx'
import { Badge, Card, SectionTitle } from '../../ui/primitives'
import { SuggestedChange } from '../train/SuggestedChange'

const STATUS = { even: { label: 'Even', tone: 'good' }, watch: { label: 'Worth watching', tone: 'neutral' }, act: { label: 'Clear gap', tone: 'warn' } } as const
const TREND = { closing: 'The gap is closing.', widening: 'The gap is growing.', steady: '' } as const

/** Left against right on every one-sided exercise with enough workouts to compare. */
export function SidesCard() {
  const { state } = useTodayPlan()
  const rows = useMemo(
    () =>
      state?.sides.map((g) => ({
        g,
        fix: g.status === 'act' && !suggestionSettled(state.planEdits, sideKey(g.exerciseId), state.measure.asOf) ? fixSide(g, state.planContext()) : null,
      })),
    [state],
  )
  const start = useMemo(() => (state && !state.sides.length && !suggestionSettled(state.planEdits, SIDE_START_KEY, state.measure.asOf) ? sideStart(state.planContext()) : null), [state])
  if (!state || !rows) return null
  const { formatKg } = state.planContext()
  return (
    <section aria-labelledby="sides-h" data-testid="sides">
      <SectionTitle id="sides-h">Left and right</SectionTitle>
      {rows.length ? (
        <Card className="space-y-5">
          {rows.map(({ g, fix }) => (
            <div key={g.exerciseId} className="space-y-2">
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-[16px] font-semibold leading-snug">{exerciseName(g.exerciseId)}</h3>
                <Badge tone={STATUS[g.status].tone}>{STATUS[g.status].label}</Badge>
              </div>
              <Bars g={g} formatKg={formatKg} />
              <p className="text-[13px] text-text-2">
                {g.status === 'even'
                  ? `No side is clearly ahead over ${g.sessions} workouts.`
                  : `The ${g.weaker} side is about ${Math.round(g.gapPct)}% behind, in ${g.behind} of ${g.sessions} workouts since ${formatLocalDate(g.first)}.`}{' '}
                {g.trend && g.status !== 'even' ? TREND[g.trend] : ''}
              </p>
              {fix ? (
                <SuggestedChange edit={fix} view={state} headingLevel={4} brief />
              ) : g.status === 'act' && g.trend !== 'closing' ? (
                <p className="text-[13px] text-text-2">Start every set with your {g.weaker} side, then stop the other side at the same number.</p>
              ) : null}
            </div>
          ))}
          <p className="border-t border-line pt-3 text-[13px] text-text-2">
            Most people have a small difference. APEX flags one from about 15%, a common rule of thumb rather than a proven limit, and a gap doesn’t mean you’ll get hurt.
          </p>
        </Card>
      ) : (
        <Card className="space-y-3">
          <p className="text-[14px] text-text-2">
            Log a one-sided exercise such as a dumbbell row or a side plank, with a set for each side, in three workouts. APEX then compares your left and right.
          </p>
          {start ? <SuggestedChange edit={start} view={state} /> : null}
        </Card>
      )}
    </section>
  )
}

function Bars({ g, formatKg }: { g: SideGap; formatKg: (kg: number) => string }) {
  const most = Math.max(g.left, g.right)
  return (
    <dl className="num grid grid-cols-[auto_1fr_auto] items-center gap-x-3 gap-y-1.5 text-[14px]">
      {(['left', 'right'] as const).map((side) => (
        <div key={side} className="contents">
          <dt className="capitalize text-text-2">{side}</dt>
          <dd aria-hidden className="h-2.5 overflow-hidden rounded-full bg-surface-3">
            <span className={cx('block h-full rounded-full', g.status !== 'even' && side === g.weaker ? 'bg-warn' : 'bg-accent-bright')} style={{ width: `${(g[side] / most) * 100}%` }} />
          </dd>
          <dd className="text-right font-semibold">{sideValue(g, side, formatKg)}</dd>
        </div>
      ))}
    </dl>
  )
}
