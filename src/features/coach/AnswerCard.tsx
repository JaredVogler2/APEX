import { useState } from 'react'
import { formatUsd } from '../../ai/budget'
import { AnswerSchema, type CoachAnswer } from '../../coach/answer'
import type { EvidenceRecord } from '../../coach/evidence'
import { parseProposals } from '../../coach/proposals'
import type { CoachMessage } from '../../data/records'
import { Badge, Card } from '../../ui/primitives'
import { Chip } from '../../ui/primitives'
import { EvidenceSheet } from './EvidenceSheet'
import { ProposalCard } from './ProposalCard'

const POINT: Record<
  CoachAnswer['points'][number]['type'],
  { label: string; tone: 'info' | 'accent' | 'warn' | 'good' }
> = {
  observation: { label: 'Observation', tone: 'info' },
  hypothesis: { label: 'Hypothesis', tone: 'accent' },
  uncertainty: { label: 'Uncertain', tone: 'warn' },
  recommendation: { label: 'Recommendation', tone: 'good' },
}

const KIND: Partial<Record<CoachAnswer['kind'], { label: string; tone: 'bad' | 'warn' }>> = {
  'safety-notice': { label: 'Safety notice', tone: 'bad' },
  'insufficient-data': { label: 'Not enough data', tone: 'warn' },
}

/** Renders a stored coach answer. Text is rendered as text (never HTML); invalid data shows nothing. */
export function AnswerCard({
  message,
  onFollowUp,
}: {
  message: CoachMessage
  onFollowUp?: (q: string) => void
}) {
  const [evidence, setEvidence] = useState<EvidenceRecord[] | null>(null)
  const parsed = AnswerSchema.safeParse(message.answer)
  if (!parsed.success)
    return <Card className="text-[14px] text-text-2">This answer can’t be displayed.</Card>
  const a = parsed.data
  const records = message.evidence as EvidenceRecord[]
  const byId = new Map(records.map((r) => [r.id, r]))
  const proposals = parseProposals(message.proposals)
  const kind = KIND[a.kind]
  return (
    <div className="space-y-3" data-testid="coach-answer">
      <Card className="space-y-3">
        {kind ? <Badge tone={kind.tone}>{kind.label}</Badge> : null}
        <p className="text-[18px] font-semibold leading-snug" data-testid="answer-headline">
          {a.headline}
        </p>
        {a.summary ? (
          <p className="whitespace-pre-line text-[15px] text-text-2">{a.summary}</p>
        ) : null}
        {a.points.length ? (
          <ul className="space-y-2.5">
            {a.points.map((p, i) => {
              const recs = p.evidence
                .map((id) => byId.get(id))
                .filter((r): r is EvidenceRecord => !!r)
              return (
                <li key={i} className="space-y-1">
                  <Badge tone={POINT[p.type].tone}>{POINT[p.type].label}</Badge>
                  <p className="whitespace-pre-line text-[15px]">{p.text}</p>
                  {recs.length ? (
                    <button
                      type="button"
                      className="min-h-9 text-left text-[13px] font-semibold text-accent-ink underline-offset-2 hover:underline"
                      onClick={() => setEvidence(recs)}
                      data-testid="evidence-chip"
                    >
                      {recs.length} record{recs.length === 1 ? '' : 's'} · {recs[0]!.label}
                    </button>
                  ) : null}
                </li>
              )
            })}
          </ul>
        ) : null}
        {a.needs.length ? (
          <div className="rounded-xl bg-surface-2 p-2.5 text-[14px]">
            <p className="font-semibold">Would help</p>
            <ul className="list-disc pl-5 text-text-2">
              {a.needs.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          </div>
        ) : null}
        <p className="text-[12px] text-text-3" data-testid="answer-source">
          {message.answerSource === 'ai'
            ? `AI-generated${message.model ? ` · ${message.model}` : ''}${message.costUsd !== null ? ` · ≈${formatUsd(message.costUsd)}` : ''} · check it against the evidence`
            : 'On-device summary · no AI used'}
          {message.unverified
            ? ` · ${message.unverified} unverifiable citation${message.unverified === 1 ? '' : 's'} removed`
            : ''}
        </p>
      </Card>
      {proposals.map((_, i) => (
        <ProposalCard
          key={proposals[i]!.id}
          messageId={message.id}
          proposals={proposals}
          index={i}
        />
      ))}
      {onFollowUp && a.followUps.length ? (
        <div className="flex flex-wrap gap-2" aria-label="Follow-up questions">
          {a.followUps.map((q) => (
            <Chip key={q} onClick={() => onFollowUp(q)}>
              {q}
            </Chip>
          ))}
        </div>
      ) : null}
      <EvidenceSheet records={evidence} onClose={() => setEvidence(null)} />
    </div>
  )
}
