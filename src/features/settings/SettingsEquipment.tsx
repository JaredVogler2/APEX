import { useState } from 'react'
import { useDb, useProfile } from '../../app/db-context'
import { useEquipment } from '../../app/useCatalog'
import {
  addEquipment,
  removeEquipment,
  updateEquipment,
  type EquipmentInput,
} from '../../data/repositories/equipment'
import type { Equipment, EquipmentKind } from '../../data/records'
import { RepoError } from '../../data/errors'
import { EQUIPMENT_LABEL } from '../../domain/catalog/labels'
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

type Draft = EquipmentInput & {
  id?: string
  dumbbellText: string
  platesText: string
  settingsText: string
}

function toDraft(e: Equipment | null, unit: 'lb' | 'kg', kind: EquipmentKind = 'other'): Draft {
  const src = e ?? ({ kind, name: EQUIPMENT_LABEL[kind], unit, available: true } as EquipmentInput)
  return {
    ...src,
    ...(e ? { id: e.id } : {}),
    dumbbellText: src.dumbbells?.join(', ') ?? '',
    platesText: src.plates?.map((p) => `${p.weight}x${p.pairs}`).join(', ') ?? '',
    settingsText: Object.entries(src.settings ?? {})
      .map(([k, v]) => `${k}=${v}`)
      .join('; '),
  }
}

function parseNumbers(s: string): number[] {
  return s
    .split(/[,\s]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
}

function parsePlates(s: string): { weight: number; pairs: number }[] | null {
  const out: { weight: number; pairs: number }[] = []
  for (const part of s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)) {
    const m = /^(\d+(?:\.\d+)?)\s*[x×]\s*(\d+)$/i.exec(part)
    if (!m) return null
    out.push({ weight: Number(m[1]), pairs: Number(m[2]) })
  }
  return out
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
  const unit = profile?.unitSystem ?? 'lb'
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [newKind, setNewKind] = useState<EquipmentKind>('machine-selectorized')

  async function save(d: Draft) {
    setError(null)
    const plates = d.kind === 'plates' ? parsePlates(d.platesText) : undefined
    if (plates === null) return setError('Plates: use "weight x pairs", e.g. "45x4, 25x2".')
    const { id, dumbbellText, platesText: _pt, settingsText, ...rest } = d
    void _pt
    const input: EquipmentInput = {
      ...rest,
      ...(d.kind === 'plates' ? { plates: plates ?? [] } : {}),
      ...(d.kind === 'dumbbells' || d.kind === 'kettlebells'
        ? { dumbbells: [...new Set(parseNumbers(dumbbellText))].sort((a, b) => a - b) }
        : {}),
      ...(settingsText.trim() ? { settings: parseSettings(settingsText) } : {}),
    }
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
    }
  }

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
                  onClick={() => {
                    setError(null)
                    setDraft(toDraft(e, unit))
                  }}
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
                    onChange={(v) => void updateEquipment(ctx(), e.id, { available: v })}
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
          onClick={() => {
            setError(null)
            setDraft(toDraft(null, unit, newKind))
          }}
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
      >
        {draft ? (
          <div className="space-y-4">
            <Field label="Name" htmlFor="eq-name">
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
              <Field label={`Bar weight (${draft.unit})`} htmlFor="eq-bar">
                <TextInput
                  id="eq-bar"
                  inputMode="decimal"
                  value={draft.barWeight ?? ''}
                  onChange={(e) => setDraft({ ...draft, barWeight: Number(e.target.value) || 0 })}
                />
              </Field>
            ) : null}
            {draft.kind === 'barbell' ? (
              <Field
                label={`Collars (${draft.unit}, total)`}
                htmlFor="eq-col"
                hint="Leave 0 if you don't count collars."
              >
                <TextInput
                  id="eq-col"
                  inputMode="decimal"
                  value={draft.collarsWeight ?? 0}
                  onChange={(e) =>
                    setDraft({ ...draft, collarsWeight: Number(e.target.value) || 0 })
                  }
                />
              </Field>
            ) : null}
            {draft.kind === 'plates' ? (
              <Field
                label="Plates (weight x pairs)"
                htmlFor="eq-plates"
                hint='Pairs, because plates load both sides. Example: "45x4, 25x2, 10x2, 5x2, 2.5x2".'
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
                label={`Available weights (${draft.unit})`}
                htmlFor="eq-db"
                hint="Comma-separated, per hand."
              >
                <TextInput
                  id="eq-db"
                  value={draft.dumbbellText}
                  onChange={(e) => setDraft({ ...draft, dumbbellText: e.target.value })}
                />
              </Field>
            ) : null}
            {draft.kind === 'machine-selectorized' || draft.kind === 'cable' ? (
              <div className="grid grid-cols-3 gap-2">
                <Field label="Min" htmlFor="eq-min">
                  <TextInput
                    id="eq-min"
                    inputMode="decimal"
                    value={draft.stack?.min ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        stack: {
                          min: Number(e.target.value) || 0,
                          max: draft.stack?.max ?? 200,
                          step: draft.stack?.step ?? 10,
                        },
                      })
                    }
                  />
                </Field>
                <Field label="Max" htmlFor="eq-max">
                  <TextInput
                    id="eq-max"
                    inputMode="decimal"
                    value={draft.stack?.max ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        stack: {
                          min: draft.stack?.min ?? 0,
                          max: Number(e.target.value) || 1,
                          step: draft.stack?.step ?? 10,
                        },
                      })
                    }
                  />
                </Field>
                <Field label="Step" htmlFor="eq-step">
                  <TextInput
                    id="eq-step"
                    inputMode="decimal"
                    value={draft.stack?.step ?? ''}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        stack: {
                          min: draft.stack?.min ?? 0,
                          max: draft.stack?.max ?? 200,
                          step: Number(e.target.value) || 1,
                        },
                      })
                    }
                  />
                </Field>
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
            <Button variant="primary" block size="lg" onClick={() => void save(draft)}>
              Save
            </Button>
            {draft.id ? (
              <Button
                variant="ghost"
                block
                icon="trash"
                onClick={async () => {
                  await removeEquipment(ctx(), draft.id!)
                  setDraft(null)
                }}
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
