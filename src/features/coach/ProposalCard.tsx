import { useState } from 'react'
import { useDb, useProfile } from '../../app/db-context'
import { navigate } from '../../app/router'
import { applyProposal, declineProposal, type PlanEditProposal, type Proposal } from '../../coach/proposals'
import { updateMessageProposals } from '../../data/repositories/coach'
import { ctxFor } from '../../data/repo'
import { RepoError } from '../../data/errors'
import { formatMeasure } from '../../domain/planner/editReview'
import { formatMass } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Badge, Card } from '../../ui/primitives'
import { ConfirmSheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { ExerciseThumbnail } from '../exercises/ExerciseTechnique'

const TITLE: Record<Proposal['kind'], string> = {
  'program-change': 'Proposed plan change',
  workout: 'Proposed workout',
  'set-log': 'Set to log',
  intervention: 'Proposed plateau change',
  'plan-edit': 'Proposed plan change',
  'fit-workout': 'Fit the workout to your time',
}

const STATUS: Record<
  Proposal['status'],
  { text: string; tone: 'good' | 'neutral' | 'warn' | 'bad' | 'info' }
> = {
  pending: { text: 'Waiting for you', tone: 'info' },
  accepted: { text: 'Accepted', tone: 'good' },
  rejected: { text: 'Declined', tone: 'neutral' },
  stale: { text: 'Out of date', tone: 'warn' },
  failed: { text: 'Not applied', tone: 'bad' },
}

function Body({ p }: { p: Proposal }) {
  switch (p.kind) {
    case 'program-change':
      return (
        <div className="grid grid-cols-2 gap-2 text-[14px]">
          <div className="rounded-xl bg-surface-2 p-2.5">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-text-3">Now</p>
            {p.before ? (
              <>
                <p className="font-semibold">{p.before.name}</p>
                <p className="text-text-2">
                  {p.before.daysPerWeek} days · {p.before.minutesPerSession} min
                </p>
              </>
            ) : (
              <p className="text-text-2">No plan</p>
            )}
          </div>
          <div className="rounded-xl bg-info-soft p-2.5">
            <p className="text-[12px] font-semibold uppercase tracking-wide text-info">Proposed</p>
            <p className="font-semibold">{p.after.name}</p>
            <p className="text-text-2">
              {p.after.daysPerWeek} days · {p.after.minutesPerSession} min
            </p>
          </div>
        </div>
      )
    case 'workout':
      return (
        <div className="space-y-2 text-[14px]">
          <p className="text-text-2">
            {p.title} · about {Math.round(p.estimateSec / 60)} of {p.minutes} min (warm-ups and
            rests included)
          </p>
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface-2/60 px-3">
            {p.slots.map((s, index) => (
              <li key={`${s.exerciseId}:${index}`} className="flex items-center gap-3 py-2">
                <ExerciseThumbnail id={s.exerciseId} />
                <div className="min-w-0">
                  <p className="font-semibold">{s.exerciseName}</p>
                  <p className="num text-text-2">{s.summary}</p>
                </div>
              </li>
            ))}
          </ul>
          {p.leftOut.length ? (
            <p className="text-[13px] text-text-2">Left out: {p.leftOut.join('; ')}</p>
          ) : null}
          {p.warnings.map((w) => (
            <p key={w} className="text-[13px] text-warn">
              {w}
            </p>
          ))}
        </div>
      )
    case 'set-log':
      return (
        <div className="flex items-center gap-3 rounded-2xl border border-line bg-surface-2/60 p-2.5 text-[15px]">
          <ExerciseThumbnail id={p.exerciseId} />
          <div className="min-w-0">
            <p className="font-semibold">{p.exerciseName}</p>
            <p className="num text-text-2">
              {p.loadKg !== null
                ? `${formatMass(p.loadKg, p.entered?.unit ?? 'lb', { entered: p.entered })} × `
                : ''}
              {p.reps} reps{p.rir !== null ? ` @ RIR ${p.rir}` : ''}
            </p>
          </div>
        </div>
      )
    case 'intervention':
      return (
        <div className="space-y-1 text-[14px]">
          <p className="font-semibold">{p.title}</p>
          <p className="text-text-2">{p.detail}</p>
          <p className="text-text-2">
            Test: {p.test} · review in {p.reviewDays} days
          </p>
        </div>
      )
    case 'plan-edit':
      return <PlanEditBody p={p} />
    case 'fit-workout':
      return (
        <div className="space-y-1 rounded-2xl border border-line bg-surface-2/60 p-3 text-[14px]">
          <p className="font-semibold">{p.minutesLeft} minutes left · about {p.workMinutes} min of work</p>
          {p.changes.map((c) => <p key={c} className="text-text-2">{c}</p>)}
        </div>
      )
  }
}

function PlanEditBody({ p }: { p: PlanEditProposal }) {
  const unit = useProfile()?.unitSystem ?? 'lb'
  const show = (v: number) => formatMeasure(p.prediction!.metric, v, (kg) => formatMass(kg, unit, { decimals: 0 }))
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-line bg-surface-2/60 p-2.5 text-[14px]">
      <ExerciseThumbnail id={p.edit.withExerciseId ?? p.edit.exerciseId} />
      <div className="min-w-0 space-y-0.5">
        <p className="text-[15px] font-semibold">{p.title}</p>
        <p className="text-text-2">On {p.days.join(' and ')}</p>
        {p.prediction ? (
          <p className="num text-text-2">
            Aim: {p.prediction.label.toLowerCase()} {p.prediction.baseline !== null ? `from ${show(p.prediction.baseline)} ` : ''}to {show(p.prediction.expected)}
          </p>
        ) : null}
        <p className="text-text-2">Checked again in {Math.round(p.reviewDays / 7)} weeks</p>
      </div>
    </div>
  )
}

