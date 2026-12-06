import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { href, Link } from '../../app/router'
import { deleteGoal, listGoals, saveGoal } from '../../data/repositories/profile'
import type { Goal, LiftGroup } from '../../data/records'
import { RepoError } from '../../data/errors'
import { formatMass, toKg, type MassUnit } from '../../domain/units/mass'
import { Button } from '../../ui/Button'
import {
  Banner,
  Card,
  EmptyState,
  Field,
  SectionTitle,
  Segmented,
  TextInput,
  Toggle,
} from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { SettingsPage } from './SettingsPage'

const LIFT_LABEL: Record<LiftGroup, string> = {
  squat: 'Squat',
  bench: 'Bench',
  deadlift: 'Deadlift',
}

type Draft = {
  id?: string
  kind: 'total' | 'lift'
  lift: LiftGroup
  value: string
  unit: MassUnit
  windowKind: 'rolling-days' | 'same-day'
  days: string
  minVerification: Goal['minVerification']
  includeBaselines: boolean
}

function draftFrom(g: Goal): Draft {
  return {
    id: g.id,
    kind: g.kind === 'total' ? 'total' : 'lift',
    lift: g.lifts[0] ?? 'bench',
    value: String(g.entered.value),
    unit: g.entered.unit,
    windowKind: g.window.kind,
    days: g.window.kind === 'rolling-days' ? String(g.window.days) : '365',
    minVerification: g.minVerification,
    includeBaselines: g.includeBaselines,
  }
}

