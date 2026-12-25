import { useState } from 'react'
import type { DueReview } from '../../app/changeReviews'
import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import { formatLocalDate } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Badge } from '../../ui/primitives'
import { useToast } from '../../ui/Toast'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'

/** A change whose review date has come: what the log says, and what happens next. */
export function ReviewCard({ due, headingLevel = 3 }: { due: DueReview; headingLevel?: 3 | 4 }) {
  const { ctx } = useDb()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const Heading = `h${headingLevel}` as 'h3' | 'h4'

  async function choose({ action, done }: DueReview['choices'][number]) {
    setBusy(true)
    try {
      const undo = await due.decide(ctx(), action)
      toast({ message: done, action: { label: 'Undo', run: undo } })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'That didn’t work. Try again.', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="card space-y-3 p-4" data-testid="change-review">
      <div className="flex items-start gap-3">
        {due.exerciseId ? <ExerciseThumbnail id={due.exerciseId} /> : null}
        <div className="min-w-0 flex-1">
          <Badge tone={due.verdict.tone}>{due.verdict.label}</Badge>
          <Heading className="mt-1 text-[16px] font-bold leading-snug">{due.title}</Heading>
          <p className="text-[13px] text-text-2">Since {formatLocalDate(due.since)} · {due.by}</p>
        </div>
      </div>
      <div>
        <p className="text-[15px] font-semibold">{due.headline}</p>
        <p className="num mt-0.5 text-[14px] text-text-2">{due.detail}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {due.choices.map((c) => (
          <Button key={c.action} size="sm" variant={due.suggested === c.action ? 'primary' : 'secondary'} className="min-h-11 flex-1 whitespace-nowrap" disabled={busy} onClick={() => void choose(c)}>
            {c.label}
          </Button>
        ))}
      </div>
    </article>
  )
}
