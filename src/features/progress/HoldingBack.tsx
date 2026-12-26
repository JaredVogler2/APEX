import type { ReactNode } from 'react'
import { useDb } from '../../app/db-context'
import { bringBack } from '../../app/limiterActions'
import { useAttempt } from '../../app/useAttempt'
import { useLimiters } from '../../app/useLimiters'
import type { PlannerState } from '../../app/usePlanner'
import { usePlanChanges } from '../../app/usePlanChanges'
import { HOW_IT_RANKS, type Limiter, type LimiterAnswer, type LimiterPlace } from '../../domain/insights/limiters'
import { onTrial } from '../../domain/review/decide'
import { clearWords } from '../../domain/review/words'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Card, SectionTitle, Skeleton } from '../../ui/primitives'
import { Findings, HowSure, LiftNotes, RunningChanges } from './Findings'

/** One finding of the ranked answer on its own, for a screen it concerns. */
export function LimiterAdvice({ item, planner, here }: { item: Limiter; planner: PlannerState; here?: LimiterPlace }) {
  const changes = usePlanChanges(planner.editEffects)
  return (
    <Card as="article" className="space-y-4" data-testid="limiter">
      <div>
        <HowSure of={item} />
        <h3 className="mt-1.5 text-[20px] font-bold leading-tight">{item.title}</h3>
        <p className="mt-1 text-[15px] text-text-2">{item.why}</p>
      </div>
      <Findings item={item} planner={planner} running={onTrial(changes ?? [])} here={here} />
    </Card>
  )
}

/** "What's holding you back?": the first finding in full with one thing to do, the rest a tap away. */
export function HoldingBack({ planner }: { planner: PlannerState | null }) {
  const answer = useLimiters(planner)
  const changes = usePlanChanges(planner?.editEffects)
  if (!planner || !answer || !changes)
    return (
      <section aria-busy aria-label="What’s holding you back">
        <SectionTitle>What’s holding you back</SectionTitle>
        <Skeleton className="h-72" />
      </section>
    )
  const [top, ...rest] = answer.items
  const running = onTrial(changes)
  return (
    <section aria-labelledby="holding-back" data-testid="holding-back">
      <SectionTitle id="holding-back">What’s holding you back</SectionTitle>
      <div className="space-y-3">
        {top ? (
          <Card as="article" className="space-y-4" data-testid="limiter">
            <div>
              <HowSure of={top} />
              <h3 className="mt-1.5 text-[22px] font-bold leading-tight">{top.title}</h3>
              <p className="mt-1 text-[15px] text-text-2">{top.why}</p>
            </div>
            <Findings item={top} planner={planner} running={running} first />
          </Card>
        ) : (
          <AllClear answer={answer} />
        )}
        {answer.state === 'improve' && answer.good.length + answer.unclear.length + answer.stuck.length ? <YourLifts answer={answer} /> : null}
        {running.length ? <RunningChanges changes={running} /> : null}
        {rest.length ? (
          <div className="card divide-y divide-[var(--line)] p-0">
            <h3 className="px-4 pb-1 pt-3 text-[14px] font-semibold text-text-2">Also worth a look</h3>
            {rest.map((item) => (
              <details key={item.key} className="group" data-testid="limiter-more">
                <Summary>{item.title}</Summary>
                <div className="space-y-4 px-4 pb-4">
                  <p className="text-[14px] text-text-2">{item.why}</p>
                  <Findings item={item} planner={planner} running={running} />
                </div>
              </details>
            ))}
          </div>
        ) : null}
        {answer.aside.length ? <PutAside answer={answer} /> : null}
        <details className="group px-1">
          <summary className="flex min-h-11 cursor-pointer items-center gap-1 text-[14px] font-semibold text-text-2">
            How APEX decides what comes first
            <Icon name="chevronDown" size={16} className="transition-transform group-open:rotate-180" />
          </summary>
          <p className="text-[14px] text-text-2">Always in this order, from your own log. Nothing in your plan changes until you say yes.</p>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-[14px] text-text-2">
            {HOW_IT_RANKS.map((r) => (
              <li key={r.title}><span className="font-semibold text-text">{r.title}.</span> {r.why}</li>
            ))}
          </ol>
        </details>
      </div>
    </section>
  )
}

const Summary = ({ children }: { children: ReactNode }) => (
  <summary className="flex min-h-14 cursor-pointer items-center justify-between gap-3 px-4 py-2 font-semibold">
    <span className="min-w-0">{children}</span>
    <Icon name="chevronDown" size={18} className="shrink-0 text-text-3 transition-transform group-open:rotate-180" />
  </summary>
)

function PutAside({ answer }: { answer: LimiterAnswer }) {
  const { ctx } = useDb()
  const attempt = useAttempt()
  const n = answer.aside.length
  return (
    <Button variant="quiet" block data-testid="limiters-bring-back" onClick={() => void attempt(() => bringBack(ctx(), answer))}>
      {n === 1 ? 'Show the one I put aside' : `Show the ${n} I put aside`}
    </Button>
  )
}

function AllClear({ answer }: { answer: LimiterAnswer }) {
  const { title, text } = clearWords(answer)
  return (
    <Card as="article" className="space-y-3" data-testid="limiter-clear">
      <div>
        <h3 className="text-[22px] font-bold leading-tight">{title}</h3>
        <p className="mt-1 text-[15px] text-text-2">{text}</p>
      </div>
      <LiftNotes answer={answer} />
    </Card>
  )
}

const YourLifts = ({ answer }: { answer: LimiterAnswer }) => (
  <Card as="div" className="space-y-2">
    <h3 className="text-[14px] font-semibold text-text-2">{answer.unclear.length + answer.stuck.length ? 'Your lifts' : 'Going well'}</h3>
    <LiftNotes answer={{ ...answer, needs: [] }} />
  </Card>
)
