import { useState } from 'react'
import { useDb, useProfile } from '../../app/db-context'
import { navigate } from '../../app/router'
import { saveCustomExercise, type CustomExerciseInput } from '../../data/repositories/exercises'
import { RepoError } from '../../data/errors'
import { TISSUE_IDS, TISSUE_LABEL, type TissueId } from '../../domain/body/regions'
import { howTo, NO_RANGE_NOTED } from '../../domain/catalog/catalog'
import {
  CATEGORY_LABEL,
  EQUIPMENT_LABEL,
  MUSCLE_LABEL,
  PATTERN_LABEL,
} from '../../domain/catalog/labels'
import {
  MOVEMENT_PATTERNS,
  MUSCLE_IDS,
  type CatalogExercise,
  type CatalogEquipmentKind,
  type ExposureLevel,
  type MuscleId,
} from '../../domain/catalog/types'
import { LOAD_CONVENTION_LABEL } from '../../domain/lifts/comparable'
import { fromKg, toKg, type MassUnit } from '../../domain/units/mass'
import { parseNumber } from '../../domain/units/number'
import { Button } from '../../ui/Button'
import { cx } from '../../ui/cx'
import { Banner, Field, Segmented, Select, TextInput } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { useAsk } from '../../ui/useAsk'
import { useOnOpen } from '../../ui/useOnOpen'

const EQUIPMENT_KINDS = Object.keys(EQUIPMENT_LABEL) as CatalogEquipmentKind[]
const CONVENTIONS = Object.keys(LOAD_CONVENTION_LABEL) as CatalogExercise['loadConvention'][]

function blank(): CustomExerciseInput {
  return {
    name: '',
    aliases: [],
    pattern: 'horizontal-press',
    category: 'accessory',
    primary: [],
    secondary: [],
    tissues: [],
    action: '',
    rom: '',
    equipment: [],
    loadConvention: 'total',
    laterality: 'bilateral',
    tracking: 'reps',
    increments: { kg: 2.5, lb: 5 },
    setTypes: ['warmup', 'working', 'backoff', 'amrap'],
    cues: [],
    cautions: [],
    typical: { setupSec: 60, restSec: [90, 150], secPerRep: 3, repRange: [6, 12] },
    fatigue: 'low',
    skill: 'low',
    comparability: 'exercise',
    tags: [],
  }
}

function fromExercise(e: CatalogExercise, mode: 'edit' | 'duplicate'): CustomExerciseInput {
  const { provenance: _p, source: _s, ...rest } = e as CatalogExercise & Record<string, unknown>
  void _p
  void _s
  const base = { ...(rest as unknown as CustomExerciseInput), action: howTo(e) ?? '' }
  delete (base as Partial<CustomExerciseInput> & { liftGroup?: unknown }).liftGroup
  if (mode === 'duplicate') {
    delete base.id
    base.name = `${e.name} (custom)`
    base.category = e.category === 'competition' ? 'variation' : e.category
    base.variationOf = e.variationOf ?? e.id
  }
  return base
}

const STEP_MAX: Record<MassUnit, number> = { lb: 100, kg: 50 }
/** The same step in the other unit, to what a gym has there. */
const inOther = (step: number, unit: MassUnit): number => {
  const [other, unitStep] = unit === 'lb' ? (['kg', 0.25] as const) : (['lb', 0.5] as const)
  const n = Math.round(fromKg(toKg(step, unit), other) / unitStep) * unitStep
  return Math.min(STEP_MAX[other], Math.max(unitStep, n))
}

const restOf = (text: string): number | null => {
  const n = parseNumber(text)
  return n !== null && n >= 0 && n <= 900 ? Math.round(n) : null
}
const stepOf = (text: string, unit: MassUnit): number | null => {
  const n = parseNumber(text)
  return n !== null && n > 0 && n <= STEP_MAX[unit] ? n : null
}

