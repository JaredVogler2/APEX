import { useState } from 'react'
import { useDb, useProfile } from '../../app/db-context'
import { useAttempt } from '../../app/useAttempt'
import { useEquipment } from '../../app/useCatalog'
import {
  addEquipment,
  removeEquipment,
  restoreEquipment,
  updateEquipment,
  type EquipmentInput,
} from '../../data/repositories/equipment'
import type { Equipment, EquipmentKind } from '../../data/records'
import { RepoError } from '../../data/errors'
import { EQUIPMENT_LABEL } from '../../domain/catalog/labels'
import { parsePlates, parseSizes } from '../../domain/equipment/entry'
import { parseNumber } from '../../domain/units/number'
import { Button } from '../../ui/Button'
import {
  Banner,
  EmptyState,
  Field,
  SectionTitle,
  Segmented,
  Select,
  TextInput,
  Toggle,
} from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { useAsk } from '../../ui/useAsk'
import { SettingsPage } from './SettingsPage'

const KINDS = Object.keys(EQUIPMENT_LABEL) as EquipmentKind[]

export function describeEquipment(e: Equipment): string {
  const u = e.unit
  switch (e.kind) {
    case 'barbell':
    case 'trap-bar':
    case 'ez-bar':
      return e.barWeight !== undefined ? `${e.barWeight} ${u} bar` : 'Bar weight not set'
    case 'plates':
      return e.plates?.length
        ? e.plates.map((p) => `${p.weight}×${p.pairs * 2}`).join(' · ') + ` ${u}`
        : 'No plates listed'
    case 'dumbbells':
    case 'kettlebells':
      return e.dumbbells?.length
        ? `${Math.min(...e.dumbbells)}–${Math.max(...e.dumbbells)} ${u} (${e.dumbbells.length} sizes)`
        : 'No sizes listed'
    case 'machine-selectorized':
    case 'cable':
      return [
        e.stack ? `Stack ${e.stack.min}–${e.stack.max} ${u} by ${e.stack.step}` : 'Stack not set',
        e.cableRatio ? `ratio ${e.cableRatio}` : '',
        e.model ?? '',
      ]
        .filter(Boolean)
        .join(' · ')
    case 'machine-plate-loaded':
      return [e.brand, e.model].filter(Boolean).join(' ') || 'Plate-loaded'
    default:
      return EQUIPMENT_LABEL[e.kind]
  }
}

/** Numbers stay as they are typed ("22." on the way to "22.5") and are read when saving. */
type Draft = Omit<EquipmentInput, 'barWeight' | 'collarsWeight' | 'stack' | 'plates' | 'dumbbells' | 'settings'> & {
  id?: string
  barText: string
  collarsText: string
  stackText: Record<'min' | 'max' | 'step', string>
  dumbbellText: string
  platesText: string
  settingsText: string
}
type FieldName = 'name' | 'bar' | 'collars' | 'min' | 'max' | 'step' | 'plates' | 'dumbbells'

const STACK_FIELDS = [
  { key: 'min', label: 'Lightest' },
  { key: 'max', label: 'Heaviest' },
  { key: 'step', label: 'Step' },
] as const
const STACK_ASK = {
  min: 'Enter the lightest weight on the stack.',
  max: 'Enter the heaviest weight, not below the lightest.',
  step: 'Enter how much one plate adds.',
}

