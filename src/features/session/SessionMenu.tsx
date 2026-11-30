import { useEffect, useState } from 'react'
import { useDb } from '../../app/db-context'
import { navigate } from '../../app/router'
import { RepoError } from '../../data/errors'
import {
  deleteSession,
  endSession,
  reorderSlots,
  restoreSession,
  setTimeBudget,
  skipSlot,
  type EndReason,
  type SkipReason,
} from '../../data/repositories/sessions'
import type { SessionRecord, SetLog, Slot } from '../../data/records'
import { getExercise } from '../../domain/catalog/catalog'
import { isPaused } from '../../domain/session/state'
import { Button, IconButton } from '../../ui/Button'
import { Chip, Field, ListRow, TextArea } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'

type MenuView = 'main' | 'end' | 'cancel' | 'budget' | 'reorder' | 'skip'

const END_REASONS: { value: EndReason; label: string }[] = [
  { value: 'completed', label: 'Done' },
  { value: 'time', label: 'Out of time' },
  { value: 'fatigue', label: 'Too tired' },
  { value: 'pain', label: 'Pain' },
  { value: 'equipment', label: 'Equipment' },
  { value: 'other', label: 'Other' },
]

const SKIP_REASONS: { value: SkipReason; label: string }[] = [
  { value: 'time', label: 'Short on time' },
  { value: 'equipment-busy', label: 'Equipment busy' },
  { value: 'equipment-missing', label: 'No equipment' },
  { value: 'fatigue', label: 'Fatigue' },
  { value: 'pain', label: 'Pain' },
  { value: 'preference', label: 'Not today' },
]

