import { useEffect, useState } from 'react'
import { useDb } from '../../app/db-context'
import { RepoError } from '../../data/errors'
import { skipSlot, updateSet, type SetPatch } from '../../data/repositories/sessions'
import type { SetLog } from '../../data/records'
import { REGION_IDS, REGION_LABEL, type RegionId } from '../../domain/body/regions'
import { getExercise } from '../../domain/catalog/catalog'
import { formatMass, type MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Banner, Field, Select, Segmented, TextInput } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { Stepper } from '../../ui/Stepper'
import { useToast } from '../../ui/Toast'

type Sticking = NonNullable<SetLog['stickingPoint']>
type PhaseAssessment = NonNullable<SetLog['phaseAssessment']>
type BraceAssessment = 'unobserved' | 'held' | 'lost'
const STICKING: Record<string, { value: Sticking; label: string }[]> = {
  bench: [
    { value: 'off-chest', label: 'Off the chest' },
    { value: 'midrange', label: 'Mid-range' },
    { value: 'lockout', label: 'Lockout' },
  ],
  squat: [
    { value: 'bottom', label: 'Bottom' },
    { value: 'midrange', label: 'Mid-range' },
    { value: 'lockout', label: 'Top' },
  ],
  deadlift: [
    { value: 'floor', label: 'Off the floor' },
    { value: 'knee', label: 'Knee' },
    { value: 'lockout', label: 'Lockout' },
    { value: 'grip', label: 'Grip' },
  ],
  other: [
    { value: 'bottom', label: 'Bottom' },
    { value: 'midrange', label: 'Middle' },
    { value: 'lockout', label: 'Top' },
  ],
}

/**
 * Optional set details. Everything here is optional; the set is already saved. Pain entries feed
 * the safety check: sharp or ≥ 4/10 pain prompts stopping the movement.
 */