function toDraft(e: Equipment | null, unit: 'lb' | 'kg', kind: EquipmentKind = 'other'): Draft {
  const src = e ?? ({ kind, name: EQUIPMENT_LABEL[kind], unit, available: true } as EquipmentInput)
  const { barWeight, collarsWeight, stack, plates, dumbbells, settings, ...rest } = src
  const text = (n: number | undefined) => (n === undefined ? '' : String(n))
  return {
    ...rest,
    ...(e ? { id: e.id } : {}),
    barText: text(barWeight),
    collarsText: text(collarsWeight),
    stackText: { min: text(stack?.min), max: text(stack?.max), step: text(stack?.step) },
    dumbbellText: dumbbells?.join(', ') ?? '',
    platesText: plates?.map((p) => `${p.weight}x${p.pairs}`).join(', ') ?? '',
    settingsText: Object.entries(settings ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join('; '),
  }
}

/** Null when the field holds something that isn't a number from `min` to `max`; undefined when it is empty. */
function amount(text: string, min: number, max: number): number | undefined | null {
  if (!text.trim()) return undefined
  const n = parseNumber(text)
  return n !== null && n >= min && n <= max ? n : null
}

const stackOf = (d: Draft) => ({ min: amount(d.stackText.min, 0, 1000), max: amount(d.stackText.max, 0.1, 1000), step: amount(d.stackText.step, 0.1, 100) })

/** The first field that can't be saved as it stands. */
function firstWrong(d: Draft): FieldName | null {
  if (!d.name.trim()) return 'name'
  if (amount(d.barText, 0, 100) === null) return 'bar'
  if (amount(d.collarsText, 0, 10) === null) return 'collars'
  const { min, max, step } = stackOf(d)
  if (min !== undefined || max !== undefined || step !== undefined) {
    if (min == null) return 'min'
    if (max == null || max < min) return 'max'
    if (step == null) return 'step'
  }
  if (parsePlates(d.platesText) === null) return 'plates'
  return parseSizes(d.dumbbellText) === null ? 'dumbbells' : null
}

function parseSettings(s: string): Record<string, string> {
  const out: Record<string, string> = {}
  for (const part of s
    .split(';')
    .map((x) => x.trim())
    .filter(Boolean)) {
    const [k, ...v] = part.split('=')
    if (k?.trim() && v.length) out[k.trim().slice(0, 40)] = v.join('=').trim().slice(0, 80)
  }
  return out
}

export function SettingsEquipment() {
  const { ctx } = useDb()
  const profile = useProfile()
  const { equipment } = useEquipment()
  const toast = useToast()
  const attempt = useAttempt()
  const { area, asked, ask } = useAsk<FieldName>()
  const unit = profile?.unitSystem ?? 'lb'
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [newKind, setNewKind] = useState<EquipmentKind>('machine-selectorized')
  const start = (d: Draft) => {
    ask(null)
    setError(null)
    setDraft(d)
  }

  async function save(d: Draft) {
    ask(null)
    setError(null)
    const wrong = firstWrong(d)
    if (wrong) return ask(wrong)
    const { id, barText, collarsText, stackText: _typed, dumbbellText, platesText, settingsText, ...rest } = d
    const { min, max, step } = stackOf(d)
    const input: EquipmentInput = {
      ...rest,
      // An emptied field takes the stored value away: "not set" is not the same as 0.
      barWeight: amount(barText, 0, 100) ?? undefined,
      collarsWeight: amount(collarsText, 0, 10) ?? undefined,
      stack: min != null && max != null && step != null ? { min, max, step } : undefined,
      ...(d.kind === 'plates' ? { plates: parsePlates(platesText) ?? undefined } : {}),
      ...(d.kind === 'dumbbells' || d.kind === 'kettlebells' ? { dumbbells: parseSizes(dumbbellText) ?? undefined } : {}),
      settings: settingsText.trim() ? parseSettings(settingsText) : undefined,
    }
    setBusy(true)
    try {
      if (id) await updateEquipment(ctx(), id, input)
      else await addEquipment(ctx(), input)
      setDraft(null)
      toast({ message: 'Equipment saved.', tone: 'good' })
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

  // Its message goes as soon as the field is right.
  const needs = asked && draft && firstWrong(draft) === asked ? asked : null
  const groups = KINDS.map((k) => ({
    kind: k,
    items: (equipment ?? []).filter((e) => e.kind === k),
  })).filter((g) => g.items.length)
  return (
    <SettingsPage
      title="Equipment"
      subtitle="Plans and substitutions only use what's available here."
    >
      {equipment && equipment.length === 0 ? (
        <EmptyState icon="dumbbell" title="No equipment yet">
          Add what you have so plans don't assume anything.
        </EmptyState>
      ) : null}
      {groups.map((g) => (
        <div key={g.kind}>
          <SectionTitle>{EQUIPMENT_LABEL[g.kind]}</SectionTitle>
          <ul className="card divide-y divide-[var(--line)] p-0">
            {g.items.map((e) => (
              <li key={e.id} className="flex items-center gap-2 px-3 py-2">
                <button
                  type="button"
                  className="min-w-0 flex-1 py-1 text-left"
                  onClick={() => start(toDraft(e, unit))}
                >
                  <span className="block truncate font-semibold">{e.name}</span>
                  <span className="block truncate text-[13px] text-text-2">
                    {describeEquipment(e)}
                  </span>
                </button>
                <div className="shrink-0">
                  <Toggle
                    label={<span className="sr-only">{e.name} available</span>}
                    checked={e.available}
                    onChange={(v) => void attempt(async () => void (await updateEquipment(ctx(), e.id, { available: v })))}
                  />
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <SectionTitle>Add equipment</SectionTitle>
      <div className="card flex gap-2 p-3">
        <div className="min-w-0 flex-1">
          <Select
            aria-label="Equipment type"
            value={newKind}
            onChange={(e) => setNewKind(e.target.value as EquipmentKind)}
          >
            {KINDS.map((k) => (
              <option key={k} value={k}>
                {EQUIPMENT_LABEL[k]}
              </option>
            ))}
          </Select>
        </div>
        <Button
          variant="secondary"
          icon="plus"
          onClick={() => start(toDraft(null, unit, newKind))}
        >
          Add
        </Button>
      </div>
      <p className="mt-2 px-1 text-[13px] text-text-2">
        Machines are tracked individually — logs on one leg press never compare with another.
      </p>

      <Sheet
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={
          draft?.id
            ? 'Edit equipment'
            : `New ${draft ? EQUIPMENT_LABEL[draft.kind].toLowerCase() : ''}`
        }
        size="tall"
        footer={
          draft ? (
            <Button variant="primary" block size="lg" loading={busy} onClick={() => void save(draft)}>
              Save
            </Button>
          ) : undefined
        }
      >
        {draft ? (
          <div className="space-y-4" ref={area}>
            <Field name="name" label="Name" htmlFor="eq-name" error={needs === 'name' ? 'Give it a name.' : undefined}>
              <TextInput
                id="eq-name"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                maxLength={80}
              />
            </Field>
            <Segmented
              label="Unit"
              value={draft.unit}
              onChange={(v) => setDraft({ ...draft, unit: v })}
              options={[
                { value: 'lb', label: 'lb' },
                { value: 'kg', label: 'kg' },
              ]}
            />
            {draft.kind === 'barbell' || draft.kind === 'trap-bar' || draft.kind === 'ez-bar' ? (
              <Field
                name="bar"
                label={`Bar weight (${draft.unit})`}
                htmlFor="eq-bar"
                error={needs === 'bar' ? `Enter a number from 0 to 100 ${draft.unit}.` : undefined}
              >
                <TextInput
                  id="eq-bar"
                  inputMode="decimal"
                  value={draft.barText}
                  onChange={(e) => setDraft({ ...draft, barText: e.target.value })}
                />
              </Field>
            ) : null}
            {draft.kind === 'barbell' ? (
              <Field
                name="collars"
                label={`Collars (${draft.unit}, total)`}
                htmlFor="eq-col"
                hint="Leave it empty if you don't count collars."
                error={needs === 'collars' ? `Enter a number from 0 to 10 ${draft.unit}, or leave it empty.` : undefined}
              >
                <TextInput
                  id="eq-col"
                  inputMode="decimal"
                  value={draft.collarsText}
                  onChange={(e) => setDraft({ ...draft, collarsText: e.target.value })}
                />
              </Field>
            ) : null}
            {draft.kind === 'plates' ? (
              <Field
                name="plates"
                label="Plates (weight x pairs)"
                htmlFor="eq-plates"
                hint='Pairs, because plates load both sides. Example: "45x4, 25x2, 10x2, 5x2, 2.5x2".'
                error={needs === 'plates' ? 'Write each as weight x pairs, for example "45x4, 25x2".' : undefined}
              >
                <TextInput
                  id="eq-plates"
                  value={draft.platesText}
                  onChange={(e) => setDraft({ ...draft, platesText: e.target.value })}
                />
              </Field>
            ) : null}
            {draft.kind === 'dumbbells' || draft.kind === 'kettlebells' ? (
              <Field
                name="dumbbells"
                label={`Available weights (${draft.unit})`}
                htmlFor="eq-db"
                hint="Comma-separated, per hand."
                error={needs === 'dumbbells' ? 'Enter numbers only, for example "10, 12.5, 15".' : undefined}
              >
                <TextInput
                  id="eq-db"
                  value={draft.dumbbellText}
                  onChange={(e) => setDraft({ ...draft, dumbbellText: e.target.value })}
                />
              </Field>
            ) : null}
            {draft.kind === 'machine-selectorized' || draft.kind === 'cable' ? (
              <div>
                <div className="grid grid-cols-3 gap-2">
                  {STACK_FIELDS.map((f) => (
                    <Field key={f.key} name={f.key} label={`${f.label} (${draft.unit})`} htmlFor={`eq-${f.key}`}>
                      <TextInput
                        id={`eq-${f.key}`}
                        inputMode="decimal"
                        aria-invalid={needs === f.key || undefined}
                        value={draft.stackText[f.key]}
                        onChange={(e) =>
                          setDraft({ ...draft, stackText: { ...draft.stackText, [f.key]: e.target.value } })
                        }
                      />
                    </Field>
                  ))}
                </div>
                {needs === 'min' || needs === 'max' || needs === 'step' ? (
                  <p role="alert" className="mt-1.5 text-[13px] font-medium text-bad">
                    {STACK_ASK[needs]} Or leave all three empty.
                  </p>
                ) : null}
              </div>
            ) : null}
            {draft.kind === 'cable' ? (
              <Field
                label="Cable ratio"
                htmlFor="eq-ratio"
                hint="For example 1:1 or 2:1 — changes how heavy the stack feels."
              >
                <TextInput
                  id="eq-ratio"
                  value={draft.cableRatio ?? ''}
                  onChange={(e) => setDraft({ ...draft, cableRatio: e.target.value })}
                  maxLength={20}
                />
              </Field>
            ) : null}
            {draft.kind.startsWith('machine') || draft.kind === 'cable' ? (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Brand" htmlFor="eq-brand">
                    <TextInput
                      id="eq-brand"
                      value={draft.brand ?? ''}
                      onChange={(e) => setDraft({ ...draft, brand: e.target.value })}
                      maxLength={60}
                    />
                  </Field>
                  <Field label="Model" htmlFor="eq-model">
                    <TextInput
                      id="eq-model"
                      value={draft.model ?? ''}
                      onChange={(e) => setDraft({ ...draft, model: e.target.value })}
                      maxLength={60}
                    />
                  </Field>
                </div>
                <Field
                  label="Settings"
                  htmlFor="eq-set"
                  hint='Seat and pad positions, e.g. "seat=4; back pad=2".'
                >
                  <TextInput
                    id="eq-set"
                    value={draft.settingsText}
                    onChange={(e) => setDraft({ ...draft, settingsText: e.target.value })}
                  />
                </Field>
              </>
            ) : null}
            <Field label="Location (optional)" htmlFor="eq-loc">
              <TextInput
                id="eq-loc"
                value={draft.location ?? ''}
                onChange={(e) => setDraft({ ...draft, location: e.target.value })}
                maxLength={60}
                placeholder="e.g. Home, Downtown gym"
              />
            </Field>
            <Toggle
              label="Available"
              checked={draft.available}
              onChange={(v) => setDraft({ ...draft, available: v })}
            />
            {error ? (
              <Banner tone="bad" role="alert">
                {error}
              </Banner>
            ) : null}
            {draft.id ? (
              <Button
                variant="ghost"
                block
                icon="trash"
                onClick={() =>
                  void attempt(async () => {
                    const id = draft.id!
                    await removeEquipment(ctx(), id)
                    setDraft(null)
                    return () => restoreEquipment(ctx(), id)
                  }, 'Equipment removed.')
                }
              >
                Remove
              </Button>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </SettingsPage>
  )
}