export function SessionMenu({
  open,
  onClose,
  session,
  slots,
  sets,
  activeSlot,
  canCancel,
  onPause,
  onResume,
  startView = 'main',
}: {
  open: boolean
  startView?: 'main' | 'end' | 'cancel'
  onClose: () => void
  session: SessionRecord
  slots: Slot[]
  sets: SetLog[]
  activeSlot: Slot | null
  canCancel: boolean
  onPause: () => void
  onResume: () => void
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const [view, setView] = useState<MenuView>(startView)
  useEffect(() => {
    if (open) setView(startView)
  }, [open, startView])
  const [reason, setReason] = useState<EndReason>('completed')
  const [notes, setNotes] = useState('')
  const [nextNote, setNextNote] = useState('')
  const [busy, setBusy] = useState(false)
  const close = () => {
    setView('main')
    onClose()
  }
  const paused = isPaused(session.pauses)
  const unfinished = slots.filter((s) => s.status === 'pending' || s.status === 'active').length
  const hasSets = sets.length > 0

  async function discardWorkout() {
    setBusy(true)
    try {
      await deleteSession(ctx(), session.id, { confirmedActiveSetCount: sets.length })
      close()
      toast(
        hasSets
          ? {
              message: 'Workout discarded.',
              action: { label: 'Undo', run: () => restoreSession(ctx(), session.id) },
            }
          : { message: 'Workout cancelled.' },
      )
      navigate({ name: 'train' }, { replace: true })
    } catch (e) {
      toast({
        message: e instanceof RepoError ? e.userMessage : 'Could not cancel the workout.',
        tone: 'bad',
      })
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={close}
      dismissible={!busy}
      title={
        view === 'end'
          ? 'Finish workout'
          : view === 'cancel'
            ? 'Cancel workout?'
            : view === 'budget'
              ? 'Time budget'
              : view === 'reorder'
                ? 'Reorder exercises'
                : view === 'skip'
                  ? 'Skip exercise'
                  : 'Workout'
      }
      size={view === 'reorder' ? 'tall' : 'auto'}
    >
      {view === 'main' ? (
        <div className="-mx-2 divide-y divide-[var(--line)] pb-2">
          <ListRow
            icon={paused ? 'play' : 'pause'}
            title={paused ? 'Resume workout' : 'Pause workout'}
            subtitle="Paused time doesn't count"
            onClick={() => {
              if (paused) onResume()
              else onPause()
              close()
            }}
          />
          <ListRow
            icon="timer"
            title="Change time budget"
            subtitle={`${session.timeBudgetMin} minutes`}
            onClick={() => setView('budget')}
          />
          <ListRow
            icon="arrowUpDown"
            title="Reorder exercises"
            onClick={() => setView('reorder')}
          />
          {activeSlot ? (
            <ListRow
              icon="skipForward"
              title={`Skip ${getExercise(activeSlot.exerciseId)?.name ?? 'exercise'}`}
              onClick={() => setView('skip')}
            />
          ) : null}
          <ListRow
            icon="circleCheck"
            title="Finish workout"
            subtitle={
              unfinished
                ? `${unfinished} exercise${unfinished === 1 ? '' : 's'} not finished`
                : `${sets.length} sets logged`
            }
            onClick={() => setView('end')}
          />
          {canCancel ? (
            <ListRow
              icon="x"
              title="Cancel workout"
              tone="bad"
              onClick={() => setView('cancel')}
            />
          ) : null}
        </div>
      ) : null}

      {view === 'cancel' ? (
        <div className="space-y-2 pb-2">
          <p className="pb-2 text-[15px] text-text-2">
            {hasSets
              ? `${sets.length} ${sets.length === 1 ? 'set is' : 'sets are'} logged. Finish to keep your work in history, or discard it.`
              : 'This workout has zero logged sets. Cancelling clears it from Train.'}
          </p>
          {hasSets ? (
            <Button
              variant="primary"
              block
              disabled={busy || !canCancel}
              onClick={() => {
                setReason('other')
                setView('end')
              }}
            >
              Finish and keep sets
            </Button>
          ) : null}
          <Button
            variant="danger"
            block
            loading={busy}
            disabled={!canCancel}
            onClick={discardWorkout}
          >
            {hasSets ? 'Discard workout and sets' : 'Cancel workout'}
          </Button>
          <Button variant="ghost" block disabled={busy} onClick={close}>
            Keep workout open
          </Button>
        </div>
      ) : null}

      {view === 'budget' ? (
        <div className="space-y-3 pb-2">
          <div className="flex flex-wrap gap-2">
            {[20, 30, 40, 50, 60, 75, 90].map((m) => (
              <Chip
                key={m}
                selected={session.timeBudgetMin === m}
                onClick={async () => {
                  await setTimeBudget(ctx(), session.id, m)
                  close()
                }}
              >
                {m} min
              </Chip>
            ))}
          </div>
          <p className="text-[13px] text-text-2">
            APEX shows how far over or under you're tracking. It never shortens rest between hard
            sets to fit the clock — trim or skip lower-priority work instead.
          </p>
        </div>
      ) : null}

      {view === 'reorder' ? (
        <ol className="space-y-2 pb-2">
          {slots.map((s, i) => (
            <li
              key={s.id}
              className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-3 py-2"
            >
              <span className="num w-6 text-text-2">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-semibold">
                {getExercise(s.exerciseId)?.name}
              </span>
              <IconButton
                icon="chevronUp"
                label={`Move ${getExercise(s.exerciseId)?.name} up`}
                size="sm"
                disabled={i === 0}
                onClick={() => {
                  const ids = slots.map((x) => x.id)
                  ;[ids[i - 1], ids[i]] = [ids[i]!, ids[i - 1]!]
                  void reorderSlots(ctx(), session.id, ids)
                }}
              />
              <IconButton
                icon="chevronDown"
                label={`Move ${getExercise(s.exerciseId)?.name} down`}
                size="sm"
                disabled={i === slots.length - 1}
                onClick={() => {
                  const ids = slots.map((x) => x.id)
                  ;[ids[i + 1], ids[i]] = [ids[i]!, ids[i + 1]!]
                  void reorderSlots(ctx(), session.id, ids)
                }}
              />
            </li>
          ))}
        </ol>
      ) : null}

      {view === 'skip' && activeSlot ? (
        <div className="grid grid-cols-2 gap-2 pb-2">
          {SKIP_REASONS.map((r) => (
            <Button
              key={r.value}
              variant="secondary"
              onClick={async () => {
                await skipSlot(ctx(), activeSlot.id, r.value)
                toast({ message: 'Skipped. It stays in the log with your reason.' })
                close()
              }}
            >
              {r.label}
            </Button>
          ))}
        </div>
      ) : null}

      {view === 'end' ? (
        <div className="space-y-4 pb-2">
          <fieldset>
            <legend className="mb-2 text-[14px] font-semibold">How did it end?</legend>
            <div className="flex flex-wrap gap-2">
              {END_REASONS.map((r) => (
                <Chip
                  key={r.value}
                  selected={reason === r.value}
                  onClick={() => setReason(r.value)}
                >
                  {r.label}
                </Chip>
              ))}
            </div>
          </fieldset>
          {reason === 'pain' ? (
            <p className="rounded-2xl bg-bad-soft p-3 text-[14px] text-text">
              If pain was sharp, sudden, or came with a pop, swelling or weakness, stop training
              that area and get it checked by a clinician. You can log details in Resilience.
            </p>
          ) : null}
          <Field label="Notes (optional)" htmlFor="end-notes">
            <TextArea
              id="end-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
            />
          </Field>
          <Field label="Note for next session (optional)" htmlFor="end-next">
            <TextArea
              id="end-next"
              value={nextNote}
              onChange={(e) => setNextNote(e.target.value)}
              maxLength={2000}
              placeholder="e.g. Bench felt fast — try 5 lb more"
            />
          </Field>
          <Button
            variant="primary"
            size="lg"
            block
            loading={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await endSession(ctx(), session.id, {
                  reason,
                  ...(notes.trim() ? { notes: notes.trim() } : {}),
                  ...(nextNote.trim() ? { nextSessionNote: nextNote.trim() } : {}),
                })
                close()
                navigate({ name: 'session-review', id: session.id }, { replace: true })
              } catch (e) {
                toast({
                  message: e instanceof RepoError ? e.userMessage : 'Could not finish.',
                  tone: 'bad',
                })
              } finally {
                setBusy(false)
              }
            }}
          >
            Finish and review
          </Button>
        </div>
      ) : null}
    </Sheet>
  )
}
