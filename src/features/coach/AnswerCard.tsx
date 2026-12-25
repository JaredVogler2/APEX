import { useState } from 'react'
import { formatUsd } from '../../ai/budget'
import { AnswerSchema, type CoachAnswer } from '../../coach/answer'
import type { EvidenceRecord } from '../../coach/evidence'
import { parseProposals } from '../../coach/proposals'
import type { CoachMessage } from '../../data/records'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Icon, type IconName } from '../../ui/Icon'
import { Badge, Card, Chip } from '../../ui/primitives'
import { EvidenceSheet } from './EvidenceSheet'
import { ProposalCard } from './ProposalCard'

const POINT: Record<
  CoachAnswer['points'][number]['type'],
  { label: string; tone: 'info' | 'accent' | 'warn' | 'good'; icon: IconName }
> = {
  observation: { label: 'Observation', tone: 'info', icon: 'chartLine' },
  hypothesis: { label: 'Hypothesis', tone: 'accent', icon: 'sparkles' },
  uncertainty: { label: 'Uncertain', tone: 'warn', icon: 'triangleExclamationPoint' },
  recommendation: { label: 'Recommendation', tone: 'good', icon: 'listChecks' },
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
  const generated = message.answerSource === 'ai'
  return (
    <div className="space-y-3" data-testid="coach-answer">
      <Card className="space-y-4 border border-line">
        {kind ? <Badge tone={kind.tone}>{kind.label}</Badge> : null}
        <h2
          className="text-[21px] font-bold leading-tight tracking-tight"
          data-testid="answer-headline"
        >
          {a.headline}
        </h2>
        <p
          className="flex items-start gap-2 text-[13px] leading-snug text-text-2"
          data-testid="answer-source"
        >
          <Icon
            name={generated ? 'sparkles' : 'smartphoneNfc'}
            size={16}
            className="shrink-0 text-accent-ink"
          />
          <span className="min-w-0 wrap-anywhere">
            {generated
              ? `AI-generated${message.model ? ` · ${message.model}` : ''}${message.costUsd !== null ? ` · ≈${formatUsd(message.costUsd)}` : ''} · check it against the evidence`
              : message.model
                ? `On-device summary · the reply from ${message.model} couldn’t be used${message.costUsd ? ` · ≈${formatUsd(message.costUsd)}` : ''}`
                : 'On-device summary · no AI used'}
            {message.unverified
              ? ` · ${message.unverified} unverifiable citation${message.unverified === 1 ? '' : 's'} removed`
              : ''}
          </span>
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
              const point = POINT[p.type]
              return (
                <li
                  key={i}
                  className={cx(
                    'rounded-2xl border border-line p-3',
                    p.type === 'recommendation' ? 'bg-good-soft/45' : 'bg-surface-2/60',
                  )}
                >
                  <Badge tone={point.tone}>
                    <Icon name={point.icon} size={14} />
                    {point.label}
                  </Badge>
                  <p className="mt-2 whitespace-pre-line text-[15px]">{p.text}</p>
                  {recs.length ? (
                    <Button
                      size="sm"
                      variant="quiet"
                      className="mt-2 grid! min-h-11! w-full grid-cols-[auto_minmax(0,1fr)_auto] border border-line bg-surface px-2.5 py-1.5 text-left text-[13px] leading-snug"
                      onClick={() => setEvidence(recs)}
                      data-testid="evidence-chip"
                    >
                      <Icon name="database" size={16} />
                      <span className="min-w-0 wrap-anywhere">
                        {recs.length} source{recs.length === 1 ? '' : 's'} · {recs[0]!.label}
                      </span>
                      <Icon name="chevronRight" size={15} />
                    </Button>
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
