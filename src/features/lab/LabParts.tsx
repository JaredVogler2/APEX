import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { useAttempt } from '../../app/useAttempt'
import { decideExperiment, updateReported } from '../../data/repositories/experiments'
import { RepoError } from '../../data/errors'
import type { Experiment } from '../../data/records'
import type { Analysis, Verdict } from '../../domain/lab/experiment'
import { localDateOf, systemClock } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Banner, Badge, Toggle } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'

export const VERDICT_LABEL: Record<Verdict, string> = {
  improved: 'Likely improved',
  'no-clear-change': 'No meaningful change',
  worse: 'Likely worse',
  inconclusive: 'Inconclusive',
  insufficient: 'Not enough data yet',
}

export const VERDICT_TONE: Record<Verdict, 'good' | 'neutral' | 'bad' | 'warn' | 'info'> = {
  improved: 'good',
  'no-clear-change': 'neutral',
  worse: 'bad',
  inconclusive: 'warn',
  insufficient: 'info',
}

export const STATUS_LABEL: Record<Experiment['status'], string> = {
  active: 'Active',
  paused: 'Paused',
  completed: 'Completed',
  inconclusive: 'Inconclusive',
  stopped: 'Stopped',
}

/**
 * The effect estimate and its likely range against the "no meaningful change" band (±smallest
 * worthwhile change). A text equivalent is always provided.
 */
export function IntervalBar({ a, formatKg }: { a: Analysis; formatKg: (kg: number) => string }) {
  if (a.effectKg === null || a.interval === null || a.swcKg === null) return null
  const span = Math.max(Math.abs(a.interval.low), Math.abs(a.interval.high), a.swcKg * 2) * 1.15
  const x = (v: number) => 8 + ((v + span) / (2 * span)) * 284
  const label = `Effect ${a.effectKg >= 0 ? '+' : '−'}${formatKg(Math.abs(a.effectKg))}, likely range ${formatKg(a.interval.low)} to ${formatKg(a.interval.high)}; no meaningful change within ±${formatKg(a.swcKg)}.`
  return (
    <svg
      viewBox="0 0 300 54"
      className="h-auto w-full max-w-md"
      role="img"
      aria-label={label}
      data-testid="interval-bar"
    >
      <rect
        x={x(-a.swcKg)}
        y={12}
        width={x(a.swcKg) - x(-a.swcKg)}
        height={22}
        rx={4}
        fill="var(--surface-3)"
      />
      <line
        x1={x(0)}
        x2={x(0)}
        y1={8}
        y2={38}
        stroke="var(--text-3)"
        strokeWidth={1}
        strokeDasharray="2 2"
      />
      <line
        x1={x(a.interval.low)}
        x2={x(a.interval.high)}
        y1={23}
        y2={23}
        stroke="var(--info)"
        strokeWidth={3}
        strokeLinecap="round"
      />
      <circle
        cx={x(a.effectKg)}
        cy={23}
        r={6}
        fill="var(--info)"
        stroke="var(--surface)"
        strokeWidth={2}
      />
      <text x={x(0)} y={50} textAnchor="middle" fontSize={10} fill="var(--text-2)">
        no change
      </text>
    </svg>
  )
}

export function AnalysisSummary({
  a,
  formatKg,
}: {
  a: Analysis
  formatKg: (kg: number) => string
}) {
  return (
    <div className="space-y-2" data-testid="experiment-analysis">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={VERDICT_TONE[a.verdict]}>{VERDICT_LABEL[a.verdict]}</Badge>
        <span className="text-[13px] text-text-2">
          {a.baseline.n} sessions before · {a.follow.n} after
        </span>
      </div>
      <p className="text-[15px]" data-testid="experiment-headline">
        {a.headline}
      </p>
      <IntervalBar a={a} formatKg={formatKg} />
      {a.needs ? <p className="text-[13px] text-text-2">{a.needs}</p> : null}
    </div>
  )
}