export function CustomExerciseEditor({
  open,
  onClose,
  base,
  mode,
}: {
  open: boolean
  onClose: () => void
  base?: CatalogExercise
  mode: 'create' | 'edit' | 'duplicate'
}) {
  const { ctx } = useDb()
  const toast = useToast()
  const [d, setD] = useState<CustomExerciseInput>(blank)
  const unit = useProfile()?.unitSystem ?? 'lb'
  // Stay as they are typed ("2." on the way to "2.5") and are read when saving.
  const [rest, setRest] = useState('')
  const [step, setStep] = useState('')
  const { area, asked, ask } = useAsk<'name' | 'primary' | 'rest' | 'step'>()
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useOnOpen(open, () => {
    const start = base && mode !== 'create' ? fromExercise(base, mode) : blank()
    setD(start)
    setRest(String(start.typical.restSec[0]))
    setStep(String(start.increments[unit]))
    ask(null)
    setError(null)
  })

  const toggle = <T,>(list: readonly T[], v: T): T[] =>
    list.includes(v) ? list.filter((x) => x !== v) : [...list, v]
  const setTissue = (id: TissueId, level: ExposureLevel | 'none') => {
    const rest = d.tissues.filter((t) => t.id !== id)
    setD({ ...d, tissues: level === 'none' ? rest : [...rest, { id, level }] })
  }

  async function save() {
    ask(null)
    setError(null)
    if (!d.name.trim()) return ask('name')
    if (!d.primary.length) return ask('primary')
    const restSec = restOf(rest)
    if (restSec === null) return ask('rest')
    const increment = stepOf(step, unit)
    if (increment === null) return ask('step')
    const typical = { ...d.typical, restSec: [restSec, Math.max(restSec, d.typical.restSec[1])] as [number, number] }
    setBusy(true)
    try {
      const machine =
        d.loadConvention === 'stack' ||
        d.loadConvention === 'plate-loaded' ||
        d.loadConvention === 'assistance'
      const rec = await saveCustomExercise(ctx(), {
        ...d,
        name: d.name.trim(),
        // The other unit keeps its own step while this one isn't changed.
        increments:
          increment === d.increments[unit]
            ? d.increments
            : unit === 'lb'
              ? { lb: increment, kg: inOther(increment, 'lb') }
              : { kg: increment, lb: inOther(increment, 'kg') },
        action: d.action.trim() || d.name.trim(),
        rom: d.rom.trim() || NO_RANGE_NOTED,
        comparability: machine ? 'equipment-instance' : 'exercise',
        setTypes:
          d.tracking === 'time'
            ? ['timed']
            : d.setTypes.filter((t) => t !== 'timed').length
              ? d.setTypes.filter((t) => t !== 'timed')
              : ['working'],
        typical:
          d.tracking === 'time' ? { ...typical, secPerRep: 1, repRange: [20, 45] } : typical,
        resilience:
          d.category === 'resilience'
            ? (d.resilience ?? {
                focus: d.tissues.map((t) => t.id),
                mode: d.tracking === 'time' ? 'isometric' : 'controlled',
                evidence: 'practice',
                evidenceNote: 'User-defined conditioning exercise.',
              })
            : undefined,
      })
      toast({ message: 'Exercise saved.', tone: 'good' })
      onClose()
      if (mode !== 'edit') navigate({ name: 'exercise', id: rec.id })
    } catch (e) {
      setError(
        e instanceof RepoError
          ? `${e.userMessage}${e.issues?.[0] ? ` (${e.issues[0]})` : ''}`
          : 'Could not save.',
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={mode === 'edit' ? 'Edit exercise' : 'Custom exercise'}
      size="full"
      footer={
        <Button variant="primary" block size="lg" loading={busy} onClick={() => void save()}>
          Save exercise
        </Button>
      }
    >
      <div className="space-y-5 pb-4" ref={area}>
        <Field name="name" label="Name" htmlFor="cx-name" error={asked === 'name' && !d.name.trim() ? 'Give the exercise a name.' : undefined}>
          <TextInput
            id="cx-name"
            value={d.name}
            onChange={(e) => setD({ ...d, name: e.target.value })}
            maxLength={80}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Movement" htmlFor="cx-pattern">
            <Select
              id="cx-pattern"
              value={d.pattern}
              onChange={(e) =>
                setD({ ...d, pattern: e.target.value as CustomExerciseInput['pattern'] })
              }
            >
              {MOVEMENT_PATTERNS.map((p) => (
                <option key={p} value={p}>
                  {PATTERN_LABEL[p]}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Type" htmlFor="cx-cat">
            <Select
              id="cx-cat"
              value={d.category}
              onChange={(e) =>
                setD({ ...d, category: e.target.value as CustomExerciseInput['category'] })
              }
            >
              {(['variation', 'compound', 'accessory', 'resilience'] as const).map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABEL[c]}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field
          label="How it is loaded"
          hint="Machine stacks and plate-loaded machines are tracked per machine."
        >
          <Select
            aria-label="Load convention"
            value={d.loadConvention}
            onChange={(e) =>
              setD({
                ...d,
                loadConvention: e.target.value as CustomExerciseInput['loadConvention'],
              })
            }
          >
            {CONVENTIONS.map((c) => (
              <option key={c} value={c}>
                {LOAD_CONVENTION_LABEL[c]}
              </option>
            ))}
          </Select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Logged as">
            <Segmented
              size="sm"
              label="Tracking"
              value={d.tracking}
              onChange={(v) => setD({ ...d, tracking: v })}
              options={[
                { value: 'reps', label: 'Reps' },
                { value: 'time', label: 'Time' },
              ]}
            />
          </Field>
          <Field label="Sides">
            <Segmented
              size="sm"
              label="Laterality"
              value={d.laterality}
              onChange={(v) => setD({ ...d, laterality: v })}
              options={[
                { value: 'bilateral', label: 'Both' },
                { value: 'unilateral', label: 'One' },
              ]}
            />
          </Field>
        </div>
        <ChipGroup
          name="primary"
          label="Primary muscles"
          error={asked === 'primary' && !d.primary.length ? 'Pick at least one.' : undefined}
          values={MUSCLE_IDS}
          selected={d.primary}
          render={(m) => MUSCLE_LABEL[m]}
          onToggle={(m) =>
            setD({
              ...d,
              primary: toggle(d.primary, m) as MuscleId[],
              secondary: d.secondary.filter((x) => x !== m),
            })
          }
        />
        <ChipGroup
          label="Secondary muscles"
          values={MUSCLE_IDS.filter((m) => !d.primary.includes(m))}
          selected={d.secondary}
          render={(m) => MUSCLE_LABEL[m]}
          onToggle={(m) => setD({ ...d, secondary: toggle(d.secondary, m) as MuscleId[] })}
        />
        <ChipGroup
          label="Equipment needed"
          values={EQUIPMENT_KINDS}
          selected={d.equipment}
          render={(k) => EQUIPMENT_LABEL[k]}
          onToggle={(k) =>
            setD({ ...d, equipment: toggle(d.equipment, k) as CatalogEquipmentKind[] })
          }
        />
        <fieldset>
          <legend className="mb-2 text-[14px] font-semibold">Tendon loading (optional)</legend>
          <div className="space-y-2">
            {TISSUE_IDS.map((t) => {
              const cur = d.tissues.find((x) => x.id === t)?.level ?? 'none'
              return (
                <div key={t} className="flex items-center justify-between gap-2">
                  <span className="text-[14px]">{TISSUE_LABEL[t]}</span>
                  <div className="w-52 shrink-0">
                    <Segmented
                      size="sm"
                      label={`${TISSUE_LABEL[t]} level`}
                      value={cur}
                      onChange={(v) => setTissue(t, v)}
                      options={[
                        { value: 'none', label: '—' },
                        { value: 'low', label: 'Low' },
                        { value: 'moderate', label: 'Mod' },
                        { value: 'high', label: 'High' },
                      ]}
                    />
                  </div>
                </div>
              )
            })}
          </div>
        </fieldset>
        <div className="grid grid-cols-2 gap-3">
          <Field name="rest" label="Rest, at least (s)" htmlFor="cx-rest" error={asked === 'rest' && restOf(rest) === null ? 'Enter 0 to 900 seconds.' : undefined}>
            <TextInput id="cx-rest" inputMode="numeric" value={rest} onChange={(e) => setRest(e.target.value)} />
          </Field>
          <Field name="step" label={`Smallest step (${unit})`} htmlFor="cx-inc" error={asked === 'step' && stepOf(step, unit) === null ? `Enter more than 0, up to ${STEP_MAX[unit]}.` : undefined}>
            <TextInput id="cx-inc" inputMode="decimal" value={step} onChange={(e) => setStep(e.target.value)} />
          </Field>
        </div>
        <Field label="Notes on technique (optional)" htmlFor="cx-action">
          <TextInput
            id="cx-action"
            value={d.action}
            onChange={(e) => setD({ ...d, action: e.target.value })}
            maxLength={200}
          />
        </Field>
        {error ? (
          <Banner tone="bad" role="alert">
            {error}
          </Banner>
        ) : null}
      </div>
    </Sheet>
  )
}

function ChipGroup<T extends string>({
  name,
  label,
  error,
  values,
  selected,
  render,
  onToggle,
}: {
  /** What `useAsk` finds the group by. */
  name?: string
  label: string
  error?: string
  values: readonly T[]
  selected: readonly T[]
  render: (v: T) => string
  onToggle: (v: T) => void
}) {
  return (
    <fieldset data-field={name}>
      <legend className="mb-2 text-[14px] font-semibold">{label}</legend>
      {error ? <p role="alert" className="mb-2 text-[13px] font-medium text-bad">{error}</p> : null}
      <div className="flex flex-wrap gap-1.5">
        {values.map((v) => {
          const on = selected.includes(v)
          return (
            <button
              key={v}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(v)}
              className={cx(
                'min-h-11 rounded-full border px-3 text-[13px] font-semibold',
                on ? 'border-text bg-text text-bg' : 'border-line bg-surface text-text-2',
              )}
            >
              {render(v)}
            </button>
          )
        })}
      </div>
    </fieldset>
  )
}