const CONFIRM: Record<Proposal['kind'], { title: string; body: string; label: string }> = {
  'program-change': {
    title: 'Switch to this plan?',
    body: 'Your current plan is kept in history as an earlier version.',
    label: 'Switch plan',
  },
  workout: {
    title: 'Start this workout?',
    body: 'You can still change anything once it starts.',
    label: 'Start workout',
  },
  'set-log': {
    title: 'Log this set?',
    body: 'It is added to the workout in progress. You can edit or undo it there.',
    label: 'Log set',
  },
  intervention: {
    title: 'Start this change?',
    body: 'One change at a time per lift; APEX reminds you at the review date.',
    label: 'Start change',
  },
  'plan-edit': {
    title: 'Change your weekly plan?',
    body: 'You can stop it any time under Plan changes. APEX checks whether it worked at the review.',
    label: 'Change plan',
  },
  'fit-workout': {
    title: 'Fit the rest of the workout?',
    body: 'Rests stay as they are. Tap the time in your workout to bring everything back.',
    label: 'Fit workout',
  },
}

/** A proposal action card: preview, then explicit accept (with confirmation) or decline. */
export function ProposalCard({
  messageId,
  proposals,
  index,
}: {
  messageId: string
  proposals: Proposal[]
  index: number
}) {
  const { db } = useDb()
  const toast = useToast()
  const [confirm, setConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const p = proposals[index]!
  const save = (next: Proposal, summary: string) =>
    updateMessageProposals(
      ctxFor(db, 'user'),
      messageId,
      proposals.map((x, i) => (i === index ? next : x)),
      summary,
    )

  async function accept() {
    setBusy(true)
    try {
      const r = await applyProposal(ctxFor(db, 'coach-proposal'), p)
      await save(r.proposal, `Proposal ${r.proposal.status}: ${p.kind}`)
      if (r.proposal.status === 'accepted') {
        toast({ message: 'Done.', tone: 'good' })
        if (r.sessionId) navigate({ name: 'session', id: r.sessionId })
      } else toast({ message: r.proposal.error ?? 'Not applied.', tone: 'warn' })
    } catch (e) {
      const msg = e instanceof RepoError ? e.userMessage : 'Could not apply this proposal.'
      await save(
        { ...p, status: 'failed', decidedAt: Date.now(), error: msg.slice(0, 300) },
        `Proposal failed: ${p.kind}`,
      )
      toast({ message: msg, tone: 'bad' })
    } finally {
      setBusy(false)
      setConfirm(false)
    }
  }

  async function decline() {
    await save(await declineProposal(ctxFor(db, 'user'), p), `Proposal declined: ${p.kind}`)
  }

  const status = STATUS[p.status]
  const edit =
    p.kind === 'intervention'
      ? () => navigate({ name: 'plateau' })
      : p.kind === 'set-log' || p.kind === 'fit-workout'
        ? () => navigate({ name: 'session', id: p.sessionId })
        : () => navigate({ name: 'plan' })
  return (
    <Card className="space-y-4 border border-info/40" data-testid="proposal-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
        <h3 className="flex items-center gap-2 text-[16px] font-semibold">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-info-soft text-info">
            <Icon name="clipboardList" size={18} />
          </span>
          {TITLE[p.kind]}
        </h3>
        <Badge tone={status.tone}>{status.text}</Badge>
      </div>
      <Body p={p} />
      {p.reason ? <p className="text-[13px] text-text-2">Why: {p.reason}</p> : null}
      {p.error ? <p className="text-[13px] text-warn">{p.error}</p> : null}
      {p.status === 'pending' ? (
        <div className="flex flex-wrap gap-2">
          <Button
            variant="primary"
            size="sm"
            className="min-h-11! flex-1"
            icon="check"
            disabled={busy}
            onClick={() => setConfirm(true)}
          >
            Accept
          </Button>
          <Button
            size="sm"
            variant="secondary"
            className="min-h-11! flex-1"
            disabled={busy}
            onClick={edit}
          >
            Edit myself
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="min-h-11!"
            disabled={busy}
            onClick={() => void decline()}
          >
            Decline
          </Button>
        </div>
      ) : null}
      <ConfirmSheet
        open={confirm}
        title={CONFIRM[p.kind].title}
        body={CONFIRM[p.kind].body}
        confirmLabel={CONFIRM[p.kind].label}
        busy={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={() => void accept()}
      />
    </Card>
  )
}