export function Cautions({ a }: { a: Analysis }) {
  return (
    <details className="rounded-2xl bg-surface-2 px-3 text-[14px] open:pb-3">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">Why APEX is careful here</summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-text-2">
        {a.cautions.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
    </details>
  )
}

/** Review: the full comparison, confounders the athlete can report, and the decision. */
export function ReviewSheet({
  exp,
  analysis,
  formatKg,
  onClose,
  onModify,
}: {
  exp: Experiment
  analysis: Analysis
  formatKg: (kg: number) => string
  onClose: () => void
  onModify: (exp: Experiment) => void
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const attempt = useAttempt()
  const [busy, setBusy] = useState(false)
  const r = exp.reported
  const set = (patch: Partial<Experiment['reported']>) =>
    void attempt(() => updateReported(ctx(), exp.id, { ...r, ...patch }))
  const decide = async (decision: 'keep' | 'modify' | 'revert') => {
    setBusy(true)
    try {
      await decideExperiment(ctx(), exp.id, decision, {
        verdict: analysis.verdict,
        headline: analysis.headline.slice(0, 300),
        effectKg: analysis.effectKg,
        low: analysis.interval?.low ?? null,
        high: analysis.interval?.high ?? null,
        baselineN: analysis.baseline.n,
        followN: analysis.follow.n,
        computedOn: localDateOf(Date.now(), systemClock.timeZone()),
      })
      toast({
        message:
          decision === 'keep' ? 'Kept.' : exp.interventionId ? 'Plan change undone.' : 'Recorded.',
        tone: 'good',
      })
      onClose()
      if (decision === 'modify') onModify(exp)
    } catch (e) {
      toast({
        message: e instanceof RepoError ? e.userMessage : 'Could not save the decision.',
        tone: 'bad',
      })
    } finally {
      setBusy(false)
    }
  }
  const rows: [string, string][] = [
    [
      'Before (median)',
      analysis.baseline.medianKg !== null
        ? `${formatKg(analysis.baseline.medianKg)} · ${analysis.baseline.n} sessions`
        : '—',
    ],
    [
      'After (median)',
      analysis.follow.medianKg !== null
        ? `${formatKg(analysis.follow.medianKg)} · ${analysis.follow.n} sessions`
        : '—',
    ],
    [
      'Plain difference',
      analysis.rawDiffKg !== null
        ? `${analysis.rawDiffKg >= 0 ? '+' : '−'}${formatKg(Math.abs(analysis.rawDiffKg))}`
        : '—',
    ],
    [
      'Earlier trend',
      analysis.baseline.trendKgPerWeek !== null
        ? `${analysis.baseline.trendKgPerWeek >= 0 ? '+' : '−'}${formatKg(Math.abs(analysis.baseline.trendKgPerWeek))}/week${analysis.baseline.trendUsed ? ' (subtracted)' : ' (too noisy to use)'}`
        : 'not enough sessions',
    ],
  ]
  return (
    <Sheet open onClose={onClose} title={`Review: ${exp.title}`} size="tall">
      <div className="space-y-4">
        <AnalysisSummary a={analysis} formatKg={formatKg} />
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-text-2">{k}</dt>
              <dd className="num text-right">{v}</dd>
            </div>
          ))}
        </dl>
        <div className="space-y-1 rounded-2xl border border-line p-3">
          <p className="text-[15px] font-semibold">
            Did anything else change during the experiment?
          </p>
          <Toggle
            checked={r.technique}
            onChange={(v) => set({ technique: v })}
            label="My technique changed"
          />
          <Toggle
            checked={r.otherProgramming}
            onChange={(v) => set({ otherProgramming: v })}
            label="Other training changed"
          />
          <Toggle checked={r.sleep} onChange={(v) => set({ sleep: v })} label="My sleep changed" />
        </div>
        <Cautions a={analysis} />
        {analysis.verdict === 'insufficient' ? (
          <Banner tone="info">
            You can decide now, but the result will be recorded as not enough data.
          </Banner>
        ) : null}
        <div className="grid gap-2">
          <Button variant="primary" loading={busy} onClick={() => void decide('keep')}>
            {exp.interventionId ? 'Keep the change' : 'Keep doing it'}
          </Button>
          <Button variant="secondary" disabled={busy} onClick={() => void decide('modify')}>
            Adjust and test again
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => void decide('revert')}>
            {exp.interventionId ? 'Revert — undo the plan change' : 'Revert — go back to before'}
          </Button>
        </div>
      </div>
    </Sheet>
  )
}
