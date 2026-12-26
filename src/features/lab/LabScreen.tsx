import { useState } from 'react'
import { useDb, useProfile } from '../../app/db-context'
import { back, navigate } from '../../app/router'
import { useFlag } from '../../app/useFlag'
import { usePlanner } from '../../app/usePlanner'
import { RepoError } from '../../data/errors'
import {
  deleteExperiment,
  pauseExperiment,
  resumeExperiment,
  stopExperiment,
} from '../../data/repositories/experiments'
import type { Experiment } from '../../data/records'
import { activeEdits } from '../../data/repositories/planEdits'
import {
  COMPARISON_ASSUMPTIONS,
  compareScenarios,
  type ScenarioResult,
} from '../../domain/lab/compare'
import type { LiftKey } from '../../domain/lab/experiment'
import { SESSION_MINUTES, TEMPLATES } from '../../domain/planner/templates'
import { formatLocalDate } from '../../domain/time/time'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import {
  Badge,
  Banner,
  Card,
  EmptyState,
  ProgressBar,
  SectionTitle,
  Segmented,
  Select,
  Skeleton,
} from '../../ui/primitives'
import { ConfirmSheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { BackButton } from '../settings/SettingsPage'
import { screenIntents } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'
import {
  AnalysisSummary,
  Cautions,
  ReviewSheet,
  STATUS_LABEL,
  VERDICT_LABEL,
  VERDICT_TONE,
} from './LabParts'
import { NewExperimentSheet, type NewExperimentInitial } from './NewExperimentSheet'
import { LIFTS, useLab, type ExperimentView } from './useLab'

const LIFT_LABEL: Record<LiftKey, string> = { bench: 'Bench', squat: 'Squat', deadlift: 'Deadlift' }

export function LabScreen() {
  const [on, setOn] = useFlag('lab')
  return (
    <div className="mx-auto max-w-3xl px-4 pb-12">
      <header className="safe-top">
        <BackButton label="Progress" onClick={() => back({ name: 'progress' })} />
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 text-[28px] font-bold leading-tight">Strength lab</h1>
          <div className="flex shrink-0 items-center gap-2">
            <Badge tone="info">Experimental</Badge>
            {on ? <AskApex intents={screenIntents('lab')} variant="icon" /> : null}
          </div>
        </div>
        <p className="text-[14px] text-text-2">
          Small, safe experiments on your own training. Results are evidence, not proof.
        </p>
      </header>
      {on ? (
        <Lab />
      ) : (
        <Card className="mt-4 space-y-3" data-testid="lab-off">
          <p className="text-[15px]">
            The Strength lab is an optional feature. Turn it on to test one change at a time and see
            how it compares with your recent training.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={() => void setOn(true)}>
              Turn on Strength lab
            </Button>
            <Button
              variant="ghost"
              onClick={() => navigate({ name: 'settings-section', section: 'labs' })}
            >
              Labs settings
            </Button>
          </div>
        </Card>
      )}
    </div>
  )
}

function Lab() {
  const lab = useLab()
  const [creating, setCreating] = useState<NewExperimentInitial | null>(null)
  const [showFinished, setShowFinished] = useState(false)
  const views = lab.views
  const running = views?.filter((v) => v.exp.status === 'active' || v.exp.status === 'paused') ?? []
  const finished =
    views?.filter((v) => v.exp.status !== 'active' && v.exp.status !== 'paused') ?? []
  return (
    <>
      <SectionTitle
        action={
          <Button
            size="sm"
            variant="primary"
            icon="plus"
            onClick={() => setCreating({ lift: 'bench' })}
          >
            New experiment
          </Button>
        }
      >
        Experiments
      </SectionTitle>
      {!views ? (
        <Skeleton className="h-32" />
      ) : running.length === 0 && finished.length === 0 ? (
        <Card>
          <EmptyState icon="flaskConical" title="No experiments yet">
            Pick one change, run it for a few weeks, and APEX compares it with your last six weeks
            on comparable sets.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {running.map((v) => (
            <ExperimentCard
              key={v.exp.id}
              view={v}
              lab={lab}
              onModify={(e) =>
                setCreating({
                  lift: e.liftKey,
                  templateId: e.templateId.startsWith('plateau:') ? undefined : e.templateId,
                })
              }
            />
          ))}
          {finished.length ? (
            <Button size="sm" variant="ghost" onClick={() => setShowFinished((s) => !s)}>
              {showFinished ? 'Hide finished' : `Finished (${finished.length})`}
            </Button>
          ) : null}
          {showFinished
            ? finished.map((v) => (
                <ExperimentCard key={v.exp.id} view={v} lab={lab} onModify={() => undefined} />
              ))
            : null}
        </div>
      )}
      <TransferSection
        lab={lab}
        onTest={(lift, exerciseId) =>
          setCreating({ lift, templateId: 'accessory-swap', exerciseId })
        }
      />
      <CompareSection />
      {creating ? (
        <NewExperimentSheet initial={creating} lab={lab} onClose={() => setCreating(null)} />
      ) : null}
    </>
  )
}

function ExperimentCard({
  view,
  lab,
  onModify,
}: {
  view: ExperimentView
  lab: ReturnType<typeof useLab>
  onModify: (e: Experiment) => void
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const [reviewing, setReviewing] = useState(false)
  const [stopping, setStopping] = useState(false)
  const { exp, analysis, due, progress } = view
  const running = exp.status === 'active' || exp.status === 'paused'
  const act = async (f: () => Promise<unknown>, ok: string) => {
    try {
      await f()
      toast({ message: ok, tone: 'good' })
    } catch (e) {
      toast({
        message: e instanceof RepoError ? e.userMessage : 'Something went wrong.',
        tone: 'bad',
      })
    }
  }
  return (
    <Card className="space-y-3" data-testid="experiment-card">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[17px] font-semibold leading-snug">{exp.title}</h3>
          <p className="text-[13px] text-text-2">
            {LIFT_LABEL[exp.liftKey]} · started {formatLocalDate(exp.startedOn)}
            {exp.interventionId ? ' · plan changed' : ''}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          {due ? <Badge tone="accent">Due for review</Badge> : null}
          <Badge
            tone={exp.status === 'active' ? 'info' : exp.status === 'paused' ? 'warn' : 'neutral'}
          >
            {STATUS_LABEL[exp.status]}
          </Badge>
        </div>
      </div>
      <p className="text-[14px]">{exp.change}</p>
      {running ? (
        <div className="space-y-1">
          <ProgressBar value={progress} label={`Follow-up ${Math.round(progress * 100)}% done`} />
          <p className="flex justify-between text-[12px] text-text-3">
            <span>Baseline: 6 weeks before</span>
            <span>Review {formatLocalDate(exp.reviewOn)}</span>
          </p>
        </div>
      ) : null}
      {analysis ? (
        <>
          <AnalysisSummary a={analysis} formatKg={lab.formatKg} />
          <Cautions a={analysis} />
        </>
      ) : exp.result ? (
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={VERDICT_TONE[exp.result.verdict]}>
              {VERDICT_LABEL[exp.result.verdict]}
            </Badge>
            {exp.decision ? (
              <span className="text-[13px] text-text-2">
                Decision:{' '}
                {exp.decision === 'keep'
                  ? 'kept'
                  : exp.decision === 'revert'
                    ? 'reverted'
                    : 'adjusted'}
              </span>
            ) : null}
          </div>
          <p className="text-[14px]">{exp.result.headline}</p>
        </div>
      ) : (
        <p className="text-[13px] text-text-2">Stopped before a review.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {running && analysis ? (
          <Button
            size="sm"
            variant={due ? 'primary' : 'secondary'}
            onClick={() => setReviewing(true)}
          >
            {due ? 'Review now' : 'Review early'}
          </Button>
        ) : null}
        {exp.status === 'active' ? (
          <Button
            size="sm"
            variant="ghost"
            icon="pause"
            onClick={() =>
              void act(() => pauseExperiment(ctx(), exp.id), 'Paused — paused days are left out.')
            }
          >
            Pause
          </Button>
        ) : null}
        {exp.status === 'paused' ? (
          <Button
            size="sm"
            variant="ghost"
            icon="play"
            onClick={() => void act(() => resumeExperiment(ctx(), exp.id), 'Resumed.')}
          >
            Resume
          </Button>
        ) : null}
        {running ? (
          <Button size="sm" variant="ghost" icon="square" onClick={() => setStopping(true)}>
            Stop
          </Button>
        ) : (
          <Button
            size="sm"
            variant="ghost"
            icon="trash"
            onClick={() => void act(() => deleteExperiment(ctx(), exp.id), 'Deleted.')}
          >
            Delete
          </Button>
        )}
      </div>
      {reviewing && analysis ? (
        <ReviewSheet
          exp={exp}
          analysis={analysis}
          formatKg={lab.formatKg}
          onClose={() => setReviewing(false)}
          onModify={onModify}
        />
      ) : null}
      <ConfirmSheet
        open={stopping}
        title="Stop this experiment?"
        body={
          exp.interventionId
            ? 'The plan change it made is undone. Your logged training stays as it is.'
            : 'Your logged training stays as it is.'
        }
        confirmLabel="Stop"
        onCancel={() => setStopping(false)}
        onConfirm={() => {
          setStopping(false)
          void act(() => stopExperiment(ctx(), exp.id, { undoPlanChange: true }), 'Stopped.')
        }}
      />
    </Card>
  )
}

function TransferSection({
  lab,
  onTest,
}: {
  lab: ReturnType<typeof useLab>
  onTest: (lift: LiftKey, exerciseId: string) => void
}) {
  const [lift, setLift] = useState<LiftKey>('bench')
  const report = lab.transfer(lift)
  const tone = { moderate: 'accent', weak: 'neutral', none: 'neutral' } as const
  return (
    <>
      <SectionTitle>Exercise links (exploratory)</SectionTitle>
      <Card className="space-y-3" data-testid="transfer">
        <Segmented
          label="Lift"
          value={lift}
          onChange={(v: LiftKey) => setLift(v)}
          options={LIFTS.map((l) => ({ value: l, label: LIFT_LABEL[l] }))}
        />
        {!report ? (
          <Skeleton className="h-16" />
        ) : report.findings.length === 0 ? (
          <p className="text-[14px] text-text-2">
            Not enough weeks of both the {LIFT_LABEL[lift].toLowerCase()} and its support exercises
            yet (8 paired weeks needed). Nothing is guessed.
          </p>
        ) : (
          <ul className="space-y-2">
            {report.findings.map((f) => (
              <li key={f.exerciseId} className="rounded-2xl border border-line p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[15px] font-semibold">{f.name}</span>
                  <Badge tone={tone[f.strength]}>
                    {f.strength === 'none'
                      ? 'No clear link'
                      : `${f.strength === 'moderate' ? 'Moderate' : 'Weak'} ${f.direction} link`}
                  </Badge>
                </div>
                <p className="mt-1 text-[13px] text-text-2">
                  {f.pairedWeeks} paired weeks · rank correlation {f.rho.toFixed(2)}
                </p>
                {f.testable ? (
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-[13px]">{f.testable}</span>
                    {f.direction === 'positive' ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onTest(lift, f.exerciseId)}
                      >
                        Set up the test
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {report ? (
          <ul className="list-disc space-y-1 pl-5 text-[13px] text-text-2">
            {report.cautions.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        ) : null}
      </Card>
    </>
  )
}

function CompareSection() {
  const profile = useProfile()
  const state = usePlanner({ dayKey: null, budgetMin: null, readiness: 'normal' })
  const currentId = state?.program?.templateId ?? state?.template.id ?? 'apex-3'
  const currentMin = state?.program?.minutesPerSession ?? profile?.sessionMinutes ?? 50
  const [alt, setAlt] = useState<string>('')
  const [altMin, setAltMin] = useState<string>('')
  const altId = alt || TEMPLATES.find((t) => t.id !== currentId)?.id || currentId
  const minutes = Number(altMin || currentMin)
  if (!state) return null
  const [a, b] = compareScenarios(
    state.input,
    [
      { label: 'Current', templateId: currentId, minutes: currentMin },
      { label: 'Alternative', templateId: altId, minutes },
    ],
    activeEdits(state.planEdits),
  )
  if (!a || !b) return null
  const rows: [string, (r: ScenarioResult) => string][] = [
    ['Plan', (r) => `${r.template.name}`],
    ['Workouts per week', (r) => String(r.weekly.sessions)],
    ['Minutes per week', (r) => `${r.weekly.totalMin} min`],
    ['Workouts over budget', (r) => String(r.weekly.overBudget)],
    ['Bench work sets', (r) => String(r.weekly.hardSets.bench)],
    ['Squat work sets', (r) => String(r.weekly.hardSets.squat)],
    ['Deadlift work sets', (r) => String(r.weekly.hardSets.deadlift)],
    ['Tendon work', (r) => `${r.weekly.tendonMin} min`],
    ['Items trimmed to fit', (r) => String(r.weekly.trimmed)],
  ]
  return (
    <>
      <SectionTitle>Compare plans</SectionTitle>
      <Card className="space-y-3" data-testid="compare-plans">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="text-[14px] font-semibold">Alternative plan</span>
            <Select value={altId} onChange={(e) => setAlt(e.target.value)}>
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="block space-y-1">
            <span className="text-[14px] font-semibold">Minutes per workout</span>
            <Select value={String(minutes)} onChange={(e) => setAltMin(e.target.value)}>
              {[...new Set([...SESSION_MINUTES, 90, currentMin])].sort((a, b) => a - b).map((m) => (
                <option key={m} value={m}>
                  {m} min
                </option>
              ))}
            </Select>
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px]">
            <thead>
              <tr className="text-left text-text-2">
                <th className="py-1 pr-2 font-semibold" scope="col">
                  <span className="sr-only">Measure</span>
                </th>
                <th className="py-1 pr-2 font-semibold" scope="col">
                  Current · {currentMin} min
                </th>
                <th className="py-1 font-semibold" scope="col">
                  Alternative · {minutes} min
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([k, f]) => (
                <tr key={k} className="border-t border-line">
                  <th scope="row" className="py-1.5 pr-2 text-left font-normal text-text-2">
                    {k}
                  </th>
                  <td className="num py-1.5 pr-2">{f(a)}</td>
                  <td className="num py-1.5">{f(b)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {b.weekly.overBudget > 0 ? (
          <Banner tone="warn">
            {b.weekly.overBudget} alternative workout{b.weekly.overBudget === 1 ? '' : 's'} would
            not fit in {minutes} minutes even after trimming — rests are never cut to fit.
          </Banner>
        ) : null}
        <ul className="list-disc space-y-1 pl-5 text-[13px] text-text-2">
          {COMPARISON_ASSUMPTIONS.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Button
          size="sm"
          variant="ghost"
          iconRight="chevronRight"
          onClick={() => navigate({ name: 'plan' })}
        >
          <Icon name="calendarDays" size={16} /> Change plans in Plan
        </Button>
      </Card>
    </>
  )
}
