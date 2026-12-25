import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useDb } from '../../app/db-context'
import { inventoryOf, useCatalog } from '../../app/useCatalog'
import { RepoError } from '../../data/errors'
import { listPrefs } from '../../data/repositories/exercises'
import { skipSlot, substituteSlot } from '../../data/repositories/sessions'
import { substitutes, TYPICAL_GYM } from '../../domain/catalog/graph'
import type { CatalogExercise } from '../../domain/catalog/types'
import { swapOptions } from '../../domain/planner/swapOptions'
import { checkExercise, type SafetyConstraints } from '../../domain/resilience/safety'
import { Button } from '../../ui/Button'
import { Icon } from '../../ui/Icon'
import { Banner } from '../../ui/primitives'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/Toast'
import { ExerciseBrowser } from '../exercises/ExerciseBrowser'

/** Another exercise for this one, closest matches first, with what is off the table today and why. */
export function SwapSheet({
  open,
  onClose,
  ex,
  slotId,
  equipment,
  constraints,
}: {
  open: boolean
  onClose: () => void
  ex: CatalogExercise
  slotId: string
  equipment: Parameters<typeof inventoryOf>[0]
  constraints: SafetyConstraints | null
}) {
  const { db, ctx } = useDb()
  const toast = useToast()
  const { exercises } = useCatalog()
  const [browse, setBrowse] = useState(false)
  const prefs = useLiveQuery(() => listPrefs(db), [db])
  const currentBlocked = constraints ? checkExercise(ex, constraints).mode === 'blocked' : false
  const { options, affected } = useMemo(() => {
    const inventory = equipment?.length ? inventoryOf(equipment) : TYPICAL_GYM
    const hidden = new Set(prefs?.flatMap((p) => (p.hidden ? [p.id] : [])))
    const pool = exercises.filter((e) => !hidden.has(e.id))
    return {
      options: swapOptions(ex, pool, { inventory, constraints, prefer: new Set(prefs?.flatMap((p) => (p.favorite ? [p.id] : []))) }, 8),
      // Close matches that are off the table today, so the athlete knows why they aren't offered.
      affected:
        currentBlocked && constraints
          ? substitutes(ex, pool, { inventory }, 4)
              .filter((o) => checkExercise(o.exercise, constraints).mode === 'blocked')
              .slice(0, 3)
          : [],
    }
  }, [ex, exercises, equipment, constraints, currentBlocked, prefs])
  const skip = async () => {
    try {
      await skipSlot(ctx(), slotId, 'pain')
      toast({ message: 'Skipped for today.' })
      onClose()
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not skip.', tone: 'bad' })
    }
  }
  const swap = async (id: string) => {
    try {
      await substituteSlot(ctx(), slotId, id, currentBlocked ? 'pain' : 'equipment-busy')
      toast({ message: 'Swapped. The original stays in your log as skipped.' })
      onClose()
      setBrowse(false)
    } catch (e) {
      toast({ message: e instanceof RepoError ? e.userMessage : 'Could not swap.', tone: 'bad' })
    }
  }
  return (
    <Sheet
      open={open}
      onClose={() => {
        setBrowse(false)
        onClose()
      }}
      title={`Swap ${ex.name}`}
      size="tall"
    >
      {browse ? (
        <ExerciseBrowser actionLabel="Use" onSelect={(e) => void swap(e.id)} />
      ) : (
        <div className="space-y-2 pb-2">
          <p className="text-[14px] text-text-2">
            {constraints && constraints.tissueLimits.size > 0
              ? 'Closest matches that avoid the areas you flagged, with your equipment. Loads don\u2019t carry over between exercises.'
              : 'Closest matches with your equipment. Loads don\u2019t carry over between exercises.'}
          </p>
          {currentBlocked && options.length === 0 ? (
            <Banner tone="warn" title="No close match avoids the affected area" action={<Button size="sm" variant="secondary" onClick={() => void skip()}>Skip it today</Button>}>
              Skipping is the safest choice here. It's logged as skipped for pain, which keeps your history honest.
            </Banner>
          ) : null}
          {options.map((o) => (
            <button
              key={o.exercise.id}
              type="button"
              onClick={() => void swap(o.exercise.id)}
              className="flex w-full items-center gap-3 rounded-2xl border border-line bg-surface px-4 py-3 text-left hover:bg-surface-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">{o.exercise.name}</span>
                <span className="block text-[13px] text-text-2">{o.reasons.join(' · ')}</span>
                {o.hold ? (
                  <span className="mt-1 block text-[12px] font-semibold text-warn">Allowed · hold loads</span>
                ) : null}
              </span>
              <Icon name="chevronRight" size={18} className="text-text-3" />
            </button>
          ))}
          {currentBlocked && options.length > 0 ? (
            <Button variant="ghost" block onClick={() => void skip()}>Skip it today instead</Button>
          ) : null}
          {affected.length ? (
            <div className="pt-1">
              <p className="text-[12px] font-semibold uppercase tracking-wide text-text-3">Also loads the affected area</p>
              <ul className="mt-1 space-y-1 text-[14px] text-text-2">
                {affected.map((o) => <li key={o.exercise.id}>{o.exercise.name}</li>)}
              </ul>
            </div>
          ) : null}
          <Button variant="ghost" block icon="search" onClick={() => setBrowse(true)}>
            Search all exercises
          </Button>
        </div>
      )}
    </Sheet>
  )
}
