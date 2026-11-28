/**
 * Equipment-aware loading context for an exercise: which unit the load is entered in, how the
 * stepper moves, how a target rounds to something loadable, and the plate breakdown.
 */
import type { Equipment } from '../../data/records'
import type { CatalogExercise } from '../../domain/catalog/types'
import {
  pickDumbbell,
  smallestJump,
  snapToStack,
  solvePlates,
  stepDumbbell,
  type BarSetup,
  type PlateSolution,
} from '../../domain/plates/plates'
import { cleanFloat, floorToStep, fromKg, type MassUnit } from '../../domain/units/mass'

export interface LoadingContext {
  unit: MassUnit
  step: number
  /** Rounds a target down to a loadable value in `unit`. */
  roundDown: (v: number) => number
  next: (v: number | null, dir: 1 | -1) => number
  bar: BarSetup | null
  equipment: Equipment | null
  /** Equipment instances the athlete can choose for machine-specific exercises. */
  instances: Equipment[]
  plates: (v: number) => PlateSolution | null
  describe: string
}

function byKind(list: readonly Equipment[], kinds: readonly string[]): Equipment[] {
  return list.filter((e) => e.deletedAt === null && e.available && kinds.includes(e.kind))
}

export function loadingContext(
  ex: CatalogExercise,
  equipment: readonly Equipment[],
  userUnit: MassUnit,
  chosenEquipmentId: string | null,
): LoadingContext {
  const inc = (u: MassUnit) => (u === 'kg' ? ex.increments.kg : ex.increments.lb)
  const plain = (
    unit: MassUnit,
    step: number,
    describe: string,
    eq: Equipment | null = null,
    instances: Equipment[] = [],
  ): LoadingContext => ({
    unit,
    step,
    equipment: eq,
    instances,
    bar: null,
    plates: () => null,
    describe,
    roundDown: (v) => Math.max(0, floorToStep(v, step)),
    next: (v, dir) => cleanFloat(Math.max(0, (v ?? 0) + dir * step)),
  })

  const needsBar = ex.equipment.find((k) => k === 'barbell' || k === 'trap-bar' || k === 'ez-bar')
  if (needsBar && ex.loadConvention === 'total') {
    const bars = byKind(equipment, [needsBar])
    const barEq = bars.find((b) => b.id === chosenEquipmentId) ?? bars[0] ?? null
    const platesEq = byKind(equipment, ['plates'])[0] ?? null
    if (barEq && platesEq?.plates?.length && barEq.unit === platesEq.unit) {
      const setup: BarSetup = {
        barWeight: barEq.barWeight ?? (barEq.unit === 'kg' ? 20 : 45),
        collarsWeight: barEq.collarsWeight ?? 0,
        plates: platesEq.plates,
      }
      const step = smallestJump(setup) ?? inc(barEq.unit)
      return {
        unit: barEq.unit,
        step,
        equipment: barEq,
        instances: bars,
        bar: setup,
        plates: (v) => solvePlates(v, setup),
        roundDown: (v) => solvePlates(v, setup).total,
        next: (v, dir) => {
          const base = v ?? setup.barWeight
          const target = cleanFloat(base + dir * step)
          return Math.max(setup.barWeight, solvePlates(target, setup, 'nearest').total)
        },
        describe: `${barEq.name} · ${platesEq.name}`,
      }
    }
    const unit = barEq?.unit ?? userUnit
    return plain(
      unit,
      inc(unit),
      barEq ? `${barEq.name} (add plates in Equipment for plate math)` : 'Barbell',
    )
  }

  if (ex.loadConvention === 'per-hand' && ex.equipment.includes('dumbbells')) {
    const dbs = byKind(equipment, ['dumbbells', 'kettlebells'])
    const eq = dbs.find((d) => d.id === chosenEquipmentId) ?? dbs[0] ?? null
    if (eq?.dumbbells?.length) {
      const avail = eq.dumbbells
      return {
        unit: eq.unit,
        step: inc(eq.unit),
        equipment: eq,
        instances: dbs,
        bar: null,
        plates: () => null,
        roundDown: (v) => pickDumbbell(v, avail) ?? v,
        next: (v, dir) => (v === null ? avail[0]! : stepDumbbell(v, avail, dir)),
        describe: `${eq.name} (per hand)`,
      }
    }
    return plain(eq?.unit ?? userUnit, inc(eq?.unit ?? userUnit), 'Dumbbells (per hand)')
  }

  if (ex.comparability === 'equipment-instance') {
    const kinds = ex.equipment.filter(
      (k) => k === 'machine-selectorized' || k === 'machine-plate-loaded' || k === 'cable',
    )
    const instances = byKind(equipment, kinds.length ? kinds : ['machine-selectorized', 'cable'])
    const eq = instances.find((m) => m.id === chosenEquipmentId) ?? null
    const unit = eq?.unit ?? instances[0]?.unit ?? userUnit
    if (eq?.stack) {
      const stack = eq.stack
      return {
        ...plain(unit, stack.step, `${eq.name}${eq.model ? ` · ${eq.model}` : ''}`, eq, instances),
        roundDown: (v) => snapToStack(v, stack),
        next: (v, dir) =>
          snapToStack(
            (v ?? stack.min - (dir > 0 ? stack.step : 0)) + dir * stack.step,
            stack,
            'nearest',
          ),
      }
    }
    return plain(unit, inc(unit), eq ? eq.name : 'Choose which machine', eq, instances)
  }

  return plain(userUnit, inc(userUnit), ex.loadConvention === 'bodyweight-plus' ? 'Added load' : '')
}

export function toUnit(kg: number, unit: MassUnit): number {
  return cleanFloat(fromKg(kg, unit))
}
