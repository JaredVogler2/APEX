import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { useEnergyBodyMass } from '../../app/useEnergyBodyMass'
import { back, navigate } from '../../app/router'
import { RepoError } from '../../data/errors'
import {
  deleteSession,
  deleteSet,
  draftsFromSession,
  restoreSession,
  restoreSet,
  sessionBundle,
  startSession,
  updateSessionInfo,
} from '../../data/repositories/sessions'
import { saveTemplate } from '../../data/repositories/templates'
import type { SetLog } from '../../data/records'
import { getExercise } from '../../domain/catalog/catalog'
import { estimateLoggedEnergy, formatEnergyRange } from '../../domain/energy/workout'
import { comparableKey, loadIncreasesDifficulty } from '../../domain/lifts/comparable'
import { durationBreakdown, workSummary, type ReviewSet } from '../../domain/session/review'
import { formatLoggedSet } from '../../ui/formatLoggedSet'
import { activeElapsedSec } from '../../domain/session/state'
import { detectPRs, PR_LABEL, type PR } from '../../domain/strength/prs'
import { formatLocalDate, formatMinutes } from '../../domain/time/time'
import { formatMass } from '../../domain/units/mass'
import { Button, IconButton } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import {
  Badge,
  Card,
  EmptyState,
  Field,
  SectionTitle,
  Stat,
  TextArea,
  TextInput,
} from '../../ui/primitives'
import { ConfirmSheet, Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { BackButton } from '../settings/SettingsPage'
import { SetDetailsSheet } from './SetDetailsSheet'
import { TestResult } from './TestResult'
import { screenIntents, type IntentCall } from '../../coach/intents'
import { AskApex } from '../coach/AskApex'

const END_LABEL: Record<string, string> = {
  completed: 'Finished',
  time: 'Ended early: time',
  fatigue: 'Ended early: fatigue',
  pain: 'Ended early: pain',
  equipment: 'Ended early: equipment',
  other: 'Ended early',
}

function toReview(s: SetLog): ReviewSet {
  const ex = getExercise(s.exerciseId)
  return {
    id: s.id,
    slotId: s.slotId,
    exerciseId: s.exerciseId,
    setType: s.setType,
    loadKg: s.loadKg,
    reps: s.reps,
    rir: s.rir,
    rpe: s.rpe,
    completed: s.completed,
    completedAt: s.completedAt,
    key: ex
      ? comparableKey(ex, {
          exerciseId: s.exerciseId,
          equipmentId: s.equipmentId,
          standard: s.standard,
        })
      : s.exerciseId,
    countsVolume: loadIncreasesDifficulty(s.loadConvention),
  }
}

export function SessionReview({ id }: { id: string }) {
  const { db, ctx } = useDb()
  const profile = useProfile()
  const toast = useToast()
  const unit = profile?.unitSystem ?? 'lb'
  const bundle = useLiveQuery(() => sessionBundle(db, id), [db, id])
  const bodyMass = useEnergyBodyMass(bundle?.session.localDate ?? null, bundle?.session.startedAt)
  const bodyKg = bodyMass?.kg ?? null
  const energy = useMemo(
    () => (bundle ? estimateLoggedEnergy(bundle.session, bundle.sets, bodyKg) : null),
    [bundle, bodyKg],
  )
  const exerciseIds = useMemo(
    () => [...new Set((bundle?.sets ?? []).map((s) => s.exerciseId))],
    [bundle],
  )
  const history = useLiveQuery(
    async () =>
      exerciseIds.length
        ? (await db.sets.where('exerciseId').anyOf(exerciseIds).toArray()).filter(
            (s) => s.deletedAt === null && s.sessionId !== id,
          )
        : [],
    [db, exerciseIds.join(','), id],
  )
  const [editing, setEditing] = useState<SetLog | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [templateOpen, setTemplateOpen] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [nextNote, setNextNote] = useState<string | null>(null)
  const [askOpen, setAskOpen] = useState(false)
  const [askCall, setAskCall] = useState<IntentCall | null>(null)

  const prs: PR[] = useMemo(() => {
    if (!bundle || !history) return []
    const mk = (s: SetLog) => ({
      ...toReview(s),
      loadIncreasesDifficulty: loadIncreasesDifficulty(s.loadConvention),
    })
    return detectPRs(bundle.sets.map(mk), history.map(mk))
  }, [bundle, history])

  if (bundle === undefined) return null
  if (!bundle || bundle.session.deletedAt !== null) {
    return (
      <div className="mx-auto max-w-xl px-4 pt-6">
        <BackButton label="History" onClick={() => back({ name: 'history' })} />
        <EmptyState icon="search" title="Workout not found">
          It may have been deleted.
        </EmptyState>
      </div>
    )
  }
  const { session, slots, sets } = bundle
  if (session.status === 'in-progress') {
    return (
      <div className="mx-auto max-w-xl px-4 pt-16">
        <EmptyState
          icon="play"
          title="This workout is still in progress"
          action={
            <Button variant="primary" onClick={() => navigate({ name: 'session', id })}>
              Resume
            </Button>
          }
        />
      </div>
    )
  }
  const active = activeElapsedSec(
    session.startedAt,
    session.pauses,
    session.endedAt ?? session.updatedAt,
    session.endedAt,
  )
  const reviewSets = sets.map(toReview)
  const dur = durationBreakdown(session.startedAt, session.endedAt, active, reviewSets)
  const work = workSummary(reviewSets)
  const energyBySlot = new Map(
    (energy?.exercises ?? []).flatMap((exercise) =>
      exercise?.slotId ? [[exercise.slotId, exercise.range] as const] : [],
    ),
  )
  const focusSlots = slots.filter((slot) => slot.focusId)
  const prBySet = new Map<string, PR[]>()
  for (const p of prs) prBySet.set(p.setId, [...(prBySet.get(p.setId) ?? []), p])

  return (
    <div className="mx-auto max-w-xl px-4 pb-12">
      <header className="safe-top pt-4">
        <BackButton label="Back" onClick={() => back({ name: 'history' })} />
        <div className="flex items-start justify-between gap-3">
          <h1 className="min-w-0 text-[28px] font-bold leading-tight">{session.title}</h1>
          <AskApex
            className="shrink-0"
            intents={screenIntents('review', { sessionId: session.id })}
            open={askOpen}
            autoStart={askCall}
            onOpenChange={(v) => {
              setAskOpen(v)
              if (!v) setAskCall(null)
            }}
          />
        </div>
        <p className="text-[15px] text-text-2">
          {formatLocalDate(session.localDate, { withYear: true })} ·{' '}
          {END_LABEL[session.endReason ?? 'completed'] ?? 'Finished'}
        </p>
      </header>

      <Card className="mt-4 grid grid-cols-3 gap-3">
        <Stat
          label="Time"
          value={formatMinutes(active)}
          sub={`budget ${session.timeBudgetMin} min`}
          tone={active > session.timeBudgetMin * 60 + 120 ? 'warn' : undefined}
        />
        <Stat label="Work sets" value={work.workSets} sub={`${work.hardSets} hard`} />
        <Stat
          label="PRs"
          value={prs.length ? new Set(prs.map((p) => p.setId)).size : '—'}
          sub={prs.length ? 'comparable only' : 'none this time'}
          tone={prs.length ? 'good' : undefined}
        />
      </Card>
      {focusSlots.length ? (
        <Card aria-label="Training focus work" className="mt-3 space-y-2">
          <h2 className="font-semibold">Training focus work</h2>
          {focusSlots.map((slot) => {
            const planned = slot.prescription.filter((set) => set.setType !== 'warmup').length
            const done = sets.filter((set) =>
              set.slotId === slot.id &&
              set.exerciseId === slot.exerciseId &&
              set.completed &&
              set.setType !== 'warmup',
            ).length
            return (
              <div key={slot.id} className="flex flex-wrap justify-between gap-x-3 text-sm">
                <span>{getExercise(slot.exerciseId)?.name ?? slot.exerciseId}</span>
                <span className="num text-text-2">
                  {done} of {planned} sets logged{slot.status === 'skipped' ? ' · skipped' : ''}
                </span>
              </div>
            )
          })}
        </Card>
      ) : null}
      <TestResult sessionId={session.id} slots={slots} sets={sets} />
      {work.effortUnknown > 0 ? (
        <p className="mt-2 px-1 text-[13px] text-text-2">
          {work.effortUnknown} work set{work.effortUnknown === 1 ? '' : 's'} without effort
          (RIR/RPE) — counted as work sets, not hard sets.
        </p>
      ) : null}

      {prs.length ? (
        <>
          <SectionTitle>Personal records</SectionTitle>
          <Card className="space-y-2">
            {prs.map((p) => {
              const s = sets.find((x) => x.id === p.setId)!
              return (
                <div key={`${p.setId}-${p.kind}`} className="flex items-start gap-2">
                  <Icon name="trophy" size={18} className="mt-0.5 text-accent-ink" />
                  <div>
                    <p className="font-semibold">
                      {getExercise(s.exerciseId)?.name}: {PR_LABEL[p.kind]}
                    </p>
                    <p className="num text-[14px] text-text-2">
                      {p.kind === 'reps-at-weight'
                        ? `${p.value} reps (previous best ${p.previous})`
                        : p.kind === 'e1rm'
                          ? `${formatMass(p.value, unit)} estimated (was ${formatMass(p.previous, unit)}) — an estimate, not a lift`
                          : `${formatMass(p.value, unit)} (was ${formatMass(p.previous, unit)})`}
                    </p>
                  </div>
                </div>
              )
            })}
          </Card>
        </>
      ) : null}

      {energy && bodyMass && energy.exercises.length ? (
        <>
          <SectionTitle>Session energy</SectionTitle>
          <Card className="space-y-1.5 text-[14px]">
            <p className="num font-semibold" data-testid="review-energy-estimate">
              Estimated {formatEnergyRange(energy.range, 10)} active kcal
              {energy.unestimatedBlocks ? ' for known activities' : ''}
            </p>
            <p className="text-text-2">
              Estimated from completed sets, rests, and setup using {formatMass(bodyMass.kg, unit)}
              {bodyMass.stale ? ' from an earlier weigh-in' : ' on record at the time'}.
              Pauses and time outside those intervals are excluded.
            </p>
          </Card>
        </>
      ) : null}

      <SectionTitle>Where the time went</SectionTitle>
      <Card className="space-y-1.5 text-[15px]">
        {dur.untilFirstSetSec !== null ? (
          <Line
            label="Until first set logged"
            value={formatMinutes(dur.untilFirstSetSec)}
            hint="warm-up, setup, first set"
          />
        ) : null}
        {dur.blocks.map((b, i) => (
          <Line
            key={i}
            label={getExercise(b.exerciseId)?.name ?? 'Exercise'}
            value={formatMinutes(b.spanSec)}
            hint={`${b.sets} set${b.sets === 1 ? '' : 's'}, first to last`}
          />
        ))}
        {dur.blocks.length > 1 ? (
          <Line
            label="Between exercises"
            value={formatMinutes(dur.transitionsSec)}
            hint="rest + setup"
          />
        ) : null}
        {dur.afterLastSetSec !== null && dur.afterLastSetSec > 30 ? (
          <Line label="After last set" value={formatMinutes(dur.afterLastSetSec)} />
        ) : null}
        <p className="pt-1 text-[12px] text-text-3">
          Measured from when sets were logged; individual set and rest lengths aren't inferred.
        </p>
      </Card>

      <SectionTitle>Exercises</SectionTitle>
      <div className="space-y-3">
        {slots.map((sl) => {
          const ex = getExercise(sl.exerciseId)
          const slotSets = sets.filter((s) => s.slotId === sl.id)
          const exerciseEnergy = energyBySlot.get(sl.id)
          return (
            <Card key={sl.id}>
              <div className="flex items-baseline justify-between gap-2">
                <p className="font-semibold">{ex?.name ?? 'Exercise'}</p>
                {sl.status === 'skipped' ? (
                  <Badge tone="warn">
                    Skipped{sl.skipReason ? `: ${sl.skipReason.replace('-', ' ')}` : ''}
                  </Badge>
                ) : null}
              </div>
              {exerciseEnergy ? (
                <p className="num mt-1 text-[13px] text-text-2">
                  Estimated {formatEnergyRange(exerciseEnergy)} active kcal
                </p>
              ) : null}
              {slotSets.length ? (
                <ul className="mt-2 divide-y divide-[var(--line)]">
                  {slotSets.map((s, i) => (
                    <li key={s.id} className="flex items-center gap-2 py-1.5">
                      <span className="num w-6 text-[13px] text-text-3">{i + 1}</span>
                      <button
                        type="button"
                        className="num min-w-0 flex-1 text-left text-[15px]"
                        onClick={() => setEditing(s)}
                        aria-label={`Edit set ${i + 1}, ${ex?.name ?? 'Exercise'}, ${formatLoggedSet(s, unit)}`}
                      >
                        {formatLoggedSet(s, unit)}
                        {s.setType === 'timed' ? (s.durationMeasured ? ' (timed)' : ' (entered)') : ''}
                        {s.side !== 'both' ? ` · ${s.side}` : ''}
                        {s.failedReps ? ` · ${s.failedReps} missed` : ''}
                        {s.rir !== null
                          ? ` · RIR ${s.rir}`
                          : s.rpe !== null
                            ? ` · RPE ${s.rpe}`
                            : ''}
                        {s.setType !== 'working' && s.setType !== 'timed' ? (
                          <span className="ml-1 text-[13px] text-text-2">({s.setType})</span>
                        ) : null}
                      </button>
                      {prBySet.has(s.id) ? (
                        <Icon
                          name="trophy"
                          size={16}
                          className="text-accent-ink"
                          label="Personal record"
                        />
                      ) : null}
                      {s.verification !== 'none' ? (
                        <Icon
                          name="badgeCheck"
                          size={16}
                          className="text-good"
                          label="Confirmed single"
                        />
                      ) : null}
                      {s.painScore !== null && s.painScore >= 4 ? (
                        <Icon
                          name="triangleExclamationPoint"
                          size={16}
                          className="text-warn"
                          label="Pain reported"
                        />
                      ) : null}
                      <IconButton
                        icon="trash"
                        label={`Delete set ${i + 1}`}
                        size="sm"
                        onClick={async () => {
                          await deleteSet(ctx(), s.id)
                          toast({
                            message: 'Set deleted.',
                            action: { label: 'Undo', run: () => restoreSet(ctx(), s.id) },
                          })
                        }}
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-[14px] text-text-2">No sets logged.</p>
              )}
            </Card>
          )
        })}
        {slots.length === 0 ? (
          <Card>
            <p className="text-text-2">No exercises.</p>
          </Card>
        ) : null}
      </div>

      <SectionTitle>Notes</SectionTitle>
      <Card className="space-y-3">
        {session.notes ? <p className="text-[15px]">{session.notes}</p> : null}
        <Field label="Note for next session" htmlFor="rv-next">
          <TextArea
            id="rv-next"
            value={nextNote ?? session.nextSessionNote ?? ''}
            onChange={(e) => setNextNote(e.target.value)}
            onBlur={() => {
              if (nextNote !== null)
                void updateSessionInfo(ctx(), session.id, { nextSessionNote: nextNote })
            }}
            maxLength={2000}
          />
        </Field>
      </Card>

      <div className="mt-6 space-y-2">
        <Button
          variant="primary"
          block
          size="lg"
          icon="repeat"
          onClick={async () => {
            const drafts = draftsFromSession(bundle)
            if (!drafts.length) return toast({ message: 'Nothing to repeat.', tone: 'warn' })
            try {
              const s = await startSession(ctx(), {
                kind: 'repeat',
                title: session.title,
                timeBudgetMin: session.timeBudgetMin,
                slots: drafts,
              })
              navigate({ name: 'session', id: s.id })
            } catch (e) {
              toast({
                message: e instanceof RepoError ? e.userMessage : 'Could not start.',
                tone: 'bad',
              })
            }
          }}
        >
          Repeat this workout
        </Button>
        <Button
          variant="secondary"
          block
          icon="messageCircle"
          onClick={() => {
            // An explicit request: runs in place (after the scope confirmation on first use).
            setAskCall({ id: 'review-session', params: { sessionId: session.id } })
            setAskOpen(true)
          }}
        >
          Review with the coach
        </Button>
        <Button
          variant="secondary"
          block
          icon="save"
          onClick={() => {
            setTemplateName(session.title)
            setTemplateOpen(true)
          }}
        >
          Save as template
        </Button>
        <Button variant="ghost" block icon="trash" onClick={() => setConfirmDelete(true)}>
          Delete workout
        </Button>
      </div>

      <SetDetailsSheet
        open={editing !== null}
        set={editing}
        unit={unit}
        slotId={null}
        onClose={() => setEditing(null)}
      />

      <ConfirmSheet
        open={confirmDelete}
        title="Delete this workout?"
        body="Its sets will be removed from your history and analytics. You can undo right after."
        confirmLabel="Delete workout"
        tone="danger"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await deleteSession(ctx(), session.id)
          setConfirmDelete(false)
          toast({
            message: 'Workout deleted.',
            action: { label: 'Undo', run: () => restoreSession(ctx(), session.id) },
          })
          navigate({ name: 'history' }, { replace: true })
        }}
      />

      <Sheet open={templateOpen} onClose={() => setTemplateOpen(false)} title="Save as template">
        <div className="space-y-3 pb-2">
          <Field label="Template name" htmlFor="tpl-name">
            <TextInput
              id="tpl-name"
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              maxLength={80}
            />
          </Field>
          <p className="text-[13px] text-text-2">
            Saves exercises, sets, reps and rests from this workout. Loads are used as starting
            suggestions.
          </p>
          <Button
            variant="primary"
            block
            onClick={async () => {
              try {
                await saveTemplate(ctx(), {
                  name: templateName || session.title,
                  slots: draftsFromSession(bundle),
                  timeBudgetMin: session.timeBudgetMin,
                })
                setTemplateOpen(false)
                toast({ message: 'Template saved. Find it in Train.', tone: 'good' })
              } catch (e) {
                toast({
                  message: e instanceof RepoError ? e.userMessage : 'Could not save.',
                  tone: 'bad',
                })
              }
            }}
          >
            Save template
          </Button>
        </div>
      </Sheet>
    </div>
  )
}

function Line({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span className="min-w-0">
        <span className="text-text">{label}</span>
        {hint ? <span className="block text-[12px] text-text-3">{hint}</span> : null}
      </span>
      <span className="num shrink-0 font-semibold">{value}</span>
    </div>
  )
}