export function SetDetailsSheet({
  open,
  set,
  unit,
  onClose,
  slotId,
}: {
  open: boolean
  set: SetLog | null
  unit: MassUnit
  onClose: () => void
  slotId: string | null
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const [effort, setEffort] = useState<'rir' | 'rpe'>('rir')
  const [rir, setRir] = useState<number | null>(null)
  const [rpe, setRpe] = useState<number | null>(null)
  const [reps, setReps] = useState<number | null>(null)
  const [load, setLoad] = useState<number | null>(null)
  const [phase, setPhase] = useState<PhaseAssessment['phase'] | null>(null)
  const [phaseOutcome, setPhaseOutcome] = useState<PhaseAssessment['outcome']>('limited')
  const [brace, setBrace] = useState<BraceAssessment>('unobserved')
  const [technique, setTechnique] = useState('')
  const [angle, setAngle] = useState<number | null>(null)
  const [rom, setRom] = useState('')
  const [painOn, setPainOn] = useState(false)
  const [pain, setPain] = useState<number | null>(null)
  const [region, setRegion] = useState<RegionId | ''>('')
  const [note, setNote] = useState('')
  const [verified, setVerified] = useState(false)
  const [safety, setSafety] = useState(false)

  useEffect(() => {
    if (!set) return
    setEffort(set.rpe !== null && set.rir === null ? 'rpe' : 'rir')
    setRir(set.rir)
    setRpe(set.rpe)
    setReps(set.reps)
    setLoad(set.entered?.value ?? null)
    setPhase(set.phaseAssessment?.phase ?? set.stickingPoint)
    setPhaseOutcome(set.phaseAssessment?.outcome ?? 'limited')
    setBrace(set.braceAssessment ?? (set.braceLoss === true ? 'lost' : 'unobserved'))
    setTechnique(set.techniqueNote ?? '')
    setAngle(set.isometricAngle)
    setRom(set.romNote ?? '')
    setPainOn(set.painScore !== null)
    setPain(set.painScore)
    setRegion(set.painRegion ?? '')
    setNote(set.note ?? '')
    setVerified(set.verification !== 'none')
    setSafety(false)
  }, [set])

  if (!set) return null
  const ex = getExercise(set.exerciseId)
  const phases = [...STICKING[ex?.liftGroup ?? 'other']!, { value: 'general' as const, label: 'Overall lift' }]
  const single = set.reps === 1 && set.completed && !!ex?.liftGroup && set.setType !== 'warmup'
  const canReportBraceLoss =
    ex?.category === 'competition' && set.setType !== 'warmup' && set.setType !== 'timed'

  async function save() {
    if (!set) return
    const patch: SetPatch = {
      rir: effort === 'rir' ? rir : null,
      rpe: effort === 'rpe' ? rpe : null,
      stickingPoint: phase && phase !== 'general' && phaseOutcome === 'limited' ? phase : null,
      techniqueNote: technique.trim() || null,
      isometricAngle: angle,
      romNote: rom.trim() || null,
      painScore: painOn ? pain : null,
      painRegion: painOn && region ? region : null,
      note: note.trim() || null,
      ...(single ? { verification: verified ? 'self-confirmed' : 'none' } : {}),
    }
    if (canReportBraceLoss) {
      patch.braceAssessment = brace === 'unobserved' ? null : brace
      patch.braceLoss = brace === 'lost'
    }
    if (set.setType !== 'timed' && set.setType !== 'warmup')
      patch.phaseAssessment = phase ? { phase, outcome: phaseOutcome } : null
    if (set.setType !== 'timed' && reps !== null && reps !== set.reps) {
      patch.reps = reps
      patch.completed = reps > 0
    }
    if (load !== null && set.entered && load !== set.entered.value)
      patch.entered = { value: load, unit: set.entered.unit }
    try {
      await updateSet(ctx(), set.id, patch, set.rev)
      if (painOn && pain !== null && pain >= 4) {
        setSafety(true)
        return
      }
      toast({ message: 'Details saved.', tone: 'good' })
      onClose()
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not save.', tone: 'bad' })
    }
  }

  if (safety) {
    return (
      <Sheet open={open} onClose={onClose} title="Pain during the set">
        <div className="space-y-3 pb-2">
          <Banner tone="bad" title="Stop this movement for today" role="alert">
            Pain at {pain}/10
            {region ? ` in the ${REGION_LABEL[region as RegionId].toLowerCase()}` : ''} is a signal
            to stop loading it. Don't push through pain.
          </Banner>
          <p className="text-[15px] text-text-2">
            If the pain was sudden or sharp, or came with a pop, swelling, numbness, or weakness,
            get it checked by a clinician. For chest pain, fainting, or trouble breathing, call
            emergency services.
          </p>
          {slotId ? (
            <Button
              variant="primary"
              block
              size="lg"
              onClick={async () => {
                await skipSlot(ctx(), slotId, 'pain')
                toast({ message: 'Exercise stopped. Logged with reason "pain".' })
                onClose()
              }}
            >
              Stop this exercise
            </Button>
          ) : null}
          <Button variant="ghost" block onClick={onClose}>
            Close
          </Button>
        </div>
      </Sheet>
    )
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Set details"
      size="tall"
      footer={
        <Button variant="primary" block size="lg" onClick={() => void save()}>
          Save details
        </Button>
      }
    >
      <div className="space-y-5 pb-2">
        <p className="num text-[15px] text-text-2">
          {ex?.name} ·{' '}
          {set.setType === 'timed'
            ? `${Math.round(set.durationSec ?? 0)} s`
            : `${set.loadKg !== null ? formatMass(set.loadKg, unit, { entered: set.entered }) : 'BW'} × ${set.reps}`}
        </p>
        {single ? (
          <div
            className={cx(
              'rounded-2xl border-2 p-3',
              verified ? 'border-good bg-good-soft' : 'border-line',
            )}
          >
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                className="mt-1 size-5 accent-[var(--good)]"
                checked={verified}
                onChange={(e) => setVerified(e.target.checked)}
              />
              <span>
                <span className="block font-semibold">Count this single toward my goals</span>
                <span className="block text-[13px] text-text-2">
                  Confirm it was a clean, completed rep that met your saved standard
                  {set.standard
                    ? ` (${Object.values(set.standard)
                        .filter((v) => typeof v === 'string')
                        .join(', ')})`
                    : ''}
                  . Only confirmed singles count as achievements; estimates never do.
                </span>
              </span>
            </label>
          </div>
        ) : null}
        {set.setType !== 'timed' ? (
          <div className="grid grid-cols-2 gap-3">
            {set.entered ? (
              <Field label={`Weight (${set.entered.unit})`}>
                <Stepper
                  value={load}
                  onChange={setLoad}
                  step={set.entered.unit === 'kg' ? 2.5 : 5}
                  label="Weight"
                  size="md"
                />
              </Field>
            ) : (
              <div />
            )}
            <Field label="Reps">
              <Stepper
                value={reps}
                onChange={setReps}
                step={1}
                label="Reps"
                decimals={0}
                size="md"
              />
            </Field>
          </div>
        ) : null}
        <Field label="Effort (optional)">
          <Segmented
            size="sm"
            label="Effort scale"
            value={effort}
            onChange={setEffort}
            options={[
              { value: 'rir', label: 'Reps in reserve' },
              { value: 'rpe', label: 'RPE' },
            ]}
          />
        </Field>
        <div
          className="flex flex-wrap gap-1.5"
          role="group"
          aria-label={effort === 'rir' ? 'Reps in reserve' : 'RPE'}
        >
          {(effort === 'rir' ? [0, 1, 2, 3, 4, 5] : [6, 6.5, 7, 7.5, 8, 8.5, 9, 9.5, 10]).map(
            (v) => {
              const on = effort === 'rir' ? rir === v : rpe === v
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={on}
                  onClick={() => (effort === 'rir' ? setRir(on ? null : v) : setRpe(on ? null : v))}
                  className={cx(
                    'num min-h-10 min-w-11 rounded-xl px-2 text-[15px] font-semibold',
                    on ? 'bg-text text-bg' : 'bg-surface-2 text-text-2',
                  )}
                >
                  {effort === 'rir' && v === 5 ? '5+' : v}
                </button>
              )
            },
          )}
        </div>
        {set.setType !== 'timed' && set.setType !== 'warmup' ? (
          <fieldset>
            <legend className="mb-2 text-[14px] font-semibold">
              Lift phase to assess (optional)
            </legend>
            <div className="flex flex-wrap gap-1.5">
              {phases.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  aria-pressed={phase === s.value}
                  onClick={() => setPhase(phase === s.value ? null : s.value)}
                  className={cx(
                    'min-h-10 rounded-full border px-3 text-[14px] font-semibold',
                    phase === s.value
                      ? 'border-text bg-text text-bg'
                      : 'border-line text-text-2',
                  )}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {phase ? (
              <div className="mt-2">
                <Segmented
                  label="Phase result"
                  value={phaseOutcome}
                  onChange={setPhaseOutcome}
                  options={[
                    { value: 'limited', label: 'Limited' },
                    { value: 'controlled', label: 'Controlled' },
                  ]}
                />
              </div>
            ) : null}
          </fieldset>
        ) : null}
        {canReportBraceLoss ? (
          <fieldset className="space-y-1.5">
            <legend className="text-[14px] font-semibold">Brace (optional)</legend>
            <Segmented
              label="Brace assessment"
              value={brace}
              onChange={setBrace}
              options={[
                { value: 'unobserved', label: 'Unobserved' },
                { value: 'held', label: 'Held' },
                { value: 'lost', label: 'Lost my brace' },
              ]}
            />
          </fieldset>
        ) : null}
        <Field label="Technique note (optional)" htmlFor="sd-tech">
          <TextInput
            id="sd-tech"
            value={technique}
            onChange={(e) => setTechnique(e.target.value)}
            maxLength={200}
            placeholder="e.g. Elbows flared on rep 4"
          />
        </Field>
        <details className="rounded-2xl border border-line p-3" open={angle !== null || rom !== ''}>
          <summary className="min-h-8 cursor-pointer text-[14px] font-semibold">Joint angle / range of motion (optional)</summary>
          <div className="mt-3 space-y-3">
            {set.setType === 'timed' ? (
              <Field label="Joint angle held (degrees)">
                <Stepper value={angle} onChange={setAngle} step={5} min={0} max={180} label="Joint angle in degrees" decimals={0} size="md" allowNull />
              </Field>
            ) : null}
            <Field label="Range of motion" htmlFor="sd-rom">
              <TextInput id="sd-rom" value={rom} onChange={(e) => setRom(e.target.value)} maxLength={200} placeholder="e.g. Pain-free to parallel" />
            </Field>
          </div>
        </details>
        <div className="rounded-2xl border border-line p-3">
          <label className="flex items-center gap-3">
            <input
              type="checkbox"
              className="size-5"
              checked={painOn}
              onChange={(e) => setPainOn(e.target.checked)}
            />
            <span className="font-semibold">Pain or unusual discomfort</span>
          </label>
          {painOn ? (
            <div className="mt-3 space-y-3">
              <Field label="Where" htmlFor="sd-region">
                <Select
                  id="sd-region"
                  value={region}
                  onChange={(e) => setRegion(e.target.value as RegionId)}
                >
                  <option value="">Choose area…</option>
                  {REGION_IDS.map((r) => (
                    <option key={r} value={r}>
                      {REGION_LABEL[r]}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="How bad (0 = none, 10 = worst)">
                <Stepper
                  value={pain}
                  onChange={setPain}
                  step={1}
                  min={0}
                  max={10}
                  label="Pain score"
                  decimals={0}
                  size="md"
                />
              </Field>
            </div>
          ) : null}
        </div>
        <Field label="Note (optional)" htmlFor="sd-note">
          <TextInput
            id="sd-note"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
          />
        </Field>
      </div>
    </Sheet>
  )
}