export function SettingsGoals() {
  const { db, ctx } = useDb()
  const profile = useProfile()
  const goals = useLiveQuery(() => listGoals(db), [db])
  const toast = useToast()
  const unit = profile?.unitSystem ?? 'lb'
  const [draft, setDraft] = useState<Draft | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function save(d: Draft) {
    const value = Number(d.value)
    if (!Number.isFinite(value) || value <= 0) {
      setError('Enter a target weight.')
      return
    }
    const days = Number(d.days)
    const lifts: LiftGroup[] = d.kind === 'total' ? ['squat', 'bench', 'deadlift'] : [d.lift]
    try {
      await saveGoal(ctx(), {
        ...(d.id ? { id: d.id } : {}),
        kind: d.kind,
        title:
          d.kind === 'total'
            ? `${value.toLocaleString('en-US')} ${d.unit} total`
            : `${value} ${d.unit} ${LIFT_LABEL[d.lift].toLowerCase()}`,
        lifts,
        targetKg: toKg(value, d.unit),
        entered: { value, unit: d.unit },
        rule: 'actual-single',
        window:
          d.windowKind === 'same-day'
            ? { kind: 'same-day' }
            : { kind: 'rolling-days', days: Number.isInteger(days) && days > 0 ? days : 365 },
        minVerification: d.minVerification,
        includeBaselines: d.includeBaselines,
        independent: d.kind === 'lift',
        status: 'active',
        priority: d.kind === 'total' ? 0 : 1,
        targetDate: null,
        deletedAt: null,
      })
      setDraft(null)
      setError(null)
      toast({ message: 'Goal saved.', tone: 'good' })
    } catch (e) {
      setError(e instanceof RepoError ? e.userMessage : 'Could not save the goal.')
    }
  }

  return (
    <SettingsPage
      title="Goals"
      subtitle="Achievements count only actual completed singles that meet your standards."
    >
      <SectionTitle>Active goals</SectionTitle>
      {goals && goals.length === 0 ? (
        <Card>
          <EmptyState icon="target" title="No goals yet">
            Add a total or a single-lift target. You can train without one.
          </EmptyState>
        </Card>
      ) : (
        <div className="space-y-3">
          {(goals ?? []).map((g) => (
            <Card key={g.id} className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-semibold">{g.title}</p>
                <p className="text-[13px] text-text-2">
                  {g.kind === 'total'
                    ? 'Squat + bench + deadlift'
                    : LIFT_LABEL[g.lifts[0] ?? 'bench']}{' '}
                  · {formatMass(g.targetKg, unit, { entered: g.entered })} ·{' '}
                  {g.window.kind === 'same-day' ? 'same day' : `best within ${g.window.days} days`}{' '}
                  ·{' '}
                  {g.minVerification === 'none'
                    ? 'any logged single'
                    : `${g.minVerification} singles`}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setError(null)
                    setDraft(draftFrom(g))
                  }}
                >
                  Edit
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}
      <div className="mt-4">
        <Button
          variant="secondary"
          block
          icon="plus"
          onClick={() => {
            setError(null)
            setDraft({
              kind: 'lift',
              lift: 'squat',
              value: '',
              unit,
              windowKind: 'rolling-days',
              days: '365',
              minVerification: 'self-confirmed',
              includeBaselines: false,
            })
          }}
        >
          Add goal
        </Button>
      </div>

      <SectionTitle>Body weight</SectionTitle>
      <Card className="space-y-2">
        <p className="text-sm text-text-2">
          Set a bodyweight goal and match your daily fueling to your training.
        </p>
        <Link
          className="inline-flex min-h-11 items-center font-semibold text-accent-ink"
          to={`${href({ name: 'body' })}?tab=fueling`}
        >
          Bodyweight and fueling goals
        </Link>
      </Card>

      <Sheet
        open={draft !== null}
        onClose={() => setDraft(null)}
        title={draft?.id ? 'Edit goal' : 'New goal'}
      >
        {draft ? (
          <div className="space-y-4">
            <Segmented
              label="Goal type"
              value={draft.kind}
              onChange={(v) => setDraft({ ...draft, kind: v })}
              options={[
                { value: 'lift', label: 'Single lift' },
                { value: 'total', label: 'Total' },
              ]}
            />
            {draft.kind === 'lift' ? (
              <Segmented
                label="Lift"
                value={draft.lift}
                onChange={(v) => setDraft({ ...draft, lift: v })}
                options={[
                  { value: 'squat', label: 'Squat' },
                  { value: 'bench', label: 'Bench' },
                  { value: 'deadlift', label: 'Deadlift' },
                ]}
              />
            ) : null}
            <div className="grid grid-cols-[1fr_auto] items-end gap-2">
              <Field label="Target" htmlFor="goal-v">
                <TextInput
                  id="goal-v"
                  inputMode="decimal"
                  value={draft.value}
                  onChange={(e) => setDraft({ ...draft, value: e.target.value })}
                />
              </Field>
              <Segmented
                size="sm"
                label="Unit"
                value={draft.unit}
                onChange={(v) => setDraft({ ...draft, unit: v })}
                options={[
                  { value: 'lb', label: 'lb' },
                  { value: 'kg', label: 'kg' },
                ]}
              />
            </div>
            <Field
              label="Counting window"
              hint={
                draft.kind === 'total'
                  ? 'Best single of each lift within the window, or all three on the same day.'
                  : 'Best single within the window.'
              }
            >
              <Segmented
                label="Window"
                value={draft.windowKind}
                onChange={(v) => setDraft({ ...draft, windowKind: v })}
                options={[
                  { value: 'rolling-days', label: 'Rolling window' },
                  { value: 'same-day', label: 'Same day' },
                ]}
              />
            </Field>
            {draft.windowKind === 'rolling-days' ? (
              <Field label="Window length (days)" htmlFor="goal-days">
                <TextInput
                  id="goal-days"
                  inputMode="numeric"
                  value={draft.days}
                  onChange={(e) => setDraft({ ...draft, days: e.target.value })}
                />
              </Field>
            ) : null}
            <Field label="Which singles count">
              <Segmented
                label="Verification"
                value={draft.minVerification}
                onChange={(v) => setDraft({ ...draft, minVerification: v })}
                options={[
                  { value: 'self-confirmed', label: 'Self-confirmed' },
                  { value: 'witnessed', label: 'Witnessed' },
                  { value: 'video', label: 'On video' },
                ]}
              />
            </Field>
            {draft.windowKind === 'rolling-days' &&
              ['none', 'self-confirmed'].includes(draft.minVerification) && (
                <Toggle
                  label="Include self-reported starting lifts"
                  description="Count dated singles entered during setup if they fall within this window."
                  checked={draft.includeBaselines}
                  onChange={(v) => setDraft({ ...draft, includeBaselines: v })}
                />
              )}
            {error ? (
              <Banner tone="bad" role="alert">
                {error}
              </Banner>
            ) : null}
            <Button variant="primary" block size="lg" onClick={() => void save(draft)}>
              Save goal
            </Button>
            {draft.id ? (
              <Button
                variant="ghost"
                block
                onClick={async () => {
                  await deleteGoal(ctx(), draft.id!)
                  setDraft(null)
                  toast({ message: 'Goal removed.' })
                }}
              >
                Remove goal
              </Button>
            ) : null}
          </div>
        ) : null}
      </Sheet>
    </SettingsPage>
  )
}
