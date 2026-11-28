import { useMemo, useState, type ReactNode } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb, useProfile } from '../../app/db-context'
import { back, navigate } from '../../app/router'
import { useCatalog, useEquipment } from '../../app/useCatalog'
import { deleteCustomExercise, listPrefs, setFavorite } from '../../data/repositories/exercises'
import { TISSUE_LABEL } from '../../domain/body/regions'
import { getExercise } from '../../domain/catalog/catalog'
import {
  equipmentAvailable,
  substitutes,
  supportedBy,
  supportersOf,
} from '../../domain/catalog/graph'
import {
  CATEGORY_LABEL,
  EQUIPMENT_LABEL,
  EVIDENCE_LABEL,
  EXPOSURE_LABEL,
  MODE_LABEL,
  MUSCLE_LABEL,
  PATTERN_LABEL,
} from '../../domain/catalog/labels'
import { SOURCES, isSourceKey } from '../../domain/catalog/sources'
import type { MuscleId } from '../../domain/catalog/types'
import { LOAD_CONVENTION_LABEL } from '../../domain/lifts/comparable'
import { formatMass, toKg } from '../../domain/units/mass'
import { BodyMap } from '../../ui/BodyMap'
import { AssetSlot } from '../../ui/AssetSlot'
import { Button, IconButton } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Badge, Banner, Card, EmptyState, SectionTitle } from '../../ui/primitives'
import { ConfirmSheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { BackButton } from '../settings/SettingsPage'
import { CustomExerciseEditor } from './CustomExerciseEditor'
import { ExerciseHistory } from './ExerciseHistory'

export function ExerciseDetail({ id }: { id: string }) {
  const { db, ctx } = useDb()
  const { exercises, ready } = useCatalog()
  const { inventory, equipment } = useEquipment()
  const profile = useProfile()
  const prefs = useLiveQuery(() => listPrefs(db), [db])
  const toast = useToast()
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const e = useMemo(() => (ready ? getExercise(id) : undefined), [id, ready, exercises]) // eslint-disable-line react-hooks/exhaustive-deps
  const unit = profile?.unitSystem ?? 'lb'

  const subs = useMemo(
    () =>
      e
        ? substitutes(e, exercises, {
            inventory:
              (equipment?.length ?? 0) > 0
                ? inventory
                : {
                    kinds: new Set([
                      'barbell',
                      'plates',
                      'rack',
                      'bench',
                      'dumbbells',
                      'cable',
                      'machine-selectorized',
                      'machine-plate-loaded',
                      'bodyweight-station',
                      'band',
                      'ez-bar',
                      'trap-bar',
                    ]),
                  },
          })
        : [],
    [e, exercises, inventory, equipment],
  )
  const supporters = useMemo(
    () => (e ? supportersOf(e.id, exercises).filter((x) => x.type === 'supports') : []),
    [e, exercises],
  )
  const supports = useMemo(
    () => (e ? supportedBy(e.id, exercises).filter((x) => x.type === 'supports') : []),
    [e, exercises],
  )

  if (!ready) return null
  if (!e) {
    return (
      <div className="mx-auto max-w-xl px-4 pt-6">
        <BackButton label="Exercises" onClick={() => back({ name: 'exercises' })} />
        <EmptyState icon="search" title="Exercise not found">
          It may have been deleted.
        </EmptyState>
      </div>
    )
  }
  const fav = prefs?.find((p) => p.id === e.id)?.favorite ?? false
  const intensity: Partial<Record<MuscleId, number>> = {}
  for (const m of e.secondary) intensity[m] = 0.4
  for (const m of e.primary) intensity[m] = 1
  const hasEquipment = (equipment?.length ?? 0) > 0
  const available = equipmentAvailable(e, inventory)

  return (
    <div className="mx-auto max-w-xl px-4 pb-12">
      <header className="safe-top pt-4">
        <BackButton label="Exercises" onClick={() => back({ name: 'exercises' })} />
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h1 className="text-[28px] font-bold leading-tight">{e.name}</h1>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              <Badge
                tone={
                  e.category === 'resilience'
                    ? 'info'
                    : e.category === 'competition'
                      ? 'accent'
                      : 'neutral'
                }
              >
                {CATEGORY_LABEL[e.category]}
              </Badge>
              <Badge>{PATTERN_LABEL[e.pattern]}</Badge>
              {e.laterality !== 'bilateral' ? (
                <Badge>
                  {e.laterality === 'unilateral' ? 'One side at a time' : 'Alternating'}
                </Badge>
              ) : null}
              {e.tracking === 'time' ? <Badge>Timed</Badge> : null}
              {e.source === 'custom' ? <Badge>Custom</Badge> : null}
            </div>
          </div>
          <IconButton
            icon="star"
            label={fav ? 'Remove from favorites' : 'Add to favorites'}
            variant={fav ? 'primary' : 'secondary'}
            onClick={() => void setFavorite(ctx(), e.id, !fav)}
          />
        </div>
      </header>

      {hasEquipment && !available ? (
        <div className="mt-3">
          <Banner tone="warn" title="Not in your equipment list">
            Needs: {e.equipment.map((k) => EQUIPMENT_LABEL[k]).join(', ')}.
          </Banner>
        </div>
      ) : null}

      <Card className="mt-4">
        <BodyMap intensity={intensity} label={`Muscles worked by ${e.name}`} height={200} />
        <div className="mt-3 grid grid-cols-2 gap-3 text-[14px]">
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-text-2">Primary</p>
            <ul>
              {e.primary.map((m) => (
                <li key={m}>{MUSCLE_LABEL[m]}</li>
              ))}
            </ul>
          </div>
          <div>
            <p className="text-[12px] font-semibold uppercase tracking-wide text-text-2">
              Secondary
            </p>
            <ul>
              {e.secondary.length ? (
                e.secondary.map((m) => <li key={m}>{MUSCLE_LABEL[m]}</li>)
              ) : (
                <li className="text-text-2">—</li>
              )}
            </ul>
          </div>
        </div>
        <p className="mt-3 text-[12px] text-text-3">
          Approximate regions for orientation, not measured muscle activity.
        </p>
      </Card>

      <SectionTitle>How to</SectionTitle>
      <AssetSlot
        slot={`exercise-${e.id}`}
        alt={`Illustration of the ${e.name}`}
        ratio="4 / 5"
        className="mx-auto mb-3 max-w-72 object-contain bg-surface-2"
      />
      <Card className="space-y-2 text-[15px]">
        <p>{e.action}</p>
        <p className="text-text-2">
          <span className="font-semibold text-text">Range: </span>
          {e.rom}
        </p>
        {e.cues.length ? (
          <ul className="space-y-1 pt-1">
            {e.cues.map((c) => (
              <li key={c} className="flex gap-2">
                <Icon name="check" size={18} className="mt-0.5 shrink-0 text-good" />
                {c}
              </li>
            ))}
          </ul>
        ) : null}
        {e.resilience ? (
          <p className="rounded-xl bg-info-soft p-3 text-[14px] text-text">
            <span className="font-semibold">{MODE_LABEL[e.resilience.mode]}</span>
            {e.resilience.holdSec ? ` · default hold ${e.resilience.holdSec} s` : ''}
            {e.resilience.tempo
              ? ` · tempo ${e.resilience.tempo.ecc}-${e.resilience.tempo.pauseBottom}-${e.resilience.tempo.con}-${e.resilience.tempo.pauseTop}`
              : ''}
            {e.resilience.angleNote ? ` · ${e.resilience.angleNote}` : ''}
          </p>
        ) : null}
      </Card>

      {e.cautions.length ? (
        <>
          <SectionTitle>General cautions</SectionTitle>
          <Card className="space-y-1.5 text-[15px]">
            {e.cautions.map((c) => (
              <p key={c} className="flex gap-2">
                <Icon
                  name="triangleExclamationPoint"
                  size={18}
                  className="mt-0.5 shrink-0 text-warn"
                />
                {c}
              </p>
            ))}
            <p className="pt-1 text-[13px] text-text-2">
              General guidance, not medical advice. Stop and seek care for sharp pain, a pop, or
              sudden weakness.
            </p>
          </Card>
        </>
      ) : null}

      <SectionTitle>Connective tissue loading</SectionTitle>
      <Card>
        {e.tissues.length ? (
          <ul className="space-y-1.5 text-[15px]">
            {e.tissues.map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2">
                <span>{TISSUE_LABEL[t.id]}</span>
                <Badge tone={t.level === 'high' ? 'accent' : 'neutral'}>
                  {EXPOSURE_LABEL[t.level]}
                </Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-[15px] text-text-2">No notable tendon loading tagged.</p>
        )}
        <p className="mt-3 text-[12px] text-text-3">
          Qualitative exposure labels used for planning and weekly summaries — not tendon force or
          injury risk.
        </p>
        {e.resilience ? (
          <p className="mt-2 text-[13px] text-text-2">
            <span className="font-semibold">{EVIDENCE_LABEL[e.resilience.evidence]}: </span>
            {e.resilience.evidenceNote}
          </p>
        ) : null}
      </Card>

      <SectionTitle>Loading</SectionTitle>
      <Card className="space-y-1.5 text-[15px]">
        <Row label="Load">{LOAD_CONVENTION_LABEL[e.loadConvention]}</Row>
        <Row label="Equipment">
          {e.equipment.length ? e.equipment.map((k) => EQUIPMENT_LABEL[k]).join(', ') : 'None'}
        </Row>
        <Row label="Typical">
          {e.tracking === 'time'
            ? `${e.typical.repRange[0]}–${e.typical.repRange[1]} s holds`
            : `${e.typical.repRange[0]}–${e.typical.repRange[1]} reps`}{' '}
          · rest {Math.round((e.typical.restSec[0] / 60) * 10) / 10}–
          {Math.round((e.typical.restSec[1] / 60) * 10) / 10} min
        </Row>
        <Row label="Smallest jump">
          {formatMass(toKg(unit === 'kg' ? e.increments.kg : e.increments.lb, unit), unit)}
          {e.loadConvention === 'per-hand' ? ' per hand' : ''}
        </Row>
        {e.comparability === 'equipment-instance' ? (
          <p className="pt-1 text-[13px] text-text-2">
            Loads are tracked per machine: numbers on different machines are never compared.
          </p>
        ) : null}
      </Card>

      <ExerciseHistory exerciseId={e.id} />

      {supporters.length ? (
        <>
          <SectionTitle>Commonly used to support this lift</SectionTitle>
          <ul className="card divide-y divide-[var(--line)] p-0">
            {supporters.map((s) => (
              <li key={`${s.from}-${s.type}`}>
                <button
                  type="button"
                  className="flex w-full items-start gap-3 px-4 py-3 text-left hover:bg-surface-2"
                  onClick={() => navigate({ name: 'exercise', id: s.from })}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{getExercise(s.from)?.name}</span>
                    <span className="block text-[13px] text-text-2">{s.note}</span>
                  </span>
                  <Badge>{EVIDENCE_LABEL[s.evidence]}</Badge>
                </button>
              </li>
            ))}
          </ul>
          <p className="mt-2 px-1 text-[12px] text-text-3">
            Sticking points and weak phases are observations; they don't prove which muscle is
            limiting.
          </p>
        </>
      ) : null}
      {supports.length ? (
        <>
          <SectionTitle>Often used for</SectionTitle>
          <Card className="space-y-1 text-[15px]">
            {supports.map((s) => (
              <p key={s.to}>
                <span className="font-semibold">{getExercise(s.to)?.name}</span>{' '}
                <span className="text-text-2">— {s.note}</span>
              </p>
            ))}
          </Card>
        </>
      ) : null}

      <SectionTitle>Substitutes</SectionTitle>
      {subs.length ? (
        <ul className="card divide-y divide-[var(--line)] p-0">
          {subs.map((s) => (
            <li key={s.exercise.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-surface-2"
                onClick={() => navigate({ name: 'exercise', id: s.exercise.id })}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{s.exercise.name}</span>
                  <span className="block text-[13px] text-text-2">{s.reasons.join(' · ')}</span>
                </span>
                <Icon name="chevronRight" size={18} className="text-text-3" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <Card>
          <p className="text-[15px] text-text-2">No close substitutes with your equipment.</p>
        </Card>
      )}

      <SectionTitle>Sources</SectionTitle>
      <Card className="space-y-1.5 text-[14px] text-text-2">
        {e.provenance.sources.map((s) => (
          <p key={s.ref}>
            {isSourceKey(s.ref) ? SOURCES[s.ref].citation : s.ref}
            {isSourceKey(s.ref) ? (
              <span className="block text-[12px] text-text-3">{SOURCES[s.ref].scope}</span>
            ) : null}
          </p>
        ))}
        {e.provenance.uncertainty ? (
          <p className="text-[13px]">
            <span className="font-semibold text-text">Uncertainty: </span>
            {e.provenance.uncertainty}
          </p>
        ) : null}
        <p className="text-[12px] text-text-3">Reviewed {e.provenance.reviewed}</p>
      </Card>

      {e.source === 'custom' ? (
        <div className="mt-6 flex gap-2">
          <Button variant="secondary" block icon="pencil" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <Button variant="ghost" block icon="trash" onClick={() => setConfirmDelete(true)}>
            Delete
          </Button>
        </div>
      ) : (
        <div className="mt-6">
          <Button variant="ghost" block icon="copy" onClick={() => setEditing(true)}>
            Create custom version
          </Button>
        </div>
      )}
      <CustomExerciseEditor
        open={editing}
        onClose={() => setEditing(false)}
        base={e}
        mode={e.source === 'custom' ? 'edit' : 'duplicate'}
      />
      <ConfirmSheet
        open={confirmDelete}
        title="Delete custom exercise?"
        body="Logged sets keep their history; the exercise is hidden from the library."
        confirmLabel="Delete exercise"
        tone="danger"
        onCancel={() => setConfirmDelete(false)}
        onConfirm={async () => {
          await deleteCustomExercise(ctx(), e.id)
          setConfirmDelete(false)
          toast({ message: 'Exercise deleted.' })
          navigate({ name: 'exercises' }, { replace: true })
        }}
      />
    </div>
  )
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="flex justify-between gap-4">
      <span className="text-text-2">{label}</span>
      <span className="text-right font-medium">{children}</span>
    </p>
  )
}
