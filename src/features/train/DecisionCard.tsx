import { useState, type ReactNode } from 'react'
import type { Undo } from '../../app/planActions'
import { navigate, type Route } from '../../app/router'
import { RepoError } from '../../data/errors'
import { Button } from '../../ui/Button'
import { useToast } from '../../ui/Toast'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'

interface Choice {
  label: string
  /** What the athlete reads once it is saved. */
  done: string
  run: () => Promise<Undo | null>
}

interface DecisionCardProps {
  title: string
  /** What it means for the plan. */
  detail?: string
  /** For a picture next to the title. */
  exerciseId?: string | null
  yes: Choice | { label: string; to: Route }
  no?: Choice
  children?: ReactNode
  headingLevel?: 3 | 4
  testId?: string
}

/** One suggestion with a yes and a no. Both are saved, and both can be undone right after. */
export function DecisionCard({ title, detail, exerciseId, yes, no, children, headingLevel = 3, testId }: DecisionCardProps) {
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const Heading = `h${headingLevel}` as 'h3' | 'h4'

  async function choose({ run, done }: Choice) {
    setBusy(true)
    try {
      const undo = await run()
      toast({ message: done, ...(undo ? { action: { label: 'Undo', run: undo } } : {}) })
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save that. Try again.', tone: 'bad' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3 rounded-2xl border border-line p-3" data-testid={testId}>
      <div className="flex items-start gap-3">
        {exerciseId ? <ExerciseThumbnail id={exerciseId} /> : null}
        <div className="min-w-0 flex-1">
          <Heading className="text-[16px] font-bold leading-snug">{title}</Heading>
          {detail ? <p className="mt-0.5 text-[14px] text-text-2">{detail}</p> : null}
        </div>
      </div>
      {children}
      {/* A label too long to stand beside the no gets a row of its own. */}
      <div className="flex flex-wrap justify-center gap-2">
        {'to' in yes ? (
          <Button variant="secondary" className="min-h-11 min-w-fit flex-1" iconRight="chevronRight" onClick={() => navigate(yes.to)}>{yes.label}</Button>
        ) : (
          <Button variant="primary" className="min-h-11 min-w-fit flex-1" loading={busy} onClick={() => void choose(yes)}>{yes.label}</Button>
        )}
        {no ? <Button variant="ghost" className="min-h-11" disabled={busy} onClick={() => void choose(no)}>{no.label}</Button> : null}
      </div>
    </div>
  )
}

/** Numbers behind a claim, one line each. */
export function EvidenceRows({ rows }: { rows: readonly { label: string; value: string }[] }) {
  if (!rows.length) return null
  return (
    <dl className="num grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">
      {rows.map((e) => (
        <div key={e.label} className="contents">
          <dt className="text-text-2">{e.label}</dt>
          <dd className="text-right font-semibold">{e.value}</dd>
        </div>
      ))}
    </dl>
  )
}
