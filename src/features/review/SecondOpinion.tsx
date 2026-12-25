import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { Link } from '../../app/router'
import type { WeeklyReview } from '../../app/weeklyReview'
import { AnswerSchema } from '../../coach/answer'
import type { ApexDB } from '../../data/db'
import { listMessages, listThreads } from '../../data/repositories/coach'
import { formatLocalDate, localDateOf, systemClock, weekStart } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Card } from '../../ui/primitives'
import { useAskFlow } from '../coach/useAskFlow'

/** The newest opinion the AI gave since a day, so nobody pays twice for the same week. */
async function opinionSince(db: ApexDB, day: string) {
  const on = (at: number) => localDateOf(at, systemClock.timeZone())
  const threads = (await listThreads(db)).filter((t) => t.intentId === 'weekly-review' && on(t.createdAt) >= day)
  for (const t of threads.sort((a, b) => b.createdAt - a.createdAt)) {
    const said = (await listMessages(db, t.id)).find((m) => m.answerSource === 'ai')
    const answer = AnswerSchema.safeParse(said?.answer)
    if (said && answer.success) return { threadId: t.id, on: on(said.createdAt), headline: answer.data.headline }
  }
  return null
}

/** The same facts judged once more, by the athlete's own AI. Nothing is sent before they ask. */
export function SecondOpinion({ review }: { review: WeeklyReview }) {
  const { db } = useDb()
  const { start, sheet, aiReady, sharesTraining } = useAskFlow()
  const monday = weekStart(review.asOf)
  const last = useLiveQuery(() => opinionSince(db, monday), [db, monday])
  // Pain is never up for a second opinion, and with too little logged there is nothing to judge.
  if (last === undefined || review.decision.kind === 'safety' || review.decision.kind === 'learning') return null
  const canAsk = aiReady && sharesTraining
  if (!last && !aiReady) return null
  return (
    <section aria-labelledby="second-opinion" className="mt-3" data-testid="second-opinion">
      <Card as="div">
        <h2 id="second-opinion" className="text-[17px] font-bold">{last ? 'Your AI’s second opinion' : 'Want a second opinion?'}</h2>
        {last ? (
          <Link to={{ name: 'coach-thread', id: last.threadId }} className="mt-1 flex min-h-12 items-center gap-3 py-1">
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold">{last.headline}</span>
              <span className="block text-[14px] text-text-2">From {formatLocalDate(last.on, { withWeekday: true })}</span>
            </span>
            <Icon name="chevronRight" size={16} className="shrink-0 text-text-3" />
          </Link>
        ) : (
          <p className="mt-1 text-[15px] text-text-2">Your AI gets the same facts without APEX’s answer and makes up its own mind. APEX checks what it writes against your log.</p>
        )}
        {canAsk ? (
          <Button variant={last ? 'quiet' : 'secondary'} size={last ? 'sm' : 'md'} icon="sparkles" block={!last} className={last ? 'mt-1 min-h-11!' : 'mt-3'} onClick={() => start({ id: 'weekly-review', params: {} })}>
            {last ? 'Ask again' : 'Ask your AI'}
          </Button>
        ) : aiReady ? (
          <Link to={{ name: 'settings-section', section: 'ai' }} className="mt-1 flex min-h-11 items-center justify-between gap-2 text-[15px] font-semibold text-accent-ink">
            Share your training summaries with it first
            <Icon name="chevronRight" size={16} className="shrink-0" />
          </Link>
        ) : null}
      </Card>
      {sheet}
    </section>
  )
}
