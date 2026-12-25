import { useState } from 'react'
import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import { startExperiment, type ExperimentDraft } from '../../data/repositories/experiments'
import { getExercise } from '../../domain/catalog/catalog'
import { liftName, templatesFor, type LiftKey } from '../../domain/lab/experiment'
import { optionDetail } from '../../domain/plateau/onPlan'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Banner, Select, Segmented } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { LIFTS, type useLab } from './useLab'

export interface NewExperimentInitial {
  lift: LiftKey
  templateId?: string
  exerciseId?: string
}

const LIFT_LABEL: Record<LiftKey, string> = { bench: 'Bench', squat: 'Squat', deadlift: 'Deadlift' }

/**
 * Starting an experiment: one lift, one safe template (or the plateau check's top option), a
 * duration, and a clear statement of whether the weekly plan changes. Nothing changes until Start.
 */
export function NewExperimentSheet({
  initial,
  lab,
  onClose,
}: {
  initial: NewExperimentInitial
  lab: ReturnType<typeof useLab>
  onClose: () => void
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const [lift, setLift] = useState<LiftKey>(initial.lift)
  const [choice, setChoice] = useState<string>(initial.templateId ?? '')
  const [weeksPick, setWeeksPick] = useState<string>('')
  const [exerciseId, setExerciseId] = useState<string>(initial.exerciseId ?? '')
  const [busy, setBusy] = useState(false)

  const name = liftName(lift)
  const templates = templatesFor(lift)
  const report = lab.plateau?.reports.find(
    (r) =>
      r.lift === lift &&
      (r.analysis.status === 'plateau' || r.analysis.status === 'regression') &&
      r.recommended,
  )
  // Changes already in the plan would change nothing: not offered.
  const inPlan = new Set(
    lab.planTemplate?.days.flatMap((d) => d.slots.map((s) => s.exerciseId)) ?? [],
  )
  const variationInPlan = (exerciseId: string | null | undefined) =>
    !!exerciseId &&
    !!lab.planTemplate?.days.some((d) =>
      d.slots.some((s) => s.role === 'secondary' && s.lift === lift && s.exerciseId === exerciseId),
    )
  const noOp = (t: (typeof templates)[number]) =>
    t.planChange?.kind === 'variation' && variationInPlan(t.planChange.exerciseId)
  const supports = lab.supportIds[lift].filter((id) => !inPlan.has(id))
  const plateauNoOp =
    report?.recommended?.kind === 'variation' && variationInPlan(report.recommended.exerciseId)
  const offered = templates.filter((t) => !noOp(t))
  const picked = choice || (report && !plateauNoOp ? 'plateau' : (offered[0]?.id ?? ''))
  const template = offered.find((t) => t.id === picked) ?? null
  const accessoryId = exerciseId && supports.includes(exerciseId) ? exerciseId : (supports[0] ?? '')
  const defaultWeeks =
    picked === 'plateau'
      ? Math.max(3, Math.round((report?.recommended?.reviewDays ?? 28) / 7))
      : (template?.weeks ?? 4)
  const weeks = Number(weeksPick || defaultWeeks)
  const blocked = lab.blocked(lift)
  const baseline = lab.baselineCount(lift)

  const draft: ExperimentDraft | null = (() => {
    if (picked === 'plateau' && report?.recommended && !plateauNoOp) {
      const o = report.recommended
      const h = report.hypotheses[0]
      return {
        templateId: `plateau:${o.kind}`,
        variable: 'plateau-change',
        liftKey: lift,
        title: o.title,
        hypothesis: `${o.title} addresses ${h ? h.title.toLowerCase() : 'the stall'} and improves my comparable ${name}.`,
        change: optionDetail(o),
        safety: 'A conservative change from your plateau check; stop if symptoms appear.',
        evidenceIds: [`plateau:${lift}`],
        weeks,
        planChange: {
          liftKey: lift,
          kind: o.kind,
          title: o.title,
          hypothesis: h?.id ?? null,
          evidenceIds: [`plateau:${lift}`],
          exerciseId: o.exerciseId ?? null,
          reviewDays: weeks * 7,
          test: o.test,
          analysisStatus: report.analysis.status,
        },
      }
    }
    if (!template) return null
    const isAccessory = template.planChange?.kind === 'accessory'
    if (isAccessory && !accessoryId) return null
    const accessoryName = isAccessory ? (getExercise(accessoryId)?.name ?? accessoryId) : ''
    const title = isAccessory ? `Add ${accessoryName} for the ${name}` : template.title(name)
    return {
      templateId: template.id,
      variable: template.variable,
      liftKey: lift,
      title,
      hypothesis: isAccessory
        ? `Adding ${accessoryName} helps my ${name}.`
        : template.hypothesis(name),
      change: isAccessory
        ? `Your plan adds ${accessoryName} to workouts with the ${name}, at moderate effort.`
        : template.change(name),
      safety: template.safety,
      evidenceIds: [],
      weeks,
      planChange: template.planChange
        ? {
            liftKey: lift,
            kind: template.planChange.kind,
            title,
            hypothesis: null,
            evidenceIds: [],
            exerciseId: isAccessory ? accessoryId : template.planChange.exerciseId,
            reviewDays: weeks * 7,
            test: `Comparable ${name} estimate versus the 6-week baseline.`,
            analysisStatus: null,
          }
        : null,
    }
  })()

  const start = async () => {
    if (!draft) return
    setBusy(true)
    try {
      await startExperiment(ctx(), draft)
      toast({ message: 'Experiment started.', tone: 'good' })
      onClose()
    } catch (e) {
      toast({
        message: e instanceof RepoError ? e.userMessage : 'Could not start the experiment.',
        tone: 'bad',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet open onClose={onClose} title="New experiment" size="tall">
      <div className="space-y-4">
        <Segmented
          label="Lift"
          value={lift}
          onChange={(v: LiftKey) => {
            setLift(v)
            setChoice('')
            setExerciseId('')
            setWeeksPick('')
          }}
          options={LIFTS.map((l) => ({ value: l, label: LIFT_LABEL[l] }))}
        />
        <div role="radiogroup" aria-label="What to test" className="space-y-2">
          {report?.recommended && !plateauNoOp ? (
            <Choice
              active={picked === 'plateau'}
              onClick={() => setChoice('plateau')}
              title={report.recommended.title}
              sub="From your plateau check"
            />
          ) : null}
          {offered.map((t) => (
            <Choice
              key={t.id}
              active={picked === t.id}
              onClick={() => setChoice(t.id)}
              title={t.title(name)}
              sub={
                t.planChange
                  ? 'Changes your plan (you confirm below)'
                  : 'You make this change yourself'
              }
            />
          ))}
          {templates.filter(noOp).map((t) => (
            <p key={t.id} className="px-1 text-[13px] text-text-2">
              {t.title(name)}: already in your plan, so there is nothing to test.
            </p>
          ))}
        </div>
        {template?.planChange?.kind === 'accessory' ? (
          supports.length ? (
            <label className="block space-y-1">
              <span className="text-[14px] font-semibold">Support exercise</span>
              <Select value={accessoryId} onChange={(e) => setExerciseId(e.target.value)}>
                {supports.map((id) => (
                  <option key={id} value={id}>
                    {getExercise(id)?.name ?? id}
                  </option>
                ))}
              </Select>
            </label>
          ) : (
            <Banner tone="info">No support exercises are listed for this lift yet.</Banner>
          )
        ) : null}
        <Segmented
          label="Duration"
          value={String(weeks)}
          onChange={(v: string) => setWeeksPick(v)}
          options={[3, 4, 6].map((w) => ({ value: String(w), label: `${w} weeks` }))}
        />
        {draft ? (
          <div
            className="space-y-2 rounded-2xl bg-surface-2 p-3 text-[14px]"
            data-testid="experiment-summary"
          >
            <p>
              <span className="font-semibold">Hypothesis: </span>
              {draft.hypothesis}
            </p>
            <p>
              <span className="font-semibold">What changes: </span>
              {draft.change}
            </p>
            <p>
              <span className="font-semibold">Safety: </span>
              {draft.safety}
            </p>
            <p className="text-text-2">
              {draft.planChange
                ? `Starting this changes your weekly plan. Revert or stop undoes it.`
                : 'Your plan is not changed automatically.'}{' '}
              Measured on comparable {name} sets against your last 6 weeks ({baseline} session
              {baseline === 1 ? '' : 's'}
              ).
            </p>
          </div>
        ) : null}
        {baseline < 3 ? (
          <Banner tone="info">
            Fewer than 3 comparable {name} workouts in the last 6 weeks — you can start, but a
            result needs more baseline.
          </Banner>
        ) : null}
        {blocked ? (
          <Banner tone="bad" title="Not now">
            {blocked}
          </Banner>
        ) : null}
        <Button
          variant="primary"
          size="lg"
          block
          loading={busy}
          disabled={!draft || !!blocked}
          onClick={() => void start()}
        >
          Start experiment
        </Button>
      </div>
    </Sheet>
  )
}

function Choice({
  active,
  onClick,
  title,
  sub,
}: {
  active: boolean
  onClick: () => void
  title: string
  sub: string
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={onClick}
      className={cx(
        'flex min-h-14 w-full flex-col justify-center rounded-2xl border px-4 py-2 text-left',
        active ? 'border-info bg-info-soft' : 'border-line hover:bg-surface-2',
      )}
    >
      <span className="text-[15px] font-semibold">{title}</span>
      <span className="text-[13px] text-text-2">{sub}</span>
    </button>
  )
}
