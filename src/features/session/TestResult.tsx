import { useTodayPlan } from '../../app/useToday'
import { Link } from '../../app/router'
import type { SetLog, Slot } from '../../data/records'
import { inSentence } from '../../domain/catalog/catalog'
import { comparedName, comparisonText } from '../../domain/strength/ratios'
import { RangeBar } from '../../ui/charts'
import { Card } from '../../ui/primitives'

const pct = (v: number) => `${Math.round(v)}%`

/** What a test set in this workout showed. Only while it is the newest word on that lift. */
export function TestResult({ sessionId, slots, sets }: { sessionId: string; slots: readonly Slot[]; sets: readonly SetLog[] }) {
  const { state } = useTodayPlan()
  const tested = slots.filter((s) => s.test && sets.some((x) => x.slotId === s.id && x.completed && x.setType !== 'warmup'))
  const results = tested.flatMap((s) => state?.comparisons.filter((c) => c.exerciseId === s.exerciseId && c.pct !== null && c.sessions.at(-1)?.id === sessionId) ?? [])
  if (!results.length) return null
  return (
    <Card aria-label="Test result" className="mt-3 space-y-2" data-testid="test-result">
      {results.map((c) => (
        <div key={c.exerciseId} className="space-y-2">
          <h2 className="font-semibold">Test result: {inSentence(comparedName(c))}</h2>
          <RangeBar value={c.pct!} low={c.low} high={c.high} format={pct} tone={c.status === 'low' ? 'warn' : 'accent'} />
          <p className="text-[14px] text-text-2">
            {comparisonText(c)} {c.status !== 'low' ? 'Nothing to change here.' : c.sure ? 'Two workouts agree, so there is something to work on.' : 'One workout is a first look. APEX will ask for one more test to be sure.'}
          </p>
        </div>
      ))}
      <Link to={{ name: 'strength-balance' }} className="inline-flex min-h-11 items-center text-[14px] font-semibold text-accent-ink">See all comparisons</Link>
    </Card>
  )
}
